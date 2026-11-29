import logging
from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import settings
from app.database.models import Conversation, KnowledgeDocument, Memory, Message, SessionRecord, ToolExecutionLog
from app.database.session import get_db, init_db
from app.evaluation.evaluator import SAMPLE_EVAL_CASES, run_deterministic_tool_checks
from app.services.agent_runner import run_adk_turn

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("adk_studio")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Gemini ADK Agent Studio API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)


class ConversationCreate(BaseModel):
    title: str = Field(default="New Conversation", max_length=180)
    agent_id: str = Field(default="general_assistant", max_length=64)


class ChatRequest(BaseModel):
    conversation_id: str
    message: str = Field(..., min_length=1, max_length=16000)
    agent_id: str = Field(default="general_assistant", max_length=64)


class MemoryCreate(BaseModel):
    category: str = Field(default="fact", max_length=40)
    key: str = Field(..., min_length=1, max_length=120)
    value: str = Field(..., min_length=1, max_length=1000)
    importance: int = Field(default=3, ge=1, le=5)


class KnowledgeCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=180)
    tags: str = Field(default="", max_length=200)
    content: str = Field(..., min_length=1, max_length=40000)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "apiKeyConfigured": bool(settings.GEMINI_API_KEY),
        "database": "postgresql" if "postgres" in settings.DATABASE_URL else "sqlite",
        "activeModel": settings.GEMINI_MODEL,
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
                "message_count": len(c.messages),
                "created_at": c.created_at.isoformat(),
                "updated_at": c.updated_at.isoformat(),
            }
            for c in rows
        ]
    }


@app.post("/api/conversations", status_code=201)
def create_conversation(payload: ConversationCreate, db: Session = Depends(get_db)):
    convo = Conversation(title=payload.title.strip() or "New Conversation", agent_id=payload.agent_id, model=settings.GEMINI_MODEL)
    db.add(convo)
    db.flush()
    db.add(SessionRecord(conversation_id=convo.id, active_agent=payload.agent_id))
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
        "conversation": {"id": convo.id, "title": convo.title, "agent_id": convo.agent_id, "model": convo.model},
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "agentName": m.agent_name,
                "latencyMs": m.latency_ms,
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

    assistant_msg = Message(
        conversation_id=convo.id,
        role="assistant",
        content=result["response"],
        agent_name=result["agent_used"],
        model=settings.GEMINI_MODEL,
        latency_ms=result["latency_ms"],
    )
    db.add(assistant_msg)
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
def create_memory(payload: MemoryCreate, db: Session = Depends(get_db)):
    mem = Memory(category=payload.category, key=payload.key, value=payload.value, importance=payload.importance)
    db.add(mem)
    db.commit()
    db.refresh(mem)
    return {"memory": {"id": mem.id, "category": mem.category, "key": mem.key, "value": mem.value, "importance": mem.importance}}


@app.delete("/api/memories/{memory_id}")
def delete_memory(memory_id: str, db: Session = Depends(get_db)):
    mem = db.query(Memory).filter(Memory.id == memory_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Memory not found")
    db.delete(mem)
    db.commit()
    return {"deleted": True}


@app.get("/api/knowledge")
def list_knowledge(db: Session = Depends(get_db)):
    docs = db.query(KnowledgeDocument).order_by(KnowledgeDocument.created_at.desc()).all()
    return {
        "documents": [
            {"id": d.id, "title": d.title, "tags": d.tags, "content": d.content, "created_at": d.created_at.isoformat()}
            for d in docs
        ]
    }


@app.post("/api/knowledge", status_code=201)
def create_knowledge(payload: KnowledgeCreate, db: Session = Depends(get_db)):
    doc = KnowledgeDocument(title=payload.title, tags=payload.tags, content=payload.content, source_type="user")
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return {"document": {"id": doc.id, "title": doc.title, "tags": doc.tags}}


@app.get("/api/logs")
def get_logs(db: Session = Depends(get_db)):
    logs = db.query(ToolExecutionLog).order_by(ToolExecutionLog.created_at.desc()).limit(50).all()
    return {
        "toolLogs": [
            {
                "id": l.id,
                "agent_name": l.agent_name,
                "tool_name": l.tool_name,
                "status": l.status,
                "latency_ms": l.latency_ms,
                "created_at": l.created_at.isoformat(),
            }
            for l in logs
        ]
    }


@app.get("/api/evaluations")
def get_evaluations():
    return {"cases": SAMPLE_EVAL_CASES, "toolChecks": run_deterministic_tool_checks()}
