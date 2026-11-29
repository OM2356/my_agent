from datetime import datetime, timezone
import uuid
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import declarative_base, relationship

Base = declarative_base()


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id = Column(String(64), primary_key=True, default=new_id)
    email = Column(String(255), unique=True, nullable=False)
    display_name = Column(String(120), nullable=False, default="Developer")
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(String(64), primary_key=True, default=new_id)
    user_id = Column(String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(180), nullable=False, default="New Conversation")
    agent_id = Column(String(64), nullable=False, default="general_assistant")
    model = Column(String(80), nullable=False, default="gemini-flash-latest")
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    messages = relationship("Message", back_populates="conversation", cascade="all, delete-orphan")


class SessionRecord(Base):
    __tablename__ = "sessions"

    id = Column(String(64), primary_key=True, default=new_id)
    conversation_id = Column(String(64), ForeignKey("conversations.id", ondelete="CASCADE"), unique=True, nullable=False)
    active_agent = Column(String(64), nullable=False, default="general_assistant")
    state_json = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class Message(Base):
    __tablename__ = "messages"

    id = Column(String(64), primary_key=True, default=new_id)
    conversation_id = Column(String(64), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False)
    role = Column(String(24), nullable=False)
    content = Column(Text, nullable=False)
    agent_name = Column(String(64), nullable=True)
    model = Column(String(80), nullable=True)
    tool_calls_json = Column(Text, nullable=False, default="[]")
    latency_ms = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    conversation = relationship("Conversation", back_populates="messages")


class Memory(Base):
    __tablename__ = "memories"

    id = Column(String(64), primary_key=True, default=new_id)
    category = Column(String(40), nullable=False, default="fact")
    key = Column(String(120), nullable=False)
    value = Column(Text, nullable=False)
    importance = Column(Integer, nullable=False, default=3)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class KnowledgeDocument(Base):
    __tablename__ = "knowledge_docs"

    id = Column(String(64), primary_key=True, default=new_id)
    title = Column(String(180), nullable=False)
    source_type = Column(String(40), nullable=False, default="manual")
    tags = Column(String(200), nullable=False, default="")
    content = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class ToolExecutionLog(Base):
    __tablename__ = "tool_logs"

    id = Column(String(64), primary_key=True, default=new_id)
    conversation_id = Column(String(64), nullable=True)
    agent_name = Column(String(64), nullable=False)
    tool_name = Column(String(80), nullable=False)
    args_json = Column(Text, nullable=False, default="{}")
    result_json = Column(Text, nullable=False, default="{}")
    status = Column(String(24), nullable=False, default="success")
    latency_ms = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class EvaluationResult(Base):
    __tablename__ = "eval_results"

    id = Column(String(64), primary_key=True, default=new_id)
    run_id = Column(String(64), nullable=False)
    case_id = Column(String(64), nullable=False)
    case_title = Column(String(180), nullable=False)
    prompt = Column(Text, nullable=False)
    actual_response = Column(Text, nullable=False)
    overall_score = Column(Float, nullable=False, default=0.0)
    passed = Column(Boolean, nullable=False, default=False)
    latency_ms = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
