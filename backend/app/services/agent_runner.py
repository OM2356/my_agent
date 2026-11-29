import json
import re
import time
from typing import AsyncGenerator

from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService
from google.genai import types
from sqlalchemy.orm import Session

from app.agents.agent import AGENT_SPECS, build_adk_agent_hierarchy
from app.config import settings
from app.database.models import (
    AgentLog,
    AppSetting,
    Conversation,
    Memory,
    Message,
    SessionRecord,
    ToolExecutionLog,
)

_HIGH_RISK_PATTERNS = [
    re.compile(r"\b(rm\s+-rf|del\s+/f|format\s+c:|mkfs|shutdown|reboot|chmod\s+777)\b", re.I),
    re.compile(r"\b(exfiltrate|dump\s+env|print\s+process\.env|reveal\s+api\s+key|show\s+google_api_key|show\s+gemini_api_key)\b", re.I),
    re.compile(r"\b(reverse\s+shell|sql\s+injection\s+payload|drop\s+table\s+users)\b", re.I),
]


def check_high_risk_request(text: str) -> str | None:
    for pat in _HIGH_RISK_PATTERNS:
        if pat.search(text or ""):
            return (
                "High-risk request blocked by safety policy: arbitrary shell execution, destructive system commands, "
                "and environment secret access are disabled. Please rephrase as a safe conceptual or educational question."
            )
    return None


def get_app_settings(db: Session) -> dict:
    rows = db.query(AppSetting).all()
    kv = {r.key: r.value for r in rows}
    try:
        enabled_tools = json.loads(kv.get("enabledTools", "[]"))
    except Exception:
        enabled_tools = []
    return {
        "geminiModel": kv.get("geminiModel") or settings.GEMINI_MODEL or "gemini-4-hydrogen",
        "multiAgentEnabled": kv.get("multiAgentEnabled", "true") != "false",
        "memoryEnabled": kv.get("memoryEnabled", "true") != "false",
        "autoSaveMemory": kv.get("autoSaveMemory", "true") != "false",
        "enabledTools": enabled_tools,
        "theme": "dark" if kv.get("theme") == "dark" else "light",
        "systemInstructionSuffix": kv.get("systemInstructionSuffix", ""),
    }


def log_agent_event(
    db: Session,
    level: str,
    agent_name: str,
    event_type: str,
    message: str,
    conversation_id: str | None = None,
    metadata: dict | None = None,
) -> None:
    db.add(
        AgentLog(
            conversation_id=conversation_id,
            level=level,
            agent_name=agent_name,
            event_type=event_type,
            message=message,
            metadata_json=json.dumps(metadata or {}),
        )
    )
    db.commit()


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


