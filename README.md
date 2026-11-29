# Gemini ADK Agent Studio

A full-stack, multi-agent AI application inspired by **Google's 5-Day AI Agents Intensive**, built with **React + TypeScript + Vite + Tailwind CSS**, **Google Gemini API (`@google/genai`)**, and **Google Agent Development Kit (ADK) + FastAPI + SQLite/PostgreSQL**.

## Key Features

- **Multi-Agent Architecture (ADK Coordinator + Specialists)**
  - `general_assistant` (Coordinator / Root Agent) — handles normal conversation directly and delegates only when specialist depth adds value.
  - `research_agent` — Google Search grounding (`googleSearch`), Knowledge Base search, live timezones, and citation synthesis.
  - `coding_agent` — clean code generation, debugging, and architecture explanations.
  - `math_agent` — mathematical derivations, formulas, safe expression evaluation, and unit conversions.
- **Callable Agent Tools**
  - **Calculator**: Safe expression parser (`mathjs` in TypeScript / AST evaluator in Python — no `eval()`).
  - **Web Search**: Google Search grounding returning cited URLs clearly separated from general knowledge.
  - **Date & Time**: Real timezone-aware live date/time (`Intl.DateTimeFormat` / Python `zoneinfo`).
  - **Knowledge Base**: Persistent SQLite document storage & relevance retrieval (`search_knowledge_base`, `add_knowledge_document`).
  - **Utility & Memory Tools**: `unit_converter`, `text_utility`, `save_long_term_memory`, `recall_long_term_memory`.
- **Sessions, Short-Term & Long-Term Memory**
  - Persistent SQLite database (`agent_workbench.db`) with optional PostgreSQL support via `DATABASE_URL`.
  - Full conversation history, message persistence, session restoration, export to JSON, and editable long-term memory entries.
- **Observability & Evaluation**
  - Structured Agent Event Logs & Tool Execution Logs with latency, arguments, outputs, and error status.
  - Built-in Evaluation Suite testing Correctness, Relevance, Helpfulness, Tool Usage, Context Retention, and Safety.

---

## Project Structure

```text
.
├── server.ts                       # Integrated Node/Express + Vite runtime (port 3000)
├── server/                         # Server-side Gemini SDK, ADK-style orchestrator, SQLite, tools, evaluator
│   ├── agents/orchestrator.ts
│   ├── database/db.ts
│   ├── evaluation/evaluator.ts
│   └── tools/registry.ts
├── src/                            # React + TypeScript + Tailwind CSS frontend
│   ├── components/
│   ├── pages/
│   ├── services/
│   └── types/
├── backend/                        # Python + Google ADK + FastAPI backend
│   ├── requirements.txt
│   ├── app/
│   │   ├── agents/agent.py         # Exports `root_agent` for `adk web` & Runner
│   │   ├── database/
│   │   ├── evaluation/
│   │   ├── services/
│   │   ├── tools/
│   │   └── main.py
│   └── tests/test_agent_app.py     # pytest suite
├── .env.example
└── package.json
```

---

## Step-by-Step Setup & Run Guide (Windows 11)

### 1. Install Python (3.11+)
1. Download Python 3.11 or 3.12 from [python.org/downloads](https://www.python.org/downloads/).
2. In the installer, check **Add python.exe to PATH** and click **Install Now**.
3. Verify in PowerShell:
   ```powershell
   python --version
   ```

### 2. Install Node.js (20+ or 22 LTS)
1. Download the Windows LTS installer from [nodejs.org](https://nodejs.org/).
2. Verify in PowerShell:
   ```powershell
   node -v
   npm -v
   ```

### 3. Open the Project in VS Code
1. Open VS Code, select **File > Open Folder...**, and open the project root folder.
2. Open the integrated terminal (`Ctrl + ~`).

### 4. Create a Python Virtual Environment
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```
*(If PowerShell blocks script execution, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.)*

### 5. Install Python Dependencies
```powershell
pip install --upgrade pip
pip install -r requirements.txt
```

### 6. Install Frontend & Node Server Dependencies
Open a second terminal at the project root:
```powershell
npm install
```

### 7. Configure Your Gemini API Key
1. Copy `.env.example` to `.env` in the project root (and optionally inside `backend/.env`):
   ```powershell
   Copy-Item .env.example .env
   ```
2. Open `.env` and set your key from Google AI Studio:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GOOGLE_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-4-hydrogen
   ```
   > **Security Note:** Never commit `.env` or hardcode API keys in source files.

### 8. Starting the Integrated Full-Stack App (Recommended)
From the project root:
```powershell
npm run dev
```
Open **http://localhost:3000** in your browser.

### 9. Running the Python FastAPI Backend & Google ADK Web UI (Optional)
- **FastAPI Server** (from `backend/` with `.venv` active):
  ```powershell
  uvicorn app.main:app --reload --port 8000
  ```
- **Google ADK Native Developer Web UI** (from `backend/app/` with `.venv` active):
  ```powershell
  cd backend\app
  adk web
  ```
  Then open the local URL printed by `adk web` (usually `http://127.0.0.1:8000`) and select `agents` from the agent dropdown.

---

## Running Tests

### Python Backend Tests (`pytest`)
From `backend/` with `.venv` active:
```powershell
pytest -v
```

### TypeScript Typecheck & Production Build
From the project root:
```powershell
npm run lint
npm run build
```

---

## Troubleshooting (Windows 11)

- **`GEMINI_API_KEY` not detected**: Ensure `.env` exists in the folder where you start the server and restart the server after editing `.env`.
- **PowerShell `Activate.ps1` permission error**: Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser`.
- **PostgreSQL in production**: Set `DATABASE_URL=postgresql+psycopg2://user:password@host:5432/dbname` in `.env` when deploying the Python FastAPI backend.
- **Port 3000 already in use**: Set `PORT=3001` in `.env` or close the conflicting process.
