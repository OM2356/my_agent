import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, Moon, Sun } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { ChatPage } from './pages/ChatPage';
import { DashboardPage } from './pages/DashboardPage';
import { KnowledgePage } from './pages/KnowledgePage';
import { MemoryPage } from './pages/MemoryPage';
import { ObservabilityPage } from './pages/ObservabilityPage';
import { EvaluationsPage } from './pages/EvaluationsPage';
import { SettingsPage } from './pages/SettingsPage';
import { api, streamChat } from './services/api';
import type {
  AgentId,
  AgentProfile,
  AppSettings,
  ChatMessage,
  Conversation,
  DelegationRecord,
  NavSection,
  RecordedToolCall,
  ToolInfo,
} from './types';

const DEFAULT_SETTINGS: AppSettings = {
  geminiModel: 'gemini-4-hydrogen',
  multiAgentEnabled: true,
  memoryEnabled: true,
  autoSaveMemory: true,
  enabledTools: [],
  theme: 'light',
  systemInstructionSuffix: '',
};

const SECTION_TITLES: Record<NavSection, string> = {
  chat: 'Workspace / Agent Chat',
  dashboard: 'Workspace / Overview Dashboard',
  knowledge: 'Workspace / Knowledge Base',
  memory: 'Workspace / Long-Term Memory',
  observability: 'Workspace / Observability & Logs',
  evaluations: 'Workspace / Agent Evaluations',
  settings: 'Workspace / Settings',
};

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>('chat');
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [apiKeyConfigured, setApiKeyConfigured] = useState(true);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId | 'auto'>('auto');

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingAgent, setStreamingAgent] = useState('');
  const [streamingTools, setStreamingTools] = useState<RecordedToolCall[]>([]);
  const [streamingDelegations, setStreamingDelegations] = useState<DelegationRecord[]>([]);
  const [streamingError, setStreamingError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  const loadConversationMessages = useCallback(async (id: string) => {
    setLoadingMessages(true);
    setStreamingError(null);
    try {
      const res = await api.getConversation(id);
      setMessages(res.messages);
    } catch {
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const refreshConversations = useCallback(async () => {
    const res = await api.listConversations();
    setConversations(res.conversations);
    return res.conversations;
  }, []);

  const refreshCatalogAndSettings = useCallback(async () => {
    const [catalogRes, settingsRes] = await Promise.all([api.getCatalog(), api.getSettings()]);
    setAgents(catalogRes.agents);
    setTools(catalogRes.tools);
    setSettings(settingsRes.settings);
    setApiKeyConfigured(settingsRes.apiKeyConfigured);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await refreshCatalogAndSettings();
        const convos = await refreshConversations();
        if (!mounted) return;
        if (convos.length > 0) {
          setActiveConversationId(convos[0].id);
          await loadConversationMessages(convos[0].id);
        } else {
          const created = await api.createConversation('New Conversation', 'general_assistant');
          if (!mounted) return;
          setConversations([created.conversation]);
          setActiveConversationId(created.conversation.id);
          setMessages([]);
        }
      } catch {
        // Initial boot error handled gracefully
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadConversationMessages, refreshCatalogAndSettings, refreshConversations]);

  const handleNewConversation = async () => {
    const agent = selectedAgentId === 'auto' ? 'general_assistant' : selectedAgentId;
    const res = await api.createConversation('New Conversation', agent);
    setConversations((prev) => [res.conversation, ...prev]);
    setActiveConversationId(res.conversation.id);
    setMessages([]);
    setStreamingError(null);
  };

  const handleSelectConversation = async (id: string) => {
    setActiveConversationId(id);
    await loadConversationMessages(id);
  };

  const handleDeleteConversation = async (id: string) => {
    await api.deleteConversation(id);
    const remaining = conversations.filter((c) => c.id !== id);
    setConversations(remaining);
    if (activeConversationId === id) {
      if (remaining.length > 0) {
        setActiveConversationId(remaining[0].id);
        await loadConversationMessages(remaining[0].id);
      } else {
        const created = await api.createConversation('New Conversation', 'general_assistant');
        setConversations([created.conversation]);
        setActiveConversationId(created.conversation.id);
        setMessages([]);
      }
    }
  };

  const handleSendMessage = async (text: string) => {
    let targetConvoId = activeConversationId;
    if (!targetConvoId) {
      const created = await api.createConversation('New Conversation', 'general_assistant');
      targetConvoId = created.conversation.id;
      setConversations((prev) => [created.conversation, ...prev]);
      setActiveConversationId(targetConvoId);
    }

    const tempUserMsg: ChatMessage = {
      id: `local-${Date.now()}`,
      conversationId: targetConvoId,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setIsStreaming(true);
    setStreamingText('');
    setStreamingAgent('Initializing');
    setStreamingTools([]);
    setStreamingDelegations([]);
    setStreamingError(null);
    setLastFailedPrompt(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChat(
        {
          conversationId: targetConvoId,
          message: text,
          agentId: selectedAgentId === 'auto' ? undefined : selectedAgentId,
          model: settings.geminiModel,
        },
        {
          onAgentSelected: (d) => setStreamingAgent(d.agentName),
          onDelegation: (d) => setStreamingDelegations((prev) => [...prev, d]),
          onToolStart: (d) =>
            setStreamingTools((prev) => [
              ...prev,
              { id: d.id, name: d.name, args: d.args, ok: true, latencyMs: 0, running: true },
            ]),
          onToolResult: (d) =>
            setStreamingTools((prev) =>
              prev.map((t) =>
                t.id === d.id
                  ? { ...t, ok: d.ok, result: d.result, error: d.error, latencyMs: d.latencyMs, running: false }
                  : t
              )
            ),
          onChunk: (chunk) => setStreamingText((prev) => prev + chunk),
          onError: (err) => {
            setStreamingError(err);
            setLastFailedPrompt(text);
          },
        },
        controller.signal
      );

      await Promise.all([loadConversationMessages(targetConvoId), refreshConversations()]);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setStreamingError(err instanceof Error ? err.message : 'Failed to stream response');
        setLastFailedPrompt(text);
      }
    } finally {
      setIsStreaming(false);
      setStreamingText('');
      setStreamingTools([]);
      setStreamingDelegations([]);
      abortRef.current = null;
    }
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
  };

  const handleClearConversation = async () => {
    if (!activeConversationId) return;
    await api.clearConversation(activeConversationId);
    setMessages([]);
    await refreshConversations();
  };

  const handleExportConversation = async () => {
    if (!activeConversationId) return;
    const payload = await api.exportConversation(activeConversationId);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `adk-session-${activeConversationId.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    const res = await api.updateSettings(partial);
    setSettings(res.settings);
    const catalogRes = await api.getCatalog();
    setTools(catalogRes.tools);
  };

  const handleClearAllConversations = async () => {
    await api.clearAllConversations();
    const created = await api.createConversation('New Conversation', 'general_assistant');
    setConversations([created.conversation]);
    setActiveConversationId(created.conversation.id);
    setMessages([]);
  };

  const handleClearAllMemories = async () => {
    await api.clearAllMemories();
  };

  const activeConvo = conversations.find((c) => c.id === activeConversationId);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={handleSelectConversation}
        onNewConversation={handleNewConversation}
        onDeleteConversation={handleDeleteConversation}
        agents={agents}
        selectedAgentId={selectedAgentId}
        onSelectAgent={setSelectedAgentId}
        tools={tools}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb left, single quick action right */}
        <header className="h-14 px-4 sm:px-6 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="p-2 -ml-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 lg:hidden cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300 truncate">
              {SECTION_TITLES[activeSection]}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() =>
                handleUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900 whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="Toggle color theme"
            >
              {settings.theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5" />
                  <span>Light Mode</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" />
                  <span>Dark Mode</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-hidden">
          {activeSection === 'chat' && (
            <ChatPage
              conversationTitle={activeConvo?.title || 'New Conversation'}
              messages={messages}
              loadingMessages={loadingMessages}
              isStreaming={isStreaming}
              streamingText={streamingText}
              streamingAgent={streamingAgent}
              streamingTools={streamingTools}
              streamingDelegations={streamingDelegations}
              streamingError={streamingError}
              lastFailedPrompt={lastFailedPrompt}
              activeModel={settings.geminiModel}
              selectedAgentId={selectedAgentId}
              agents={agents}
              apiKeyConfigured={apiKeyConfigured}
              onSendMessage={handleSendMessage}
              onStopStreaming={handleStopStreaming}
              onRetryLast={() => {
                if (lastFailedPrompt) handleSendMessage(lastFailedPrompt);
              }}
              onClearConversation={handleClearConversation}
              onExportConversation={handleExportConversation}
            />
          )}
          {activeSection === 'dashboard' && <DashboardPage agents={agents} tools={tools} />}
          {activeSection === 'knowledge' && <KnowledgePage />}
          {activeSection === 'memory' && <MemoryPage />}
          {activeSection === 'observability' && <ObservabilityPage />}
          {activeSection === 'evaluations' && <EvaluationsPage />}
          {activeSection === 'settings' && (
            <SettingsPage
              settings={settings}
              apiKeyConfigured={apiKeyConfigured}
              tools={tools}
              onUpdateSettings={handleUpdateSettings}
              onClearAllConversations={handleClearAllConversations}
              onClearAllMemories={handleClearAllMemories}
              onExportActiveConversation={handleExportConversation}
              hasActiveConversation={Boolean(activeConversationId)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
