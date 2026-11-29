import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import type {
  AgentId,
  AgentProfile,
  ChatMessage,
  DelegationRecord,
  GroundingSource,
  RecordedToolCall,
} from '../types';

interface ChatPageProps {
  conversationTitle: string;
  messages: ChatMessage[];
  loadingMessages: boolean;
  isStreaming: boolean;
  streamingText: string;
  streamingAgent: string;
  streamingTools: RecordedToolCall[];
  streamingDelegations: DelegationRecord[];
  streamingError: string | null;
  lastFailedPrompt: string | null;
  activeModel: string;
  selectedAgentId: AgentId | 'auto';
  agents: AgentProfile[];
  apiKeyConfigured: boolean;
  onSendMessage: (text: string) => void;
  onStopStreaming: () => void;
  onRetryLast: () => void;
  onClearConversation: () => void;
  onExportConversation: () => void;
}

const STARTER_PROMPTS = [
  {
    title: 'Multi-Step Math & Conversion',
    prompt: 'Calculate 18% of 4,250, add 350 to the result, and convert 42.195 km to miles.',
    hint: 'Delegates to Mathematics Agent · calculator + unit_converter',
  },
  {
    title: 'Knowledge Base & ADK Concepts',
    prompt: 'Search our knowledge base for Google 5-Day AI Agents Intensive and explain the 5 pillars for a beginner.',
    hint: 'Uses search_knowledge_base · local SQLite docs',
  },
  {
    title: 'Live Timezone & Current Web Search',
    prompt: 'What is the current date and time in Tokyo right now, and what are the latest updates on Google ADK?',
    hint: 'Delegates to Research Agent · get_current_datetime + web_search',
  },
  {
    title: 'Coding & Persistent Memory',
    prompt: 'Remember that I prefer Python with FastAPI, and show me a clean Google ADK multi-agent example.',
    hint: 'Uses save_long_term_memory + Coding Agent',
  },
];

