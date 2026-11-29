# Gemini ADK Agent Studio

A full-stack, multi-agent AI application inspired by **Google's 5-Day AI Agents Intensive**, built with **React + TypeScript + Vite + Tailwind CSS**, **Google Gemini API (`@google/genai` & `google-genai`)**, **Google Agent Development Kit (ADK)**, **FastAPI**, and **PostgreSQL (Vercel Production) / SQLite (Local)**.

## Key Features

- **Multi-Agent Architecture (ADK Coordinator + Specialists)**
  - `general_assistant` (Coordinator / Root Agent) — handles normal conversation directly and delegates only when specialist depth adds value.
  - `research_agent` — Google Search grounding, Knowledge Base search, live timezones, and citation synthesis.
  - `coding_agent` — clean code generation, debugging, and architecture explanations.
  - `math_agent` — mathematical derivations, formulas, safe expression evaluation, and unit conversions.
- **Callable Agent Tools**
  - **Calculator**: Safe expression parser (`mathjs` in TypeScript / AST evaluator in Python — no `eval()`).
  - **Web Search**: Google Search grounding returning cited URLs clearly separated from general knowledge.
  - **Date & Time**: Real timezone-aware live date/time (`Intl.DateTimeFormat` / Python `zoneinfo`).
  - **Knowledge Base**: Persistent database document storage & relevance retrieval (`search_knowledge_base`, `add_knowledge_document`).
  - **Utility & Memory Tools**: `unit_converter`, `text_utility`, `save_long_term_memory`, `recall_long_term_memory`.
- **Sessions, Short-Term & Long-Term Memory**
  - **Production (Vercel)**: PostgreSQL persistence via `DATABASE_URL` (with serverless `NullPool` and `pool_pre_ping`).
  - **Local Development**: Zero-config SQLite persistence via `SQLITE_DB_PATH`.
  - Full conversation history, message persistence, session restoration, export to JSON, and editable long-term memory entries.
- **Observability & Evaluation**
  - Structured Agent Event Logs & Tool Execution Logs with latency, arguments, outputs, and error status.
  - Built-in Evaluation Suite testing Correctness, Relevance, Helpfulness, Tool Usage, Context Retention, and Safety.

---

## Project Structure

```text
.
├── api/
│   └── index.py                    # Vercel Python Serverless entrypoint exposing FastAPI app
├── backend/
│   ├── app/
│   │   ├── agents/agent.py         # Google ADK multi-agent hierarchy (exports `root_agent`)
│   │   ├── database/               # SQLAlchemy models & PostgreSQL/SQLite session setup
│   │   ├── evaluation/             # Live multi-criterion evaluation suite
│   │   ├── services/               # Stateless-safe ADK Runner & SSE streaming service
│   │   ├── tools/                  # Callable agent tools
│   │   ├── config.py               # Environment config (DATABASE_URL, GOOGLE_API_KEY, etc.)
│   │   └── main.py                 # FastAPI app serving all /api/* routes
│   ├── tests/test_agent_app.py     # pytest test suite
│   └── requirements.txt
├── src/                            # React + TypeScript + Vite + Tailwind CSS frontend
├── server.ts                       # Local Node/Express + Vite dev server (port 3000)
├── requirements.txt                # Root Python dependencies for Vercel Python runtime
├── vercel.json                     # Vercel build, SPA fallback, and /api/* serverless routing
├── .env.example
└── package.json
```

---

## Deploying to Vercel (GitHub → Vercel → Deploy)

### 1. Provision a PostgreSQL Database
Vercel serverless functions use an ephemeral filesystem, so production persistence requires a managed PostgreSQL database (such as **Neon**, **Supabase**, or **Vercel Postgres**):
1. Create a free PostgreSQL database in Neon, Supabase, or the Vercel Storage tab.
2. Copy the PostgreSQL connection string (e.g. `postgresql://user:password@host/dbname?sslmode=require`).

