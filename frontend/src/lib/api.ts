import {
  applyEditLatestAmount,
  applyTransaction,
  applyUndoLatest,
  formatIstTime,
} from '../../../shared/ledgerEngine';
import { createEmptyShopState } from '../../../shared/seed';
import type {
  AuthSessionResponse,
  CreateTransactionPayload,
  PendingAction,
  ShopProfile,
  ShopState,
  SupportedLanguage,
  Transaction,
  VoicePipelineResponse,
} from '../../../shared/types';

const STORAGE_KEY_STATE = 'bolkhata_shop_state_v2';
const STORAGE_KEY_QUEUE = 'bolkhata_offline_queue_v2';

export type OfflineQueuedAction =
  | { kind: 'CREATE'; payload: CreateTransactionPayload }
  | { kind: 'EDIT_LATEST'; amount: number }
  | { kind: 'UNDO' };

export function loadLocalState(shopId?: string): ShopState {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY_STATE}_${shopId || 'default'}`);
    if (raw) {
      const parsed = JSON.parse(raw) as ShopState;
      if (parsed && Array.isArray(parsed.customers) && Array.isArray(parsed.inventory)) {
        return parsed;
      }
    }
  } catch {
    // Ignore parse errors
  }
  const empty = createEmptyShopState();
  saveLocalState(empty, shopId);
  return empty;
}

export function saveLocalState(state: ShopState, shopId?: string): void {
  try {
    localStorage.setItem(
      `${STORAGE_KEY_STATE}_${shopId || state.shopId || 'default'}`,
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function loadOfflineQueue(): OfflineQueuedAction[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_QUEUE);
    if (raw) {
      const parsed = JSON.parse(raw) as OfflineQueuedAction[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore
  }
  return [];
}

export function saveOfflineQueue(queue: OfflineQueuedAction[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_QUEUE, JSON.stringify(queue));
  } catch {
    // Ignore
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function getVoiceWebSocketUrl(): string {
  if (API_BASE) {
    return `${API_BASE.replace(/^http/i, 'ws')}/ws/voice`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/voice`;
}

