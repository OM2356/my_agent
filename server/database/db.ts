import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dbPath = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || './data/agent_workbench.db');
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new DatabaseSync(dbPath);

// Enable WAL mode & foreign keys for reliability
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      agent_id TEXT NOT NULL DEFAULT 'general_assistant',
      model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL UNIQUE,
      active_agent TEXT NOT NULL DEFAULT 'general_assistant',
      model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      state_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
      content TEXT NOT NULL,
      agent_name TEXT,
      model TEXT,
      tool_calls_json TEXT DEFAULT '[]',
      grounding_json TEXT DEFAULT '[]',
      delegation_json TEXT DEFAULT '[]',
      latency_ms INTEGER,
      token_usage_json TEXT DEFAULT '{}',
      error TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL DEFAULT 'preference',
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      importance INTEGER NOT NULL DEFAULT 3,
      source_conversation_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS knowledge_docs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'manual',
      tags TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tool_logs (
      id TEXT PRIMARY KEY,
      conversation_id TEXT,
      session_id TEXT,
      agent_name TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      args_json TEXT NOT NULL DEFAULT '{}',
      result_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL CHECK(status IN ('success', 'error', 'blocked')),
      latency_ms INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_logs (
      id TEXT PRIMARY KEY,
      conversation_id TEXT,
      level TEXT NOT NULL CHECK(level IN ('info', 'warn', 'error')),
      agent_name TEXT NOT NULL,
      event_type TEXT NOT NULL,
      message TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS eval_results (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      case_id TEXT NOT NULL,
      case_title TEXT NOT NULL,
      category TEXT NOT NULL,
      prompt TEXT NOT NULL,
      actual_response TEXT NOT NULL,
      agent_used TEXT NOT NULL,
      tools_used_json TEXT NOT NULL DEFAULT '[]',
      scores_json TEXT NOT NULL DEFAULT '{}',
      overall_score REAL NOT NULL DEFAULT 0,
      passed INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_tool_logs_created ON tool_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_logs_created ON agent_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_eval_results_run ON eval_results(run_id, created_at DESC);
  `);

  seedDefaults();
}

function seedDefaults(): void {
  const now = new Date().toISOString();

  const defaultSettings: Record<string, string> = {
    geminiModel: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
    multiAgentEnabled: 'true',
    memoryEnabled: 'true',
    autoSaveMemory: 'true',
    enabledTools: JSON.stringify([
      'calculator',
      'web_search',
      'get_current_datetime',
      'search_knowledge_base',
      'add_knowledge_document',
      'unit_converter',
      'text_utility',
      'save_long_term_memory',
      'recall_long_term_memory',
    ]),
    theme: 'light',
    systemInstructionSuffix: '',
  };

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)'
  );
  for (const [key, value] of Object.entries(defaultSettings)) {
    insertSetting.run(key, value, now);
  }

  const docCountRow = db.prepare('SELECT COUNT(*) as cnt FROM knowledge_docs').get() as { cnt: number };
  if (docCountRow.cnt === 0) {
    const insertDoc = db.prepare(
      'INSERT INTO knowledge_docs (id, title, source_type, tags, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );

    insertDoc.run(
      crypto.randomUUID(),
      'Google 5-Day AI Agents Intensive — Core Architecture',
      'curriculum',
      'adk, agents, tools, memory, orchestration',
      `Google's 5-Day AI Agents Intensive introduces five foundational pillars for production AI agents:
1. Agent Foundations & Tooling: An agent combines a reasoning model (Gemini), a clear instruction/persona, and callable tools (Function Calling, Grounding, MCP) connected in a reasoning-action loop.
2. Tool Interoperability & Safety: Tools must have strongly-typed schemas, deterministic validation, safe sandboxing (no arbitrary shell execution), and clear error propagation.
3. Context Engineering, Sessions & Memory: Short-term memory maintains multi-turn session state and recent messages, while long-term memory persists cross-session user preferences and verified facts in a durable database.
4. Multi-Agent Orchestration & Delegation: Complex systems divide responsibilities across specialized sub-agents (Research, Coding, Math, Coordinator). The coordinator agent routes tasks only when specialist expertise adds clear value.
5. Agent Quality, Observability & Evaluation: Structured logging tracks agent transitions, tool invocations, latencies, and token counts, while automated evaluation rubrics score correctness, relevance, helpfulness, tool usage, context retention, and safety.`,
      now,
      now
    );

    insertDoc.run(
      crypto.randomUUID(),
      'Google Agent Development Kit (ADK) Quick Reference',
      'reference',
      'google-adk, python, runner, sub_agents',
      `Google ADK (google-adk) provides a code-first Python framework for building and evaluating Gemini-powered agents:
- Agent / LlmAgent: Defines model, name, description, instruction, tools, and sub_agents.
- Multi-Agent Delegation: Passing sub_agents=[research_agent, coding_agent, math_agent] to root_agent enables automatic transfer_to_agent delegation based on sub-agent descriptions.
- Session & Memory Services: InMemorySessionService for rapid local development and DatabaseSessionService (SQLite / PostgreSQL) for persistent multi-turn sessions.
- Built-in CLI & Web UI: Run 'adk web' inside the agents parent directory to launch ADK's interactive developer trace UI, or embed Runner inside FastAPI for custom production APIs.`,
      now,
      now
    );

    insertDoc.run(
      crypto.randomUUID(),
      'Workspace Safety & Reliability Policy',
      'policy',
      'safety, validation, secrets, guardrails',
      `Operational guardrails for Gemini ADK Agent Studio:
- Secret Protection: API keys (GEMINI_API_KEY, GOOGLE_API_KEY) and signing secrets stay strictly server-side and are never returned to client responses or logs.
- Tool Sandboxing: Mathematical expressions are parsed safely without eval(); shell execution and arbitrary filesystem writes are disabled.
- Grounding Transparency: Facts retrieved via web_search include explicit source URLs and are separated from general model knowledge.
- High-Risk Confirmation: Requests attempting destructive system actions or sensitive mutations trigger a clear warning and require explicit user confirmation.`,
      now,
      now
    );
  }
}

