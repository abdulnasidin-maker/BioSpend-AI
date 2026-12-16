import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError } from '../services/api';
import type { FxStatePayload, Transaction } from '../types/finance';
import { convertAmount, SUPPORTED_CURRENCIES } from '../utils/currencies';
import {
  exportTransactionsCsv,
  formatMoney,
  formatShortDate,
} from '../utils/formatters';

interface TransactionsPageProps {
  transactions: Transaction[];
  currency: string;
  fx: FxStatePayload | null;
  onAddTransaction: (tx: Omit<Transaction, 'id' | 'isDemo'> & { allowDuplicate?: boolean }) => Promise<void>;
  onUpdateTransaction: (id: string, updates: Partial<Transaction>) => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
}

const CATEGORIES = [
  'Groceries',
  'Dining & Coffee',
  'Housing',
  'Utilities',
  'Subscriptions',
  'Transport',
  'Electronics',
  'Health & Fitness',
  'Shopping',
  'Salary',
  'Freelance',
  'Other',
];

export function TransactionsPage({
  transactions,
  currency,
  fx,
  onAddTransaction,
  onUpdateTransaction,
  onDeleteTransaction,
}: TransactionsPageProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'expense' | 'income' | 'upcoming'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [currencyFilter, setCurrencyFilter] = useState('all');
  const [originFilter, setOriginFilter] = useState<'all' | 'manual' | 'receipt' | 'bank_import' | 'demo'>('all');

  const [showModal, setShowModal] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<Transaction | null>(null);

  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formMerchant, setFormMerchant] = useState('');
  const [formCategory, setFormCategory] = useState('Groceries');
  const [formAmount, setFormAmount] = useState('');
  const [formCurrency, setFormCurrency] = useState(currency);
  const [formType, setFormType] = useState<'expense' | 'income'>('expense');
  const [formMethod, setFormMethod] = useState('Card **** 4821');
  const [formStatus, setFormStatus] = useState<'completed' | 'upcoming'>('completed');
  const [formNotes, setFormNotes] = useState('');

  const uniqueCategories = useMemo(() => {
    const set = new Set(transactions.map((t) => t.category));
    return Array.from(set).sort();
  }, [transactions]);

  const uniqueCurrencies = useMemo(() => {
    const set = new Set(transactions.map((t) => (t.currency || currency).toUpperCase()));
    return Array.from(set).sort();
  }, [transactions, currency]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      const txCur = (t.currency || currency).toUpperCase();
      const src = t.source || (t.isDemo ? 'demo' : t.receiptId ? 'receipt' : t.bankConnectionId ? 'bank_import' : 'manual');
      if (typeFilter === 'expense' && (t.type !== 'expense' || t.status !== 'completed')) return false;
      if (typeFilter === 'income' && (t.type !== 'income' || t.status !== 'completed')) return false;
      if (typeFilter === 'upcoming' && t.status !== 'upcoming') return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (currencyFilter !== 'all' && txCur !== currencyFilter) return false;
      if (originFilter === 'demo' && !t.isDemo) return false;
      if (originFilter === 'manual' && (t.isDemo || src !== 'manual')) return false;
      if (originFilter === 'receipt' && src !== 'receipt') return false;
      if (originFilter === 'bank_import' && src !== 'bank_import') return false;
      if (q) {
        const hay = `${t.merchant} ${t.category} ${txCur} ${t.notes || ''} ${t.paymentMethod} ${src}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, search, typeFilter, categoryFilter, currencyFilter, originFilter, currency]);

  function openAddModal() {
    setEditingTxId(null);
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormMerchant('');
    setFormCategory('Groceries');
    setFormAmount('');
    setFormCurrency(currency);
    setFormType('expense');
    setFormMethod('Card');
    setFormStatus('completed');
    setFormNotes('');
    setError(null);
    setDuplicateConflict(null);
    setShowModal(true);
  }

  function openEditModal(tx: Transaction) {
    setEditingTxId(tx.id);
    setFormDate(tx.date);
    setFormMerchant(tx.merchant);
    setFormCategory(tx.category);
    setFormAmount(String(tx.amount));
    setFormCurrency((tx.currency || currency).toUpperCase());
    setFormType(tx.type);
    setFormMethod(tx.paymentMethod);
    setFormStatus(tx.status);
    setFormNotes(tx.notes || '');
    setError(null);
    setDuplicateConflict(null);
    setShowModal(true);
  }

  async function submitModal(allowDuplicate = false) {
    const numericAmount = Number(formAmount);
    if (!formMerchant.trim() || !numericAmount || numericAmount <= 0) {
      setError('Enter a valid merchant name and positive amount.');
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      if (editingTxId) {
        await onUpdateTransaction(editingTxId, {
          date: formDate,
          merchant: formMerchant.trim(),
          category: formCategory,
          amount: numericAmount,
          currency: formCurrency || currency,
          type: formType,
          paymentMethod: formMethod.trim() || 'Card',
          status: formStatus,
          notes: formNotes.trim(),
        });
      } else {
        await onAddTransaction({
          date: formDate,
          merchant: formMerchant.trim(),
          category: formCategory,
          amount: numericAmount,
          currency: formCurrency || currency,
          type: formType,
          paymentMethod: formMethod.trim() || 'Card',
          status: formStatus,
          notes: formNotes.trim(),
          source: 'manual',
          allowDuplicate,
        });
      }
      setDuplicateConflict(null);
      setShowModal(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data?.duplicateOf) {
        setDuplicateConflict(err.data.duplicateOf as Transaction);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to save transaction.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  function getSourceLabel(tx: Transaction) {
    if (tx.source === 'bank_import') return tx.isDemo ? 'Bank (Demo)' : 'Bank Feed';
    if (tx.source === 'receipt' || tx.receiptId) return 'Receipt';
    if (tx.isDemo) return 'Sample';
    return 'Manual';
  }

  return (
    <div className="space-y-6">
      {/* Toolbar & Filters */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'expense', label: 'Expenses' },
                { id: 'income', label: 'Income' },
                { id: 'upcoming', label: 'Upcoming' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  typeFilter === tab.id
                    ? 'bg-white text-[#0A0F1E] shadow-xs'
                    : 'text-slate-600 hover:text-[#0A0F1E]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => exportTransactionsCsv(filtered)}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-[#BEF264]" />
              <span>Add Transaction</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search merchant, category, currency, or notes..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm text-[#0A0F1E] focus:outline-none focus:border-[#0A0F1E]"
            />
          </div>
          <div className="sm:col-span-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-[#0A0F1E] bg-white"
            >
              <option value="all">All categories</option>
              {uniqueCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value)}
              aria-label="Filter by currency"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-[#0A0F1E] bg-white"
            >
              <option value="all">All currencies</option>
              {uniqueCurrencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <select
              value={originFilter}
              onChange={(e) =>
                setOriginFilter(e.target.value as 'all' | 'manual' | 'receipt' | 'bank_import' | 'demo')
              }
              aria-label="Filter by data source"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-[#0A0F1E] bg-white"
            >
              <option value="all">All sources</option>
              <option value="manual">Manual entries</option>
              <option value="receipt">Receipt scans</option>
              <option value="bank_import">Bank feeds</option>
              <option value="demo">Sample data</option>
            </select>
          </div>
        </div>
      </section>

      {/* Transactions Ledger Table */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-display font-semibold text-base text-[#0A0F1E]">
              No matching transactions
            </p>
            <p className="text-sm text-slate-500 mt-1">
              Adjust your search filters, scan a receipt, connect a bank sandbox, or log a new transaction.
            </p>
            <button
              onClick={openAddModal}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4 text-[#BEF264]" />
              <span>Log First Entry</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-5 py-3">Date</th>
                  <th className="text-left font-medium px-5 py-3">Merchant</th>
                  <th className="text-left font-medium px-5 py-3">Category</th>
                  <th className="text-left font-medium px-5 py-3">Details & Source</th>
                  <th className="text-right font-medium px-5 py-3">Amount</th>
                  <th className="text-right font-medium px-5 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((tx) => {
                  const txCurrency = (tx.currency || currency).toUpperCase();
                  const isForeign = txCurrency !== currency;
                  const conv =
                    isForeign && fx?.available
                      ? convertAmount(tx.amount, txCurrency, currency, fx.usdRates)
                      : null;
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                        {formatShortDate(tx.date)}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-[#0A0F1E]">{tx.merchant}</p>
                        {tx.notes && (
                          <p className="text-xs text-slate-400 truncate max-w-[240px]">{tx.notes}</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">{tx.category}</td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                        {tx.paymentMethod} · <span className="font-mono text-[#0A0F1E]">{txCurrency}</span> ·{' '}
                        {tx.status === 'upcoming' ? 'Upcoming' : 'Completed'} ·{' '}
                        <span className={tx.isDemo ? 'text-amber-700 font-medium' : 'text-[#059669] font-medium'}>
                          {getSourceLabel(tx)}
                        </span>
                      </td>
                      <td
                        className={`px-5 py-3.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          tx.type === 'income' ? 'text-[#059669]' : 'text-[#0A0F1E]'
                        }`}
                      >
                        <div>
                          {tx.type === 'income' ? '+' : '-'}
                          {formatMoney(tx.amount, txCurrency)}
                        </div>
                        {isForeign && conv && (
                          <div className="text-[11px] font-normal text-slate-400">
                            ≈ {formatMoney(conv.converted, currency)} {currency}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <button
                          onClick={() => openEditModal(tx)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#0A0F1E] hover:bg-slate-100 transition-colors mr-1"
                          aria-label={`Edit ${tx.merchant}`}
                          title="Edit entry"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => void onDeleteTransaction(tx.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          aria-label={`Delete ${tx.merchant}`}
                          title="Delete entry"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add / Edit Transaction Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-[#0A0F1E]/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-6 space-y-5 shadow-xl my-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-lg text-[#0A0F1E]">
                {editingTxId ? 'Edit Transaction' : 'Add Transaction'}
              </h3>
              <button
                onClick={() => setShowModal(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitModal(false);
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as 'expense' | 'income')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as 'completed' | 'upcoming')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    <option value="completed">Completed</option>
                    <option value="upcoming">Upcoming Scheduled</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Merchant</label>
                  <input
                    type="text"
                    required
                    value={formMerchant}
                    onChange={(e) => setFormMerchant(e.target.value)}
                    placeholder="e.g. Shoprite or Bolt"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Currency</label>
                  <select
                    value={formCurrency}
                    onChange={(e) => setFormCurrency(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-sm font-mono bg-white"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Amount ({formCurrency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="15000.00"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Payment Method
                </label>
                <input
                  type="text"
                  value={formMethod}
                  onChange={(e) => setFormMethod(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Notes</label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Optional context"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              {duplicateConflict && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void submitModal(true)}
                    className="px-3 py-1.5 rounded-lg bg-[#0A0F1E] text-white text-xs font-semibold"
                  >
                    Save Anyway (Not a Duplicate)
                  </button>
                </div>
              )}

              {error && !duplicateConflict && <p className="text-xs text-rose-600">{error}</p>}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-50"
                >
                  {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingTxId ? 'Save Changes' : 'Save Entry'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