export function getSyncWebSocketUrl(shopId: string): string {
  if (API_BASE) {
    return `${API_BASE.replace(/^http/i, 'ws')}/ws/sync/${shopId}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/sync/${shopId}`;
}

async function fetchWithTimeout(
  input: string,
  init?: RequestInit,
  timeoutMs = 5000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const url = input.startsWith('/') ? `${API_BASE}${input}` : input;
  try {
    return await fetch(url, {
      ...init,
      credentials: 'include',
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

// ── Auth APIs ─────────────────────────────────────────────────────────────────

export async function fetchAuthSession(): Promise<AuthSessionResponse | null> {
  try {
    const res = await fetchWithTimeout('/api/auth/me');
    if (!res.ok) return null;
    const data = (await res.json()) as AuthSessionResponse;
    saveLocalState(data.state, data.shop.id);
    return data;
  } catch {
    return null;
  }
}

export async function signupShopApi(payload: {
  ownerName: string;
  shopName: string;
  category: string;
  identifier: string;
  password: string;
  defaultLanguage: SupportedLanguage;
}): Promise<AuthSessionResponse> {
  const res = await fetchWithTimeout('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as AuthSessionResponse & { detail?: string };
  if (!res.ok) {
    throw new Error(body.detail || 'Could not create shop account');
  }
  saveLocalState(body.state, body.shop.id);
  return body;
}

export async function loginShopApi(payload: {
  identifier: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetchWithTimeout('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as AuthSessionResponse & { detail?: string };
  if (!res.ok) {
    throw new Error(body.detail || 'Invalid phone/email or password');
  }
  saveLocalState(body.state, body.shop.id);
  return body;
}

export async function startGuestShopApi(): Promise<AuthSessionResponse> {
  const res = await fetchWithTimeout('/api/auth/guest', { method: 'POST' });
  const body = (await res.json()) as AuthSessionResponse & { detail?: string };
  if (!res.ok) {
    throw new Error(body.detail || 'Could not start guest shop');
  }
  saveLocalState(body.state, body.shop.id);
  return body;
}

export async function logoutShopApi(): Promise<void> {
  try {
    await fetchWithTimeout('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore
  }
}

export async function updateShopSettingsApi(payload: {
  shopName?: string;
  category?: string;
  upiId?: string;
  supplierPhone?: string;
  defaultLanguage?: SupportedLanguage;
}): Promise<{ shop: ShopProfile; state: ShopState }> {
  const res = await fetchWithTimeout('/api/shop/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as { shop: ShopProfile; state: ShopState; detail?: string };
  if (!res.ok) throw new Error(body.detail || 'Failed to update settings');
  saveLocalState(body.state, body.shop.id);
  return body;
}

// ── Voice & Ledger APIs ───────────────────────────────────────────────────────

export async function sendVoiceCommand(
  transcript: string,
  language: SupportedLanguage,
  pendingAction: PendingAction | null,
  awaitingRestockApproval: boolean
): Promise<VoicePipelineResponse | null> {
  try {
    const res = await fetchWithTimeout(
      '/api/voice/command',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript,
          language,
          pendingAction,
          awaitingRestockApproval,
        }),
      },
      6000
    );
    if (!res.ok) return null;
    const body = (await res.json()) as VoicePipelineResponse;
    saveLocalState(body.state);
    return body;
  } catch {
    return null;
  }
}

export async function uploadAudioForTranscription(
  audioBlob: Blob,
  language: SupportedLanguage,
  pendingAction: PendingAction | null,
  awaitingRestockApproval: boolean
): Promise<VoicePipelineResponse | null> {
  try {
    const form = new FormData();
    const ext = audioBlob.type.includes('wav') ? 'wav' : 'webm';
    form.append('file', audioBlob, `voice.${ext}`);
    form.append('language', language);
    form.append('pending_action', pendingAction ? JSON.stringify(pendingAction) : '');
    form.append('awaiting_restock', String(awaitingRestockApproval));

    const res = await fetchWithTimeout(
      '/api/voice/transcribe',
      {
        method: 'POST',
        body: form,
      },
      30000
    );
    if (!res.ok) return null;
    const body = (await res.json()) as VoicePipelineResponse;
    saveLocalState(body.state);
    return body;
  } catch {
    return null;
  }
}

export async function addCustomerApi(
  currentState: ShopState,
  payload: { name: string; tag?: string; phone?: string },
  offlineMode = false
): Promise<ShopState> {
  if (!offlineMode) {
    try {
      const res = await fetchWithTimeout('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: payload.name,
          tag: payload.tag || '',
          phone: payload.phone || '',
          initialBalance: 0,
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as { state: ShopState };
        saveLocalState(body.state);
        return body.state;
      }
    } catch {
      // Fallback locally
    }
  }
  const cleanName = payload.name.trim();
  const cleanTag = (payload.tag || '').trim();
  const displayName = cleanTag ? `${cleanName} (${cleanTag})` : cleanName;
  const next: ShopState = {
    ...currentState,
    customers: [
      {
        id: `cust-${Date.now()}`,
        name: displayName,
        tag: cleanTag,
        phone: (payload.phone || '').trim(),
        balance: 0,
        lastEntryLabel: 'Just now',
        lastEntryAt: new Date().toISOString(),
      },
      ...currentState.customers,
    ],
  };
  saveLocalState(next);
  return next;
}

export async function addInventoryItemApi(
  currentState: ShopState,
  payload: {
    name: string;
    unit: string;
    stock: number;
    pricePerUnit?: number;
    lowStockThreshold?: number;
  },
  offlineMode = false
): Promise<ShopState> {
  if (!offlineMode) {
    try {
      const res = await fetchWithTimeout('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: payload.name,
          unit: payload.unit,
          stock: payload.stock,
          pricePerUnit: payload.pricePerUnit || 0,
          lowStockThreshold: payload.lowStockThreshold ?? 5,
          aliases: [payload.name.toLowerCase()],
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as { state: ShopState };
        saveLocalState(body.state);
        return body.state;
      }
    } catch {
      // Fallback locally
    }
  }
  const next: ShopState = {
    ...currentState,
    inventory: [
      {
        id: `inv-${Date.now()}`,
        name: payload.name.trim(),
        unit: payload.unit,
        stock: payload.stock,
        lowStockThreshold: payload.lowStockThreshold ?? 5,
        aliases: [payload.name.trim().toLowerCase()],
        pricePerUnit: payload.pricePerUnit || 0,
      },
      ...currentState.inventory,
    ],
  };
  saveLocalState(next);
  return next;
}

export async function adjustInventoryApi(
  currentState: ShopState,
  itemId: string,
  delta: number,
  offlineMode = false
): Promise<ShopState> {
  if (!offlineMode) {
    try {
      const res = await fetchWithTimeout(`/api/inventory/${itemId}/adjust`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta }),
      });
      if (res.ok) {
        const body = (await res.json()) as { state: ShopState };
        saveLocalState(body.state);
        return body.state;
      }
    } catch {
      // Fallback locally
    }
  }
  const nextInv = currentState.inventory.map((i) =>
    i.id === itemId ? { ...i, stock: Math.max(0, Math.round((i.stock + delta) * 100) / 100) } : i
  );
  const next: ShopState = {
    ...currentState,
    inventory: nextInv,
    kpis: {
      ...currentState.kpis,
      lowStockCount: nextInv.filter((i) => i.stock < i.lowStockThreshold).length,
    },
  };
  saveLocalState(next);
  return next;
}

export async function commitTransaction(
  currentState: ShopState,
  payload: CreateTransactionPayload,
  offlineMode: boolean
): Promise<{ state: ShopState; transaction: Transaction; queuedOffline: boolean }> {
  const now = new Date();
  const preparedPayload: CreateTransactionPayload = {
    ...payload,
    id: payload.id || `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: payload.timestamp || now.toISOString(),
    displayTime: payload.displayTime || formatIstTime(now),
  };

  if (!offlineMode) {
    try {
      const res = await fetchWithTimeout('/api/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(preparedPayload),
      });
      if (res.ok) {
        const result = (await res.json()) as { state: ShopState; transaction: Transaction };
        saveLocalState(result.state);
        return { ...result, queuedOffline: false };
      }
    } catch {
      // Fall through to local offline queue
    }
  }

  const { nextState, transaction } = applyTransaction(currentState, {
    ...preparedPayload,
    offlineQueued: true,
  });
  saveLocalState(nextState);
  const queue = loadOfflineQueue();
  queue.push({ kind: 'CREATE', payload: preparedPayload });
  saveOfflineQueue(queue);
  return { state: nextState, transaction, queuedOffline: true };
}

export async function editLatestTransactionAmount(
  currentState: ShopState,
  newAmount: number,
  offlineMode: boolean
): Promise<{ state: ShopState; updated: Transaction; oldAmount: number; queuedOffline: boolean }> {
  if (!offlineMode) {
    try {
      const res = await fetchWithTimeout('/api/transactions/latest', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: newAmount }),
      });
      if (res.ok) {
        const result = (await res.json()) as {
          state: ShopState;
          updated: Transaction;
          oldAmount: number;
        };
        saveLocalState(result.state);
        return { ...result, queuedOffline: false };
      }
    } catch {
      // Fall through to offline queue
    }
  }

  const result = applyEditLatestAmount(currentState, newAmount);
  saveLocalState(result.nextState);
  const queue = loadOfflineQueue();
  queue.push({ kind: 'EDIT_LATEST', amount: newAmount });
  saveOfflineQueue(queue);
  return {
    state: result.nextState,
    updated: result.updated,
    oldAmount: result.oldAmount,
    queuedOffline: true,
  };
}

export async function undoLatestTransaction(
  currentState: ShopState,
  offlineMode: boolean
): Promise<{ state: ShopState; reverted: Transaction; queuedOffline: boolean }> {
  if (!offlineMode) {
    try {
      const res = await fetchWithTimeout('/api/undo', {
        method: 'POST',
      });
      if (res.ok) {
        const result = (await res.json()) as { state: ShopState; reverted: Transaction };
        saveLocalState(result.state);
        return { ...result, queuedOffline: false };
      }
    } catch {
      // Fall through to offline queue
    }
  }

  const result = applyUndoLatest(currentState);
  saveLocalState(result.nextState);
  const queue = loadOfflineQueue();
  queue.push({ kind: 'UNDO' });
  saveOfflineQueue(queue);
  return { state: result.nextState, reverted: result.reverted, queuedOffline: true };
}

export async function syncOfflineQueueToServer(): Promise<{
  syncedCount: number;
  state: ShopState | null;
  serverReachable: boolean;
}> {
  const queue = loadOfflineQueue();
  if (queue.length === 0) {
    try {
      const res = await fetchWithTimeout('/api/state');
      if (res.ok) {
        const state = (await res.json()) as ShopState;
        saveLocalState(state);
        return { syncedCount: 0, state, serverReachable: true };
      }
    } catch {
      return { syncedCount: 0, state: null, serverReachable: false };
    }
    return { syncedCount: 0, state: null, serverReachable: false };
  }

  try {
    let latestState: ShopState | null = null;
    for (const action of queue) {
      if (action.kind === 'CREATE') {
        const res = await fetchWithTimeout('/api/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(action.payload),
        });
        if (!res.ok) throw new Error('Sync create failed');
        const body = (await res.json()) as { state: ShopState };
        latestState = body.state;
      } else if (action.kind === 'EDIT_LATEST') {
        const res = await fetchWithTimeout('/api/transactions/latest', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount: action.amount }),
        });
        if (!res.ok) throw new Error('Sync edit failed');
        const body = (await res.json()) as { state: ShopState };
        latestState = body.state;
      } else if (action.kind === 'UNDO') {
        const res = await fetchWithTimeout('/api/undo', { method: 'POST' });
        if (!res.ok) throw new Error('Sync undo failed');
        const body = (await res.json()) as { state: ShopState };
        latestState = body.state;
      }
    }

    if (!latestState) {
      const res = await fetchWithTimeout('/api/state');
      if (res.ok) latestState = (await res.json()) as ShopState;
    }

    if (latestState) {
      saveLocalState(latestState);
    }
    saveOfflineQueue([]);
    return { syncedCount: queue.length, state: latestState, serverReachable: true };
  } catch {
    return { syncedCount: 0, state: null, serverReachable: false };
  }
}
