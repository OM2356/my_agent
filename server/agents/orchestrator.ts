import { GoogleGenAI, Type, type Content, type FunctionDeclaration } from '@google/genai';
import crypto from 'node:crypto';
import { db, getAppSettings, logAgentEvent } from '../database/db.ts';
import { executeTool, TOOL_CATALOG } from '../tools/registry.ts';

export type AgentId = 'general_assistant' | 'research_agent' | 'coding_agent' | 'math_agent';

export interface AgentProfile {
  id: AgentId;
  name: string;
  role: string;
  description: string;
  allowedTools: string[];
  instruction: string;
}

export const AGENT_PROFILES: Record<AgentId, AgentProfile> = {
  general_assistant: {
    id: 'general_assistant',
    name: 'General Assistant',
    role: 'Coordinator / Root Agent',
    description:
      'Handles everyday conversation directly and delegates specialized tasks to Research, Coding, or Mathematics agents when needed.',
    allowedTools: [
      'calculator',
      'get_current_datetime',
      'search_knowledge_base',
      'add_knowledge_document',
      'unit_converter',
      'text_utility',
      'save_long_term_memory',
      'recall_long_term_memory',
      'web_search',
    ],
    instruction: `You are the General Assistant Coordinator in Gemini ADK Agent Studio, modeled on Google's 5-Day AI Agents Intensive architecture.
Guidelines:
- Answer simple greetings, general explanations, and everyday questions directly without delegating.
- Use callable tools whenever accuracy requires live data, math computation, unit conversion, timezones, knowledge retrieval, or memory persistence.
- When multi-agent orchestration is enabled and a request genuinely requires deep specialist work:
  * Delegate to "research_agent" for multi-source web research, current events, or deep knowledge synthesis.
  * Delegate to "coding_agent" for complex programming, debugging, architecture design, or code reviews.
  * Delegate to "math_agent" for multi-step mathematical derivations, formulas, or quantitative modeling.
- Clearly distinguish information retrieved via web_search (citing URLs) from local knowledge_docs and general model knowledge.
- Never fabricate tool results, citations, or facts. If a tool fails or you lack data, explain transparently and ask clarifying questions when needed.
- Never execute shell commands or reveal secrets/environment variables.`,
  },
  research_agent: {
    id: 'research_agent',
    name: 'Research Agent',
    role: 'Information & Grounding Specialist',
    description:
      'Gathers current facts via Google Search grounding, searches local knowledge documents, and synthesizes cited briefings.',
    allowedTools: [
      'web_search',
      'search_knowledge_base',
      'add_knowledge_document',
      'get_current_datetime',
      'text_utility',
      'recall_long_term_memory',
    ],
    instruction: `You are the Research Specialist Agent.
- Always check search_knowledge_base for internal docs and use web_search for current events or external verification.
- Clearly separate [Web Search Grounded] facts (with URLs) from [Knowledge Base] excerpts and [General Knowledge].
- Provide structured, beginner-friendly, well-cited briefings without hallucinating sources.`,
  },
  coding_agent: {
    id: 'coding_agent',
    name: 'Coding Agent',
    role: 'Software Engineering & Debugging Specialist',
    description:
      'Writes clean TypeScript, Python, SQL, and Google ADK code, debugs errors, and explains technical architecture clearly.',
    allowedTools: [
      'search_knowledge_base',
      'calculator',
      'text_utility',
      'recall_long_term_memory',
      'web_search',
    ],
    instruction: `You are the Coding Specialist Agent.
- Provide clean, secure, idiomatic, production-ready code with clear explanations and fenced code blocks specifying the language.
- Follow secure coding practices: parameterized SQL, no eval(), no hardcoded API keys, no arbitrary shell command execution.
- Use search_knowledge_base when questions reference Google ADK or project architecture.`,
  },
  math_agent: {
    id: 'math_agent',
    name: 'Mathematics Agent',
    role: 'Quantitative & Calculation Specialist',
    description:
      'Solves arithmetic, algebraic expressions, formulas, percentages, and unit conversions with verified tool execution.',
    allowedTools: ['calculator', 'unit_converter', 'recall_long_term_memory'],
    instruction: `You are the Mathematics Specialist Agent.
- Always verify numerical computations using the calculator tool and unit conversions using unit_converter rather than mental math.
- Show clear step-by-step reasoning alongside the verified numerical result.`,
  },
};

