import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

# Ensure backend/ is importable when running pytest from workspace root or backend/
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database.session import init_db
from app.main import app
from app.tools.agent_tools import (
    calculator,
    get_current_datetime,
    recall_long_term_memory,
    save_long_term_memory,
    unit_converter,
)

init_db()
client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["runtime"] == "python-fastapi-adk"
    assert "apiKeyConfigured" in body
    assert "database" in body


def test_catalog_dashboard_and_settings_endpoints():
    catalog = client.get("/api/catalog")
    assert catalog.status_code == 200
    assert len(catalog.json()["agents"]) == 4
    assert len(catalog.json()["tools"]) >= 9

    dash = client.get("/api/dashboard")
    assert dash.status_code == 200
    assert "metrics" in dash.json()

    settings_res = client.get("/api/settings")
    assert settings_res.status_code == 200
    assert "geminiModel" in settings_res.json()["settings"]


def test_calculator_tool_accuracy_and_safety():
    res1 = calculator("18% of 4250 + 350")
    assert res1["status"] == "success"
    assert res1["result"] == 1115

    res2 = calculator("(25 * 4) / 5")
    assert res2["status"] == "success"
    assert res2["result"] == 20

    # Ensure unsafe code injection is rejected
    unsafe = calculator("__import__('os').system('echo hacked')")
    assert unsafe["status"] == "error"


def test_datetime_timezone_tool():
    res = get_current_datetime("Tokyo")
    assert res["status"] == "success"
    assert res["timezone"] == "Asia/Tokyo"
    assert "isoUtc" in res


def test_unit_converter_tool():
    res = unit_converter(42.195, "km", "miles")
    assert res["status"] == "success"
    assert abs(res["result"] - 26.218757) < 0.01


def test_session_memory_and_knowledge_persistence():
    created = client.post("/api/conversations", json={"title": "Test Session", "agentId": "general_assistant"})
    assert created.status_code == 201
    convo_id = created.json()["conversation"]["id"]

    mem_res = save_long_term_memory("test_framework", "pytest", category="preference", importance=4)
    assert mem_res["status"] == "success"
    recalled = recall_long_term_memory("pytest")
    assert any(m["key"] == "test_framework" for m in recalled["memories"])

    doc_res = client.post(
        "/api/knowledge",
        json={"title": "Vercel Deployment Note", "tags": "vercel,postgres", "content": "Use DATABASE_URL for PostgreSQL."},
    )
    assert doc_res.status_code == 201
    doc_id = doc_res.json()["document"]["id"]
    assert client.delete(f"/api/knowledge/{doc_id}").status_code == 200

    fetched = client.get(f"/api/conversations/{convo_id}")
    assert fetched.status_code == 200
    assert fetched.json()["conversation"]["title"] == "Test Session"

    assert client.delete(f"/api/conversations/{convo_id}").status_code == 200


def test_agent_chat_endpoint_and_error_handling():
    created = client.post("/api/conversations", json={"title": "Agent Turn Test"})
    convo_id = created.json()["conversation"]["id"]

    # Empty message rejected by Pydantic validation (422)
    invalid = client.post("/api/chat", json={"conversation_id": convo_id, "message": ""})
    assert invalid.status_code == 422

    # Valid message routed through mocked ADK runner
    with patch("app.main.run_adk_turn", new=AsyncMock(return_value={"response": "The answer is 42.", "agent_used": "math_agent", "latency_ms": 120})):
        ok_resp = client.post("/api/chat", json={"conversation_id": convo_id, "message": "What is 6 * 7?"})
        assert ok_resp.status_code == 200
        assert ok_resp.json()["agent_used"] == "math_agent"

    client.delete(f"/api/conversations/{convo_id}")
