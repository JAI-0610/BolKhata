import { useState } from 'react';
import { Activity, ChevronDown, ChevronUp, Cpu, Database, Sparkles } from 'lucide-react';
import type { AsrTelemetry, ParseResult, VoiceLogEntry } from '../../../shared/types';

interface PipelineInspectorProps {
  lastAsr: AsrTelemetry | null;
  lastNlu: ParseResult | null;
  lastSpokenReply: string;
  voiceLogs: VoiceLogEntry[];
}

export function PipelineInspector({
  lastAsr,
  lastNlu,
  lastSpokenReply,
  voiceLogs,
}: PipelineInspectorProps) {
  const [expanded, setExpanded] = useState(true);

  const extractedJson = lastNlu
    ? {
        intent: lastNlu.intent || lastNlu.status,
        status: lastNlu.status,
        customer: lastNlu.customer?.name || lastNlu.newCustomerName || null,
        items: lastNlu.items.map((i) => `${i.quantity} ${i.unit} ${i.name}`),
        amount: lastNlu.amount,
        mode: lastNlu.mode || null,
        fuzzy_matches: lastNlu.fuzzy_matches || [],
      }
    : null;

  return (
    <section
      aria-label="Live Voice AI Pipeline Inspector"
      className="rounded-2xl border border-border bg-card shadow-sm"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Cpu className="h-4 w-4 text-forest" aria-hidden="true" />
          <h2 className="text-sm font-bold text-slate-900">Live Voice AI Pipeline</h2>
          <span className="rounded-full bg-forest-soft px-2 py-0.5 text-[11px] font-semibold text-forest">
            faster-whisper int8 + rapidfuzz + SQLite
          </span>
          {lastAsr && (
            <span className="rounded-full bg-canvas px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
              {lastAsr.language} · {Math.round(lastAsr.confidence * 100)}% conf ·{' '}
              {Math.round(lastAsr.latency_ms)} ms
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-border px-4 py-4 sm:px-5">
          {!lastAsr && !lastNlu ? (
            <p className="text-xs text-slate-500">
              Speak a command or run a No-Mic Test chip to inspect live Whisper ASR confidence,
              fuzzy NLU entity JSON, and SQLite telemetry.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              {/* Stage 1: Whisper ASR Transcript */}
              <div className="rounded-xl border border-border bg-canvas p-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    <Activity className="h-3.5 w-3.5 text-forest" aria-hidden="true" />
                    1. Audio → ASR Transcript
                  </span>
                  {lastAsr && (
                    <span className="rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold text-forest tabular-nums">
                      {lastAsr.language} ({Math.round(lastAsr.confidence * 100)}%)
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-900">
                  “{lastAsr?.transcript || lastNlu?.rawTranscript}”
                </p>
                {lastAsr && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-slate-600 tabular-nums">
                    <span className="rounded bg-white px-1.5 py-0.5">
                      Latency: {Math.round(lastAsr.latency_ms)} ms
                    </span>
                    {typeof lastAsr.no_speech_prob === 'number' && (
                      <span className="rounded bg-white px-1.5 py-0.5">
                        No-speech: {lastAsr.no_speech_prob}
                      </span>
                    )}
                    {lastAsr.source && (
                      <span className="rounded bg-white px-1.5 py-0.5">{lastAsr.source}</span>
                    )}
                  </div>
                )}
              </div>

              {/* Stage 2: Fuzzy NLU JSON */}
              <div className="rounded-xl border border-border bg-canvas p-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    <Sparkles className="h-3.5 w-3.5 text-amber" aria-hidden="true" />
                    2. Fuzzy NLU Entities
                  </span>
                  {lastNlu?.fuzzy_matches && lastNlu.fuzzy_matches.length > 0 && (
                    <span className="rounded bg-amber-soft px-1.5 py-0.5 text-[11px] font-semibold text-amber tabular-nums">
                      {lastNlu.fuzzy_matches[0].query} → {lastNlu.fuzzy_matches[0].matched} (
                      {lastNlu.fuzzy_matches[0].score}%)
                    </span>
                  )}
                </div>
                <pre className="mt-2 max-h-36 overflow-auto rounded-lg bg-white p-2 text-[11px] leading-relaxed text-slate-800">
                  {JSON.stringify(extractedJson, null, 2)}
                </pre>
              </div>

              {/* Stage 3: SQLite Action & Spoken Reply */}
              <div className="rounded-xl border border-border bg-canvas p-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    <Database className="h-3.5 w-3.5 text-forest" aria-hidden="true" />
                    3. SQLite &amp; Spoken Reply
                  </span>
                  <span className="rounded bg-forest-soft px-1.5 py-0.5 text-[11px] font-semibold text-forest">
                    {lastNlu?.status}
                  </span>
                </div>
                <p className="mt-2 text-xs font-medium text-slate-800">
                  “{lastSpokenReply || 'Processed.'}”
                </p>
                {voiceLogs.length > 0 && (
                  <p className="mt-2 text-[11px] text-slate-500 tabular-nums">
                    SQLite `voice_logs`: {voiceLogs.length} recent{' '}
                    {voiceLogs.length === 1 ? 'event' : 'events'} stored
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
