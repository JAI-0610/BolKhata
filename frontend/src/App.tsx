import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Loader2,
  Mic,
  MicOff,
  Settings,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { ClosingModal } from './components/ClosingModal';
import { CustomerDetailModal } from './components/CustomerDetailModal';
import { CustomerLedger } from './components/CustomerLedger';
import { FeedbackToast, type ToastNotice } from './components/FeedbackToast';
import { InventoryPanel } from './components/InventoryPanel';
import { KpiStrip } from './components/KpiStrip';
import { PipelineInspector } from './components/PipelineInspector';
import { ShopSettingsModal } from './components/ShopSettingsModal';
import { TransactionFeed } from './components/TransactionFeed';
import { VoiceBar } from './components/VoiceBar';
import { useOfflineSync } from './hooks/useOfflineSync';
import { useSpeechRecognition } from './hooks/useSpeechRecognition';
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis';
import { useVoiceRecorder } from './hooks/useVoiceRecorder';
import {
  addCustomerApi,
  addInventoryItemApi,
  adjustInventoryApi,
  commitTransaction,
  editLatestTransactionAmount,
  fetchAuthSession,
  getSyncWebSocketUrl,
  logoutShopApi,
  sendVoiceCommand,
  undoLatestTransaction,
  updateShopSettingsApi,
} from './lib/api';
import { parseCommand } from './lib/parser';
import { buildSupplierRestockWhatsAppUrl } from './lib/whatsapp';
import { createEmptyShopState } from './data/seedData';
import type {
  AsrTelemetry,
  AuthSessionResponse,
  Customer,
  ParseResult,
  PaymentMode,
  PendingAction,
  ShopProfile,
  ShopState,
  SupportedLanguage,
  UserAccount,
  VoicePipelineResponse,
} from '../../shared/types';

const LANGUAGE_OPTIONS: Array<{ value: SupportedLanguage; label: string }> = [
  { value: 'en-IN', label: 'Hinglish / en-IN' },
  { value: 'hi-IN', label: 'Hindi / hi-IN' },
  { value: 'kn-IN', label: 'Kannada / kn-IN' },
  { value: 'ta-IN', label: 'Tamil / ta-IN' },
];

