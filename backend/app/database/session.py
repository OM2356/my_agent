import json
import threading
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.config import settings
from app.database.models import AppSetting, Base, KnowledgeDocument

is_sqlite = settings.DATABASE_URL.startswith("sqlite")
engine_kwargs: dict = {"future": True}

if is_sqlite:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    engine_kwargs["pool_pre_ping"] = True
    if settings.IS_VERCEL:
        # Serverless functions should avoid holding idle TCP pools across lambdas
        engine_kwargs["poolclass"] = NullPool

engine = create_engine(settings.DATABASE_URL, **engine_kwargs)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)

_init_lock = threading.Lock()
_initialized = False

DEFAULT_ENABLED_TOOLS = [
    "calculator",
    "web_search",
    "get_current_datetime",
    "search_knowledge_base",
    "add_knowledge_document",
    "unit_converter",
    "text_utility",
    "save_long_term_memory",
    "recall_long_term_memory",
]


def _seed_defaults(db: Session) -> None:
    defaults = {
        "geminiModel": settings.GEMINI_MODEL,
        "multiAgentEnabled": "true",
        "memoryEnabled": "true",
        "autoSaveMemory": "true",
        "enabledTools": json.dumps(DEFAULT_ENABLED_TOOLS),
        "theme": "light",
        "systemInstructionSuffix": "",
    }
    for k, v in defaults.items():
        if not db.query(AppSetting).filter(AppSetting.key == k).first():
            db.add(AppSetting(key=k, value=v))

    if db.query(KnowledgeDocument).count() == 0:
        db.add_all(
            [
                KnowledgeDocument(
                    title="Google 5-Day AI Agents Intensive — Core Architecture",
                    source_type="curriculum",
                    tags="adk, agents, tools, memory, orchestration",
                    content=(
                        "Google's 5-Day AI Agents Intensive introduces five foundational pillars for production AI agents:\n"
                        "1. Agent Foundations & Tooling: Combines Gemini reasoning, instructions, and callable tools.\n"
                        "2. Tool Interoperability & Safety: Strongly-typed schemas, deterministic validation, and safe sandboxing.\n"
                        "3. Context Engineering, Sessions & Memory: Short-term session history paired with durable long-term memory.\n"
                        "4. Multi-Agent Orchestration & Delegation: Coordinator routes tasks to Research, Coding, or Math specialists.\n"
                        "5. Agent Quality, Observability & Evaluation: Structured logs and multi-criterion evaluation rubrics."
                    ),
                ),
                KnowledgeDocument(
                    title="Google Agent Development Kit (ADK) Quick Reference",
                    source_type="reference",
                    tags="google-adk, python, runner, sub_agents",
                    content=(
                        "Google ADK (google-adk) provides a code-first Python framework for building and evaluating Gemini-powered agents:\n"
                        "- Agent / LlmAgent: Defines model, name, description, instruction, tools, and sub_agents.\n"
                        "- Multi-Agent Delegation: Passing sub_agents=[research_agent, coding_agent, math_agent] to root_agent.\n"
                        "- Persistent Production Storage: PostgreSQL via DATABASE_URL for serverless Vercel deployments or local SQLite."
                    ),
                ),
                KnowledgeDocument(
                    title="Workspace Safety & Reliability Policy",
                    source_type="policy",
                    tags="safety, validation, secrets, guardrails",
                    content=(
                        "Operational guardrails for Gemini ADK Agent Studio:\n"
                        "- Secret Protection: GOOGLE_API_KEY, GEMINI_API_KEY, and SECRET_KEY stay strictly server-side.\n"
                        "- Tool Sandboxing: Expressions are AST-parsed without eval(); shell execution is disabled.\n"
                        "- Grounding Transparency: Web Search results cite explicit source URLs."
                    ),
                ),
            ]
        )
    db.commit()


def init_db() -> None:
    global _initialized
    if _initialized:
        return
    with _init_lock:
        if _initialized:
            return
        Base.metadata.create_all(bind=engine)
        db = SessionLocal()
        try:
            _seed_defaults(db)
        finally:
            db.close()
        _initialized = True


def get_db():
    init_db()
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