export interface AppSettings {
  geminiModel: string;
  multiAgentEnabled: boolean;
  memoryEnabled: boolean;
  autoSaveMemory: boolean;
  enabledTools: string[];
  theme: 'light' | 'dark';
  systemInstructionSuffix: string;
}

export function getAppSettings(): AppSettings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  let enabledTools: string[] = [];
  try {
    enabledTools = JSON.parse(map.get('enabledTools') || '[]');
  } catch {
    enabledTools = [];
  }
  return {
    geminiModel: map.get('geminiModel') || 'gemini-4-hydrogen',
    multiAgentEnabled: map.get('multiAgentEnabled') !== 'false',
    memoryEnabled: map.get('memoryEnabled') !== 'false',
    autoSaveMemory: map.get('autoSaveMemory') !== 'false',
    enabledTools,
    theme: (map.get('theme') === 'dark' ? 'dark' : 'light'),
    systemInstructionSuffix: map.get('systemInstructionSuffix') || '',
  };
}

export function updateAppSettings(partial: Partial<AppSettings>): AppSettings {
  const now = new Date().toISOString();
  const stmt = db.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  );
  if (partial.geminiModel !== undefined) stmt.run('geminiModel', String(partial.geminiModel), now);
  if (partial.multiAgentEnabled !== undefined) stmt.run('multiAgentEnabled', String(Boolean(partial.multiAgentEnabled)), now);
  if (partial.memoryEnabled !== undefined) stmt.run('memoryEnabled', String(Boolean(partial.memoryEnabled)), now);
  if (partial.autoSaveMemory !== undefined) stmt.run('autoSaveMemory', String(Boolean(partial.autoSaveMemory)), now);
  if (partial.enabledTools !== undefined) stmt.run('enabledTools', JSON.stringify(partial.enabledTools), now);
  if (partial.theme !== undefined) stmt.run('theme', partial.theme === 'dark' ? 'dark' : 'light', now);
  if (partial.systemInstructionSuffix !== undefined) {
    stmt.run('systemInstructionSuffix', String(partial.systemInstructionSuffix).slice(0, 1500), now);
  }
  return getAppSettings();
}

export function logAgentEvent(params: {
  conversationId?: string | null;
  level: 'info' | 'warn' | 'error';
  agentName: string;
  eventType: string;
  message: string;
  metadata?: Record<string, unknown>;
}): void {
  const stmt = db.prepare(
    'INSERT INTO agent_logs (id, conversation_id, level, agent_name, event_type, message, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  stmt.run(
    crypto.randomUUID(),
    params.conversationId ?? null,
    params.level,
    params.agentName,
    params.eventType,
    params.message,
    JSON.stringify(params.metadata ?? {}),
    new Date().toISOString()
  );
}
