import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import type { AgentProfile, DashboardData, ToolInfo } from '../types';

interface DashboardPageProps {
  agents: AgentProfile[];
  tools: ToolInfo[];
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ agents, tools }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Agent System Overview
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Real-time operational health, Gemini model configuration, tool execution telemetry, and agent roster.
            </p>
          </div>
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Metrics</span>
          </button>
        </div>

        {error && (
          <div className="p-4 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        {data?.ephemeralDbWarning && (
          <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
            <span className="font-semibold">Ephemeral Storage Notice:</span> Running on Vercel without a PostgreSQL{' '}
            <code className="font-mono">DATABASE_URL</code>. Configure <code className="font-mono">DATABASE_URL</code> in Vercel Environment Variables for durable production persistence.
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">Agent Health & Status</div>
            <div className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              {loading ? '...' : data?.apiKeyConfigured ? 'Operational' : 'Key Required'}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 truncate">
              {data?.model || 'gemini-4-hydrogen'} · {data?.database || 'sqlite'}
            </div>
          </div>

          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">Conversations</div>
            <div className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {loading ? '...' : data?.metrics.conversations ?? 0}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">
              {data?.metrics.messages ?? 0} total messages stored
            </div>
          </div>

          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">Tool Executions</div>
            <div className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {loading ? '...' : data?.metrics.toolExecutions ?? 0}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">
              {data?.metrics.toolSuccessRate ?? 100}% success · {data?.enabledToolsCount ?? tools.length}/{data?.totalToolsCount ?? tools.length} tools enabled
            </div>
          </div>

          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">Avg Response Latency</div>
            <div className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {loading ? '...' : `${data?.metrics.avgResponseLatencyMs ?? 0} ms`}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">
              {data?.metrics.memories ?? 0} memories · {data?.metrics.knowledgeDocs ?? 0} docs
            </div>
          </div>
        </div>

        {/* Multi-Agent Roster & Callable Tools */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
              ADK Multi-Agent Architecture
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
              Orchestration mode: {data?.multiAgentEnabled ? 'Automatic Specialist Delegation Enabled' : 'Single Agent Mode'}
            </p>
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {agents.map((agent) => (
                <div key={agent.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {agent.name}
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">{agent.role}</span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">{agent.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
              Callable Tools Registry
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
              Registered function declarations exposed to Gemini agents
            </p>
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {tools.map((tool) => (
                <div key={tool.name} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {tool.label}{' '}
                      <span className="font-mono text-xs text-zinc-400 dark:text-zinc-500">
                        ({tool.name})
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">{tool.description}</p>
                  </div>
                  <span
                    className={`text-xs font-medium shrink-0 ${
                      tool.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  >
                    {tool.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Recent Activity */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Recent Tool Activity
            </h2>
          </div>
          {!data || data.recentToolLogs.length === 0 ? (
            <div className="p-6 text-sm text-zinc-500 dark:text-zinc-400">
              No tool executions recorded yet. Ask the agent a math, timezone, web search, or knowledge question to see live traces here.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
                <thead className="bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Tool</th>
                    <th className="px-4 py-2.5 text-left font-medium">Agent</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Latency</th>
                    <th className="px-4 py-2.5 text-right font-medium">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {data.recentToolLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-950/60">
                      <td className="px-4 py-2.5 font-mono text-xs text-zinc-900 dark:text-zinc-100">
                        {log.tool_name}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
                        {log.agent_name}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <span
                          className={
                            log.status === 'success'
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : 'text-red-600 dark:text-red-400 font-medium'
                          }
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                        {log.latency_ms} ms
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {new Date(log.created_at).toLocaleTimeString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