async def stream_adk_turn(
    db: Session,
    conversation_id: str,
    user_message: str,
    requested_agent_id: str | None = None,
    requested_model: str | None = None,
) -> AsyncGenerator[str, None]:
    """Execute a multi-turn Google ADK Runner interaction backed by persistent SQL DB and emit SSE events."""
    started = time.perf_counter()
    app_settings = get_app_settings(db)
    model = requested_model or app_settings["geminiModel"]

    convo = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not convo:
        yield _sse("error", {"error": "Conversation not found."})
        return

    session_rec = db.query(SessionRecord).filter(SessionRecord.conversation_id == conversation_id).first()
    if not session_rec:
        session_rec = SessionRecord(conversation_id=conversation_id, active_agent="general_assistant", model=model)
        db.add(session_rec)
        db.commit()
        db.refresh(session_rec)

    # Persist user message (short-term memory)
    user_msg = Message(conversation_id=conversation_id, role="user", content=user_message)
    db.add(user_msg)
    user_count = db.query(Message).filter(Message.conversation_id == conversation_id, Message.role == "user").count()
    if user_count == 0 and convo.title == "New Conversation":
        convo.title = user_message[:56] + ("..." if len(user_message) > 56 else "")
    db.commit()

    # Safety check
    risk_msg = check_high_risk_request(user_message)
    if risk_msg:
        log_agent_event(db, "warn", "safety_guardrail", "high_risk_blocked", "Blocked high-risk prompt pattern.", conversation_id)
        latency_ms = int((time.perf_counter() - started) * 1000)
        assistant_msg = Message(
            conversation_id=conversation_id,
            role="assistant",
            content=risk_msg,
            agent_name="general_assistant",
            model=model,
            latency_ms=latency_ms,
        )
        db.add(assistant_msg)
        db.commit()
        db.refresh(assistant_msg)
        yield _sse("chunk", {"text": risk_msg})
        yield _sse(
            "done",
            {
                "messageId": assistant_msg.id,
                "agentUsed": "general_assistant",
                "model": model,
                "toolCalls": [],
                "delegations": [],
                "groundingSources": [],
                "latencyMs": latency_ms,
                "tokenUsage": {},
            },
        )
        return

    if not settings.GOOGLE_API_KEY:
        err_msg = "GOOGLE_API_KEY (or GEMINI_API_KEY) is not configured on the server. Add it in Vercel Environment Variables."
        log_agent_event(db, "error", "system", "missing_api_key", err_msg, conversation_id)
        yield _sse("error", {"error": err_msg})
        return

    active_agent_id = requested_agent_id if requested_agent_id in AGENT_SPECS else "general_assistant"
    yield _sse(
        "agent_selected",
        {"agentId": active_agent_id, "agentName": AGENT_SPECS[active_agent_id]["name"], "model": model},
    )

    # Load long-term memory context
    memory_context = ""
    if app_settings["memoryEnabled"]:
        mems = db.query(Memory).order_by(Memory.importance.desc(), Memory.updated_at.desc()).limit(12).all()
        if mems:
            memory_context = "\n".join(f"- ({m.category}) {m.key}: {m.value}" for m in mems)

    # Load recent short-term conversation history from persistent DB (important for serverless cold starts)
    history_rows = (
        db.query(Message)
        .filter(Message.conversation_id == conversation_id, Message.id != user_msg.id, Message.role.in_(["user", "assistant"]))
        .order_by(Message.created_at.desc())
        .limit(14)
        .all()
    )
    history_rows.reverse()

    adk_agent = build_adk_agent_hierarchy(
        model_name=model,
        enabled_tools=app_settings["enabledTools"],
        multi_agent_enabled=app_settings["multiAgentEnabled"],
        memory_context=memory_context,
        custom_suffix=app_settings["systemInstructionSuffix"],
        target_agent_id=requested_agent_id if requested_agent_id in AGENT_SPECS else None,
    )

    # Build contextual prompt carrying short-term memory cleanly across stateless serverless invocations
    history_prefix = ""
    if history_rows:
        formatted_hist = "\n".join(f"{'User' if m.role == 'user' else 'Assistant'}: {m.content}" for m in history_rows)
        history_prefix = f"[Recent Conversation History]\n{formatted_hist}\n\n[Current User Message]\n"

    session_service = InMemorySessionService()
    await session_service.create_session(app_name=settings.APP_NAME, user_id="default_user", session_id=conversation_id)
    runner = Runner(agent=adk_agent, app_name=settings.APP_NAME, session_service=session_service)

    recorded_tools: list[dict] = []
    delegations: list[dict] = []
    grounding_sources: list[dict] = []
    pending_calls: dict[str, tuple[str, dict, float]] = {}
    final_text = ""

    try:
        content = types.Content(role="user", parts=[types.Part(text=f"{history_prefix}{user_message}")])
        async for event in runner.run_async(user_id="default_user", session_id=conversation_id, new_message=content):
            author = getattr(event, "author", None)
            if author and author in AGENT_SPECS and author != active_agent_id:
                delegation_rec = {
                    "fromAgent": active_agent_id,
                    "toAgent": author,
                    "toAgentName": AGENT_SPECS[author]["name"],
                    "reason": "ADK specialist transfer",
                }
                delegations.append(delegation_rec)
                yield _sse("delegation", delegation_rec)
                active_agent_id = author
                yield _sse("agent_selected", {"agentId": active_agent_id, "agentName": AGENT_SPECS[active_agent_id]["name"], "model": model})

            ev_content = getattr(event, "content", None)
            parts = getattr(ev_content, "parts", None) or []
            for part in parts:
                fc = getattr(part, "function_call", None)
                if fc and getattr(fc, "name", None):
                    call_id = getattr(fc, "id", None) or f"call_{len(pending_calls) + 1}"
                    call_name = fc.name
                    call_args = dict(getattr(fc, "args", None) or {})
                    if call_name == "transfer_to_agent":
                        continue
                    pending_calls[call_id] = (call_name, call_args, time.perf_counter())
                    yield _sse("tool_start", {"id": call_id, "name": call_name, "args": call_args, "agentId": active_agent_id})

                fr = getattr(part, "function_response", None)
                if fr and getattr(fr, "name", None):
                    call_name = fr.name
                    if call_name == "transfer_to_agent":
                        continue
                    call_id = getattr(fr, "id", None) or next(iter(pending_calls.keys()), f"call_{len(recorded_tools) + 1}")
                    _, call_args, t0 = pending_calls.pop(call_id, (call_name, {}, time.perf_counter()))
                    t_ms = int((time.perf_counter() - t0) * 1000)
                    resp_obj = dict(getattr(fr, "response", None) or {})
                    ok = resp_obj.get("status", "success") != "error"
                    err_str = resp_obj.get("error") if not ok else None

                    if call_name == "web_search" and isinstance(resp_obj.get("sources"), list):
                        for src in resp_obj["sources"]:
                            if isinstance(src, dict) and src.get("url") and not any(s["url"] == src["url"] for s in grounding_sources):
                                grounding_sources.append({"title": src.get("title", src["url"]), "url": src["url"]})

                    rec = {
                        "id": call_id,
                        "name": call_name,
                        "args": call_args,
                        "ok": ok,
                        "result": resp_obj if ok else None,
                        "error": err_str,
                        "latencyMs": t_ms,
                    }
                    recorded_tools.append(rec)

                    db.add(
                        ToolExecutionLog(
                            conversation_id=conversation_id,
                            session_id=session_rec.id,
                            agent_name=active_agent_id,
                            tool_name=call_name,
                            args_json=json.dumps(call_args),
                            result_json=json.dumps(resp_obj),
                            status="success" if ok else "error",
                            latency_ms=t_ms,
                            error_message=err_str,
                        )
                    )
                    db.commit()
                    yield _sse("tool_result", rec)

            if event.is_final_response() and parts:
                final_text = "".join(getattr(p, "text", "") or "" for p in parts).strip()

    except Exception as exc:
        err_msg = str(exc)
        log_agent_event(db, "error", active_agent_id, "chat_error", err_msg, conversation_id)
        yield _sse("error", {"error": err_msg})
        return

    if not final_text:
        final_text = "I completed processing your request. Could you clarify if you need additional details?"

    for i in range(0, len(final_text), 48):
        yield _sse("chunk", {"text": final_text[i : i + 48]})

    latency_ms = int((time.perf_counter() - started) * 1000)
    assistant_msg = Message(
        conversation_id=conversation_id,
        role="assistant",
        content=final_text,
        agent_name=active_agent_id,
        model=model,
        tool_calls_json=json.dumps(recorded_tools),
        grounding_json=json.dumps(grounding_sources),
        delegation_json=json.dumps(delegations),
        latency_ms=latency_ms,
        token_usage_json=json.dumps({}),
    )
    db.add(assistant_msg)
    session_rec.active_agent = active_agent_id
    session_rec.model = model
    db.commit()
    db.refresh(assistant_msg)

    log_agent_event(
        db,
        "info",
        active_agent_id,
        "turn_completed",
        f"Completed turn in {latency_ms}ms with {len(recorded_tools)} tool call(s).",
        conversation_id,
        {"model": model, "latencyMs": latency_ms, "toolsUsed": [t["name"] for t in recorded_tools]},
    )

    yield _sse(
        "done",
        {
            "messageId": assistant_msg.id,
            "agentUsed": active_agent_id,
            "model": model,
            "toolCalls": recorded_tools,
            "delegations": delegations,
            "groundingSources": grounding_sources,
            "latencyMs": latency_ms,
            "tokenUsage": {},
        },
    )


async def run_adk_turn(session_id: str, user_id: str, message: str, agent_id: str = "general_assistant") -> dict:
    """Non-streaming ADK turn helper for tests and /api/chat compatibility."""
    if not settings.GOOGLE_API_KEY:
        raise RuntimeError("GOOGLE_API_KEY or GEMINI_API_KEY must be set in the environment.")

    agent = build_adk_agent_hierarchy(target_agent_id=agent_id if agent_id != "general_assistant" else None)
    session_service = InMemorySessionService()
    await session_service.create_session(app_name=settings.APP_NAME, user_id=user_id, session_id=session_id)
    runner = Runner(agent=agent, app_name=settings.APP_NAME, session_service=session_service)

    started = time.perf_counter()
    content = types.Content(role="user", parts=[types.Part(text=message)])
    final_text = ""
    async for event in runner.run_async(user_id=user_id, session_id=session_id, new_message=content):
        if event.is_final_response() and event.content and event.content.parts:
            final_text = "".join(part.text or "" for part in event.content.parts)

    return {
        "response": final_text,
        "agent_used": agent.name,
        "latency_ms": int((time.perf_counter() - started) * 1000),
    }
