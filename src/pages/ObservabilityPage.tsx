import React, { useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { api } from '../services/api';
import type { AgentLogItem, ToolLogItem } from '../types';

export const ObservabilityPage: React.FC = () => {
  const [tab, setTab] = useState<'tools' | 'agents'>('tools');
  const [toolLogs, setToolLogs] = useState<ToolLogItem[]>([]);
  const [agentLogs, setAgentLogs] = useState<AgentLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const res = await api.getLogs(100);
      setToolLogs(res.toolLogs);
      setAgentLogs(res.agentLogs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const q = search.trim().toLowerCase();
  const filteredTools = toolLogs.filter(
    (l) =>
      !q ||
      l.tool_name.toLowerCase().includes(q) ||
      l.agent_name.toLowerCase().includes(q) ||
      l.status.toLowerCase().includes(q)
  );
  const filteredAgents = agentLogs.filter(
    (l) =>
      !q ||
      l.agent_name.toLowerCase().includes(q) ||
      l.event_type.toLowerCase().includes(q) ||
      l.message.toLowerCase().includes(q)
  );

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Observability & Structured Logs
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Inspect tool execution latency, arguments, outputs, agent delegations, and error traces.
            </p>
          </div>
          <button
            type="button"
            onClick={loadLogs}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Logs</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setTab('tools')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                tab === 'tools'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Tool Execution Logs ({toolLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('agents')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                tab === 'agents'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Agent Event Logs ({agentLogs.length})
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter logs..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          {tab === 'tools' ? (
            filteredTools.length === 0 ? (
              <div className="p-6 text-sm text-zinc-500 dark:text-zinc-400">
                No tool execution logs recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {filteredTools.map((log) => {
                  const open = expandedId === log.id;
                  return (
                    <div key={log.id} className="text-xs">
                      <button
                        type="button"
                        onClick={() => setExpandedId(open ? null : log.id)}
                        className="w-full px-4 py-3 flex items-center justify-between gap-4 text-left hover:bg-zinc-50 dark:hover:bg-zinc-950/50 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {log.tool_name}
                          </span>
                          <span className="text-zinc-400">·</span>
                          <span className="text-zinc-600 dark:text-zinc-400">{log.agent_name}</span>
                          <span className="text-zinc-400">·</span>
                          <span
                            className={
                              log.status === 'success'
                                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                : 'text-red-600 dark:text-red-400 font-medium'
                            }
                          >
                            {log.status}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                          <span>{log.latency_ms} ms</span>
                          <span>{new Date(log.created_at).toLocaleTimeString()}</span>
                        </div>
                      </button>
                      {open && (
                        <div className="px-4 pb-3 pt-1 bg-zinc-50 dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-[11px]">
                          <div>
                            <div className="text-zinc-500 mb-1">Input Arguments</div>
                            <pre className="p-2.5 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
                              {JSON.stringify(log.args, null, 2)}
                            </pre>
                          </div>
                          <div>
                            <div className="text-zinc-500 mb-1">
                              {log.error_message ? 'Error' : 'Output Result'}
                            </div>
                            <pre className="p-2.5 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
                              {log.error_message || JSON.stringify(log.result, null, 2)}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : filteredAgents.length === 0 ? (
            <div className="p-6 text-sm text-zinc-500 dark:text-zinc-400">
              No structured agent event logs recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {filteredAgents.map((log) => (
                <div key={log.id} className="px-4 py-3 text-xs flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono font-semibold uppercase ${
                          log.level === 'error'
                            ? 'text-red-600 dark:text-red-400'
                            : log.level === 'warn'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {log.level}
                      </span>
                      <span className="text-zinc-400">·</span>
                      <span className="font-mono text-zinc-800 dark:text-zinc-200">{log.event_type}</span>
                      <span className="text-zinc-400">·</span>
                      <span className="text-zinc-500 dark:text-zinc-400">{log.agent_name}</span>
                    </div>
                    <p className="text-zinc-700 dark:text-zinc-300">{log.message}</p>
                  </div>
                  <span className="font-mono text-zinc-400 tabular-nums shrink-0">
                    {new Date(log.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
