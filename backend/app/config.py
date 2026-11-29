import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()


class Settings:
    """Application settings loaded from environment variables."""

    GEMINI_API_KEY: str = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-flash-latest")
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        f"sqlite:///{Path(__file__).resolve().parent.parent / 'agent_workbench.db'}",
    )
    SECRET_KEY: str = os.getenv("SECRET_KEY") or secrets.token_hex(32)
    APP_NAME: str = "gemini_adk_agent_studio"


settings = Settings()
