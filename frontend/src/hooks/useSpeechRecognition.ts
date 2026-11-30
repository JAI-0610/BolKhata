import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupportedLanguage } from '../../../shared/types';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export interface UseSpeechRecognitionOptions {
  language: SupportedLanguage;
  wakeWordEnabled: boolean;
  onCommand: (transcript: string) => void;
  onErrorMessage?: (message: string) => void;
}

export function useSpeechRecognition({
  language,
  wakeWordEnabled,
  onCommand,
  onErrorMessage,
}: UseSpeechRecognitionOptions) {
  const isSupported = getSpeechRecognitionCtor() !== null;
  const [isListening, setIsListening] = useState(false);
  const [isWakeListening, setIsWakeListening] = useState(false);
  const [wakeAwake, setWakeAwake] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const wakeRecognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const onCommandRef = useRef(onCommand);
  const onErrorRef = useRef(onErrorMessage);
  const wakeAwakeRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  onCommandRef.current = onCommand;
  onErrorRef.current = onErrorMessage;

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const analyserRef = useRef<AnalyserNode | null>(null);

  const startAudioMeter = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      if (!mediaStreamRef.current) {
        mediaStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      if (!audioCtxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(mediaStreamRef.current);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        analyserRef.current = analyser;
      } else if (audioCtxRef.current.state === 'suspended') {
        await audioCtxRef.current.resume();
      }

      const analyser = analyserRef.current!;
      const buffer = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i++) sum += buffer[i];
        const avg = sum / buffer.length / 128;
        setAudioLevel(Math.min(1, avg));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setAudioLevel(0.45);
    }
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
    }
    setIsListening(false);
    stopAudioMeter();
  }, [stopAudioMeter]);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onErrorRef.current?.(
        'Web Speech API is unavailable in this browser. Type a command or click a demo chip below.'
      );
      return;
    }

    // Pause wake listener while push-to-talk / manual mic is active
    if (wakeRecognitionRef.current) {
      try {
        wakeRecognitionRef.current.abort();
      } catch {
        // Ignore
      }
      wakeRecognitionRef.current = null;
      setIsWakeListening(false);
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
    }

    const rec = new Ctor();
    rec.lang = language;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    let finalText = '';

    rec.onstart = () => {
      setIsListening(true);
      setInterimTranscript('');
      void startAudioMeter();
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalText += ` ${transcript}`;
        } else {
          interim += transcript;
        }
      }
      setInterimTranscript((finalText + ' ' + interim).trim());
    };

    rec.onerror = (event) => {
      setIsListening(false);
      stopAudioMeter();
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        onErrorRef.current?.(
          'Microphone permission denied. Please allow mic access or use the demo chips.'
        );
      } else if (event.error === 'no-speech') {
        onErrorRef.current?.('Shoor zyada hai, phir se boliye.');
      }
    };

    rec.onend = () => {
      setIsListening(false);
      stopAudioMeter();
      const submitted = finalText.trim();
      setInterimTranscript('');
      if (submitted) {
        onCommandRef.current(submitted);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setIsListening(false);
      stopAudioMeter();
    }
  }, [language, startAudioMeter, stopAudioMeter]);

  // Passive Wake Word ("Khata") listener
  useEffect(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!wakeWordEnabled || !Ctor || isListening) {
      if (wakeRecognitionRef.current) {
        try {
          wakeRecognitionRef.current.abort();
        } catch {
          // Ignore
        }
        wakeRecognitionRef.current = null;
      }
      setIsWakeListening(false);
      return;
    }

    let cancelled = false;
    const startWakeLoop = () => {
      if (cancelled) return;
      const rec = new Ctor();
      rec.lang = language;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        if (!cancelled) setIsWakeListening(true);
      };

      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = (result[0]?.transcript || '').trim();
          const lower = text.toLowerCase();

          if (!wakeAwakeRef.current) {
            const wakeMatch = lower.match(/\b(?:bol\s*khata|bolkhata|khata)\b|खाता/);
            if (wakeMatch) {
              const afterWake = text
                .slice((wakeMatch.index ?? 0) + wakeMatch[0].length)
                .replace(/^[\s,.:-]+/, '')
                .trim();

              if (result.isFinal && afterWake.length > 2) {
                setInterimTranscript('');
                onCommandRef.current(afterWake);
              } else {
                wakeAwakeRef.current = true;
                setWakeAwake(true);
                setInterimTranscript(afterWake || 'Listening after "Khata"...');
              }
            }
          } else {
            setInterimTranscript(text);
            if (result.isFinal) {
              const cleaned = text
                .replace(/^(?:bol\s*khata|bolkhata|khata|खाता)[\s,.:-]*/i, '')
                .trim();
              wakeAwakeRef.current = false;
              setWakeAwake(false);
              setInterimTranscript('');
              if (cleaned) {
                onCommandRef.current(cleaned);
              }
            }
          }
        }
      };

      rec.onerror = () => {
        setIsWakeListening(false);
      };

      rec.onend = () => {
        setIsWakeListening(false);
        if (!cancelled && wakeWordEnabled && !isListening) {
          window.setTimeout(startWakeLoop, 350);
        }
      };

      wakeRecognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        setIsWakeListening(false);
      }
    };

    startWakeLoop();

    return () => {
      cancelled = true;
      if (wakeRecognitionRef.current) {
        try {
          wakeRecognitionRef.current.abort();
        } catch {
          // Ignore
        }
        wakeRecognitionRef.current = null;
      }
      setIsWakeListening(false);
    };
  }, [wakeWordEnabled, language, isListening]);

  useEffect(() => {
    return () => {
      stopAudioMeter();
      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) {
          track.stop();
        }
        mediaStreamRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopAudioMeter]);

  return {
    isSupported,
    isListening,
    isWakeListening,
    wakeAwake,
    interimTranscript,
    audioLevel,
    startListening,
    stopListening,
  };
}
