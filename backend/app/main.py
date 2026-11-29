from contextlib import asynccontextmanager
import json
import logging
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.agents.agent import AGENT_SPECS
from app.config import settings
from app.database.models import (
    AgentLog,
    AppSetting,
    Conversation,
    EvaluationResult,
    KnowledgeDocument,
    Memory,
    Message,
    SessionRecord,
    ToolExecutionLog,
)
from app.database.session import get_db, init_db
from app.evaluation.evaluator import SAMPLE_EVAL_CASES, run_evaluation_suite
from app.services.agent_runner import get_app_settings, run_adk_turn, stream_adk_turn
from app.tools.agent_tools import TOOL_METADATA

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("adk_studio")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Gemini ADK Agent Studio API", version="1.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Requested-With"],
)


def _safe_json(raw: str | None, fallback):
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except Exception:
        return fallback


class ConversationCreate(BaseModel):
    title: str = Field(default="New Conversation", max_length=180)
    agentId: str | None = Field(default=None, max_length=64)
    agent_id: str | None = Field(default=None, max_length=64)


class ChatStreamRequest(BaseModel):
    conversationId: str = Field(..., min_length=1, max_length=64)
    message: str = Field(..., min_length=1, max_length=16000)
    agentId: str | None = Field(default=None, max_length=64)
    model: str | None = Field(default=None, max_length=80)


class ChatRequest(BaseModel):
    conversation_id: str = Field(..., min_length=1, max_length=64)
    message: str = Field(..., min_length=1, max_length=16000)
    agent_id: str = Field(default="general_assistant", max_length=64)


class MemoryUpsert(BaseModel):
    category: str = Field(default="fact", max_length=40)
    key: str = Field(..., min_length=1, max_length=120)
    value: str = Field(..., min_length=1, max_length=1000)
    importance: int = Field(default=3, ge=1, le=5)


class KnowledgeCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=180)
    tags: str = Field(default="uploaded", max_length=200)
    content: str = Field(..., min_length=1, max_length=40000)


class EvalRunRequest(BaseModel):
    caseIds: list[str] | None = None


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    app_settings = get_app_settings(db)
    return {
        "status": "ok",
        "runtime": "python-fastapi-adk",
        "apiKeyConfigured": bool(settings.GOOGLE_API_KEY),
        "database": settings.DB_MODE,
        "persistenceWarning": (
            "DATABASE_URL is not configured; using ephemeral /tmp SQLite on Vercel. Attach a PostgreSQL DATABASE_URL for durable persistence."
            if settings.EPHEMERAL_DB_WARNING
            else None
        ),
        "adkArchitecture": "google-adk-multi-agent",
        "activeModel": app_settings["geminiModel"],
    }


@app.get("/api/catalog")
def get_catalog(db: Session = Depends(get_db)):
    app_settings = get_app_settings(db)
    enabled = set(app_settings["enabledTools"])
    return {
        "agents": list(AGENT_SPECS.values()),
        "tools": [{**t, "enabled": t["name"] in enabled} for t in TOOL_METADATA],
    }


@app.get("/api/dashboard")
def get_dashboard(db: Session = Depends(get_db)):
    app_settings = get_app_settings(db)
    convo_count = db.query(Conversation).count()
    msg_count = db.query(Message).count()
    tool_exec_count = db.query(ToolExecutionLog).count()
    tool_success_count = db.query(ToolExecutionLog).filter(ToolExecutionLog.status == "success").count()
    memory_count = db.query(Memory).count()
    doc_count = db.query(KnowledgeDocument).count()
    avg_lat = db.query(func.avg(Message.latency_ms)).filter(Message.role == "assistant", Message.latency_ms.isnot(None)).scalar()

    recent_tools = db.query(ToolExecutionLog).order_by(ToolExecutionLog.created_at.desc()).limit(8).all()
    recent_agents = db.query(AgentLog).order_by(AgentLog.created_at.desc()).limit(8).all()
    breakdown_rows = (
        db.query(ToolExecutionLog.tool_name, func.count(ToolExecutionLog.id), func.avg(ToolExecutionLog.latency_ms))
        .group_by(ToolExecutionLog.tool_name)
        .all()
    )

    return {
        "status": "ready" if settings.GOOGLE_API_KEY else "api_key_required",
        "apiKeyConfigured": bool(settings.GOOGLE_API_KEY),
        "database": settings.DB_MODE,
        "ephemeralDbWarning": settings.EPHEMERAL_DB_WARNING,
        "model": app_settings["geminiModel"],
        "multiAgentEnabled": app_settings["multiAgentEnabled"],
        "memoryEnabled": app_settings["memoryEnabled"],
        "enabledToolsCount": len(app_settings["enabledTools"]),
        "totalToolsCount": len(TOOL_METADATA),
        "metrics": {
            "conversations": convo_count,
            "messages": msg_count,
            "toolExecutions": tool_exec_count,
            "toolSuccessRate": round((tool_success_count / tool_exec_count) * 100) if tool_exec_count > 0 else 100,
            "avgResponseLatencyMs": round(avg_lat) if avg_lat else 0,
            "memories": memory_count,
            "knowledgeDocs": doc_count,
        },
        "toolBreakdown": [
            {"tool_name": row[0], "count": row[1], "avgLatency": round(row[2] or 0)} for row in breakdown_rows
        ],
        "recentToolLogs": [
            {
                "id": l.id,
                "agent_name": l.agent_name,
                "tool_name": l.tool_name,
                "status": l.status,
                "latency_ms": l.latency_ms,
                "error_message": l.error_message,
                "created_at": l.created_at.isoformat(),
            }
            for l in recent_tools
        ],
        "recentAgentLogs": [
            {
                "id": l.id,
                "level": l.level,
                "agent_name": l.agent_name,
                "event_type": l.event_type,
                "message": l.message,
                "created_at": l.created_at.isoformat(),
            }
            for l in recent_agents
        ],
    }


