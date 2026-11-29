import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  db,
  getAppSettings,
  initDatabase,
  logAgentEvent,
  updateAppSettings,
} from './server/database/db.ts';
import { AGENT_PROFILES, runAgentTurn, type AgentId } from './server/agents/orchestrator.ts';
import { TOOL_CATALOG } from './server/tools/registry.ts';
import { runEvaluationSuite, SAMPLE_EVAL_CASES } from './server/evaluation/evaluator.ts';

initDatabase();

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '2mb' }));

// Simple per-IP rate limiter for LLM endpoints (30 requests / minute)
const rateBucket = new Map<string, { count: number; resetAt: number }>();
function rateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip || 'local';
  const now = Date.now();
  const entry = rateBucket.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBucket.set(ip, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  if (entry.count >= 30) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait a few seconds before sending another request.' });
    return;
  }
  entry.count += 1;
  next();
}

// Health endpoint (never reveals secret values)
app.get('/api/health', (_req: Request, res: Response) => {
  const settings = getAppSettings();
  const hasKey = Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim());
  res.json({
    status: 'ok',
    apiKeyConfigured: hasKey,
    database: 'sqlite',
    adkArchitecture: 'multi-agent-orchestrator',
    activeModel: settings.geminiModel,
    timestamp: new Date().toISOString(),
  });
});

// Metadata endpoint: agents and tools catalog
app.get('/api/catalog', (_req: Request, res: Response) => {
  const settings = getAppSettings();
  res.json({
    agents: Object.values(AGENT_PROFILES).map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      description: a.description,
      allowedTools: a.allowedTools,
    })),
    tools: TOOL_CATALOG.map((t) => ({
      name: t.name,
      label: t.label,
      category: t.category,
      description: t.description,
      enabled: settings.enabledTools.includes(t.name),
    })),
  });
});

// Dashboard summary metrics
app.get('/api/dashboard', (_req: Request, res: Response) => {
  const settings = getAppSettings();
  const hasKey = Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim());

  const convoCount = (db.prepare('SELECT COUNT(*) as cnt FROM conversations').get() as { cnt: number }).cnt;
  const messageCount = (db.prepare('SELECT COUNT(*) as cnt FROM messages').get() as { cnt: number }).cnt;
  const toolExecCount = (db.prepare('SELECT COUNT(*) as cnt FROM tool_logs').get() as { cnt: number }).cnt;
  const toolSuccessCount = (
    db.prepare("SELECT COUNT(*) as cnt FROM tool_logs WHERE status = 'success'").get() as { cnt: number }
  ).cnt;
  const memoryCount = (db.prepare('SELECT COUNT(*) as cnt FROM memories').get() as { cnt: number }).cnt;
  const docCount = (db.prepare('SELECT COUNT(*) as cnt FROM knowledge_docs').get() as { cnt: number }).cnt;
  const avgLatencyRow = db
    .prepare('SELECT AVG(latency_ms) as avg_lat FROM messages WHERE role = ? AND latency_ms IS NOT NULL')
    .get('assistant') as { avg_lat: number | null };

  const recentToolLogs = db
    .prepare(
      'SELECT id, agent_name, tool_name, status, latency_ms, error_message, created_at FROM tool_logs ORDER BY created_at DESC LIMIT 8'
    )
    .all();

  const recentAgentLogs = db
    .prepare(
      'SELECT id, level, agent_name, event_type, message, created_at FROM agent_logs ORDER BY created_at DESC LIMIT 8'
    )
    .all();

  const toolBreakdown = db
    .prepare(
      'SELECT tool_name, COUNT(*) as count, AVG(latency_ms) as avgLatency FROM tool_logs GROUP BY tool_name ORDER BY count DESC'
    )
    .all();

  res.json({
    status: hasKey ? 'ready' : 'api_key_required',
    apiKeyConfigured: hasKey,
    model: settings.geminiModel,
    multiAgentEnabled: settings.multiAgentEnabled,
    memoryEnabled: settings.memoryEnabled,
    enabledToolsCount: settings.enabledTools.length,
    totalToolsCount: TOOL_CATALOG.length,
    metrics: {
      conversations: convoCount,
      messages: messageCount,
      toolExecutions: toolExecCount,
      toolSuccessRate: toolExecCount > 0 ? Math.round((toolSuccessCount / toolExecCount) * 100) : 100,
      avgResponseLatencyMs: avgLatencyRow.avg_lat ? Math.round(avgLatencyRow.avg_lat) : 0,
      memories: memoryCount,
      knowledgeDocs: docCount,
    },
    toolBreakdown,
    recentToolLogs,
    recentAgentLogs,
  });
});

