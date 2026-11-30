import { useState, type FormEvent, type RefObject } from 'react';
import { Loader2, Mic, MicOff, Radio, Send, X } from 'lucide-react';
import type { Customer, ParseResult } from '../../../shared/types';

interface VoiceBarProps {
  isListening: boolean;
  isProcessing: boolean;
  rmsDb: number;
  vadActive: boolean;
  canvasRef: RefObject<HTMLCanvasElement>;
  isWakeListening: boolean;
  wakeWordEnabled: boolean;
  wakeAwake: boolean;
  interimTranscript: string;
  lastHeardTranscript: string;
  pendingPrompt: ParseResult | null;
  customers: Customer[];
  isShopEmpty: boolean;
  onToggleWakeWord: () => void;
  onStartListening: () => void;
  onStopListening: () => void;
  onSubmitTextCommand: (text: string) => void;
  onResolveCandidate: (customer: Customer) => void;
  onCancelPending: () => void;
}

export function VoiceBar({
  isListening,
  isProcessing,
  rmsDb,
  vadActive,
  canvasRef,
  isWakeListening,
  wakeWordEnabled,
  wakeAwake,
  interimTranscript,
  lastHeardTranscript,
  pendingPrompt,
  customers,
  isShopEmpty,
  onToggleWakeWord,
  onStartListening,
  onStopListening,
  onSubmitTextCommand,
  onResolveCandidate,
  onCancelPending,
}: VoiceBarProps) {
  const [typedCommand, setTypedCommand] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = typedCommand.trim();
    if (!cleaned) return;
    onSubmitTextCommand(cleaned);
    setTypedCommand('');
  };

  const meterPct = isListening
    ? Math.max(4, Math.min(100, Math.round(((rmsDb + 60) / 60) * 100)))
    : 0;

  return (
    <section
      aria-label="Voice command counter"
      className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={isListening ? onStopListening : onStartListening}
            disabled={isProcessing}
            aria-pressed={isListening}
            aria-label={
              isListening ? 'Stop recording and transcribe' : 'Start real-time voice recording'
            }
            className={`relative inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full font-semibold transition-all ${
              isProcessing
                ? 'bg-amber text-white shadow-md'
                : isListening
                  ? 'bg-danger text-white shadow-md ring-4 ring-danger-soft'
                  : 'bg-forest text-white shadow-sm hover:bg-forest-hover'
            }`}
          >
            {isProcessing ? (
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
            ) : isListening ? (
              <MicOff className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Mic className="h-6 w-6" aria-hidden="true" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900">
                {isProcessing
                  ? 'Transcribing with faster-whisper…'
                  : isListening
                    ? 'Recording Live Audio (WebSocket + Whisper)'
                    : wakeAwake
                      ? 'Wake word “Khata” detected — speak command'
                      : 'Voice AI Counter'}
              </span>
              <span className="hidden rounded-md border border-border bg-canvas px-2 py-0.5 text-[11px] font-medium text-slate-600 sm:inline-block">
                Hold <kbd className="font-mono font-semibold">Space</kbd> to speak
              </span>
              {isListening && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                    vadActive ? 'bg-forest-soft text-forest' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {vadActive ? 'VAD: Speech' : 'VAD: Noise Floor'} ({rmsDb} dB)
                </span>
              )}
            </div>

            <p className="mt-1 truncate text-sm text-slate-600">
              {interimTranscript ? (
                <span className="font-medium text-slate-900">“{interimTranscript}”</span>
              ) : lastHeardTranscript ? (
                <span>Last heard: “{lastHeardTranscript}”</span>
              ) : isShopEmpty ? (
                <span>
                  Say: “Stock mein 25 kilo basmati rice add karo” or “Vikram ke khate mein 350 rupaye likh do”
                </span>
              ) : (
                <span>Speak naturally in Hinglish, Hindi, Kannada, Tamil, or English</span>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleWakeWord}
          aria-pressed={wakeWordEnabled}
          className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
            wakeWordEnabled
              ? 'border-forest bg-forest-soft text-forest'
              : 'border-border bg-canvas text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Radio
            className={`h-3.5 w-3.5 ${isWakeListening ? 'animate-pulse text-forest' : ''}`}
            aria-hidden="true"
          />
          <span>Wake Word “Khata”: {wakeWordEnabled ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {/* Real-time Audio Waveform Canvas + dB Noise-Floor Meter */}
      <div className="mt-3 flex flex-col gap-2 rounded-xl border border-border bg-canvas p-2.5 sm:flex-row sm:items-center">
        <canvas
          ref={canvasRef}
          width={560}
          height={42}
          aria-label="Live microphone audio waveform"
          className="h-10 w-full flex-1 rounded-lg bg-white"
        />
        <div className="flex shrink-0 items-center gap-2 sm:w-44">
          <span className="text-[11px] font-semibold text-slate-500">dB</span>
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200">
            <div
              style={{ width: `${meterPct}%` }}
              className={`h-full transition-all duration-75 ${
                vadActive ? 'bg-forest' : 'bg-amber'
              }`}
            />
          </div>
          <span className="w-11 text-right text-[11px] font-bold text-slate-700 tabular-nums">
            {isListening ? `${rmsDb}dB` : 'Idle'}
          </span>
        </div>
      </div>

      {/* Direct typed command input */}
      <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
        <label htmlFor="voice-text-input" className="sr-only">
          Type a voice command in Hinglish, Hindi, Kannada, Tamil, or English
        </label>
        <input
          id="voice-text-input"
          type="text"
          value={typedCommand}
          onChange={(e) => setTypedCommand(e.target.value)}
          placeholder="Type any shop command (e.g. Stock mein 25 kilo basmati rice add karo) and press Enter…"
          className="min-w-0 flex-1 rounded-lg border border-border bg-canvas px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-forest focus:bg-white focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-forest-hover"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Run</span>
        </button>
      </form>

      {/* Pending clarification / disambiguation prompt */}
      {pendingPrompt && (
        <div
          role="region"
          aria-label="Clarification needed"
          className="mt-3 rounded-xl border border-amber/40 bg-amber-soft/70 p-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-amber">
                {pendingPrompt.spokenPrompt || 'Clarification needed'}
              </p>
              <p className="mt-0.5 text-xs text-slate-700">
                Tap an option below or speak your reply.
              </p>
            </div>
            <button
              type="button"
              onClick={onCancelPending}
              aria-label="Cancel pending entry"
              className="rounded-md p-1 text-slate-600 hover:bg-white/70 hover:text-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {pendingPrompt.status === 'DISAMBIGUATE_CUSTOMER' && pendingPrompt.candidates && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {pendingPrompt.candidates.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => onResolveCandidate(cand)}
                  className="inline-flex items-center gap-2 rounded-lg border border-amber/40 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 shadow-sm transition-colors hover:bg-forest-soft hover:text-forest"
                >
                  <span>{cand.name}</span>
                  <span className="rounded bg-amber-soft px-1.5 py-0.5 text-xs text-amber tabular-nums">
                    ₹{cand.balance} due
                  </span>
                </button>
              ))}
            </div>
          )}

          {pendingPrompt.status === 'MISSING_CUSTOMER' && customers.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {customers.map((cust) => (
                <button
                  key={cust.id}
                  type="button"
                  onClick={() => onResolveCandidate(cust)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-forest hover:bg-forest-soft hover:text-forest"
                >
                  <span>{cust.name}</span>
                  <span className="text-slate-500 tabular-nums">(₹{cust.balance})</span>
                </button>
              ))}
            </div>
          )}

          {pendingPrompt.status === 'MISSING_AMOUNT' && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {[50, 100, 150, 200, 350, 500].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => onSubmitTextCommand(`${amt} rupaye`)}
                  className="rounded-lg border border-amber/40 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 tabular-nums hover:bg-forest-soft hover:text-forest"
                >
                  ₹{amt}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
