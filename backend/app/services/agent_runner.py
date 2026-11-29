import time
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService
from google.genai import types

from app.agents.agent import coding_agent, math_agent, research_agent, root_agent
from app.config import settings

session_service = InMemorySessionService()

AGENT_MAP = {
    "general_assistant": root_agent,
    "research_agent": research_agent,
    "coding_agent": coding_agent,
    "math_agent": math_agent,
}


async def run_adk_turn(session_id: str, user_id: str, message: str, agent_id: str = "general_assistant") -> dict:
    """Execute a turn using Google ADK Runner and return response text and telemetry."""
    if not settings.GEMINI_API_KEY:
        raise RuntimeError("GEMINI_API_KEY or GOOGLE_API_KEY must be set in the environment.")

    agent = AGENT_MAP.get(agent_id, root_agent)
    runner = Runner(agent=agent, app_name=settings.APP_NAME, session_service=session_service)

    existing = await session_service.get_session(app_name=settings.APP_NAME, user_id=user_id, session_id=session_id)
    if existing is None:
        await session_service.create_session(app_name=settings.APP_NAME, user_id=user_id, session_id=session_id)

    started = time.perf_counter()
    content = types.Content(role="user", parts=[types.Part(text=message)])

    final_text = ""
    async for event in runner.run_async(user_id=user_id, session_id=session_id, new_message=content):
        if event.is_final_response() and event.content and event.content.parts:
            final_text = "".join(part.text or "" for part in event.content.parts)

    latency_ms = int((time.perf_counter() - started) * 1000)
    return {
        "response": final_text,
        "agent_used": agent.name,
        "latency_ms": latency_ms,
    }
