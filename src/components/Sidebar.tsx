import React from 'react';
import {
  Activity,
  BookOpen,
  Brain,
  CheckCircle2,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Settings,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { AgentId, AgentProfile, Conversation, NavSection, ToolInfo } from '../types';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  agents: AgentProfile[];
  selectedAgentId: AgentId | 'auto';
  onSelectAgent: (agentId: AgentId | 'auto') => void;
  tools: ToolInfo[];
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'chat', label: 'Agent Chat', icon: MessageSquare },
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
  { id: 'memory', label: 'Long-Term Memory', icon: Brain },
  { id: 'observability', label: 'Observability', icon: Activity },
  { id: 'evaluations', label: 'Evaluations', icon: CheckCircle2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  activeSection,
  onSelectSection,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  agents,
  selectedAgentId,
  onSelectAgent,
  tools,
}) => {
  const enabledToolsCount = tools.filter((t) => t.enabled).length;

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[272px] flex flex-col border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 transition-transform duration-200 lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 h-14 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <span className="font-display font-bold text-base tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
            Gemini ADK Studio
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <button
            type="button"
            onClick={() => {
              onNewConversation();
              onSelectSection('chat');
              onClose();
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Conversation</span>
          </button>
        </div>

        <nav className="px-3 py-2.5 space-y-0.5 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  onClose();
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-zinc-100 dark:bg-zinc-900 text-blue-600 dark:text-blue-400'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-3 py-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <label
            htmlFor="sidebar-agent-select"
            className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5"
          >
            Active Agent Mode
          </label>
          <select
            id="sidebar-agent-select"
            value={selectedAgentId}
            onChange={(e) => onSelectAgent(e.target.value as AgentId | 'auto')}
            className="w-full px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="auto">Auto-Orchestrate (Multi-Agent)</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <div className="mt-2 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span className="tabular-nums">{enabledToolsCount} of {tools.length} tools active</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-3">
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Conversation History
            </span>
            <span className="text-xs text-zinc-400 dark:text-zinc-500 tabular-nums">
              {conversations.length}
            </span>
          </div>
          {conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-zinc-400 dark:text-zinc-500">
              No saved sessions yet. Start a conversation to create one.
            </p>
          ) : (
            <ul className="space-y-1">
              {conversations.map((convo) => {
                const isSelected = convo.id === activeConversationId && activeSection === 'chat';
                return (
                  <li
                    key={convo.id}
                    className={`group flex items-center justify-between rounded-lg transition-colors ${
                      isSelected
                        ? 'bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectConversation(convo.id);
                        onSelectSection('chat');
                        onClose();
                      }}
                      className="flex-1 min-w-0 text-left px-2.5 py-2 cursor-pointer"
                    >
                      <div className="text-sm font-medium truncate">{convo.title}</div>
                      <div className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                        {convo.message_count} msgs · {convo.agent_id.replace('_', ' ')}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteConversation(convo.id)}
                      className="p-2 mr-1 rounded text-zinc-400 hover:text-red-600 dark:hover:text-red-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                      aria-label={`Delete ${convo.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
};
