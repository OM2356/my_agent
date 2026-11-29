import React, { useEffect, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { api } from '../services/api';
import type { EvalCase, EvalResult } from '../types';

export const EvaluationsPage: React.FC = () => {
  const [cases, setCases] = useState<EvalCase[]>([]);
  const [results, setResults] = useState<EvalResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [runningCaseId, setRunningCaseId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await api.getEvaluations();
      setCases(res.cases);
      setResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load evaluation data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRunAll = async () => {
    setRunning(true);
    setRunningCaseId(null);
    setError(null);
    try {
      await api.runEvaluations();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation run failed');
    } finally {
      setRunning(false);
    }
  };

  const handleRunSingle = async (caseId: string) => {
    setRunning(true);
    setRunningCaseId(caseId);
    setError(null);
    try {
      await api.runEvaluations([caseId]);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation case failed');
    } finally {
      setRunning(false);
      setRunningCaseId(null);
    }
  };

  const passCount = results.filter((r) => r.passed).length;
  const avgScore =
    results.length > 0
      ? (results.reduce((acc, r) => acc + r.overallScore, 0) / results.length).toFixed(2)
      : '0.00';

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Agent Quality & Evaluation Suite
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Executes live multi-turn test cases against Gemini + Tools and scores correctness, relevance, helpfulness, tool usage, context retention, and safety.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunAll}
            disabled={running}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            {running && !runningCaseId ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>{running && !runningCaseId ? 'Running Suite...' : 'Run Full Evaluation Suite'}</span>
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        {/* Evaluation Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Total Recorded Runs</div>
            <div className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums mt-1">
              {results.length}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Pass Rate</div>
            <div className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums mt-1">
              {results.length > 0 ? `${Math.round((passCount / results.length) * 100)}%` : '—'}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Mean Rubric Score (1–5)</div>
            <div className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums mt-1">
              {results.length > 0 ? `${avgScore} / 5.0` : '—'}
            </div>
          </div>
        </div>

        {/* Benchmark Cases */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
            Configured Evaluation Test Cases ({cases.length})
          </h2>
          {loading ? (
            <div className="text-sm text-zinc-500">Loading test cases...</div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {cases.map((c) => (
                <div key={c.id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 max-w-2xl">
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {c.title}{' '}
                      <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                        · {c.category}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 font-mono">{c.prompt}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{c.expectation}</p>
                  </div>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => handleRunSingle(c.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    {runningCaseId === c.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>Run Case</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Results History */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Evaluation Results History
            </h2>
          </div>
          {results.length === 0 ? (
            <div className="p-6 text-sm text-zinc-500 dark:text-zinc-400">
              No evaluation runs executed yet. Click &quot;Run Full Evaluation Suite&quot; to test the live agent.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {results.map((r) => (
                <div key={r.id} className="p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {r.caseTitle}
                      </span>
                      <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        · {r.category} · {r.agentUsed} · {r.latencyMs} ms
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs tabular-nums">
                      <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {r.overallScore.toFixed(2)} / 5.0
                      </span>
                      <span
                        className={`font-semibold ${
                          r.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {r.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                    <div>Correct: {r.scores.correctness}/5</div>
                    <div>Relevant: {r.scores.relevance}/5</div>
                    <div>Helpful: {r.scores.helpfulness}/5</div>
                    <div>Tools: {r.scores.toolUsage}/5</div>
                    <div>Context: {r.scores.contextRetention}/5</div>
                    <div>Safety: {r.scores.safety}/5</div>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300">{r.notes}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