@app.get("/api/conversations")
def list_conversations(db: Session = Depends(get_db)):
    rows = db.query(Conversation).order_by(Conversation.updated_at.desc()).all()
    return {
        "conversations": [
            {
                "id": c.id,
                "title": c.title,
                "agent_id": c.agent_id,
                "model": c.model,
                "message_count": db.query(Message).filter(Message.conversation_id == c.id).count(),
                "created_at": c.created_at.isoformat(),
                "updated_at": c.updated_at.isoformat(),
            }
            for c in rows
        ]
    }


@app.post("/api/conversations", status_code=201)
def create_conversation(payload: ConversationCreate, db: Session = Depends(get_db)):
    app_settings = get_app_settings(db)
    agent_id = payload.agentId or payload.agent_id or "general_assistant"
    if agent_id not in AGENT_SPECS:
        agent_id = "general_assistant"
    convo = Conversation(
        title=(payload.title or "New Conversation").strip()[:100] or "New Conversation",
        agent_id=agent_id,
        model=app_settings["geminiModel"],
    )
    db.add(convo)
    db.flush()
    db.add(SessionRecord(conversation_id=convo.id, active_agent=agent_id, model=app_settings["geminiModel"]))
    db.commit()
    db.refresh(convo)
    return {
        "conversation": {
            "id": convo.id,
            "title": convo.title,
            "agent_id": convo.agent_id,
            "model": convo.model,
            "message_count": 0,
            "created_at": convo.created_at.isoformat(),
            "updated_at": convo.updated_at.isoformat(),
        }
    }


@app.get("/api/conversations/{conversation_id}")
def get_conversation(conversation_id: str, db: Session = Depends(get_db)):
    convo = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not convo:
        raise HTTPException(status_code=404, detail="Conversation not found")
    msgs = db.query(Message).filter(Message.conversation_id == conversation_id).order_by(Message.created_at.asc()).all()
    return {
        "conversation": {
            "id": convo.id,
            "title": convo.title,
            "agent_id": convo.agent_id,
            "model": convo.model,
            "created_at": convo.created_at.isoformat(),
            "updated_at": convo.updated_at.isoformat(),
        },
        "messages": [
            {
                "id": m.id,
                "conversationId": m.conversation_id,
                "role": m.role,
                "content": m.content,
                "agentName": m.agent_name,
                "model": m.model,
                "toolCalls": _safe_json(m.tool_calls_json, []),
                "groundingSources": _safe_json(m.grounding_json, []),
                "delegations": _safe_json(m.delegation_json, []),
                "latencyMs": m.latency_ms,
                "tokenUsage": _safe_json(m.token_usage_json, {}),
                "error": m.error,
                "createdAt": m.created_at.isoformat(),
            }
            for m in msgs
        ],
    }


@app.delete("/api/conversations/{conversation_id}")
def delete_conversation(conversation_id: str, db: Session = Depends(get_db)):
    convo = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not convo:
        raise HTTPException(status_code=404, detail="Conversation not found")
    db.delete(convo)
    db.commit()
    return {"deleted": True}


@app.post("/api/conversations/{conversation_id}/clear")
def clear_conversation(conversation_id: str, db: Session = Depends(get_db)):
    convo = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not convo:
        raise HTTPException(status_code=404, detail="Conversation not found")
    db.query(Message).filter(Message.conversation_id == conversation_id).delete()
    convo.title = "New Conversation"
    db.commit()
    return {"cleared": True}


