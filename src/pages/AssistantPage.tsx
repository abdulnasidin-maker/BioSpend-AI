import { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  FileAudio,
  ImagePlus,
  Loader2,
  Mic,
  Paperclip,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { MemoryManager } from '../components/MemoryManager';
import type { ChatMessage, FinancialMemoryItem } from '../types/finance';
import { formatCurrencyAmount, getCurrencyMeta } from '../utils/currencies';
import { formatMoney, formatTime } from '../utils/formatters';
import {
  fileToBase64,
  MicrophoneRecorder,
  urlToBase64,
  validateAudioFile,
  validateImageFile,
} from '../utils/media';

interface AssistantPageProps {
  messages: ChatMessage[];
  memories: FinancialMemoryItem[];
  currency: string;
  pendingPrompt?: string | null;
  onConsumePendingPrompt?: () => void;
  onSendMessage: (payload: {
    message?: string;
    audioBase64?: string;
    audioMimeType?: string;
    audioName?: string;
    imageBase64?: string;
    imageMimeType?: string;
    imageName?: string;
  }) => Promise<void>;
  onClearHistory: () => Promise<void>;
  hasDemoData: boolean;
  aiContextConsent: boolean;
  redactSensitiveFields: boolean;
  onToggleConsent: (next: boolean) => Promise<void>;
  onAddMemory: (item: Omit<FinancialMemoryItem, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdateMemory: (id: string, updates: Partial<FinancialMemoryItem>) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

const SAMPLE_PURCHASE_BY_CURRENCY: Record<string, number> = {
  NGN: 150000,
  USD: 450,
  GBP: 350,
  EUR: 400,
  CAD: 600,
  AUD: 650,
  GHS: 5500,
  KES: 55000,
  ZAR: 7500,
  INR: 35000,
};

function getSamplePrompts(currency: string): string[] {
  const sampleAmt = SAMPLE_PURCHASE_BY_CURRENCY[currency] ?? 450;
  return [
    `Can I afford a ${formatCurrencyAmount(sampleAmt, currency, true)} ${currency} purchase right now?`,
    `Why am I spending more in ${currency} this month?`,
    'How should I convert and budget my foreign-currency subscriptions?',
    'What financial habits should I improve?',
  ];
}

export function AssistantPage({
  messages,
  memories,
  currency,
  pendingPrompt,
  onConsumePendingPrompt,
  onSendMessage,
  onClearHistory,
  hasDemoData,
  aiContextConsent,
  redactSensitiveFields,
  onToggleConsent,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
}: AssistantPageProps) {
  const [sidebarTab, setSidebarTab] = useState<'guide' | 'memory'>('guide');
  const [mobilePanel, setMobilePanel] = useState<'chat' | 'memory'>('chat');
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingSuggestionId, setSavingSuggestionId] = useState<string | null>(null);
  const [handledSuggestionIds, setHandledSuggestionIds] = useState<Record<string, 'saved' | 'dismissed'>>({});
  const [attachedImage, setAttachedImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [attachedAudio, setAttachedAudio] = useState<{
    base64: string;
    mimeType: string;
    name: string;
  } | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);

  const recorderRef = useRef<MicrophoneRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const sentPendingRef = useRef<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  useEffect(() => {
    if (pendingPrompt && pendingPrompt !== sentPendingRef.current) {
      sentPendingRef.current = pendingPrompt;
      onConsumePendingPrompt?.();
      void submitTextOrMedia(pendingPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recorderRef.current?.cancel();
    };
  }, []);

  async function submitTextOrMedia(overrideText?: string) {
    const textToSend = (overrideText ?? input).trim();
    if (!textToSend && !attachedImage && !attachedAudio) return;
    if (isSending) return;

    setError(null);
    setIsSending(true);
    const img = attachedImage;
    const aud = attachedAudio;
    if (!overrideText) setInput('');
    setAttachedImage(null);
    setAttachedAudio(null);

    try {
      await onSendMessage({
        message: textToSend,
        audioBase64: aud?.base64,
        audioMimeType: aud?.mimeType,
        audioName: aud?.name,
        imageBase64: img?.base64,
        imageMimeType: img?.mimeType,
        imageName: img?.name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach BioSpend AI.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    try {
      const encoded = await fileToBase64(file);
      setAttachedImage({ ...encoded, name: file.name });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load image.');
    }
  }

  async function handleAudioSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const validationErr = validateAudioFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    try {
      const encoded = await fileToBase64(file);
      setAttachedAudio({
        base64: encoded.base64,
        mimeType: encoded.mimeType,
        name: file.name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audio file.');
    }
  }

  async function handleAttachSampleReceipt() {
    setError(null);
    try {
      const encoded = await urlToBase64('/src/assets/images/sample_cafe_invoice_1796382440452.jpg');
      setAttachedImage({ ...encoded, name: 'Monolith-Roasters-Receipt.jpg' });
      if (!input.trim()) {
        setInput('Analyze this receipt and tell me if it fits my dining budget.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach sample receipt.');
    }
  }

  async function toggleRecording() {
    setError(null);
    if (!isRecording) {
      try {
        const rec = new MicrophoneRecorder();
        recorderRef.current = rec;
        setRecordingSeconds(0);
        await rec.start((lvl) => setAudioLevel(lvl));
        setIsRecording(true);
        timerRef.current = window.setInterval(() => {
          setRecordingSeconds((s) => s + 1);
        }, 1000);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Microphone permission denied.');
      }
    } else {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsRecording(false);
      setAudioLevel(0);
      try {
        const recorded = await recorderRef.current?.stop();
        if (!recorded) return;
        setIsSending(true);
        const img = attachedImage;
        setAttachedImage(null);
        setAttachedAudio(null);
        await onSendMessage({
          message: input.trim(),
          audioBase64: recorded.base64,
          audioMimeType: recorded.mimeType,
          audioName: `Voice clip (0:${String(recorded.durationSec).padStart(2, '0')})`,
          imageBase64: img?.base64,
          imageMimeType: img?.mimeType,
          imageName: img?.name,
        });
        setInput('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Voice message failed.');
      } finally {
        setIsSending(false);
      }
    }
  }

  async function approveSuggestedMemory(msg: ChatMessage) {
    if (!msg.suggestedMemory || savingSuggestionId === msg.id) return;
    setSavingSuggestionId(msg.id);
    setError(null);
    try {
      await onAddMemory({
        ...msg.suggestedMemory,
        currency: msg.suggestedMemory.currency || currency,
        approved: true,
        isDemo: false,
      });
      setHandledSuggestionIds((prev) => ({ ...prev, [msg.id]: 'saved' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save memory item.');
    } finally {
      setSavingSuggestionId(null);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-[540px] lg:h-[calc(100vh-8.5rem)]">
      {/* Left Conversation Context, Prompts & Personal Financial Memory */}
      <aside className="hidden lg:flex lg:col-span-4 flex-col justify-between rounded-2xl bg-white border border-slate-200 p-5 overflow-y-auto">
        <div className="space-y-5">
          {/* Segmented switcher: Prompts vs Memory */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
            <button
              type="button"
              onClick={() => setSidebarTab('guide')}
              className={`py-1.5 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                sidebarTab === 'guide'
                  ? 'bg-white text-[#0A0F1E] shadow-xs'
                  : 'text-slate-600 hover:text-[#0A0F1E]'
              }`}
            >
              Assistant Guide
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('memory')}
              className={`py-1.5 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                sidebarTab === 'memory'
                  ? 'bg-white text-[#0A0F1E] shadow-xs'
                  : 'text-slate-600 hover:text-[#0A0F1E]'
              }`}
            >
              Memory ({memories.filter((m) => m.approved).length})
            </button>
          </div>

          {sidebarTab === 'guide' ? (
            <>
              <div>
                <h2 className="font-display font-semibold text-base text-[#0A0F1E]">
                  Multimodal Money Intelligence
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Combine text questions, recorded or uploaded audio, and receipt or financial screenshots. BioSpend cites only real ledger facts, live FX snapshots, and user-approved memory ({getCurrencyMeta(currency).code} · {getCurrencyMeta(currency).symbol}).
                </p>
              </div>

              {/* Privacy & Consent Card */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A0F1E]">
                    <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                    <span>Financial Context Consent</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={aiContextConsent}
                    onChange={(e) => void onToggleConsent(e.target.checked)}
                    aria-label="Toggle sharing financial ledger context with Gemini"
                    className="w-4 h-4 accent-[#0A0F1E] cursor-pointer"
                  />
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {aiContextConsent
                    ? `Sharing ${hasDemoData ? 'sample + personal' : 'personal'} ledger (${currency}) & ${
                        memories.filter((m) => m.approved).length
                      } approved memories${redactSensitiveFields ? ' (PII redacted)' : ''}.`
                    : 'Context sharing paused. Gemini provides general guidance only.'}
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500">Suggested questions</p>
                <div className="space-y-2">
                  {getSamplePrompts(currency).map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => void submitTextOrMedia(prompt)}
                      disabled={isSending}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:border-[#10B981] hover:text-[#0A0F1E] hover:bg-slate-50 transition-colors disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-xs font-medium text-slate-500">Quick visual test</p>
                <button
                  onClick={() => void handleAttachSampleReceipt()}
                  disabled={isSending}
                  className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0A0F1E] transition-colors"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attach sample cafe receipt</span>
                </button>
              </div>
            </>
          ) : (
            <MemoryManager
              memories={memories}
              currency={currency}
              compact
              onAddMemory={onAddMemory}
              onUpdateMemory={onUpdateMemory}
              onDeleteMemory={onDeleteMemory}
            />
          )}
        </div>

        <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between shrink-0">
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {messages.length} message{messages.length === 1 ? '' : 's'}
          </span>
          <button
            onClick={() => void onClearHistory()}
            disabled={isSending || messages.length === 0}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-rose-600 disabled:opacity-40 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear history</span>
          </button>
        </div>
      </aside>

      {/* Main Conversation Stream + Multimodal Composer */}
      <section className="lg:col-span-8 flex flex-col rounded-2xl bg-white border border-slate-200 overflow-hidden min-h-[540px]">
        {/* Mobile prompt, memory & consent quick bar */}
        <div className="lg:hidden flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-100 bg-slate-50 text-xs">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70">
            <button
              type="button"
              onClick={() => setMobilePanel('chat')}
              className={`px-2.5 py-1 rounded-md font-medium ${
                mobilePanel === 'chat' ? 'bg-white text-[#0A0F1E]' : 'text-slate-600'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setMobilePanel('memory')}
              className={`px-2.5 py-1 rounded-md font-medium ${
                mobilePanel === 'memory' ? 'bg-white text-[#0A0F1E]' : 'text-slate-600'
              }`}
            >
              Memory ({memories.filter((m) => m.approved).length})
            </button>
          </div>

          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={aiContextConsent}
                onChange={(e) => void onToggleConsent(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#0A0F1E]"
              />
              <span>Context</span>
            </label>
            <button
              onClick={() => void onClearHistory()}
              className="text-slate-500 hover:text-rose-600 whitespace-nowrap"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Mobile Memory & Prompts Panel */}
        {mobilePanel === 'memory' ? (
          <div className="lg:hidden flex-1 overflow-y-auto p-4 space-y-5">
            <MemoryManager
              memories={memories}
              currency={currency}
              compact
              onAddMemory={onAddMemory}
              onUpdateMemory={onUpdateMemory}
              onDeleteMemory={onDeleteMemory}
            />
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <p className="text-xs font-medium text-slate-500">Suggested questions</p>
              <div className="space-y-2">
                {getSamplePrompts(currency).map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => {
                      setMobilePanel('chat');
                      void submitTextOrMedia(prompt);
                    }}
                    disabled={isSending}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:border-[#10B981]"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* Conversation History */}
        <div className={`${mobilePanel === 'memory' ? 'hidden lg:block' : ''} flex-1 overflow-y-auto p-4 sm:p-6 space-y-5`}>
          {messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-12">
              <p className="font-display font-semibold text-lg text-[#0A0F1E]">
                Ask anything about your money
              </p>
              <p className="text-sm text-slate-500 mt-2">
                Type a question, record or upload audio, or attach a receipt/document image for Gemini analysis.
              </p>
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const alreadySavedInMemories =
              !!msg.suggestedMemory &&
              memories.some(
                (m) =>
                  m.title.trim().toLowerCase() === msg.suggestedMemory!.title.trim().toLowerCase() &&
                  m.detail.trim().toLowerCase() === msg.suggestedMemory!.detail.trim().toLowerCase()
              );
            const suggestionStatus =
              handledSuggestionIds[msg.id] || (alreadySavedInMemories ? 'saved' : undefined);
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3.5 ${
                    isUser
                      ? 'bg-[#0A0F1E] text-white'
                      : 'bg-slate-50 border border-slate-200 text-[#0A0F1E]'
                  }`}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mb-2.5 flex flex-wrap gap-2">
                      {msg.attachments.map((att, idx) =>
                        att.type === 'image' && att.previewUrl ? (
                          <img
                            key={idx}
                            src={att.previewUrl}
                            alt={att.label}
                            referrerPolicy="no-referrer"
                            className="w-36 h-28 object-cover rounded-lg border border-white/15"
                          />
                        ) : (
                          <div
                            key={idx}
                            className="inline-flex items-center gap-1.5 text-xs text-[#BEF264] font-medium"
                          >
                            <Mic className="w-3.5 h-3.5" />
                            <span>{att.label}</span>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {isUser && msg.transcript && (
                    <p className="text-[11px] text-[#BEF264] mb-1">
                      Transcript: “{msg.transcript}”
                    </p>
                  )}

                  {!isUser && msg.intent && (
                    <p className="text-[11px] font-medium text-[#059669] mb-1.5">
                      Intent · {msg.intent}
                    </p>
                  )}

                  <p className="text-sm leading-relaxed whitespace-pre-line">{msg.text}</p>

                  {!isUser && msg.highlights && msg.highlights.length > 0 && (
                    <div className="mt-3.5 pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {msg.highlights.map((h) => (
                        <div key={h.label}>
                          <p className="text-[11px] text-slate-500 truncate">{h.label}</p>
                          <p className="text-sm font-mono font-semibold tabular-nums text-[#0A0F1E]">
                            {h.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* User-approved Memory Suggestion Card */}
                {!isUser && msg.suggestedMemory && suggestionStatus !== 'dismissed' && (
                  <div className="mt-2 max-w-[90%] sm:max-w-[82%] p-3.5 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#0A0F1E] flex items-center gap-1.5">
                        <BookmarkPlus className="w-3.5 h-3.5 text-[#10B981]" />
                        <span>Save to Personal Financial Memory?</span>
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {msg.suggestedMemory.title} — {msg.suggestedMemory.detail}
                        {msg.suggestedMemory.amount !== undefined
                          ? ` (${formatMoney(msg.suggestedMemory.amount, msg.suggestedMemory.currency || currency)} ${msg.suggestedMemory.currency || currency})`
                          : ''}
                      </p>
                    </div>
                    {suggestionStatus === 'saved' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#059669]">
                        <Check className="w-3.5 h-3.5" />
                        <span>Saved</span>
                      </span>
                    ) : (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setHandledSuggestionIds((prev) => ({ ...prev, [msg.id]: 'dismissed' }))
                          }
                          className="px-2.5 py-1 rounded-lg text-xs text-slate-500 hover:bg-slate-100"
                        >
                          Dismiss
                        </button>
                        <button
                          type="button"
                          onClick={() => void approveSuggestedMemory(msg)}
                          disabled={savingSuggestionId === msg.id}
                          className="px-3 py-1 rounded-lg bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-50"
                        >
                          {savingSuggestionId === msg.id ? 'Saving...' : 'Approve & Save'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Follow-up suggestions */}
                {!isUser && msg.suggestedFollowUps && msg.suggestedFollowUps.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2 max-w-[90%]">
                    {msg.suggestedFollowUps.map((f) => (
                      <button
                        key={f}
                        onClick={() => void submitTextOrMedia(f)}
                        disabled={isSending}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-600 hover:border-[#10B981] hover:text-[#0A0F1E] transition-colors"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}

                <span className="mt-1 text-[11px] text-slate-400 px-1 tabular-nums">
                  {isUser ? 'You' : 'BioSpend AI'} · {formatTime(msg.timestamp)}
                </span>
              </div>
            );
          })}

          {isSending && (
            <div className="flex items-start">
              <div className="rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 flex items-center gap-2.5 text-sm text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-[#10B981]" />
                <span>BioSpend AI is analyzing your input with Gemini...</span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Error banner */}
        {error && (
          <div className="mx-4 sm:mx-6 mb-2 px-3.5 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button onClick={() => setError(null)} aria-label="Dismiss error">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Multimodal Composer */}
        <div className="p-4 sm:p-5 border-t border-slate-200 bg-white">
          {(attachedImage || attachedAudio) && (
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              {attachedImage && (
                <div className="flex items-center gap-3 p-2 rounded-xl bg-slate-50 border border-slate-200 w-fit max-w-full">
                  <img
                    src={attachedImage.previewUrl}
                    alt={attachedImage.name}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0 pr-1">
                    <p className="text-xs font-medium text-[#0A0F1E] truncate max-w-[160px]">
                      {attachedImage.name}
                    </p>
                    <p className="text-[11px] text-slate-500">Image ready</p>
                  </div>
                  <button
                    onClick={() => setAttachedImage(null)}
                    className="p-1 text-slate-400 hover:text-slate-700"
                    aria-label="Remove attached image"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {attachedAudio && (
                <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 w-fit max-w-full">
                  <FileAudio className="w-4 h-4 text-[#059669] shrink-0" />
                  <div className="min-w-0 pr-1">
                    <p className="text-xs font-medium text-[#0A0F1E] truncate max-w-[160px]">
                      {attachedAudio.name}
                    </p>
                    <p className="text-[11px] text-slate-500">Audio ready</p>
                  </div>
                  <button
                    onClick={() => setAttachedAudio(null)}
                    className="p-1 text-slate-400 hover:text-slate-700"
                    aria-label="Remove attached audio"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {isRecording && (
            <div className="mb-3 flex items-center justify-between gap-4 px-4 py-2.5 rounded-xl bg-[#0A0F1E] text-white">
              <div className="flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                <span className="text-xs font-medium">Recording voice question...</span>
                <span className="text-xs font-mono tabular-nums text-[#BEF264]">
                  0:{String(recordingSeconds).padStart(2, '0')}
                </span>
              </div>
              <div className="flex items-center gap-1 h-4">
                {[0.4, 0.7, 1, 0.6, 0.85].map((mult, idx) => (
                  <span
                    key={idx}
                    style={{ height: `${Math.max(4, Math.round(16 * Math.max(0.2, audioLevel) * mult))}px` }}
                    className="w-1 rounded-full bg-[#BEF264] transition-all duration-75"
                  />
                ))}
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitTextOrMedia();
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
              onChange={(e) => void handleImageSelect(e)}
              className="hidden"
            />
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              onChange={(e) => void handleAudioSelect(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isSending || isRecording}
              className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:text-[#0A0F1E] hover:bg-slate-50 disabled:opacity-50 min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
              title="Upload receipt, invoice, or expense screenshot"
              aria-label="Upload image"
            >
              <ImagePlus className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              disabled={isSending || isRecording}
              className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:text-[#0A0F1E] hover:bg-slate-50 disabled:opacity-50 min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
              title="Upload audio file (WAV, MP3, M4A, WEBM, OGG)"
              aria-label="Upload audio file"
            >
              <FileAudio className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => void toggleRecording()}
              disabled={isSending}
              className={`p-2.5 rounded-xl border min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0 transition-colors ${
                isRecording
                  ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
                  : 'border-slate-200 text-slate-600 hover:text-[#0A0F1E] hover:bg-slate-50'
              }`}
              title={isRecording ? 'Stop and send voice question' : 'Record voice question'}
              aria-label={isRecording ? 'Stop recording' : 'Start voice recording'}
            >
              {isRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-5 h-5" />}
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={isSending || isRecording}
              placeholder={
                isRecording
                  ? 'Recording audio — press stop to send...'
                  : 'Ask a financial question, attach audio, or drop an image...'
              }
              className="flex-1 min-w-0 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-[#0A0F1E] placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#0A0F1E] min-h-[44px]"
            />

            <button
              type="submit"
              disabled={
                isSending ||
                isRecording ||
                (!input.trim() && !attachedImage && !attachedAudio)
              }
              className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-sm font-medium hover:bg-[#111936] disabled:opacity-40 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
            >
              <span className="hidden sm:inline">Send</span>
              <Send className="w-4 h-4 text-[#BEF264]" />
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
