import React, { useEffect, useState } from 'react';
import { Check, Edit2, Plus, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import type { MemoryItem } from '../types';

export const MemoryPage: React.FC = () => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [category, setCategory] = useState('preference');
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const [importance, setImportance] = useState(3);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState('preference');
  const [editKey, setEditKey] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editImportance, setEditImportance] = useState(3);

  const loadMemories = async () => {
    setLoading(true);
    try {
      const res = await api.listMemories();
      setMemories(res.memories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load memories');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMemories();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim() || !value.trim()) return;
    setError(null);
    try {
      await api.createMemory({
        category,
        key: key.trim(),
        value: value.trim(),
        importance,
      });
      setKey('');
      setValue('');
      setImportance(3);
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create memory');
    }
  };

  const startEdit = (m: MemoryItem) => {
    setEditingId(m.id);
    setEditCategory(m.category);
    setEditKey(m.key);
    setEditValue(m.value);
    setEditImportance(m.importance);
  };

  const handleSaveEdit = async (id: string) => {
    try {
      await api.updateMemory(id, {
        category: editCategory,
        key: editKey.trim(),
        value: editValue.trim(),
        importance: editImportance,
      });
      setEditingId(null);
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update memory');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteMemory(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete memory');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Long-Term Persistent Memory
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            View, edit, or delete user preferences and durable facts persisted across sessions in SQLite.
          </p>
        </div>

        {error && (
          <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        <form
          onSubmit={handleCreate}
          className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3"
        >
          <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Add Memory Entry
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
            >
              <option value="preference">preference</option>
              <option value="fact">fact</option>
              <option value="project">project</option>
              <option value="constraint">constraint</option>
            </select>
            <input
              type="text"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Key (e.g. preferred_stack)"
              required
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
            />
            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Value (e.g. Python FastAPI + React)"
              required
              className="sm:col-span-2 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <span>Importance (1–5):</span>
              <input
                type="number"
                min={1}
                max={5}
                value={importance}
                onChange={(e) => setImportance(Number(e.target.value))}
                className="w-16 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 tabular-nums"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Store Memory</span>
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          {loading ? (
            <div className="p-6 text-sm text-zinc-500">Loading stored memories...</div>
          ) : memories.length === 0 ? (
            <div className="p-6 text-sm text-zinc-500 dark:text-zinc-400">
              No long-term memories stored yet. Add one above or ask the agent to remember a preference during chat.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {memories.map((m) => (
                <div key={m.id} className="p-4">
                  {editingId === m.id ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <select
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value)}
                          className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm"
                        >
                          <option value="preference">preference</option>
                          <option value="fact">fact</option>
                          <option value="project">project</option>
                          <option value="constraint">constraint</option>
                        </select>
                        <input
                          type="text"
                          value={editKey}
                          onChange={(e) => setEditKey(e.target.value)}
                          className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm"
                        />
                        <input
                          type="text"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          className="sm:col-span-2 px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-sm"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={editImportance}
                          onChange={(e) => setEditImportance(Number(e.target.value))}
                          className="w-14 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(m.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-blue-600 text-white text-xs cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 text-xs cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {m.key}: <span className="font-normal text-zinc-700 dark:text-zinc-300">{m.value}</span>
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                          {m.category} · importance {m.importance}/5 · updated {new Date(m.updated_at).toLocaleString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(m)}
                          className="p-1.5 rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                          aria-label={`Edit ${m.key}`}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(m.id)}
                          className="p-1.5 rounded text-zinc-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          aria-label={`Delete ${m.key}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
