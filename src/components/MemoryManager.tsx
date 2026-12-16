import { useState } from 'react';
import {
  Check,
  Edit3,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { FinancialMemoryItem, MemoryCategory } from '../types/finance';
import { SUPPORTED_CURRENCIES } from '../utils/currencies';
import { formatMoney } from '../utils/formatters';

interface MemoryManagerProps {
  memories: FinancialMemoryItem[];
  currency: string;
  compact?: boolean;
  onAddMemory: (item: Omit<FinancialMemoryItem, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdateMemory: (id: string, updates: Partial<FinancialMemoryItem>) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  goal: 'Financial Goal',
  recurring_expense: 'Recurring Expense',
  preference: 'Spending Preference',
  obligation: 'Upcoming Obligation',
};

export function MemoryManager({
  memories,
  currency,
  compact = false,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
}: MemoryManagerProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [memError, setMemError] = useState<string | null>(null);

  const [category, setCategory] = useState<MemoryCategory>('goal');
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [amount, setAmount] = useState('');
  const [itemCurrency, setItemCurrency] = useState(currency);
  const [dueDate, setDueDate] = useState('');

  const [editTitle, setEditTitle] = useState('');
  const [editDetail, setEditDetail] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('goal');
  const [editAmount, setEditAmount] = useState('');
  const [editCurrency, setEditCurrency] = useState(currency);
  const [editDueDate, setEditDueDate] = useState('');

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !detail.trim() || busy) return;
    setMemError(null);
    setBusy(true);
    try {
      await onAddMemory({
        category,
        title: title.trim(),
        detail: detail.trim(),
        amount: amount ? Number(amount) : undefined,
        currency: itemCurrency || currency,
        dueDate: dueDate || undefined,
        approved: true,
        isDemo: false,
      });
      setTitle('');
      setDetail('');
      setAmount('');
      setDueDate('');
      setShowAdd(false);
    } catch (err) {
      setMemError(err instanceof Error ? err.message : 'Failed to add memory.');
    } finally {
      setBusy(false);
    }
  }

  function startEdit(item: FinancialMemoryItem) {
    setMemError(null);
    setEditingId(item.id);
    setEditCategory(item.category);
    setEditTitle(item.title);
    setEditDetail(item.detail);
    setEditAmount(item.amount !== undefined ? String(item.amount) : '');
    setEditCurrency(item.currency || currency);
    setEditDueDate(item.dueDate || '');
  }

  async function saveEdit(id: string) {
    if (!editTitle.trim() || !editDetail.trim() || busy) return;
    setMemError(null);
    setBusy(true);
    try {
      await onUpdateMemory(id, {
        category: editCategory,
        title: editTitle.trim(),
        detail: editDetail.trim(),
        amount: editAmount ? Number(editAmount) : undefined,
        currency: editCurrency || currency,
        dueDate: editDueDate || undefined,
      });
      setEditingId(null);
    } catch (err) {
      setMemError(err instanceof Error ? err.message : 'Failed to update memory.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleApproved(id: string, approved: boolean) {
    if (busy) return;
    setMemError(null);
    setBusy(true);
    try {
      await onUpdateMemory(id, { approved });
    } catch (err) {
      setMemError(err instanceof Error ? err.message : 'Failed to toggle memory.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    if (busy) return;
    setMemError(null);
    setBusy(true);
    try {
      await onDeleteMemory(id);
    } catch (err) {
      setMemError(err instanceof Error ? err.message : 'Failed to delete memory.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#10B981] shrink-0" />
          <span className="text-xs font-semibold text-[#0A0F1E]">
            Personal Financial Memory ({memories.filter((m) => m.approved).length} active)
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0A0F1E] transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add</span>
        </button>
      </div>

      {memError && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          {memError}
        </p>
      )}

      {showAdd && (
        <form
          onSubmit={(e) => void handleAdd(e)}
          className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryCategory)}
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-[#0A0F1E]"
            >
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (e.g. Europe flight fund)"
              required
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-[#0A0F1E]"
            />
          </div>
          <input
            type="text"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder="Details or rule for BioSpend AI..."
            required
            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-[#0A0F1E]"
          />
          <div className="grid grid-cols-3 gap-2">
            <select
              value={itemCurrency}
              onChange={(e) => setItemCurrency(e.target.value)}
              aria-label="Memory currency"
              className="px-2 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
            <input
              type="number"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={`Amount (${itemCurrency})`}
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
            />
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3 py-1.5 rounded-lg text-xs text-slate-600 hover:bg-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-lg bg-[#0A0F1E] text-white text-xs font-semibold"
            >
              Save Memory
            </button>
          </div>
        </form>
      )}

      {memories.length === 0 ? (
        <p className="text-xs text-slate-500 py-4">
          No stored financial memories yet. Add goals, recurring expenses, preferences, or obligations so BioSpend AI remembers them across conversations.
        </p>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
          {memories.map((item) => {
            const isEditing = editingId === item.id;
            return (
              <div key={item.id} className={compact ? 'p-3' : 'p-4'}>
                {isEditing ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                      >
                        {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                    <input
                      type="text"
                      value={editDetail}
                      onChange={(e) => setEditDetail(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={editCurrency}
                        onChange={(e) => setEditCurrency(e.target.value)}
                        aria-label="Edit memory currency"
                        className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                      >
                        {SUPPORTED_CURRENCIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        value={editAmount}
                        onChange={(e) => setEditAmount(e.target.value)}
                        placeholder="Amount"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono"
                      />
                      <input
                        type="date"
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1.5 text-slate-500 hover:text-slate-700"
                        aria-label="Cancel edit"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveEdit(item.id)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#0A0F1E] text-white text-xs font-medium"
                      >
                        <Check className="w-3.5 h-3.5 text-[#BEF264]" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-medium text-[#059669]">
                          {CATEGORY_LABELS[item.category]}
                        </span>
                        {item.amount !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-[#0A0F1E]">
                              {formatMoney(item.amount, item.currency || currency)} {item.currency || currency}
                            </span>
                          </>
                        )}
                        {item.dueDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{item.dueDate}</span>
                          </>
                        )}
                        {item.isDemo && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Sample</span>
                          </>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm font-semibold text-[#0A0F1E] mt-0.5">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                        {item.detail}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <label className="flex items-center gap-1 text-[11px] text-slate-500 mr-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.approved}
                          disabled={busy}
                          onChange={(e) =>
                            void handleToggleApproved(item.id, e.target.checked)
                          }
                          aria-label={`Use ${item.title} in AI context`}
                          className="w-3.5 h-3.5 accent-[#0A0F1E]"
                        />
                        {!compact && <span>Active</span>}
                      </label>
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        disabled={busy}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#0A0F1E] hover:bg-slate-100 disabled:opacity-40"
                        aria-label={`Edit ${item.title}`}
                        title="Edit memory"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        disabled={busy}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                        aria-label={`Delete ${item.title}`}
                        title="Delete memory"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