export default function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [shop, setShop] = useState<ShopProfile | null>(null);

  const [shopState, setShopState] = useState<ShopState>(() => createEmptyShopState());
  const [language, setLanguage] = useState<SupportedLanguage>('en-IN');
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const [lastHeardTranscript, setLastHeardTranscript] = useState('');
  const [pendingResult, setPendingResult] = useState<ParseResult | null>(null);
  const [closingOpen, setClosingOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [awaitingRestockApproval, setAwaitingRestockApproval] = useState(false);
  const [restockApproved, setRestockApproved] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [undoSecondsLeft, setUndoSecondsLeft] = useState(0);
  const [multiDeviceSynced, setMultiDeviceSynced] = useState(false);

  const [lastAsr, setLastAsr] = useState<AsrTelemetry | null>(null);
  const [lastNlu, setLastNlu] = useState<ParseResult | null>(null);
  const [lastSpokenReply, setLastSpokenReply] = useState('');

  const spaceHeldRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { speak } = useSpeechSynthesis(language, voiceMuted);

  const showToast = useCallback((next: Omit<ToastNotice, 'id'>, enableUndoTimer = false) => {
    setToast({ ...next, id: `toast-${Date.now()}` });
    setUndoSecondsLeft(enableUndoTimer ? 10 : 0);
  }, []);

  useEffect(() => {
    if (undoSecondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setUndoSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [undoSecondsLeft]);

  const handleSynced = useCallback(
    (syncedState: ShopState | null, syncedCount: number) => {
      if (syncedState) setShopState(syncedState);
      if (syncedCount > 0) {
        showToast(
          {
            kind: 'success',
            title: 'Back Online & Synced',
            detail: `Synced ${syncedCount} offline ${
              syncedCount === 1 ? 'entry' : 'entries'
            } to SQLite.`,
          },
          false
        );
        speak('Offline entries sync ho gayi hain.');
      }
    },
    [showToast, speak]
  );

  const {
    isOffline,
    simulatedOffline,
    setSimulatedOffline,
    queuedCount,
    isSyncing,
    refreshQueuedCount,
  } = useOfflineSync(handleSynced);

  // Check authenticated session on load
  useEffect(() => {
    let active = true;
    void fetchAuthSession().then((session) => {
      if (!active) return;
      if (session) {
        setUser(session.user);
        setShop(session.shop);
        setShopState(session.state);
        setLanguage(session.shop.defaultLanguage || 'en-IN');
      }
      setAuthLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  // Multi-device real-time WebSocket sync (/ws/sync/{shop_id})
  useEffect(() => {
    if (!shop?.id || isOffline) {
      setMultiDeviceSynced(false);
      return;
    }

    let closed = false;
    let ws: WebSocket | null = null;
    let pingTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(getSyncWebSocketUrl(shop.id));
        ws.onopen = () => {
          setMultiDeviceSynced(true);
          pingTimer = window.setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send('ping');
            }
          }, 25000);
        };
        ws.onmessage = (evt) => {
          if (evt.data === 'pong') return;
          try {
            const msg = JSON.parse(evt.data as string) as {
              type?: string;
              state?: ShopState;
            };
            if (msg.type === 'state_sync' && msg.state) {
              setShopState(msg.state);
            }
          } catch {
            // Ignore malformed sync frame
          }
        };
        ws.onclose = () => {
          setMultiDeviceSynced(false);
          if (pingTimer) window.clearInterval(pingTimer);
          if (!closed) {
            reconnectTimer = window.setTimeout(connect, 3000);
          }
        };
      } catch {
        setMultiDeviceSynced(false);
      }
    };

    connect();

    return () => {
      closed = true;
      setMultiDeviceSynced(false);
      if (pingTimer) window.clearInterval(pingTimer);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
    };
  }, [shop?.id, isOffline]);

  const handleAuthenticated = (session: AuthSessionResponse) => {
    setUser(session.user);
    setShop(session.shop);
    setShopState(session.state);
    setLanguage(session.shop.defaultLanguage || 'en-IN');
    setLastAsr(null);
    setLastNlu(null);
    setLastSpokenReply('');
    setPendingResult(null);
    setToast(null);
  };

  const handleLogout = async () => {
    await logoutShopApi();
    setSettingsOpen(false);
    setUser(null);
    setShop(null);
    setShopState(createEmptyShopState());
    setPendingResult(null);
    setToast(null);
  };

  const handleUndo = useCallback(async () => {
    try {
      const res = await undoLatestTransaction(shopState, isOffline);
      setShopState(res.state);
      refreshQueuedCount();
      setUndoSecondsLeft(0);
      showToast(
        {
          kind: 'info',
          title: `Reverted: ${res.reverted.customerName} (₹${res.reverted.amount})`,
          detail: 'Customer balance and inventory stock restored.',
        },
        false
      );
      speak('Last entry wapas le li gayi hai.');
    } catch {
      showToast({ kind: 'error', title: 'Nothing left to undo.' }, false);
      speak('Undo karne ke liye koi entry nahi hai.');
    }
  }, [isOffline, refreshQueuedCount, shopState, showToast, speak]);

  const openClosingSummary = useCallback(() => {
    setClosingOpen(true);
    setAwaitingRestockApproval(true);
    setRestockApproved(false);
    const { cashToday, upiToday, newUdhaarToday, lowStockCount } = shopState.kpis;
    speak(
      `Aaj Cash ${cashToday} rupaye, UPI ${upiToday} rupaye, aur naya Udhaar ${newUdhaarToday} rupaye hua. ${lowStockCount} items low stock hain. Kya supplier ko WhatsApp restock message draft karoon?`
    );
  }, [shopState.kpis, speak]);

  const handlePipelineResponse = useCallback(
    (res: VoicePipelineResponse) => {
      setLastAsr(res.asr);
      setLastNlu(res.nlu);
      setLastSpokenReply(res.spoken_reply);
      if (res.asr?.transcript) {
        setLastHeardTranscript(res.asr.transcript);
      }
      setShopState(res.state);

      if (
        res.nlu.status === 'DISAMBIGUATE_CUSTOMER' ||
        res.nlu.status === 'MISSING_CUSTOMER' ||
        res.nlu.status === 'MISSING_AMOUNT'
      ) {
        setPendingResult(res.nlu);
        if (res.spoken_reply) speak(res.spoken_reply);
        return;
      }

      setPendingResult(null);

      if (res.openClosingModal) {
        setClosingOpen(true);
        setAwaitingRestockApproval(true);
        setRestockApproved(false);
      }

      if (res.triggerRestockWhatsApp) {
        setAwaitingRestockApproval(false);
        setRestockApproved(true);
        const lowItems = res.state.inventory.filter((i) => i.stock < i.lowStockThreshold);
        const waUrl = buildSupplierRestockWhatsAppUrl(lowItems, res.state);
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      }

      if (res.toast_title) {
        showToast(
          {
            kind: res.toast_kind || 'info',
            title: res.toast_title,
            detail: res.toast_detail,
            transaction: res.transaction || undefined,
          },
          Boolean(res.transaction)
        );
      }
      if (res.spoken_reply) {
        speak(res.spoken_reply);
      }
    },
    [showToast, speak]
  );

  // Offline local fallback executor
  const executeLocalFallbackCommand = useCallback(
    async (parsed: ParseResult) => {
      setLastAsr({
        transcript: parsed.rawTranscript,
        language,
        confidence: 1,
        latency_ms: 1,
        source: 'local-offline-fallback',
      });
      setLastNlu(parsed);

      if (parsed.status === 'NOISE') {
        const errMsg = parsed.spokenPrompt || 'Shoor zyada hai, phir se boliye.';
        setLastSpokenReply(errMsg);
        showToast({ kind: 'error', title: errMsg, detail: 'No ledger entry was saved.' }, false);
        speak(errMsg);
        return;
      }

      if (
        parsed.status === 'DISAMBIGUATE_CUSTOMER' ||
        parsed.status === 'MISSING_CUSTOMER' ||
        parsed.status === 'MISSING_AMOUNT'
      ) {
        setPendingResult(parsed);
        setLastSpokenReply(parsed.spokenPrompt || '');
        if (parsed.spokenPrompt) speak(parsed.spokenPrompt);
        return;
      }

      setPendingResult(null);

      switch (parsed.intent) {
        case 'ADD_CREDIT': {
          if (!parsed.customer || parsed.amount === null) return;
          const res = await commitTransaction(
            shopState,
            {
              type: 'CREDIT',
              mode: 'UDHAAR',
              customerId: parsed.customer.id,
              customerName: parsed.customer.name,
              items: parsed.items,
              amount: parsed.amount,
              rawTranscript: parsed.rawTranscript,
            },
            isOffline
          );
          setShopState(res.state);
          refreshQueuedCount();
          const reply = `${parsed.customer.name} ke khate mein ${parsed.amount} rupaye udhaar likh diye.`;
          setLastSpokenReply(reply);
          showToast(
            {
              kind: 'success',
              title: `Added ₹${parsed.amount} Udhaar to ${parsed.customer.name}`,
              detail: res.queuedOffline ? 'Offline Queued' : undefined,
              transaction: res.transaction,
            },
            true
          );
          speak(reply);
          break;
        }
        case 'RECORD_PAYMENT': {
          if (!parsed.customer || parsed.amount === null) return;
          const mode = parsed.mode || 'UPI';
          const res = await commitTransaction(
            shopState,
            {
              type: 'PAYMENT',
              mode,
              customerId: parsed.customer.id,
              customerName: parsed.customer.name,
              items: [],
              amount: parsed.amount,
              rawTranscript: parsed.rawTranscript,
            },
            isOffline
          );
          setShopState(res.state);
          refreshQueuedCount();
          const reply = `${parsed.customer.name} se ${parsed.amount} rupaye ${mode} mila.`;
          setLastSpokenReply(reply);
          showToast(
            {
              kind: 'success',
              title: `Recorded ₹${parsed.amount} ${mode} from ${parsed.customer.name}`,
              detail: res.queuedOffline ? 'Offline Queued' : undefined,
              transaction: res.transaction,
            },
            true
          );
          speak(reply);
          break;
        }
        case 'CASH_SALE': {
          if (parsed.amount === null) return;
          const mode = parsed.mode || 'CASH';
          const res = await commitTransaction(
            shopState,
            {
              type: 'SALE',
              mode,
              customerId: null,
              customerName: 'Walk-in Customer',
              items: parsed.items,
              amount: parsed.amount,
              rawTranscript: parsed.rawTranscript,
            },
            isOffline
          );
          setShopState(res.state);
          refreshQueuedCount();
          const reply = `${mode} mein ${parsed.amount} rupaye ki sale darj ho gayi.`;
          setLastSpokenReply(reply);
          showToast(
            {
              kind: 'success',
              title: `${mode} Sale Recorded: ₹${parsed.amount}`,
              detail: res.queuedOffline ? 'Offline Queued' : undefined,
              transaction: res.transaction,
            },
            true
          );
          speak(reply);
          break;
        }
        case 'CHECK_BALANCE': {
          if (!parsed.customer) return;
          const current =
            shopState.customers.find((c) => c.id === parsed.customer!.id) || parsed.customer;
          const reply = `${current.name} ka ${Math.max(0, current.balance)} rupaye baki hai.`;
          setLastSpokenReply(reply);
          showToast(
            {
              kind: 'info',
              title: `${current.name}: ₹${Math.max(0, current.balance)} baki hai`,
              detail: `Last entry: ${current.lastEntryLabel}`,
            },
            false
          );
          speak(reply);
          break;
        }
        case 'EDIT_AMOUNT': {
          if (parsed.amount === null) return;
          const res = await editLatestTransactionAmount(shopState, parsed.amount, isOffline);
          setShopState(res.state);
          refreshQueuedCount();
          const reply = `Amount badal kar ${res.updated.amount} rupaye kar diya gaya hai.`;
          setLastSpokenReply(reply);
          showToast(
            {
              kind: 'success',
              title: `Updated latest amount: ₹${res.oldAmount} → ₹${res.updated.amount}`,
              transaction: res.updated,
            },
            true
          );
          speak(reply);
          break;
        }
        case 'UNDO':
          await handleUndo();
          break;
        case 'CLOSING_SUMMARY':
          openClosingSummary();
          break;
        case 'APPROVE_RESTOCK': {
          setAwaitingRestockApproval(false);
          setRestockApproved(true);
          const lowItems = shopState.inventory.filter((i) => i.stock < i.lowStockThreshold);
          window.open(
            buildSupplierRestockWhatsAppUrl(lowItems, shopState),
            '_blank',
            'noopener,noreferrer'
          );
          break;
        }
      }
    },
    [
      handleUndo,
      isOffline,
      language,
      openClosingSummary,
      refreshQueuedCount,
      shopState,
      showToast,
      speak,
    ]
  );

  const handleVoiceOrTextCommand = useCallback(
    async (transcript: string) => {
      setLastHeardTranscript(transcript);
      if (!isOffline) {
        const backendRes = await sendVoiceCommand(
          transcript,
          language,
          pendingResult?.pendingAction || null,
          awaitingRestockApproval
        );
        if (backendRes) {
          handlePipelineResponse(backendRes);
          return;
        }
      }

      const parsed = parseCommand(transcript, shopState.customers, shopState.inventory, {
        pendingAction: pendingResult?.pendingAction || null,
        awaitingRestockApproval,
      });
      await executeLocalFallbackCommand(parsed);
    },
    [
      awaitingRestockApproval,
      executeLocalFallbackCommand,
      handlePipelineResponse,
      isOffline,
      language,
      pendingResult,
      shopState.customers,
      shopState.inventory,
    ]
  );

  const handleResolveCandidate = useCallback(
    (customer: Customer) => {
      if (!pendingResult?.pendingAction) return;
      const pending: PendingAction = pendingResult.pendingAction;
      if (pending.intent === 'CHECK_BALANCE') {
        void handleVoiceOrTextCommand(`${customer.name} ka kitna baki hai?`);
        return;
      }
      if (pending.amount === null) {
        const nextPending: ParseResult = {
          status: 'MISSING_AMOUNT',
          intent: pending.intent,
          mode: pending.mode,
          customer,
          items: pending.items,
          amount: null,
          spokenPrompt: `${customer.name} ke liye kitne rupaye likhne hain?`,
          pendingAction: {
            ...pending,
            customerId: customer.id,
            customerName: customer.name,
          },
          rawTranscript: pending.rawTranscript,
        };
        setPendingResult(nextPending);
        speak(nextPending.spokenPrompt!);
        return;
      }
      void handleVoiceOrTextCommand(customer.name);
    },
    [handleVoiceOrTextCommand, pendingResult, speak]
  );

  const webSpeech = useSpeechRecognition({
    language,
    wakeWordEnabled,
    onCommand: (t) => {
      void handleVoiceOrTextCommand(t);
    },
    onErrorMessage: (msg) => {
      showToast({ kind: 'error', title: msg }, false);
      if (msg.toLowerCase().includes('shoor')) {
        speak('Shoor zyada hai, phir se boliye.');
      }
    },
  });

  const recorder = useVoiceRecorder({
    language,
    offlineMode: isOffline,
    canvasRef,
    pendingAction: pendingResult?.pendingAction || null,
    awaitingRestockApproval,
    onPipelineResponse: handlePipelineResponse,
    onFallbackToWebSpeech: () => {
      if (webSpeech.isListening) webSpeech.stopListening();
      else webSpeech.startListening();
    },
    onErrorMessage: (msg) => {
      showToast({ kind: 'error', title: msg }, false);
    },
  });

  const activeListening = recorder.isRecording || webSpeech.isListening;
  const startListeningUnified = useCallback(() => {
    void recorder.startRecording();
  }, [recorder]);
  const stopListeningUnified = useCallback(() => {
    if (recorder.isRecording) recorder.stopRecording();
    if (webSpeech.isListening) webSpeech.stopListening();
  }, [recorder, webSpeech]);

  // Hold Space Push-to-Talk outside interactive controls/dialogs
  useEffect(() => {
    if (!user) return;
    const isInteractiveTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'BUTTON' ||
        tag === 'A' ||
        target.isContentEditable ||
        Boolean(target.closest('dialog'))
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code !== 'Space' ||
        e.repeat ||
        isInteractiveTarget(e.target) ||
        closingOpen ||
        settingsOpen ||
        Boolean(selectedCustomerId)
      ) {
        return;
      }
      e.preventDefault();
      if (!spaceHeldRef.current) {
        spaceHeldRef.current = true;
        startListeningUnified();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (spaceHeldRef.current) {
        spaceHeldRef.current = false;
        stopListeningUnified();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    closingOpen,
    selectedCustomerId,
    settingsOpen,
    startListeningUnified,
    stopListeningUnified,
    user,
  ]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-forest" aria-hidden="true" />
          <span>Loading BolKhata…</span>
        </div>
      </div>
    );
  }

  if (!user || !shop) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const isShopEmpty =
    shopState.customers.length === 0 &&
    shopState.inventory.length === 0 &&
    shopState.transactions.length === 0;

  const selectedCustomer = selectedCustomerId
    ? shopState.customers.find((c) => c.id === selectedCustomerId) || null
    : null;

  const handleAddCustomer = async (payload: { name: string; tag: string; phone: string }) => {
    const nextState = await addCustomerApi(shopState, payload, isOffline);
    setShopState(nextState);
    showToast({ kind: 'success', title: `Customer added: ${payload.name}` }, false);
  };

  const handleAddProduct = async (payload: {
    name: string;
    unit: string;
    stock: number;
    pricePerUnit: number;
    lowStockThreshold: number;
  }) => {
    const nextState = await addInventoryItemApi(shopState, payload, isOffline);
    setShopState(nextState);
    showToast(
      { kind: 'success', title: `Product added: ${payload.name} (${payload.stock} ${payload.unit})` },
      false
    );
  };

  const handleAdjustStock = async (itemId: string, delta: number) => {
    const nextState = await adjustInventoryApi(shopState, itemId, delta, isOffline);
    setShopState(nextState);
  };

  const handleRecordCustomerPayment = async (
    customer: Customer,
    amount: number,
    mode: PaymentMode
  ) => {
    const res = await commitTransaction(
      shopState,
      {
        type: 'PAYMENT',
        mode,
        customerId: customer.id,
        customerName: customer.name,
        items: [],
        amount,
        rawTranscript: `UI payment: ₹${amount} ${mode}`,
      },
      isOffline
    );
    setShopState(res.state);
    refreshQueuedCount();
    showToast(
      {
        kind: 'success',
        title: `Recorded ₹${amount} ${mode} from ${customer.name}`,
        transaction: res.transaction,
      },
      true
    );
  };

  const handleSaveSettings = async (payload: {
    shopName: string;
    category: string;
    upiId: string;
    supplierPhone: string;
    defaultLanguage: SupportedLanguage;
  }) => {
    const updated = await updateShopSettingsApi(payload);
    setShop(updated.shop);
    setShopState(updated.state);
    setLanguage(updated.shop.defaultLanguage);
    showToast({ kind: 'success', title: 'Shop settings saved' }, false);
  };

  return (
    <div className="min-h-screen bg-canvas pb-24 sm:pb-10">
      {/* Sticky Counter Top Bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest text-sm font-extrabold text-white shadow-sm">
              BK
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
                {shopState.shopName}
              </h1>
              <p className="text-xs text-slate-500">
                {user.ownerName} · {shop.category}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor="lang-select" className="sr-only">
                Voice recognition language
              </label>
              <select
                id="lang-select"
                value={language}
                onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
                className="rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs font-semibold text-slate-800"
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setVoiceMuted((m) => !m)}
              aria-pressed={voiceMuted}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                voiceMuted
                  ? 'border-amber/40 bg-amber-soft text-amber'
                  : 'border-border bg-canvas text-slate-700 hover:bg-slate-100'
              }`}
            >
              {voiceMuted ? (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-forest" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">Reply: {voiceMuted ? 'Muted' : 'ON'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSimulatedOffline((prev) => !prev)}
              aria-pressed={isOffline}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                isOffline
                  ? 'border-amber/40 bg-amber-soft text-amber'
                  : 'border-forest/25 bg-forest-soft text-forest'
              }`}
            >
              {isOffline ? (
                <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {isOffline
                  ? `Offline${queuedCount > 0 ? ` (${queuedCount})` : ''}`
                  : isSyncing
                    ? 'Syncing…'
                    : multiDeviceSynced
                      ? 'Live Synced'
                      : 'Whisper Live'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Shop account settings"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-canvas"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Account</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 pt-4 sm:space-y-5 sm:px-6 sm:pt-6">
        {isShopEmpty && (
          <section
            aria-label="New shop onboarding guide"
            className="rounded-2xl border border-forest/25 bg-forest-soft/70 p-4 sm:p-5"
          >
            <div className="flex items-start gap-2.5">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-forest" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-forest">
                  Your shop counter is clean and ready — add your first products or customers by voice or UI
                </h2>
                <p className="mt-1 text-xs text-slate-700">
                  Hold <strong>Space</strong> (or tap the mic) and try saying:{' '}
                  <em>“Stock mein 25 kilo basmati rice add karo”</em>,{' '}
                  <em>“10 packet Maggi stock add karo”</em>, or{' '}
                  <em>“Vikram ke khate mein 350 rupaye likh do”</em>.
                </p>
              </div>
            </div>
          </section>
        )}

        <VoiceBar
          isListening={activeListening}
          isProcessing={recorder.isProcessing}
          rmsDb={recorder.rmsDb}
          vadActive={recorder.vadActive}
          canvasRef={canvasRef}
          isWakeListening={webSpeech.isWakeListening}
          wakeWordEnabled={wakeWordEnabled}
          wakeAwake={webSpeech.wakeAwake}
          interimTranscript={webSpeech.interimTranscript}
          lastHeardTranscript={lastHeardTranscript}
          pendingPrompt={pendingResult}
          customers={shopState.customers}
          isShopEmpty={isShopEmpty}
          onToggleWakeWord={() => setWakeWordEnabled((w) => !w)}
          onStartListening={startListeningUnified}
          onStopListening={stopListeningUnified}
          onSubmitTextCommand={(t) => void handleVoiceOrTextCommand(t)}
          onResolveCandidate={handleResolveCandidate}
          onCancelPending={() => setPendingResult(null)}
        />

        <FeedbackToast
          toast={toast}
          undoSecondsLeft={undoSecondsLeft}
          shopState={shopState}
          customers={shopState.customers}
          onUndo={handleUndo}
          onDismiss={() => {
            setToast(null);
            setUndoSecondsLeft(0);
          }}
        />

        <PipelineInspector
          lastAsr={lastAsr}
          lastNlu={lastNlu}
          lastSpokenReply={lastSpokenReply}
          voiceLogs={shopState.voiceLogs || []}
        />

        <KpiStrip kpis={shopState.kpis} onOpenClosingModal={openClosingSummary} />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <TransactionFeed
              transactions={shopState.transactions}
              customers={shopState.customers}
              shopState={shopState}
            />
          </div>
          <div className="lg:col-span-3">
            <CustomerLedger
              customers={shopState.customers}
              shopState={shopState}
              onSelectCustomer={(c) => setSelectedCustomerId(c.id)}
              onAddCustomer={handleAddCustomer}
            />
          </div>
          <div className="lg:col-span-3">
            <InventoryPanel
              inventory={shopState.inventory}
              onQuickCommand={(p) => void handleVoiceOrTextCommand(p)}
              onAddProduct={handleAddProduct}
              onAdjustStock={handleAdjustStock}
            />
          </div>
        </div>
      </main>

      {/* Mobile thumb-friendly bottom microphone bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white/95 px-4 py-2.5 backdrop-blur sm:hidden">
        <button
          type="button"
          onClick={activeListening ? stopListeningUnified : startListeningUnified}
          disabled={recorder.isProcessing}
          aria-pressed={activeListening}
          className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white shadow-md ${
            activeListening ? 'bg-danger' : 'bg-forest'
          }`}
        >
          {activeListening ? (
            <>
              <MicOff className="h-5 w-5" aria-hidden="true" />
              <span>Tap to Stop &amp; Transcribe</span>
            </>
          ) : (
            <>
              <Mic className="h-5 w-5" aria-hidden="true" />
              <span>Tap to Speak Transaction</span>
            </>
          )}
        </button>
      </div>

      <ClosingModal
        isOpen={closingOpen}
        shopState={shopState}
        restockApproved={restockApproved}
        onApproveRestock={() => {
          setRestockApproved(true);
          setAwaitingRestockApproval(false);
        }}
        onClose={() => {
          setClosingOpen(false);
          setAwaitingRestockApproval(false);
        }}
      />

      <CustomerDetailModal
        customer={selectedCustomer}
        transactions={shopState.transactions}
        shopState={shopState}
        onRecordPayment={handleRecordCustomerPayment}
        onClose={() => setSelectedCustomerId(null)}
      />

      <ShopSettingsModal
        isOpen={settingsOpen}
        user={user}
        shop={shop}
        onSave={handleSaveSettings}
        onLogout={handleLogout}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
