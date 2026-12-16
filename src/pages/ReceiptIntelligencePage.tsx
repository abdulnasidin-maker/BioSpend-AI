import { useRef, useState } from 'react';
import {
  CheckCircle2,
  FileImage,
  Loader2,
  Plus,
  ScanLine,
  Upload,
} from 'lucide-react';
import type { ReceiptRecord, Transaction } from '../types/finance';
import { SUPPORTED_CURRENCIES } from '../utils/currencies';
import { formatMoney, formatShortDate } from '../utils/formatters';
import { fileToBase64, urlToBase64, validateImageFile } from '../utils/media';

interface ReceiptIntelligencePageProps {
  receipts: ReceiptRecord[];
  currency: string;
  onExtractReceipt: (payload: {
    imageBase64: string;
    imageMimeType: string;
    fileName?: string;
  }) => Promise<ReceiptRecord>;
  onSaveToLedger: (tx: Omit<Transaction, 'id' | 'isDemo'>) => Promise<void>;
}

export function ReceiptIntelligencePage({
  receipts,
  currency,
  onExtractReceipt,
  onSaveToLedger,
}: ReceiptIntelligencePageProps) {
  const [activeReceipt, setActiveReceipt] = useState<ReceiptRecord | null>(receipts[0] || null);
  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Editable draft fields synced when activeReceipt changes
  const [draftMerchant, setDraftMerchant] = useState(activeReceipt?.merchant || '');
  const [draftDate, setDraftDate] = useState(activeReceipt?.date || '');
  const [draftCategory, setDraftCategory] = useState(activeReceipt?.category || '');
  const [draftCurrency, setDraftCurrency] = useState(activeReceipt?.currency || currency);
  const [draftTotal, setDraftTotal] = useState(activeReceipt ? String(activeReceipt.total) : '');
  const [draftMethod, setDraftMethod] = useState(activeReceipt?.paymentMethod || '');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function selectReceiptForEdit(rec: ReceiptRecord) {
    setActiveReceipt(rec);
    setDraftMerchant(rec.merchant);
    setDraftDate(rec.date);
    setDraftCategory(rec.category);
    setDraftCurrency((rec.currency || currency).toUpperCase());
    setDraftTotal(String(rec.total));
    setDraftMethod(rec.paymentMethod);
  }

  async function processFile(file: File) {
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    setIsScanning(true);
    try {
      const encoded = await fileToBase64(file);
      const parsed = await onExtractReceipt({
        imageBase64: encoded.base64,
        imageMimeType: encoded.mimeType,
        fileName: file.name,
      });
      selectReceiptForEdit(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract receipt.');
    } finally {
      setIsScanning(false);
    }
  }

  async function runSampleReceipt(url: string, label: string) {
    setError(null);
    setIsScanning(true);
    try {
      const encoded = await urlToBase64(url);
      const parsed = await onExtractReceipt({
        imageBase64: encoded.base64,
        imageMimeType: encoded.mimeType,
        fileName: label,
      });
      selectReceiptForEdit(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to scan sample receipt.');
    } finally {
      setIsScanning(false);
    }
  }

  async function handleSaveTransaction() {
    if (!activeReceipt || activeReceipt.savedToLedger || isSaving) return;
    const parsedAmount = Number(draftTotal);
    if (!draftMerchant.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(draftDate.trim()) || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter a valid merchant name, YYYY-MM-DD date, and positive total amount before saving.');
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      const effectiveCurrency = (draftCurrency || activeReceipt.currency || currency).toUpperCase();
      await onSaveToLedger({
        date: draftDate.trim(),
        merchant: draftMerchant.trim(),
        category: draftCategory.trim() || activeReceipt.category,
        amount: Number(parsedAmount.toFixed(2)),
        currency: effectiveCurrency,
        type: 'expense',
        paymentMethod: draftMethod.trim() || activeReceipt.paymentMethod,
        status: 'completed',
        notes: activeReceipt.aiSummary,
        receiptId: activeReceipt.id,
      });
      setActiveReceipt({ ...activeReceipt, currency: effectiveCurrency, savedToLedger: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add transaction.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Upload Dropzone & Sample Receipt Triggers */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display font-semibold text-base text-[#0A0F1E]">
              Visual Money Intelligence
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Upload a receipt photo, PDF screenshot, or invoice. Gemini extracts line items, tax, category, and spending context automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                void runSampleReceipt(
                  '/src/assets/images/sample_grocery_receipt_1796382440019.jpg',
                  'Whole-Harvest-Grocery-Receipt.jpg'
                )
              }
              disabled={isScanning}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-[#0A0F1E] hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              Try Sample Grocery Receipt
            </button>
            <button
              onClick={() =>
                void runSampleReceipt(
                  '/src/assets/images/sample_cafe_invoice_1796382440452.jpg',
                  'Monolith-Roasters-Receipt.jpg'
                )
              }
              disabled={isScanning}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-[#0A0F1E] hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              Try Sample Cafe Receipt
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void processFile(file);
            e.target.value = '';
          }}
          className="hidden"
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void processFile(file);
          }}
          onClick={() => !isScanning && fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
          className={`rounded-xl border-2 border-dashed p-8 text-center cursor-pointer transition-colors ${
            isDragging
              ? 'border-[#10B981] bg-emerald-50/40'
              : 'border-slate-200 hover:border-[#0A0F1E] bg-slate-50/60'
          }`}
        >
          {isScanning ? (
            <div className="flex flex-col items-center gap-3 py-2">
              <Loader2 className="w-8 h-8 animate-spin text-[#10B981]" />
              <p className="text-sm font-medium text-[#0A0F1E]">
                Gemini Vision is reading line items and totals...
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2.5">
              <div className="w-11 h-11 rounded-xl bg-[#0A0F1E] text-[#BEF264] flex items-center justify-center">
                <Upload className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-[#0A0F1E]">
                Drop receipt or financial screenshot here, or click to browse
              </p>
              <p className="text-xs text-slate-500">
                Supports PNG, JPG, WEBP receipts, invoices, and banking screenshots
              </p>
            </div>
          )}
        </div>

        {error && (
          <div className="mt-4 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {error}
          </div>
        )}
      </section>

      {/* Side-by-side Extraction Workbench */}
      {activeReceipt && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Receipt Image Frame */}
          <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-500 truncate">
                {activeReceipt.fileName}
              </span>
              <span className="text-xs text-slate-400 font-mono">
                {formatShortDate(activeReceipt.date)}
              </span>
            </div>
            <div className="rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
              <img
                src={activeReceipt.imageDataUrl}
                alt={activeReceipt.merchant}
                referrerPolicy="no-referrer"
                className="w-full max-h-[500px] object-contain mx-auto"
              />
            </div>
          </div>

          {/* Right: Structured Extracted Details & Line Items */}
          <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#059669]">
                  Gemini Extraction · {activeReceipt.documentType || 'Financial Document'}
                </p>
                <h3 className="font-display font-bold text-xl text-[#0A0F1E] mt-0.5">
                  {activeReceipt.merchant}
                </h3>
              </div>
              {activeReceipt.savedToLedger ? (
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#059669]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Saved to Transaction History</span>
                </div>
              ) : (
                <button
                  onClick={() => void handleSaveTransaction()}
                  disabled={isSaving}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4 text-[#BEF264]" />
                  )}
                  <span>Save to Transaction History</span>
                </button>
              )}
            </div>

            {/* AI Insight Note */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4">
              <p className="text-xs font-semibold text-[#0A0F1E]">AI Spending Context</p>
              <p className="text-sm text-slate-700 mt-1 leading-relaxed">{activeReceipt.aiSummary}</p>
            </div>

            {/* Editable verification fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="sm:col-span-2 lg:col-span-1">
                <label className="block text-xs font-medium text-slate-500 mb-1">Merchant</label>
                <input
                  type="text"
                  value={draftMerchant}
                  onChange={(e) => setDraftMerchant(e.target.value)}
                  disabled={activeReceipt.savedToLedger}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm text-[#0A0F1E] disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Date</label>
                <input
                  type="date"
                  value={draftDate}
                  onChange={(e) => setDraftDate(e.target.value)}
                  disabled={activeReceipt.savedToLedger}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono text-[#0A0F1E] disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Category</label>
                <input
                  type="text"
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value)}
                  disabled={activeReceipt.savedToLedger}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm text-[#0A0F1E] disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Receipt Currency</label>
                <select
                  value={draftCurrency}
                  onChange={(e) => setDraftCurrency(e.target.value)}
                  disabled={activeReceipt.savedToLedger}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono text-[#0A0F1E] bg-white disabled:bg-slate-50"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol})
                    </option>
                  ))}
                  {!SUPPORTED_CURRENCIES.some((c) => c.code === draftCurrency) && (
                    <option value={draftCurrency}>{draftCurrency}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Total ({draftCurrency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={draftTotal}
                  onChange={(e) => setDraftTotal(e.target.value)}
                  disabled={activeReceipt.savedToLedger}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono tabular-nums text-[#0A0F1E] disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Payment Method</label>
                <input
                  type="text"
                  value={draftMethod}
                  onChange={(e) => setDraftMethod(e.target.value)}
                  disabled={activeReceipt.savedToLedger}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm text-[#0A0F1E] disabled:bg-slate-50"
                />
              </div>
            </div>

            {/* Line Items Table */}
            <div>
              <h4 className="text-xs font-semibold text-slate-500 mb-2">
                Extracted Line Items ({activeReceipt.lineItems.length})
              </h4>
              {activeReceipt.lineItems.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">No individual line items listed.</p>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500">
                      <tr>
                        <th className="text-left font-medium px-4 py-2.5">Item</th>
                        <th className="text-right font-medium px-4 py-2.5">Qty</th>
                        <th className="text-right font-medium px-4 py-2.5">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeReceipt.lineItems.map((item, idx) => (
                        <tr key={idx}>
                          <td className="px-4 py-2.5 text-[#0A0F1E]">{item.name}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                            {item.quantity}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#0A0F1E]">
                            {formatMoney(item.price, draftCurrency || activeReceipt.currency || currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="mt-4 flex flex-wrap justify-end gap-6 text-xs text-slate-600 font-mono tabular-nums">
                <span>Subtotal: {formatMoney(activeReceipt.subtotal, draftCurrency || activeReceipt.currency || currency)}</span>
                <span>Tax: {formatMoney(activeReceipt.tax, draftCurrency || activeReceipt.currency || currency)}</span>
                <span className="font-semibold text-[#0A0F1E]">
                  Total: {formatMoney(activeReceipt.total, draftCurrency || activeReceipt.currency || currency)} {draftCurrency || activeReceipt.currency || currency}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Recent Scans Gallery */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <ScanLine className="w-4 h-4 text-[#10B981]" />
            <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
              Scanned Receipts Archive
            </h3>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {receipts.length} scan{receipts.length === 1 ? '' : 's'}
          </span>
        </div>

        {receipts.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">
            No receipts scanned yet. Upload a receipt or click one of the sample receipts above to run Gemini Vision extraction.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {receipts.map((rec) => (
              <button
                key={rec.id}
                onClick={() => selectReceiptForEdit(rec)}
                className={`text-left p-4 rounded-xl border transition-colors flex items-center gap-3.5 ${
                  activeReceipt?.id === rec.id
                    ? 'border-[#0A0F1E] bg-slate-50'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="w-12 h-12 rounded-lg bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                  {rec.imageDataUrl ? (
                    <img
                      src={rec.imageDataUrl}
                      alt={rec.merchant}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FileImage className="w-5 h-5 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#0A0F1E] truncate">{rec.merchant}</p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">
                    {rec.category} · {formatShortDate(rec.date)}
                  </p>
                  <p className="text-xs font-mono font-semibold tabular-nums text-[#059669] mt-1">
                    {formatMoney(rec.total, rec.currency || currency)}
                    {rec.savedToLedger ? ' · Saved' : ''}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