function ToolTraceList({ tools }: { tools: RecordedToolCall[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (!tools || tools.length === 0) return null;

  return (
    <div className="mb-3 space-y-1.5">
      {tools.map((tool) => {
        const isExpanded = expandedId === tool.id;
        return (
          <div
            key={tool.id}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 text-xs"
          >
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : tool.id)}
              className="w-full flex items-center justify-between px-3 py-2 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                {tool.running ? (
                  <Loader2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
                ) : (
                  <Wrench className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                )}
                <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200 truncate">
                  {tool.name}
                </span>
                <span className="text-zinc-400 dark:text-zinc-500">·</span>
                <span
                  className={
                    tool.running
                      ? 'text-blue-600 dark:text-blue-400'
                      : tool.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }
                >
                  {tool.running ? 'Running' : tool.ok ? 'Completed' : 'Error'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 text-zinc-400 dark:text-zinc-500 tabular-nums">
                {!tool.running && <span>{tool.latencyMs} ms</span>}
                {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </div>
            </button>
            {isExpanded && (
              <div className="px-3 pb-3 pt-1 border-t border-zinc-200 dark:border-zinc-800 space-y-2 font-mono text-[11px]">
                <div>
                  <div className="text-zinc-500 dark:text-zinc-400 mb-0.5">Arguments</div>
                  <pre className="p-2 rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-x-auto text-zinc-800 dark:text-zinc-200">
                    {JSON.stringify(tool.args, null, 2)}
                  </pre>
                </div>
                {!tool.running && (
                  <div>
                    <div className="text-zinc-500 dark:text-zinc-400 mb-0.5">
                      {tool.ok ? 'Result' : 'Error'}
                    </div>
                    <pre className="p-2 rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-x-auto text-zinc-800 dark:text-zinc-200">
                      {tool.ok ? JSON.stringify(tool.result, null, 2) : tool.error}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function GroundingSourcesList({ sources }: { sources?: GroundingSource[] }) {
  if (!sources || sources.length === 0) return null;
  return (
    <div className="mt-3 pt-2.5 border-t border-zinc-200 dark:border-zinc-800">
      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
        Web Search Grounded Sources
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {sources.map((src, idx) => (
          <a
            key={`${src.url}-${idx}`}
            href={src.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline truncate max-w-xs"
          >
            <ExternalLink className="w-3 h-3 shrink-0" />
            <span className="truncate">{src.title || src.url}</span>
          </a>
        ))}
      </div>
    </div>
  );
}

export const ChatPage: React.FC<ChatPageProps> = ({
  conversationTitle,
  messages,
  loadingMessages,
  isStreaming,
  streamingText,
  streamingAgent,
  streamingTools,
  streamingDelegations,
  streamingError,
  lastFailedPrompt,
  activeModel,
  selectedAgentId,
  agents,
  apiKeyConfigured,
  onSendMessage,
  onStopStreaming,
  onRetryLast,
  onClearConversation,
  onExportConversation,
}) => {
  const [input, setInput] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText, streamingTools.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput('');
    onSendMessage(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const activeAgentLabel =
    selectedAgentId === 'auto'
      ? 'Auto-Orchestrate'
      : agents.find((a) => a.id === selectedAgentId)?.name || selectedAgentId;

  return (
    <div className="flex flex-col h-full">
      {/* Sub-header toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shrink-0">
        <div className="min-w-0">
          <h1 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
            {conversationTitle}
          </h1>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {activeAgentLabel} · {activeModel} · {messages.length} messages
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportConversation}
            disabled={messages.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          {confirmClear ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onClearConversation();
                  setConfirmClear(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
              >
                Confirm Clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900 whitespace-nowrap cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={messages.length === 0 || isStreaming}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Chat</span>
            </button>
          )}
        </div>
      </div>

      {/* Warning banner if API key is not configured on the server */}
      {!apiKeyConfigured && (
        <div className="mx-6 mt-4 p-3.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Gemini API Key Not Detected:</span> Set{' '}
            <code className="font-mono">GEMINI_API_KEY</code> in the environment Secrets panel (or{' '}
            <code className="font-mono">.env</code> locally) to enable live Gemini agent reasoning.
          </div>
        </div>
      )}

      {/* Messages Viewport */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {loadingMessages ? (
            <div className="space-y-4">
              <div className="h-16 rounded-xl bg-zinc-100 dark:bg-zinc-900 animate-pulse" />
              <div className="h-28 rounded-xl bg-zinc-100 dark:bg-zinc-900 animate-pulse" />
            </div>
          ) : messages.length === 0 && !isStreaming ? (
            <div className="py-10">
              <div className="max-w-xl mb-8">
                <h2 className="text-2xl font-display font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight mb-2">
                  Gemini + Google ADK Multi-Agent Workbench
                </h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Ask questions, run calculations, search the web or local knowledge documents, convert units, or save persistent preferences. The coordinator automatically delegates to specialist agents when helpful.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => onSendMessage(item.prompt)}
                    className="group text-left p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-blue-500/60 dark:hover:border-blue-500/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {item.title}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-zinc-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors shrink-0" />
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2 mb-2">
                      {item.prompt}
                    </p>
                    <div className="text-[11px] text-zinc-400 dark:text-zinc-500">
                      {item.hint}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[88%] rounded-xl px-4 py-3.5 ${
                      isUser
                        ? 'bg-blue-600 text-white'
                        : 'w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100'
                    }`}
                  >
                    {!isUser && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-2.5 tabular-nums">
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">
                          {agents.find((a) => a.id === msg.agentName)?.name || msg.agentName || 'Assistant'}
                        </span>
                        {msg.model && (
                          <>
                            <span>·</span>
                            <span>{msg.model}</span>
                          </>
                        )}
                        {typeof msg.latencyMs === 'number' && (
                          <>
                            <span>·</span>
                            <span>{msg.latencyMs} ms</span>
                          </>
                        )}
                        {msg.tokenUsage?.totalTokens ? (
                          <>
                            <span>·</span>
                            <span>{msg.tokenUsage.totalTokens} tokens</span>
                          </>
                        ) : null}
                      </div>
                    )}

                    {!isUser && msg.delegations && msg.delegations.length > 0 && (
                      <div className="mb-3 px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300">
                        {msg.delegations.map((d, i) => (
                          <div key={i} className="flex items-center gap-1.5">
                            <span className="font-medium">Delegated:</span>
                            <span>{d.fromAgent.replace('_', ' ')}</span>
                            <ArrowRight className="w-3 h-3" />
                            <span className="font-medium text-blue-600 dark:text-blue-400">
                              {d.toAgent.replace('_', ' ')}
                            </span>
                            <span className="text-zinc-400 dark:text-zinc-500">({d.reason})</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {!isUser && msg.toolCalls && msg.toolCalls.length > 0 && (
                      <ToolTraceList tools={msg.toolCalls} />
                    )}

                    {isUser ? (
                      <div className="text-[15px] leading-relaxed whitespace-pre-wrap">{msg.content}</div>
                    ) : (
                      <MarkdownRenderer content={msg.content} />
                    )}

                    {!isUser && <GroundingSourcesList sources={msg.groundingSources} />}
                  </div>
                </div>
              );
            })
          )}

          {/* Live Streaming Assistant Response */}
          {isStreaming && (
            <div className="flex justify-start">
              <div className="w-full max-w-[88%] rounded-xl px-4 py-3.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-2.5">
                  <Loader2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin" />
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    {streamingAgent || 'Reasoning'}
                  </span>
                  <span>·</span>
                  <span>Streaming response</span>
                </div>

                {streamingDelegations.length > 0 && (
                  <div className="mb-3 px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300">
                    {streamingDelegations.map((d, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <span className="font-medium">Delegated:</span>
                        <span>{d.fromAgent.replace('_', ' ')}</span>
                        <ArrowRight className="w-3 h-3" />
                        <span className="font-medium text-blue-600 dark:text-blue-400">
                          {d.toAgentName || d.toAgent}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {streamingTools.length > 0 && <ToolTraceList tools={streamingTools} />}

                {streamingText ? (
                  <MarkdownRenderer content={streamingText} />
                ) : (
                  <p className="text-sm text-zinc-400 dark:text-zinc-500">
                    Evaluating intent and orchestrating tools...
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Error Banner with Retry */}
          {streamingError && (
            <div className="p-4 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-900 dark:text-red-200 flex items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold mb-0.5">Agent Request Failed</div>
                  <p className="text-xs leading-relaxed opacity-90">{streamingError}</p>
                </div>
              </div>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={onRetryLast}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 sm:px-6 py-3.5 shrink-0">
        <form onSubmit={handleSubmit} className="max-w-3xl mx-auto">
          <div className="flex items-end gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-transparent">
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask a question, request a calculation, search docs, or test multi-agent delegation..."
              className="flex-1 resize-none bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none max-h-40 py-1"
              disabled={isStreaming}
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-900 dark:bg-zinc-200 dark:hover:bg-white text-white dark:text-zinc-900 text-xs font-medium shrink-0 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-medium shrink-0 transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400 dark:text-zinc-500 px-1">
            <span>Enter to send · Shift + Enter for new line</span>
            <span>Session persisted to SQLite</span>
          </div>
        </form>
      </div>
    </div>
  );
};
