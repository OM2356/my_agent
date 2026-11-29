import type {
  AgentId,
  AgentLogItem,
  AgentProfile,
  AppSettings,
  ChatMessage,
  Conversation,
  DashboardData,
  EvalCase,
  EvalResult,
  KnowledgeDoc,
  MemoryItem,
  ToolInfo,
  ToolLogItem,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(url), {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string; detail?: string }).error || (data as { detail?: string }).detail || `Request failed with status ${res.status}`);
  }
  return data as T;
}

export const api = {
  getHealth: () =>
    requestJson<{
      status: string;
      apiKeyConfigured: boolean;
      database: string;
      persistenceWarning?: string | null;
      adkArchitecture: string;
      activeModel: string;
      timestamp?: string;
    }>('/api/health'),

  getCatalog: () => requestJson<{ agents: AgentProfile[]; tools: ToolInfo[] }>('/api/catalog'),

  getDashboard: () => requestJson<DashboardData>('/api/dashboard'),

  listConversations: () => requestJson<{ conversations: Conversation[] }>('/api/conversations'),

  createConversation: (title?: string, agentId?: AgentId) =>
    requestJson<{ conversation: Conversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ title, agentId }),
    }),

  getConversation: (id: string) =>
    requestJson<{ conversation: Conversation; messages: ChatMessage[] }>(`/api/conversations/${id}`),

  deleteConversation: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/conversations/${id}`, { method: 'DELETE' }),

  clearConversation: (id: string) =>
    requestJson<{ cleared: boolean }>(`/api/conversations/${id}/clear`, { method: 'POST' }),

  clearAllConversations: () =>
    requestJson<{ clearedAll: boolean }>('/api/conversations', { method: 'DELETE' }),

  exportConversation: (id: string) =>
    requestJson<Record<string, unknown>>(`/api/conversations/${id}/export`),

  listMemories: () => requestJson<{ memories: MemoryItem[] }>('/api/memories'),

  createMemory: (payload: { category: string; key: string; value: string; importance: number }) =>
    requestJson<{ memory: MemoryItem }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMemory: (id: string, payload: { category: string; key: string; value: string; importance: number }) =>
    requestJson<{ updated: boolean }>(`/api/memories/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteMemory: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/memories/${id}`, { method: 'DELETE' }),

  clearAllMemories: () => requestJson<{ clearedAll: boolean }>('/api/memories', { method: 'DELETE' }),

  listKnowledge: () => requestJson<{ documents: KnowledgeDoc[] }>('/api/knowledge'),

  createKnowledge: (payload: { title: string; content: string; tags: string }) =>
    requestJson<{ document: KnowledgeDoc }>('/api/knowledge', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteKnowledge: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/knowledge/${id}`, { method: 'DELETE' }),

  getLogs: (limit = 80) =>
    requestJson<{ toolLogs: ToolLogItem[]; agentLogs: AgentLogItem[] }>(`/api/logs?limit=${limit}`),

  getEvaluations: () => requestJson<{ cases: EvalCase[]; results: EvalResult[] }>('/api/evaluations'),

  runEvaluations: (caseIds?: string[]) =>
    requestJson<{ runId: string; results: EvalResult[] }>('/api/evaluations/run', {
      method: 'POST',
      body: JSON.stringify({ caseIds }),
    }),

  getSettings: () =>
    requestJson<{
      settings: AppSettings;
      apiKeyConfigured: boolean;
      database?: string;
      ephemeralDbWarning?: boolean;
    }>('/api/settings'),

  updateSettings: (partial: Partial<AppSettings>) =>
    requestJson<{ settings: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(partial),
    }),
};

export interface StreamCallbacks {
  onAgentSelected?: (data: { agentId: AgentId; agentName: string; model: string }) => void;
  onDelegation?: (data: { fromAgent: AgentId; toAgent: AgentId; toAgentName: string; reason: string }) => void;
  onToolStart?: (data: { id: string; name: string; args: Record<string, unknown>; agentId: AgentId }) => void;
  onToolResult?: (data: {
    id: string;
    name: string;
    ok: boolean;
    result?: Record<string, unknown>;
    error?: string;
    latencyMs: number;
  }) => void;
  onChunk?: (text: string) => void;
  onDone?: (data: {
    messageId: string;
    agentUsed: AgentId;
    model: string;
    toolCalls: ChatMessage['toolCalls'];
    delegations: ChatMessage['delegations'];
    groundingSources: ChatMessage['groundingSources'];
    latencyMs: number;
    tokenUsage: ChatMessage['tokenUsage'];
  }) => void;
  onError?: (error: string) => void;
}

export async function streamChat(
  payload: {
    conversationId: string;
    message: string;
    agentId?: AgentId;
    model?: string;
  },
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(apiUrl('/api/chat/stream'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error((errData as { error?: string }).error || `Chat stream error (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Streaming response body unavailable.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventType = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }

      switch (eventType) {
        case 'agent_selected':
          callbacks.onAgentSelected?.(parsed as never);
          break;
        case 'delegation':
          callbacks.onDelegation?.(parsed as never);
          break;
        case 'tool_start':
          callbacks.onToolStart?.(parsed as never);
          break;
        case 'tool_result':
          callbacks.onToolResult?.(parsed as never);
          break;
        case 'chunk':
          callbacks.onChunk?.(String(parsed.text || ''));
          break;
        case 'done':
          callbacks.onDone?.(parsed as never);
          break;
        case 'error':
          callbacks.onError?.(String(parsed.error || 'Agent error'));
          break;
      }
    }
  }
}
