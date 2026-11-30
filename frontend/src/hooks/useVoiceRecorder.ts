import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type {
  AsrTelemetry,
  PendingAction,
  SupportedLanguage,
  VoicePipelineResponse,
} from '../../../shared/types';
import { getVoiceWebSocketUrl, uploadAudioForTranscription } from '../lib/api';

export interface UseVoiceRecorderOptions {
  language: SupportedLanguage;
  offlineMode: boolean;
  canvasRef: RefObject<HTMLCanvasElement>;
  pendingAction: PendingAction | null;
  awaitingRestockApproval: boolean;
  onPipelineResponse: (response: VoicePipelineResponse) => void;
  onFallbackToWebSpeech: () => void;
  onErrorMessage: (message: string) => void;
}

export function useVoiceRecorder({
  language,
  offlineMode,
  canvasRef,
  pendingAction,
  awaitingRestockApproval,
  onPipelineResponse,
  onFallbackToWebSpeech,
  onErrorMessage,
}: UseVoiceRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [rmsDb, setRmsDb] = useState(-60);
  const [vadActive, setVadActive] = useState(false);
  const [liveWsStatus, setLiveWsStatus] = useState<'idle' | 'streaming' | 'transcribing'>('idle');

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const rafRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wsAsrTempRef = useRef<AsrTelemetry | null>(null);

  const latestPropsRef = useRef({
    language,
    offlineMode,
    pendingAction,
    awaitingRestockApproval,
    onPipelineResponse,
    onFallbackToWebSpeech,
    onErrorMessage,
  });
  latestPropsRef.current = {
    language,
    offlineMode,
    pendingAction,
    awaitingRestockApproval,
    onPipelineResponse,
    onFallbackToWebSpeech,
    onErrorMessage,
  };

  const drawFlatCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();
  }, [canvasRef]);

  useEffect(() => {
    drawFlatCanvas();
  }, [drawFlatCanvas]);

  const stopMeterLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setRmsDb(-60);
    setVadActive(false);
    drawFlatCanvas();
  }, [drawFlatCanvas]);

  const startMeterLoop = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;

    const timeData = new Uint8Array(analyser.fftSize);
    let frameCount = 0;

    const tick = () => {
      analyser.getByteTimeDomainData(timeData);

      // Compute RMS dB (-60 to 0 dBFS)
      let sumSq = 0;
      for (let i = 0; i < timeData.length; i++) {
        const norm = (timeData[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / timeData.length);
      const db = rms <= 1e-4 ? -60 : Math.max(-60, Math.min(0, 20 * Math.log10(rms)));

      if (frameCount % 3 === 0) {
        setRmsDb(Math.round(db));
        setVadActive(db > -40);
      }
      frameCount += 1;

      // Render crisp live waveform on <canvas>
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const { width, height } = canvas;
          ctx.clearRect(0, 0, width, height);
          ctx.lineWidth = 2;
          ctx.strokeStyle = db > -40 ? '#0F5132' : '#94A3B8';
          ctx.beginPath();

          const sliceWidth = width / timeData.length;
          let x = 0;
          for (let i = 0; i < timeData.length; i++) {
            const v = timeData[i] / 128.0;
            const y = (v * height) / 2;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
            x += sliceWidth;
          }
          ctx.lineTo(width, height / 2);
          ctx.stroke();
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    tick();
  }, [canvasRef]);

  const ensureAudioPipeline = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('MediaDevices API unavailable');
    }
    if (!streamRef.current) {
      streamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    }
    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(streamRef.current);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      analyserRef.current = analyser;
    } else if (audioCtxRef.current.state === 'suspended') {
      await audioCtxRef.current.resume();
    }
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    setIsRecording(false);
    stopMeterLoop();
  }, [stopMeterLoop]);

  const startRecording = useCallback(async () => {
    const props = latestPropsRef.current;
    if (props.offlineMode || typeof MediaRecorder === 'undefined') {
      props.onFallbackToWebSpeech();
      return;
    }

    try {
      await ensureAudioPipeline();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('unavailable')) {
        props.onFallbackToWebSpeech();
      } else {
        props.onErrorMessage(
          'Microphone access blocked. Allow mic permission or use the No-Mic Test chips.'
        );
      }
      return;
    }

    const stream = streamRef.current!;
    const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', ''];
    const mimeType =
      preferredTypes.find((t) => !t || MediaRecorder.isTypeSupported(t)) || '';

    chunksRef.current = [];
    wsAsrTempRef.current = null;

    // Open WebSocket stream to /ws/voice if available
    let wsConnected = false;
    try {
      const ws = new WebSocket(getVoiceWebSocketUrl());
      wsRef.current = ws;
      ws.onopen = () => {
        wsConnected = true;
        setLiveWsStatus('streaming');
        ws.send(
          JSON.stringify({
            type: 'config',
            mimeType: mimeType || 'audio/webm',
            language: latestPropsRef.current.language,
            pendingAction: latestPropsRef.current.pendingAction,
            awaitingRestockApproval: latestPropsRef.current.awaitingRestockApproval,
          })
        );
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as Record<string, unknown>;
          if (msg.type === 'transcript') {
            wsAsrTempRef.current = {
              transcript: String(msg.text || ''),
              language: String(msg.language || 'unknown'),
              confidence: Number(msg.confidence || 0),
              latency_ms: Number(msg.latency_ms || 0),
              avg_logprob: Number(msg.avg_logprob || 0),
              no_speech_prob: Number(msg.no_speech_prob || 0),
              initial_prompt: String(msg.initial_prompt || ''),
              is_noise: Boolean(msg.is_noise),
              source: 'faster-whisper-ws',
            };
          } else if (msg.type === 'nlu_result') {
            wsAsrTempRef.current = {
              ...(wsAsrTempRef.current || {
                transcript: '',
                language: 'unknown',
                confidence: 0,
                latency_ms: 0,
              }),
            };
            (ws as unknown as { _pendingNlu?: Record<string, unknown> })._pendingNlu = msg;
          } else if (msg.type === 'state_update') {
            const pendingNlu = (ws as unknown as { _pendingNlu?: Record<string, unknown> })
              ._pendingNlu;
            setIsProcessing(false);
            setLiveWsStatus('idle');
            if (pendingNlu && wsAsrTempRef.current) {
              latestPropsRef.current.onPipelineResponse({
                asr: wsAsrTempRef.current,
                nlu: pendingNlu.nlu as VoicePipelineResponse['nlu'],
                spoken_reply: String(pendingNlu.spoken_reply || ''),
                toast_kind: pendingNlu.toast_kind as VoicePipelineResponse['toast_kind'],
                toast_title: String(pendingNlu.toast_title || ''),
                toast_detail: String(pendingNlu.toast_detail || ''),
                openClosingModal: Boolean(pendingNlu.openClosingModal),
                triggerRestockWhatsApp: Boolean(pendingNlu.triggerRestockWhatsApp),
                state: msg.state as VoicePipelineResponse['state'],
                transaction: msg.transaction as VoicePipelineResponse['transaction'],
              });
            }
            ws.close();
          }
        } catch {
          // Ignore malformed WS packet
        }
      };
      ws.onerror = () => {
        wsConnected = false;
      };
    } catch {
      wsConnected = false;
    }

    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    recorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunksRef.current.push(e.data);
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(e.data);
        }
      }
    };

    recorder.onstop = async () => {
      const blob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' });
      if (blob.size < 100) return;

      setIsProcessing(true);
      setLiveWsStatus('transcribing');

      if (wsConnected && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'end_speech' }));
        // Safety fallback if WS doesn't respond within 15s
        window.setTimeout(() => {
          setIsProcessing(false);
          setLiveWsStatus('idle');
        }, 15000);
        return;
      }

      // REST multipart fallback via POST /api/voice/transcribe
      const res = await uploadAudioForTranscription(
        blob,
        latestPropsRef.current.language,
        latestPropsRef.current.pendingAction,
        latestPropsRef.current.awaitingRestockApproval
      );
      setIsProcessing(false);
      setLiveWsStatus('idle');

      if (res) {
        latestPropsRef.current.onPipelineResponse(res);
      } else {
        latestPropsRef.current.onFallbackToWebSpeech();
      }
    };

    recorder.start(250);
    setIsRecording(true);
    startMeterLoop();
  }, [ensureAudioPipeline, startMeterLoop]);

  useEffect(() => {
    return () => {
      stopMeterLoop();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore
        }
      }
      if (streamRef.current) {
        for (const t of streamRef.current.getTracks()) t.stop();
        streamRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopMeterLoop]);

  return {
    isRecording,
    isProcessing,
    rmsDb,
    vadActive,
    liveWsStatus,
    startRecording,
    stopRecording,
  };
}
