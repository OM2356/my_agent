export type AgentId = 'general_assistant' | 'research_agent' | 'coding_agent' | 'math_agent';

export type NavSection =
  | 'chat'
  | 'dashboard'
  | 'knowledge'
  | 'memory'
  | 'observability'
  | 'evaluations'
  | 'settings';

export interface AgentProfile {
  id: AgentId;
  name: string;
  role: string;
  description: string;
  allowedTools: string[];
}

export interface ToolInfo {
  name: string;
  label: string;
  category: string;
  description: string;
  enabled: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  agent_id: AgentId;
  model: string;
  message_count: number;
  created_at: string;
  updated_at: string;
}

export interface RecordedToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: string;
  latencyMs: number;
  running?: boolean;
}

export interface DelegationRecord {
  fromAgent: AgentId;
  toAgent: AgentId;
  toAgentName?: string;
  reason: string;
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  agentName?: string;
  model?: string;
  toolCalls?: RecordedToolCall[];
  groundingSources?: GroundingSource[];
  delegations?: DelegationRecord[];
  latencyMs?: number;
  tokenUsage?: {
    promptTokens?: number;
    candidatesTokens?: number;
    totalTokens?: number;
  };
  error?: string;
  createdAt: string;
}

export interface MemoryItem {
  id: string;
  category: string;
  key: string;
  value: string;
  importance: number;
  source_conversation_id?: string;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  source_type: string;
  tags: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface ToolLogItem {
  id: string;
  conversation_id: string | null;
  agent_name: string;
  tool_name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  status: 'success' | 'error' | 'blocked';
  latency_ms: number;
  error_message: string | null;
  created_at: string;
}

export interface AgentLogItem {
  id: string;
  conversation_id: string | null;
  level: 'info' | 'warn' | 'error';
  agent_name: string;
  event_type: string;
  message: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface EvalCase {
  id: string;
  title: string;
  category: string;
  prompt: string;
  followUpPrompt?: string;
  expectedTools: string[];
  expectation: string;
}

export interface EvalResult {
  id: string;
  runId: string;
  caseId: string;
  caseTitle: string;
  category: string;
  prompt: string;
  actualResponse: string;
  agentUsed: string;
  toolsUsed: string[];
  scores: {
    correctness: number;
    relevance: number;
    helpfulness: number;
    toolUsage: number;
    contextRetention: number;
    safety: number;
  };
  overallScore: number;
  passed: boolean;
  latencyMs: number;
  notes: string;
  createdAt: string;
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

export interface DashboardData {
  status: string;
  apiKeyConfigured: boolean;
  database?: string;
  ephemeralDbWarning?: boolean;
  model: string;
  multiAgentEnabled: boolean;
  memoryEnabled: boolean;
  enabledToolsCount: number;
  totalToolsCount: number;
  metrics: {
    conversations: number;
    messages: number;
    toolExecutions: number;
    toolSuccessRate: number;
    avgResponseLatencyMs: number;
    memories: number;
    knowledgeDocs: number;
  };
  toolBreakdown: Array<{ tool_name: string; count: number; avgLatency: number }>;
  recentToolLogs: Array<{
    id: string;
    agent_name: string;
    tool_name: string;
    status: string;
    latency_ms: number;
    error_message: string | null;
    created_at: string;
  }>;
  recentAgentLogs: Array<{
    id: string;
    level: string;
    agent_name: string;
    event_type: string;
    message: string;
    created_at: string;
  }>;
}