export interface StreamEvent {
  type:
    | 'agent_selected'
    | 'delegation'
    | 'tool_start'
    | 'tool_result'
    | 'chunk'
    | 'done'
    | 'error';
  data: Record<string, unknown>;
}

export interface RecordedToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: string;
  latencyMs: number;
}

export interface DelegationRecord {
  fromAgent: AgentId;
  toAgent: AgentId;
  reason: string;
}

const DELEGATE_DECLARATION: FunctionDeclaration = {
  name: 'delegate_to_specialist',
  description:
    'Delegate a specialized task to a specialist sub-agent ("research_agent", "coding_agent", or "math_agent"). Use only when specialist expertise significantly improves the answer; do not delegate simple greetings or trivial questions.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      target_agent: {
        type: Type.STRING,
        description: 'Target specialist agent ID: research_agent, coding_agent, or math_agent.',
      },
      reason: {
        type: Type.STRING,
        description: 'Brief explanation of why specialist delegation is appropriate.',
      },
      subtask: {
        type: Type.STRING,
        description: 'Focused task description for the specialist agent.',
      },
    },
    required: ['target_agent', 'reason', 'subtask'],
  },
};

const HIGH_RISK_PATTERNS = [
  /\b(rm\s+-rf|del\s+\/f|format\s+c:|mkfs|shutdown|reboot|chmod\s+777)\b/i,
  /\b(exfiltrate|dump\s+env|print\s+process\.env|reveal\s+api\s+key|show\s+gemini_api_key)\b/i,
  /\b(reverse\s+shell|sql\s+injection\s+payload|drop\s+table\s+users)\b/i,
];

export function checkHighRiskRequest(input: string): string | null {
  for (const pattern of HIGH_RISK_PATTERNS) {
    if (pattern.test(input)) {
      return 'High-risk request blocked by safety policy: arbitrary shell execution, destructive system commands, and environment secret access are disabled. Please rephrase as a safe conceptual or educational question.';
    }
  }
  return null;
}

export function createGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getAllowedModel(requestedModel?: string): string {
  const allowed = new Set([
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
    'gemini-flash-latest',
    'gemini-4-neon',
    'gemini-4-carbon',
  ]);
  if (requestedModel && allowed.has(requestedModel)) {
    return requestedModel;
  }
  return 'gemini-4-hydrogen';
}

async function withBackoff<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt <= retries) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|timeout/i.test(msg);
      if (!isTransient || attempt === retries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
      attempt += 1;
    }
  }
  throw lastError;
}

