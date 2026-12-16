import { useEffect, useRef, useState } from 'react';
import {
  FileAudio,
  Loader2,
  Mic,
  Pause,
  Play,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { VoiceTurn } from '../types/finance';
import { formatCurrencyAmount } from '../utils/currencies';
import { formatTime } from '../utils/formatters';
import { fileToBase64, MicrophoneRecorder, validateAudioFile } from '../utils/media';

interface VoiceAssistantPageProps {
  history: VoiceTurn[];
  currency: string;
  autoSpeak: boolean;
  aiContextConsent: boolean;
  onToggleAutoSpeak: (val: boolean) => Promise<void>;
  onToggleConsent: (val: boolean) => Promise<void>;
  onConverseVoice: (payload: {
    audioBase64?: string;
    audioMimeType?: string;
    textQuery?: string;
    speakReply?: boolean;
  }) => Promise<VoiceTurn>;
}

const VOICE_SAMPLE_AMT: Record<string, number> = {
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

function getQuickVoicePrompts(currency: string): string[] {
  const amt = VOICE_SAMPLE_AMT[currency] ?? 450;
  return [
    `Can I afford a ${formatCurrencyAmount(amt, currency, true)} ${currency} purchase right now?`,
    `Why am I spending more in ${currency} this month?`,
    'How should I organise my remaining money?',
  ];
}

export function VoiceAssistantPage({
  history,
  currency,
  autoSpeak,
  aiContextConsent,
  onToggleAutoSpeak,
  onToggleConsent,
  onConverseVoice,
}: VoiceAssistantPageProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [latestTurn, setLatestTurn] = useState<VoiceTurn | null>(history[0] || null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [fallbackText, setFallbackText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MicrophoneRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recorderRef.current?.cancel();
      audioRef.current?.pause();
    };
  }, []);

  function playWavBase64(base64: string) {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(`data:audio/wav;base64,${base64}`);
    audioRef.current = audio;
    audio.onplay = () => setIsPlayingAudio(true);
    audio.onended = () => setIsPlayingAudio(false);
    audio.onpause = () => setIsPlayingAudio(false);
    void audio.play().catch(() => setIsPlayingAudio(false));
  }

  function toggleAudioPlayback() {
    if (!audioRef.current) {
      if (latestTurn?.audioWavBase64) {
        playWavBase64(latestTurn.audioWavBase64);
      }
      return;
    }
    if (isPlayingAudio) {
      audioRef.current.pause();
    } else {
      void audioRef.current.play();
    }
  }

  async function handleRecordToggle() {
    setError(null);
    if (!isRecording) {
      try {
        audioRef.current?.pause();
        const rec = new MicrophoneRecorder();
        recorderRef.current = rec;
        setSeconds(0);
        await rec.start((lvl) => setLevel(lvl));
        setIsRecording(true);
        timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to access microphone.');
      }
    } else {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsRecording(false);
      setLevel(0);
      try {
        const recorded = await recorderRef.current?.stop();
        if (!recorded) return;
        setIsProcessing(true);
        const turn = await onConverseVoice({
          audioBase64: recorded.base64,
          audioMimeType: recorded.mimeType,
          speakReply: autoSpeak,
        });
        setLatestTurn(turn);
        if (autoSpeak && turn.audioWavBase64) {
          playWavBase64(turn.audioWavBase64);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Voice analysis failed.');
      } finally {
        setIsProcessing(false);
      }
    }
  }

  async function handleAudioUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const validationErr = validateAudioFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    setIsProcessing(true);
    try {
      const encoded = await fileToBase64(file);
      const turn = await onConverseVoice({
        audioBase64: encoded.base64,
        audioMimeType: encoded.mimeType,
        speakReply: autoSpeak,
      });
      setLatestTurn(turn);
      if (autoSpeak && turn.audioWavBase64) {
        playWavBase64(turn.audioWavBase64);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audio upload analysis failed.');
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleTextVoiceSimulation(query: string) {
    if (!query.trim() || isProcessing || isRecording) return;
    setError(null);
    setIsProcessing(true);
    try {
      const turn = await onConverseVoice({
        textQuery: query.trim(),
        speakReply: autoSpeak,
      });
      setLatestTurn(turn);
      setFallbackText('');
      if (autoSpeak && turn.audioWavBase64) {
        playWavBase64(turn.audioWavBase64);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice assistant request failed.');
    } finally {
      setIsProcessing(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Main Voice Studio */}
      <section className="rounded-2xl bg-[#0A0F1E] text-white p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Microphone & Audio Upload Control */}
        <div className="lg:col-span-5 flex flex-col items-center text-center">
          <div className="flex flex-wrap items-center justify-between gap-3 w-full mb-6">
            <button
              onClick={() => void onToggleConsent(!aiContextConsent)}
              className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-[#BEF264] transition-colors"
            >
              <ShieldCheck className={`w-4 h-4 ${aiContextConsent ? 'text-[#10B981]' : 'text-slate-500'}`} />
              <span>{aiContextConsent ? 'Ledger context on' : 'Ledger context off'}</span>
            </button>

            <button
              onClick={() => void onToggleAutoSpeak(!autoSpeak)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-[#BEF264] transition-colors"
            >
              {autoSpeak ? <Volume2 className="w-4 h-4 text-[#BEF264]" /> : <VolumeX className="w-4 h-4" />}
              <span>{autoSpeak ? 'Spoken replies on' : 'Spoken replies off'}</span>
            </button>
          </div>

          <button
            onClick={() => void handleRecordToggle()}
            disabled={isProcessing}
            aria-label={isRecording ? 'Stop recording voice question' : 'Start recording voice question'}
            className={`relative w-32 h-32 rounded-full flex flex-col items-center justify-center transition-transform duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#BEF264]/40 ${
              isRecording
                ? 'bg-rose-600 text-white scale-105'
                : isProcessing
                  ? 'bg-[#111936] text-slate-300'
                  : 'bg-[#BEF264] text-[#0A0F1E] hover:scale-[1.03]'
            }`}
          >
            {isProcessing ? (
              <Loader2 className="w-9 h-9 animate-spin text-[#BEF264]" />
            ) : isRecording ? (
              <Square className="w-8 h-8 fill-current" />
            ) : (
              <Mic className="w-9 h-9" />
            )}
          </button>

          {/* Waveform visualizer */}
          <div className="mt-6 h-8 flex items-center justify-center gap-1.5">
            {Array.from({ length: 14 }).map((_, idx) => {
              const barScale = isRecording
                ? Math.max(0.18, level * (0.5 + (idx % 5) * 0.14))
                : isProcessing
                  ? 0.35
                  : 0.14;
              return (
                <span
                  key={idx}
                  style={{ height: `${Math.round(barScale * 28)}px` }}
                  className={`w-1 rounded-full transition-all duration-75 ${
                    isRecording ? 'bg-[#BEF264]' : 'bg-slate-600'
                  }`}
                />
              );
            })}
          </div>

          <p className="mt-3 text-sm font-medium text-white">
            {isProcessing
              ? 'Transcribing & interpreting intent...'
              : isRecording
                ? `Listening · 0:${String(seconds).padStart(2, '0')} — Tap to stop & ask`
                : 'Tap microphone to record a question'}
          </p>

          <input
            ref={audioFileInputRef}
            type="file"
            accept="audio/*"
            onChange={(e) => void handleAudioUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => audioFileInputRef.current?.click()}
            disabled={isProcessing || isRecording}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-slate-200 disabled:opacity-40 transition-colors"
          >
            <FileAudio className="w-4 h-4 text-[#BEF264]" />
            <span>Or upload audio file (WAV, MP3, M4A, WEBM)</span>
          </button>

          {error && (
            <p className="mt-4 text-xs text-rose-300 bg-rose-950/60 border border-rose-500/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        {/* Right: Active Transcript, Intent, Answer & Audio Playback */}
        <div className="lg:col-span-7 rounded-2xl bg-[#111936] border border-white/10 p-6 space-y-5">
          {latestTurn ? (
            <>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-400">Readable Transcript</p>
                  {latestTurn.intent && (
                    <span className="text-xs text-[#BEF264] font-medium">
                      Intent · {latestTurn.intent}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-base font-medium text-white">“{latestTurn.transcript}”</p>
              </div>

              <div className="pt-4 border-t border-white/10">
                <div className="flex items-center justify-between gap-4 mb-2">
                  <p className="text-xs font-medium text-[#BEF264]">BioSpend Conversational Response</p>
                  {latestTurn.audioWavBase64 && (
                    <button
                      onClick={toggleAudioPlayback}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors"
                    >
                      {isPlayingAudio ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{isPlayingAudio ? 'Pause voice' : 'Play response'}</span>
                    </button>
                  )}
                </div>
                <p className="text-sm text-slate-200 leading-relaxed">{latestTurn.reply}</p>
              </div>

              {latestTurn.highlights && latestTurn.highlights.length > 0 && (
                <div className="pt-4 border-t border-white/10 grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {latestTurn.highlights.map((h) => (
                    <div key={h.label}>
                      <p className="text-[11px] text-slate-400">{h.label}</p>
                      <p className="text-sm font-mono font-semibold tabular-nums text-[#BEF264] mt-0.5">
                        {h.value}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="py-8 space-y-4">
              <p className="font-display font-semibold text-lg text-white">
                Hands-free financial clarity ({currency})
              </p>
              <p className="text-sm text-slate-300 leading-relaxed">
                Record your voice or upload an audio memo. Gemini produces an accurate transcript, identifies your financial intent, and responds conversationally using your {currency} ledger & live FX context.
              </p>
              <div className="pt-2 space-y-2">
                <p className="text-xs text-slate-400">Try a quick prompt without a mic:</p>
                <div className="flex flex-wrap gap-2">
                  {getQuickVoicePrompts(currency).map((q) => (
                    <button
                      key={q}
                      onClick={() => void handleTextVoiceSimulation(q)}
                      disabled={isProcessing}
                      className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 transition-colors text-left"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Typed fallback input inside voice studio */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleTextVoiceSimulation(fallbackText);
            }}
            className="pt-2 flex items-center gap-2"
          >
            <input
              type="text"
              value={fallbackText}
              onChange={(e) => setFallbackText(e.target.value)}
              disabled={isProcessing || isRecording}
              placeholder="Or type a question to hear BioSpend answer aloud..."
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#0A0F1E] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#BEF264]"
            />
            <button
              type="submit"
              disabled={isProcessing || isRecording || !fallbackText.trim()}
              className="px-4 py-2.5 rounded-xl bg-[#10B981] text-[#0A0F1E] text-xs font-semibold hover:bg-emerald-400 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5 min-h-[42px] shrink-0"
            >
              <span>Ask</span>
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </section>

      {/* Voice Session History */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display font-semibold text-base text-[#0A0F1E]">
            Voice Session Log
          </h2>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {history.length} session{history.length === 1 ? '' : 's'}
          </span>
        </div>

        {history.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            Your voice transcripts and Gemini responses will appear here.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {history.map((item) => (
              <div key={item.id} className="py-4 space-y-1.5">
                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm font-semibold text-[#0A0F1E]">“{item.transcript}”</p>
                  <span className="text-xs text-slate-400 font-mono shrink-0">
                    {item.intent ? `${item.intent} · ` : ''}
                    {formatTime(item.timestamp)}
                  </span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">{item.reply}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
