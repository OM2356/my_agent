import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()


def _resolve_api_key() -> str:
    key = (os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY") or "").strip()
    if key:
        # Ensure both Google ADK (GOOGLE_API_KEY) and google-genai can read it
        os.environ.setdefault("GOOGLE_API_KEY", key)
        os.environ.setdefault("GEMINI_API_KEY", key)
    return key


def _resolve_database_config() -> tuple[str, str, bool]:
    """
    Returns (database_url, db_mode, ephemeral_warning).
    Priority:
      1. DATABASE_URL (PostgreSQL recommended for Vercel production)
      2. SQLITE_DB_PATH (Local persistent SQLite)
      3. Vercel /tmp SQLite fallback if running on Vercel without DATABASE_URL
    """
    raw_db_url = (os.getenv("DATABASE_URL") or "").strip()
    if raw_db_url:
        # SQLAlchemy 2.x requires postgresql:// instead of legacy postgres://
        if raw_db_url.startswith("postgres://"):
            raw_db_url = "postgresql://" + raw_db_url[len("postgres://") :]
        mode = "postgresql" if raw_db_url.startswith("postgresql") else "sqlite"
        return raw_db_url, mode, False

    is_vercel = os.getenv("VERCEL") == "1" or bool(os.getenv("VERCEL_ENV"))
    sqlite_path = (os.getenv("SQLITE_DB_PATH") or "").strip()

    if is_vercel:
        tmp_path = sqlite_path if sqlite_path.startswith("/tmp") else "/tmp/agent_workbench.db"
        return f"sqlite:///{tmp_path}", "sqlite_ephemeral", True

    if sqlite_path:
        resolved = Path(sqlite_path).expanduser().resolve()
    else:
        resolved = Path(__file__).resolve().parent.parent.parent / "data" / "agent_workbench.db"

    resolved.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{resolved}", "sqlite", False


class Settings:
    """Application settings loaded from environment variables."""

    GOOGLE_API_KEY: str = _resolve_api_key()
    GEMINI_API_KEY: str = GOOGLE_API_KEY
    GEMINI_MODEL: str = (os.getenv("GEMINI_MODEL") or "gemini-4-hydrogen").strip()
    SECRET_KEY: str = (os.getenv("SECRET_KEY") or "").strip() or secrets.token_hex(32)
    APP_NAME: str = "gemini_adk_agent_studio"
    IS_VERCEL: bool = os.getenv("VERCEL") == "1" or bool(os.getenv("VERCEL_ENV"))

    DATABASE_URL, DB_MODE, EPHEMERAL_DB_WARNING = _resolve_database_config()

    @staticmethod
    def get_allowed_origins() -> list[str]:
        origins = {"http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173"}
        for env_var in ("APP_URL", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
            val = (os.getenv(env_var) or "").strip()
            if val:
                if not val.startswith("http"):
                    val = f"https://{val}"
                origins.add(val.rstrip("/"))
        raw_extra = (os.getenv("ALLOWED_ORIGINS") or "").strip()
        if raw_extra:
            for item in raw_extra.split(","):
                cleaned = item.strip().rstrip("/")
                if cleaned:
                    origins.add(cleaned)
        return sorted(origins)


settings = Settings()