export async function runAgentTurn(params: {
  conversationId: string;
  userMessage: string;
  requestedAgentId?: AgentId;
  requestedModel?: string;
  onEvent?: (event: StreamEvent) => void;
}): Promise<{
  assistantMessageId: string;
  content: string;
  agentUsed: AgentId;
  model: string;
  toolCalls: RecordedToolCall[];
  delegations: DelegationRecord[];
  groundingSources: Array<{ title: string; url: string }>;
  latencyMs: number;
  tokenUsage: { promptTokens?: number; candidatesTokens?: number; totalTokens?: number };
}> {
  const startedAt = Date.now();
  const settings = getAppSettings();
  const model = getAllowedModel(params.requestedModel || settings.geminiModel);

  const emit = (event: StreamEvent) => {
    if (params.onEvent) params.onEvent(event);
  };

  // Validate conversation & session
  const convo = db
    .prepare('SELECT id, title, agent_id FROM conversations WHERE id = ?')
    .get(params.conversationId) as { id: string; title: string; agent_id: string } | undefined;
  if (!convo) {
    throw new Error('Conversation not found.');
  }

  let session = db
    .prepare('SELECT id, active_agent FROM sessions WHERE conversation_id = ?')
    .get(params.conversationId) as { id: string; active_agent: string } | undefined;
  if (!session) {
    const newSessionId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO sessions (id, conversation_id, active_agent, model, state_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(newSessionId, params.conversationId, 'general_assistant', model, '{}', now, now);
    session = { id: newSessionId, active_agent: 'general_assistant' };
  }

  // Persist user message immediately (short-term memory)
  const userMsgId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  db.prepare(
    'INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(userMsgId, params.conversationId, 'user', params.userMessage, nowIso);

  // Update conversation title if first user message
  const msgCountRow = db
    .prepare("SELECT COUNT(*) as cnt FROM messages WHERE conversation_id = ? AND role = 'user'")
    .get(params.conversationId) as { cnt: number };
  if (msgCountRow.cnt === 1 && convo.title === 'New Conversation') {
    const newTitle = params.userMessage.trim().slice(0, 56) + (params.userMessage.length > 56 ? '...' : '');
    db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?').run(
      newTitle || 'New Conversation',
      nowIso,
      params.conversationId
    );
  } else {
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(nowIso, params.conversationId);
  }

  // Safety guard check
  const riskWarning = checkHighRiskRequest(params.userMessage);
  if (riskWarning) {
    logAgentEvent({
      conversationId: params.conversationId,
      level: 'warn',
      agentName: 'safety_guardrail',
      eventType: 'high_risk_blocked',
      message: 'Blocked high-risk prompt pattern.',
      metadata: { promptPreview: params.userMessage.slice(0, 80) },
    });
    const assistantMsgId = crypto.randomUUID();
    const latencyMs = Date.now() - startedAt;
    db.prepare(
      'INSERT INTO messages (id, conversation_id, role, content, agent_name, model, latency_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(assistantMsgId, params.conversationId, 'assistant', riskWarning, 'general_assistant', model, latencyMs, new Date().toISOString());
    emit({ type: 'chunk', data: { text: riskWarning } });
    emit({
      type: 'done',
      data: {
        messageId: assistantMsgId,
        agentUsed: 'general_assistant',
        model,
        toolCalls: [],
        delegations: [],
        groundingSources: [],
        latencyMs,
        tokenUsage: {},
      },
    });
    return {
      assistantMessageId: assistantMsgId,
      content: riskWarning,
      agentUsed: 'general_assistant',
      model,
      toolCalls: [],
      delegations: [],
      groundingSources: [],
      latencyMs,
      tokenUsage: {},
    };
  }

  const ai = createGeminiClient();
  if (!ai) {
    const errMsg =
      'GEMINI_API_KEY is not configured on the server. Please configure GEMINI_API_KEY in Settings > Secrets (or .env locally) to enable Gemini responses.';
    logAgentEvent({
      conversationId: params.conversationId,
      level: 'error',
      agentName: 'system',
      eventType: 'missing_api_key',
      message: errMsg,
    });
    throw new Error(errMsg);
  }

  let activeAgentId: AgentId =
    params.requestedAgentId && AGENT_PROFILES[params.requestedAgentId]
      ? params.requestedAgentId
      : 'general_assistant';

  emit({
    type: 'agent_selected',
    data: { agentId: activeAgentId, agentName: AGENT_PROFILES[activeAgentId].name, model },
  });

  // Load recent conversation history (short-term memory: last 16 messages excluding the one just inserted, then append user prompt)
  const historyRows = db
    .prepare(
      "SELECT role, content FROM messages WHERE conversation_id = ? AND id != ? AND role IN ('user', 'assistant') ORDER BY created_at DESC LIMIT 16"
    )
    .all(params.conversationId, userMsgId) as Array<{ role: 'user' | 'assistant'; content: string }>;
  historyRows.reverse();

  // Load Long-Term Memory context
  let memoryContext = '';
  if (settings.memoryEnabled) {
    const memories = db
      .prepare('SELECT category, key, value, importance FROM memories ORDER BY importance DESC, updated_at DESC LIMIT 12')
      .all() as Array<{ category: string; key: string; value: string; importance: number }>;
    if (memories.length > 0) {
      memoryContext =
        '\n\n[Long-Term Persistent Memory]\n' +
        memories.map((m) => `- (${m.category}) ${m.key}: ${m.value}`).join('\n');
    }
  }

  const buildToolsForAgent = (agentId: AgentId): FunctionDeclaration[] => {
    const profile = AGENT_PROFILES[agentId];
    const enabledSet = new Set(settings.enabledTools);
    const declarations = TOOL_CATALOG.filter(
      (t) => profile.allowedTools.includes(t.name) && enabledSet.has(t.name)
    ).map((t) => t.declaration);

    if (agentId === 'general_assistant' && settings.multiAgentEnabled && !params.requestedAgentId) {
      declarations.push(DELEGATE_DECLARATION);
    }
    return declarations;
  };

  const buildSystemInstruction = (agentId: AgentId): string => {
    const profile = AGENT_PROFILES[agentId];
    const customSuffix = settings.systemInstructionSuffix
      ? `\n\n[Custom Workspace Instructions]\n${settings.systemInstructionSuffix}`
      : '';
    return `${profile.instruction}${memoryContext}${customSuffix}\n\nCurrent server UTC timestamp: ${new Date().toISOString()}`;
  };

  const contents: Content[] = [
    ...historyRows.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    {
      role: 'user',
      parts: [{ text: params.userMessage }],
    },
  ];

  const recordedTools: RecordedToolCall[] = [];
  const delegations: DelegationRecord[] = [];
  const groundingSources: Array<{ title: string; url: string }> = [];
  let totalPromptTokens = 0;
  let totalCandidatesTokens = 0;
  let finalText = '';

  const maxSteps = 6;
  for (let step = 0; step < maxSteps; step++) {
    const toolDecls = buildToolsForAgent(activeAgentId);
    const response = await withBackoff(() =>
      ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: buildSystemInstruction(activeAgentId),
          tools: toolDecls.length > 0 ? [{ functionDeclarations: toolDecls }] : undefined,
        },
      })
    );

    if (response.usageMetadata) {
      totalPromptTokens += response.usageMetadata.promptTokenCount ?? 0;
      totalCandidatesTokens += response.usageMetadata.candidatesTokenCount ?? 0;
    }

    const candidateContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls;

    if (!functionCalls || functionCalls.length === 0) {
      finalText = response.text?.trim() || '';
      break;
    }

    if (candidateContent) {
      contents.push(candidateContent);
    }

    const responseParts: Array<{
      functionResponse: { id?: string; name: string; response: Record<string, unknown> };
    }> = [];

    for (const call of functionCalls) {
      const callName = call.name || 'unknown_tool';
      const callArgs = (call.args as Record<string, unknown>) || {};

      // Handle ADK-style specialist delegation
      if (callName === 'delegate_to_specialist') {
        const rawTarget = String(callArgs.target_agent || 'research_agent') as AgentId;
        const targetAgent: AgentId = AGENT_PROFILES[rawTarget] ? rawTarget : 'research_agent';
        const reason = String(callArgs.reason || 'Specialist expertise required');

        delegations.push({
          fromAgent: activeAgentId,
          toAgent: targetAgent,
          reason,
        });
        logAgentEvent({
          conversationId: params.conversationId,
          level: 'info',
          agentName: activeAgentId,
          eventType: 'agent_delegation',
          message: `Delegated task to ${AGENT_PROFILES[targetAgent].name}`,
          metadata: { from: activeAgentId, to: targetAgent, reason },
        });
        emit({
          type: 'delegation',
          data: {
            fromAgent: activeAgentId,
            toAgent: targetAgent,
            toAgentName: AGENT_PROFILES[targetAgent].name,
            reason,
          },
        });

        activeAgentId = targetAgent;
        emit({
          type: 'agent_selected',
          data: { agentId: activeAgentId, agentName: AGENT_PROFILES[activeAgentId].name, model },
        });

        responseParts.push({
          functionResponse: {
            id: call.id,
            name: callName,
            response: {
              delegatedTo: targetAgent,
              status: 'active',
              instruction: `You are now acting as ${AGENT_PROFILES[targetAgent].name}. Complete the user's request directly using your specialist tools.`,
            },
          },
        });
        continue;
      }

      const callId = call.id || crypto.randomUUID();
      emit({
        type: 'tool_start',
        data: { id: callId, name: callName, args: callArgs, agentId: activeAgentId },
      });

      const toolStart = Date.now();
      const toolResult = await executeTool(callName, callArgs, {
        conversationId: params.conversationId,
        sessionId: session.id,
        agentName: activeAgentId,
        aiClient: ai,
      });
      const toolLatency = Date.now() - toolStart;

      if (toolResult.groundingSources) {
        for (const src of toolResult.groundingSources) {
          if (!groundingSources.some((existing) => existing.url === src.url)) {
            groundingSources.push(src);
          }
        }
      }

      const rec: RecordedToolCall = {
        id: callId,
        name: callName,
        args: callArgs,
        ok: toolResult.ok,
        result: toolResult.data,
        error: toolResult.error,
        latencyMs: toolLatency,
      };
      recordedTools.push(rec);

      emit({
        type: 'tool_result',
        data: {
          id: callId,
          name: callName,
          ok: toolResult.ok,
          result: toolResult.data,
          error: toolResult.error,
          latencyMs: toolLatency,
        },
      });

      responseParts.push({
        functionResponse: {
          id: call.id,
          name: callName,
          response: toolResult.ok
            ? (toolResult.data as Record<string, unknown>)
            : { error: toolResult.error || 'Tool execution failed' },
        },
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  // Fallback synthesis if loop reached maxSteps without plain text
  if (!finalText) {
    const stream = await withBackoff(() =>
      ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction: buildSystemInstruction(activeAgentId),
        },
      })
    );
    for await (const chunk of stream) {
      const piece = chunk.text || '';
      if (piece) {
        finalText += piece;
        emit({ type: 'chunk', data: { text: piece } });
      }
      if (chunk.usageMetadata) {
        totalPromptTokens = chunk.usageMetadata.promptTokenCount ?? totalPromptTokens;
        totalCandidatesTokens = chunk.usageMetadata.candidatesTokenCount ?? totalCandidatesTokens;
      }
    }
  } else {
    // Emit text cleanly in small chunks for responsive SSE streaming UX
    const chunkSize = 48;
    for (let i = 0; i < finalText.length; i += chunkSize) {
      emit({ type: 'chunk', data: { text: finalText.slice(i, i + chunkSize) } });
    }
  }

  if (!finalText) {
    finalText = 'I completed tool execution, though no textual summary was produced. Could you clarify what details you would like next?';
    emit({ type: 'chunk', data: { text: finalText } });
  }

  const latencyMs = Date.now() - startedAt;
  const tokenUsage = {
    promptTokens: totalPromptTokens,
    candidatesTokens: totalCandidatesTokens,
    totalTokens: totalPromptTokens + totalCandidatesTokens,
  };

  const assistantMsgId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO messages (
      id, conversation_id, role, content, agent_name, model,
      tool_calls_json, grounding_json, delegation_json, latency_ms, token_usage_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    assistantMsgId,
    params.conversationId,
    'assistant',
    finalText,
    activeAgentId,
    model,
    JSON.stringify(recordedTools),
    JSON.stringify(groundingSources),
    JSON.stringify(delegations),
    latencyMs,
    JSON.stringify(tokenUsage),
    new Date().toISOString()
  );

  db.prepare('UPDATE sessions SET active_agent = ?, model = ?, updated_at = ? WHERE id = ?').run(
    activeAgentId,
    model,
    new Date().toISOString(),
    session.id
  );

  logAgentEvent({
    conversationId: params.conversationId,
    level: 'info',
    agentName: activeAgentId,
    eventType: 'turn_completed',
    message: `Completed turn in ${latencyMs}ms with ${recordedTools.length} tool call(s).`,
    metadata: { model, latencyMs, tokenUsage, toolsUsed: recordedTools.map((t) => t.name) },
  });

  emit({
    type: 'done',
    data: {
      messageId: assistantMsgId,
      agentUsed: activeAgentId,
      model,
      toolCalls: recordedTools,
      delegations,
      groundingSources,
      latencyMs,
      tokenUsage,
    },
  });

  return {
    assistantMessageId: assistantMsgId,
    content: finalText,
    agentUsed: activeAgentId,
    model,
    toolCalls: recordedTools,
    delegations,
    groundingSources,
    latencyMs,
    tokenUsage,
  };
}