### 2. Push to GitHub
1. Ensure `.env` and `*.db` files are not committed (`.gitignore` already excludes them).
2. Push your repository to GitHub:
   ```bash
   git init
   git add .
   git commit -m "Prepare Gemini ADK Agent Studio for Vercel deployment"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```

### 3. Import & Configure in Vercel
1. Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repository.
2. Vercel automatically detects `vercel.json`:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
   - **Python Serverless API**: `api/index.py` using `/requirements.txt`
3. Open **Settings → Environment Variables** in your Vercel project and add:
   - `GOOGLE_API_KEY` = your Google Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)
   - `GEMINI_MODEL` = `gemini-4-hydrogen` (or `gemini-3.1-flash-lite`)
   - `DATABASE_URL` = your PostgreSQL connection string (`postgresql://...`)
   - `SECRET_KEY` = a random 32+ character string (e.g. output of `openssl rand -hex 32`)
   - *(Optional)* `SQLITE_DB_PATH` = `/tmp/agent_workbench.db` (only used if `DATABASE_URL` is omitted)
4. Click **Deploy**.

### 4. Verify Production Deployment
After deployment finishes:
1. Visit `https://<your-project>.vercel.app/api/health` — confirm `"status": "ok"`, `"apiKeyConfigured": true`, and `"database": "postgresql"`.
2. Open `https://<your-project>.vercel.app` and test a multi-tool prompt (e.g. calculator + unit conversion) and refresh the page to confirm PostgreSQL session persistence.

---

## Local Development on Windows 11

### Option A: Integrated Node + Vite Dev Server (Fastest)
1. Install Node.js 20+ LTS from [nodejs.org](https://nodejs.org/).
2. Copy `.env.example` to `.env` and set `GOOGLE_API_KEY` (or `GEMINI_API_KEY`).
3. Run:
   ```powershell
   npm install
   npm run dev
   ```
4. Open **http://localhost:3000**.

### Option B: Python FastAPI + Google ADK + Vite
1. Install Python 3.11+ from [python.org/downloads](https://www.python.org/downloads/) (check **Add python.exe to PATH**).
2. Create and activate a virtual environment:
   ```powershell
   python -m venv backend\.venv
   .\backend\.venv\Scripts\Activate.ps1
   pip install --upgrade pip
   pip install -r requirements.txt
   ```
3. Copy `.env.example` to `.env` and set `GOOGLE_API_KEY` (and `DATABASE_URL` or `SQLITE_DB_PATH`).
4. Start the FastAPI server from `backend/`:
   ```powershell
   cd backend
   uvicorn app.main:app --reload --port 8000
   ```
5. In a second terminal at the project root, point Vite at the Python backend (or use Vite proxy) and start the frontend:
   ```powershell
   $env:VITE_API_BASE_URL="http://localhost:8000"
   npm run dev
   ```
6. *(Optional)* Launch Google ADK's native developer UI:
   ```powershell
   cd backend\app
   adk web
   ```

---

## Testing & Build Verification

### Production Frontend Build & Typecheck
```bash
npm run lint
npm run build
```

### Python Backend Tests (`pytest`)
```bash
pytest backend/tests/test_agent_app.py -v
```

---

## Troubleshooting

- **`apiKeyConfigured: false`**: Set `GOOGLE_API_KEY` in Vercel **Settings → Environment Variables** (or `.env` locally) and redeploy.
- **`persistenceWarning` on Vercel**: Attach a PostgreSQL `DATABASE_URL` in Vercel Environment Variables so sessions, memories, logs, and knowledge docs persist across serverless cold starts.
- **CORS issues with custom domains**: Add any external frontend origin to `ALLOWED_ORIGINS` (comma-separated) in Vercel Environment Variables. When frontend and `/api/*` are served from the same Vercel domain, CORS is not required.
- **SQLAlchemy `postgres://` error**: Handled automatically in `backend/app/config.py`, which normalizes `postgres://` to `postgresql://`.