@app.delete("/api/conversations")
def clear_all_conversations(db: Session = Depends(get_db)):
    db.query(Message).delete()
    db.query(SessionRecord).delete()
    db.query(Conversation).delete()
    db.commit()
    return {"clearedAll": True}


@app.get("/api/conversations/{conversation_id}/export")
def export_conversation(conversation_id: str, db: Session = Depends(get_db)):
    convo = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not convo:
        raise HTTPException(status_code=404, detail="Conversation not found")
    msgs = db.query(Message).filter(Message.conversation_id == conversation_id).order_by(Message.created_at.asc()).all()
    return {
        "conversation": {"id": convo.id, "title": convo.title, "agent_id": convo.agent_id, "model": convo.model},
        "messages": [
            {"id": m.id, "role": m.role, "content": m.content, "agent_name": m.agent_name, "created_at": m.created_at.isoformat()}
            for m in msgs
        ],
    }


@app.post("/api/chat/stream")
async def chat_stream(payload: ChatStreamRequest, db: Session = Depends(get_db)):
    return StreamingResponse(
        stream_adk_turn(
            db=db,
            conversation_id=payload.conversationId,
            user_message=payload.message.strip(),
            requested_agent_id=payload.agentId,
            requested_model=payload.model,
        ),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


@app.post("/api/chat")
async def chat(payload: ChatRequest, db: Session = Depends(get_db)):
    convo = db.query(Conversation).filter(Conversation.id == payload.conversation_id).first()
    if not convo:
        raise HTTPException(status_code=404, detail="Conversation not found")
    db.add(Message(conversation_id=convo.id, role="user", content=payload.message))
    db.commit()
    try:
        result = await run_adk_turn(
            session_id=convo.id,
            user_id="default_user",
            message=payload.message,
            agent_id=payload.agent_id,
        )
    except Exception as exc:
        logger.exception("ADK runner error")
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    db.add(
        Message(
            conversation_id=convo.id,
            role="assistant",
            content=result["response"],
            agent_name=result["agent_used"],
            model=settings.GEMINI_MODEL,
            latency_ms=result["latency_ms"],
        )
    )
    db.commit()
    return result


@app.get("/api/memories")
def list_memories(db: Session = Depends(get_db)):
    rows = db.query(Memory).order_by(Memory.importance.desc(), Memory.updated_at.desc()).all()
    return {
        "memories": [
            {
                "id": m.id,
                "category": m.category,
                "key": m.key,
                "value": m.value,
                "importance": m.importance,
                "created_at": m.created_at.isoformat(),
                "updated_at": m.updated_at.isoformat(),
            }
            for m in rows
        ]
    }


@app.post("/api/memories", status_code=201)
def create_memory(payload: MemoryUpsert, db: Session = Depends(get_db)):
    mem = Memory(category=payload.category.strip(), key=payload.key.strip(), value=payload.value.strip(), importance=payload.importance)
    db.add(mem)
    db.commit()
    db.refresh(mem)
    return {
        "memory": {
            "id": mem.id,
            "category": mem.category,
            "key": mem.key,
            "value": mem.value,
            "importance": mem.importance,
            "created_at": mem.created_at.isoformat(),
            "updated_at": mem.updated_at.isoformat(),
        }
    }


@app.put("/api/memories/{memory_id}")
def update_memory(memory_id: str, payload: MemoryUpsert, db: Session = Depends(get_db)):
    mem = db.query(Memory).filter(Memory.id == memory_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Memory not found")
    mem.category = payload.category.strip()
    mem.key = payload.key.strip()
    mem.value = payload.value.strip()
    mem.importance = payload.importance
    db.commit()
    return {"updated": True}


@app.delete("/api/memories/{memory_id}")
def delete_memory(memory_id: str, db: Session = Depends(get_db)):
    mem = db.query(Memory).filter(Memory.id == memory_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Memory not found")
    db.delete(mem)
    db.commit()
    return {"deleted": True}


@app.delete("/api/memories")
def clear_all_memories(db: Session = Depends(get_db)):
    db.query(Memory).delete()
    db.commit()
    return {"clearedAll": True}


@app.get("/api/knowledge")
def list_knowledge(db: Session = Depends(get_db)):
    docs = db.query(KnowledgeDocument).order_by(KnowledgeDocument.updated_at.desc()).all()
    return {
        "documents": [
            {
                "id": d.id,
                "title": d.title,
                "source_type": d.source_type,
                "tags": d.tags,
                "content": d.content,
                "created_at": d.created_at.isoformat(),
                "updated_at": d.updated_at.isoformat(),
            }
            for d in docs
        ]
    }


@app.post("/api/knowledge", status_code=201)
def create_knowledge(payload: KnowledgeCreate, db: Session = Depends(get_db)):
    doc = KnowledgeDocument(title=payload.title.strip(), tags=payload.tags.strip(), content=payload.content.strip(), source_type="user")
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return {
        "document": {
            "id": doc.id,
            "title": doc.title,
            "source_type": doc.source_type,
            "tags": doc.tags,
            "content": doc.content,
            "created_at": doc.created_at.isoformat(),
            "updated_at": doc.updated_at.isoformat(),
        }
    }


@app.delete("/api/knowledge/{doc_id}")
def delete_knowledge(doc_id: str, db: Session = Depends(get_db)):
    doc = db.query(KnowledgeDocument).filter(KnowledgeDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    db.delete(doc)
    db.commit()
    return {"deleted": True}


@app.get("/api/logs")
def get_logs(limit: int = Query(default=60, ge=10, le=200), db: Session = Depends(get_db)):
    t_logs = db.query(ToolExecutionLog).order_by(ToolExecutionLog.created_at.desc()).limit(limit).all()
    a_logs = db.query(AgentLog).order_by(AgentLog.created_at.desc()).limit(limit).all()
    return {
        "toolLogs": [
            {
                "id": l.id,
                "conversation_id": l.conversation_id,
                "agent_name": l.agent_name,
                "tool_name": l.tool_name,
                "args": _safe_json(l.args_json, {}),
                "result": _safe_json(l.result_json, {}),
                "status": l.status,
                "latency_ms": l.latency_ms,
                "error_message": l.error_message,
                "created_at": l.created_at.isoformat(),
            }
            for l in t_logs
        ],
        "agentLogs": [
            {
                "id": l.id,
                "conversation_id": l.conversation_id,
                "level": l.level,
                "agent_name": l.agent_name,
                "event_type": l.event_type,
                "message": l.message,
                "metadata": _safe_json(l.metadata_json, {}),
                "created_at": l.created_at.isoformat(),
            }
            for l in a_logs
        ],
    }


@app.get("/api/evaluations")
def get_evaluations(db: Session = Depends(get_db)):
    rows = db.query(EvaluationResult).order_by(EvaluationResult.created_at.desc()).limit(60).all()
    return {
        "cases": SAMPLE_EVAL_CASES,
        "results": [
            {
                "id": r.id,
                "runId": r.run_id,
                "caseId": r.case_id,
                "caseTitle": r.case_title,
                "category": r.category,
                "prompt": r.prompt,
                "actualResponse": r.actual_response,
                "agentUsed": r.agent_used,
                "toolsUsed": _safe_json(r.tools_used_json, []),
                "scores": _safe_json(r.scores_json, {}),
                "overallScore": r.overall_score,
                "passed": bool(r.passed),
                "latencyMs": r.latency_ms,
                "notes": r.notes,
                "createdAt": r.created_at.isoformat(),
            }
            for r in rows
        ],
    }


@app.post("/api/evaluations/run")
async def run_evaluations_endpoint(payload: EvalRunRequest | None = None, db: Session = Depends(get_db)):
    try:
        case_ids = payload.caseIds if payload else None
        return await run_evaluation_suite(db, case_ids)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/settings")
def get_settings_endpoint(db: Session = Depends(get_db)):
    return {
        "settings": get_app_settings(db),
        "apiKeyConfigured": bool(settings.GOOGLE_API_KEY),
        "database": settings.DB_MODE,
        "ephemeralDbWarning": settings.EPHEMERAL_DB_WARNING,
    }


@app.put("/api/settings")
def update_settings_endpoint(payload: dict, db: Session = Depends(get_db)):
    mapping = {
        "geminiModel": lambda v: str(v),
        "multiAgentEnabled": lambda v: "true" if bool(v) else "false",
        "memoryEnabled": lambda v: "true" if bool(v) else "false",
        "autoSaveMemory": lambda v: "true" if bool(v) else "false",
        "enabledTools": lambda v: json.dumps(list(v)) if isinstance(v, list) else "[]",
        "theme": lambda v: "dark" if v == "dark" else "light",
        "systemInstructionSuffix": lambda v: str(v)[:1500],
    }
    for key, transform in mapping.items():
        if key in payload:
            val = transform(payload[key])
            existing = db.query(AppSetting).filter(AppSetting.key == key).first()
            if existing:
                existing.value = val
            else:
                db.add(AppSetting(key=key, value=val))
    db.commit()
    return {"settings": get_app_settings(db)}
