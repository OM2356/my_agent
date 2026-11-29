import React, { useState } from 'react';
import { Check, Download, Trash2 } from 'lucide-react';
import type { AppSettings, ToolInfo } from '../types';

interface SettingsPageProps {
  settings: AppSettings;
  apiKeyConfigured: boolean;
  tools: ToolInfo[];
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onClearAllConversations: () => Promise<void>;
  onClearAllMemories: () => Promise<void>;
  onExportActiveConversation: () => void;
  hasActiveConversation: boolean;
}

const GEMINI_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen (Recommended Fast Reasoning)' },
  { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite (Lightweight & Low Latency)' },
  { id: 'gemini-flash-latest', label: 'gemini-flash-latest (ADK Starter Alias)' },
  { id: 'gemini-4-neon', label: 'gemini-4-neon (Complex STEM & Coding — Paid Tier)' },
  { id: 'gemini-4-carbon', label: 'gemini-4-carbon (Deep Architecture & Proof — Paid Tier)' },
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  apiKeyConfigured,
  tools,
  onUpdateSettings,
  onClearAllConversations,
  onClearAllMemories,
  onExportActiveConversation,
  hasActiveConversation,
}) => {
  const [customInstructions, setCustomInstructions] = useState(settings.systemInstructionSuffix);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'conversations' | 'memories' | null>(null);

  const flashSaved = (msg: string) => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 2200);
  };

  const toggleTool = async (toolName: string) => {
    const exists = settings.enabledTools.includes(toolName);
    const updated = exists
      ? settings.enabledTools.filter((t) => t !== toolName)
      : [...settings.enabledTools, toolName];
    await onUpdateSettings({ enabledTools: updated });
    flashSaved('Tool settings updated.');
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Agent & Workspace Settings
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Configure Gemini model selection, multi-agent delegation, callable tools, memory, and theme.
            </p>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="w-3.5 h-3.5" />
              <span>{savedNotice}</span>
            </span>
          )}
        </div>

        {/* API Configuration Status (Read-Only) */}
        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Server API Configuration Status
            </h2>
            <span
              className={`text-xs font-semibold ${
                apiKeyConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {apiKeyConfigured ? 'API Key Active' : 'GOOGLE_API_KEY Not Detected'}
            </span>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
            API credentials (<code className="font-mono">GOOGLE_API_KEY</code> / <code className="font-mono">GEMINI_API_KEY</code>) are managed strictly on the server via environment variables (Vercel Environment Variables, AI Studio Secrets, or local{' '}
            <code className="font-mono">.env</code>) and are never exposed to the browser.
          </p>
        </div>

        {/* Model & Agent Behavior */}
        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-5">
          <div>
            <label
              htmlFor="settings-model-select"
              className="block text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1.5"
            >
              Gemini Reasoning Model
            </label>
            <select
              id="settings-model-select"
              value={settings.geminiModel}
              onChange={async (e) => {
                await onUpdateSettings({ geminiModel: e.target.value });
                flashSaved('Model updated.');
              }}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
            >
              {GEMINI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  Multi-Agent Delegation
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Allow General Assistant to delegate to Research, Coding, and Math specialists.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.multiAgentEnabled}
                onChange={async (e) => {
                  await onUpdateSettings({ multiAgentEnabled: e.target.checked });
                  flashSaved('Orchestration setting saved.');
                }}
                className="mt-1 h-4 w-4 accent-blue-600"
              />
            </label>

            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  Long-Term Persistent Memory
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Inject stored user preferences and facts into agent context across sessions.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.memoryEnabled}
                onChange={async (e) => {
                  await onUpdateSettings({ memoryEnabled: e.target.checked });
                  flashSaved('Memory setting saved.');
                }}
                className="mt-1 h-4 w-4 accent-blue-600"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <label
              htmlFor="custom-instructions"
              className="block text-sm font-medium text-zinc-900 dark:text-zinc-100 mb-1"
            >
              Custom System Instruction Suffix
            </label>
            <textarea
              id="custom-instructions"
              rows={3}
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="Optional workspace guidance appended to the agent's system prompt..."
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
            />
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={async () => {
                  await onUpdateSettings({ systemInstructionSuffix: customInstructions });
                  flashSaved('Instructions saved.');
                }}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
              >
                Save Instructions
              </button>
            </div>
          </div>
        </div>

        {/* Tool Enable / Disable Controls */}
        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Callable Tools Controls
          </h2>
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {tools.map((tool) => {
              const checked = settings.enabledTools.includes(tool.name);
              return (
                <label
                  key={tool.name}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {tool.label}{' '}
                      <span className="font-mono text-xs text-zinc-400">({tool.name})</span>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">{tool.description}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleTool(tool.name)}
                    className="h-4 w-4 accent-blue-600 shrink-0"
                  />
                </label>
              );
            })}
          </div>
        </div>

        {/* Theme & Data Management */}
        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Interface Theme
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Switch between light and dark workspace appearances.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
              {(['light', 'dark'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={async () => {
                    await onUpdateSettings({ theme: mode });
                    flashSaved(`Theme set to ${mode}.`);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize cursor-pointer ${
                    settings.theme === mode
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!hasActiveConversation}
              onClick={onExportActiveConversation}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Current Conversation</span>
            </button>

            {confirmAction === 'memories' ? (
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onClearAllMemories();
                    setConfirmAction(null);
                    flashSaved('All stored memories cleared.');
                  }}
                  className="px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-medium cursor-pointer"
                >
                  Confirm Delete Memories
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAction('memories')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Stored Memory</span>
              </button>
            )}

            {confirmAction === 'conversations' ? (
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onClearAllConversations();
                    setConfirmAction(null);
                    flashSaved('All conversations cleared.');
                  }}
                  className="px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-medium cursor-pointer"
                >
                  Confirm Delete Conversations
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAction('conversations')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All Conversations</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