// Conversations CRUD
app.get('/api/conversations', (_req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT c.id, c.title, c.agent_id, c.model, c.created_at, c.updated_at,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) as message_count
       FROM conversations c
       ORDER BY c.updated_at DESC`
    )
    .all();
  res.json({ conversations: rows });
});

app.post('/api/conversations', (req: Request, res: Response) => {
  const settings = getAppSettings();
  const title =
    typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 100)
      : 'New Conversation';
  const agentId =
    typeof req.body?.agentId === 'string' && AGENT_PROFILES[req.body.agentId as AgentId]
      ? req.body.agentId
      : 'general_assistant';
  const id = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO conversations (id, title, agent_id, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, title, agentId, settings.geminiModel, now, now);

  db.prepare(
    'INSERT INTO sessions (id, conversation_id, active_agent, model, state_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(sessionId, id, agentId, settings.geminiModel, '{}', now, now);

  res.status(201).json({
    conversation: { id, title, agent_id: agentId, model: settings.geminiModel, message_count: 0, created_at: now, updated_at: now },
  });
});

app.get('/api/conversations/:id', (req: Request, res: Response) => {
  const convo = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
  if (!convo) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(req.params.id) as Array<Record<string, unknown>>;

  const formatted = messages.map((m) => ({
    id: m.id,
    conversationId: m.conversation_id,
    role: m.role,
    content: m.content,
    agentName: m.agent_name,
    model: m.model,
    toolCalls: safeJsonParse(m.tool_calls_json as string, []),
    groundingSources: safeJsonParse(m.grounding_json as string, []),
    delegations: safeJsonParse(m.delegation_json as string, []),
    latencyMs: m.latency_ms,
    tokenUsage: safeJsonParse(m.token_usage_json as string, {}),
    error: m.error,
    createdAt: m.created_at,
  }));

  res.json({ conversation: convo, messages: formatted });
});

app.delete('/api/conversations/:id', (req: Request, res: Response) => {
  const info = db.prepare('DELETE FROM conversations WHERE id = ?').run(req.params.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ deleted: true });
});

app.post('/api/conversations/:id/clear', (req: Request, res: Response) => {
  const convo = db.prepare('SELECT id FROM conversations WHERE id = ?').get(req.params.id);
  if (!convo) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(req.params.id);
  db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?').run(
    'New Conversation',
    new Date().toISOString(),
    req.params.id
  );
  res.json({ cleared: true });
});

app.delete('/api/conversations', (_req: Request, res: Response) => {
  db.prepare('DELETE FROM conversations').run();
  res.json({ clearedAll: true });
});

app.get('/api/conversations/:id/export', (req: Request, res: Response) => {
  const convo = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
  if (!convo) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(req.params.id);
  res.json({ exportedAt: new Date().toISOString(), conversation: convo, messages });
});

// Streaming Chat SSE endpoint
app.post('/api/chat/stream', rateLimit, async (req: Request, res: Response) => {
  const conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const agentId = typeof req.body?.agentId === 'string' ? (req.body.agentId as AgentId) : undefined;
  const model = typeof req.body?.model === 'string' ? req.body.model.trim() : undefined;

  if (!conversationId) {
    res.status(400).json({ error: 'conversationId is required.' });
    return;
  }
  if (!message || message.length > 16000) {
    res.status(400).json({ error: 'Message must be between 1 and 16,000 characters.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (event: string, data: Record<string, unknown>) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await runAgentTurn({
      conversationId,
      userMessage: message,
      requestedAgentId: agentId && AGENT_PROFILES[agentId] ? agentId : undefined,
      requestedModel: model,
      onEvent: (evt) => sendEvent(evt.type, evt.data),
    });
    res.end();
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unexpected agent error.';
    logAgentEvent({
      conversationId,
      level: 'error',
      agentName: agentId || 'general_assistant',
      eventType: 'chat_error',
      message: errMsg,
    });
    sendEvent('error', { error: errMsg });
    res.end();
  }
});

// Long-Term Memories CRUD
app.get('/api/memories', (_req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM memories ORDER BY importance DESC, updated_at DESC')
    .all();
  res.json({ memories: rows });
});

app.post('/api/memories', (req: Request, res: Response) => {
  const key = typeof req.body?.key === 'string' ? req.body.key.trim().slice(0, 120) : '';
  const value = typeof req.body?.value === 'string' ? req.body.value.trim().slice(0, 1000) : '';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 40) : 'fact';
  const importance = Math.min(5, Math.max(1, Math.round(Number(req.body?.importance) || 3)));
  if (!key || !value) {
    res.status(400).json({ error: 'Both key and value are required.' });
    return;
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO memories (id, category, key, value, importance, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, category, key, value, importance, now, now);
  res.status(201).json({ memory: { id, category, key, value, importance, created_at: now, updated_at: now } });
});

app.put('/api/memories/:id', (req: Request, res: Response) => {
  const key = typeof req.body?.key === 'string' ? req.body.key.trim().slice(0, 120) : '';
  const value = typeof req.body?.value === 'string' ? req.body.value.trim().slice(0, 1000) : '';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 40) : 'fact';
  const importance = Math.min(5, Math.max(1, Math.round(Number(req.body?.importance) || 3)));
  if (!key || !value) {
    res.status(400).json({ error: 'Both key and value are required.' });
    return;
  }
  const now = new Date().toISOString();
  const info = db
    .prepare('UPDATE memories SET category = ?, key = ?, value = ?, importance = ?, updated_at = ? WHERE id = ?')
    .run(category, key, value, importance, now, req.params.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Memory not found.' });
    return;
  }
  res.json({ updated: true });
});

app.delete('/api/memories/:id', (req: Request, res: Response) => {
  const info = db.prepare('DELETE FROM memories WHERE id = ?').run(req.params.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Memory not found.' });
    return;
  }
  res.json({ deleted: true });
});

app.delete('/api/memories', (_req: Request, res: Response) => {
  db.prepare('DELETE FROM memories').run();
  res.json({ clearedAll: true });
});

// Knowledge Base Documents CRUD
app.get('/api/knowledge', (_req: Request, res: Response) => {
  const docs = db.prepare('SELECT * FROM knowledge_docs ORDER BY updated_at DESC').all();
  res.json({ documents: docs });
});

app.post('/api/knowledge', (req: Request, res: Response) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 180) : '';
  const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 40000) : '';
  const tags = typeof req.body?.tags === 'string' ? req.body.tags.trim().slice(0, 200) : 'uploaded';
  if (!title || !content) {
    res.status(400).json({ error: 'Title and content are required.' });
    return;
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO knowledge_docs (id, title, source_type, tags, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, title, 'user', tags, content, now, now);
  res.status(201).json({ document: { id, title, source_type: 'user', tags, content, created_at: now, updated_at: now } });
});

app.delete('/api/knowledge/:id', (req: Request, res: Response) => {
  const info = db.prepare('DELETE FROM knowledge_docs WHERE id = ?').run(req.params.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json({ deleted: true });
});

// Observability Logs
app.get('/api/logs', (req: Request, res: Response) => {
  const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 60));
  const toolLogs = db
    .prepare('SELECT * FROM tool_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  const agentLogs = db
    .prepare('SELECT * FROM agent_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;

  res.json({
    toolLogs: toolLogs.map((l) => ({
      ...l,
      args: safeJsonParse(l.args_json as string, {}),
      result: safeJsonParse(l.result_json as string, {}),
    })),
    agentLogs: agentLogs.map((l) => ({
      ...l,
      metadata: safeJsonParse(l.metadata_json as string, {}),
    })),
  });
});

// Evaluations
app.get('/api/evaluations', (_req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM eval_results ORDER BY created_at DESC LIMIT 60')
    .all() as Array<Record<string, unknown>>;
  res.json({
    cases: SAMPLE_EVAL_CASES,
    results: rows.map((r) => ({
      id: r.id,
      runId: r.run_id,
      caseId: r.case_id,
      caseTitle: r.case_title,
      category: r.category,
      prompt: r.prompt,
      actualResponse: r.actual_response,
      agentUsed: r.agent_used,
      toolsUsed: safeJsonParse(r.tools_used_json as string, []),
      scores: safeJsonParse(r.scores_json as string, {}),
      overallScore: r.overall_score,
      passed: Boolean(r.passed),
      latencyMs: r.latency_ms,
      notes: r.notes,
      createdAt: r.created_at,
    })),
  });
});

app.post('/api/evaluations/run', rateLimit, async (req: Request, res: Response) => {
  try {
    const caseIds = Array.isArray(req.body?.caseIds)
      ? req.body.caseIds.filter((id: unknown) => typeof id === 'string')
      : undefined;
    const output = await runEvaluationSuite(caseIds);
    res.json(output);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Evaluation suite failed.' });
  }
});

// Settings
app.get('/api/settings', (_req: Request, res: Response) => {
  const settings = getAppSettings();
  const hasKey = Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim());
  res.json({ settings, apiKeyConfigured: hasKey });
});

app.put('/api/settings', (req: Request, res: Response) => {
  const updated = updateAppSettings(req.body || {});
  res.json({ settings: updated });
});

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gemini ADK Agent Studio listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
