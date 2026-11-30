import { computeKpis, createEmptyShopState } from './seed';
import type { CreateTransactionPayload, ShopState, Transaction } from './types';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatIstTime(date: Date): string {
  try {
    return date.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    const h = date.getHours();
    const m = String(date.getMinutes()).padStart(2, '0');
    const suffix = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${m} ${suffix}`;
  }
}

export function applyTransaction(
  state: ShopState,
  payload: CreateTransactionPayload
): { nextState: ShopState; transaction: Transaction } {
  if (!Number.isFinite(payload.amount) || payload.amount <= 0) {
    throw new Error('Transaction amount must be greater than zero');
  }

  const now = new Date();
  const timestamp = payload.timestamp || now.toISOString();
  const displayTime = payload.displayTime || formatIstTime(new Date(timestamp));

  const transaction: Transaction = {
    id: payload.id || `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: payload.type,
    mode: payload.mode,
    customerId: payload.customerId,
    customerName: payload.customerName,
    items: payload.items.map((i) => ({ ...i })),
    amount: round2(payload.amount),
    rawTranscript: payload.rawTranscript,
    timestamp,
    displayTime,
    offlineQueued: payload.offlineQueued,
  };

  // Update customers
  const customers = state.customers.map((c) => {
    if (c.id !== payload.customerId) return c;
    let nextBalance = c.balance;
    if (payload.type === 'CREDIT') {
      nextBalance = round2(c.balance + transaction.amount);
    } else if (payload.type === 'PAYMENT') {
      nextBalance = round2(c.balance - transaction.amount);
    }
    return {
      ...c,
      balance: nextBalance,
      lastEntryLabel: 'Just now',
      lastEntryAt: timestamp,
    };
  });

  // Deduct inventory for sales & credit transactions
  const inventory = state.inventory.map((inv) => {
    if (payload.type === 'PAYMENT') return inv;
    const soldQty = payload.items
      .filter((item) => item.inventoryId === inv.id)
      .reduce((sum, item) => sum + item.quantity, 0);
    if (soldQty === 0) return inv;
    return {
      ...inv,
      stock: Math.max(0, round2(inv.stock - soldQty)),
    };
  });

  const transactions = [transaction, ...state.transactions];
  const nextState: ShopState = {
    ...state,
    customers,
    inventory,
    transactions,
    kpis: computeKpis(customers, inventory, transactions),
    updatedAt: timestamp,
  };

  return { nextState, transaction };
}

export function applyEditLatestAmount(
  state: ShopState,
  newAmount: number
): { nextState: ShopState; updated: Transaction; oldAmount: number } {
  if (!Number.isFinite(newAmount) || newAmount <= 0) {
    throw new Error('New amount must be greater than zero');
  }
  if (state.transactions.length === 0) {
    throw new Error('No transaction available to edit');
  }

  const [latest, ...rest] = state.transactions;
  const oldAmount = latest.amount;
  const roundedNew = round2(newAmount);
  const delta = round2(roundedNew - oldAmount);

  const updated: Transaction = {
    ...latest,
    amount: roundedNew,
  };

  const customers = state.customers.map((c) => {
    if (c.id !== latest.customerId) return c;
    let nextBalance = c.balance;
    if (latest.type === 'CREDIT') {
      nextBalance = round2(c.balance + delta);
    } else if (latest.type === 'PAYMENT') {
      nextBalance = round2(c.balance - delta);
    }
    return {
      ...c,
      balance: nextBalance,
    };
  });

  const transactions = [updated, ...rest];
  const nextState: ShopState = {
    ...state,
    customers,
    transactions,
    kpis: computeKpis(customers, state.inventory, transactions),
    updatedAt: new Date().toISOString(),
  };

  return { nextState, updated, oldAmount };
}

export function applyUndoLatest(
  state: ShopState
): { nextState: ShopState; reverted: Transaction } {
  if (state.transactions.length === 0) {
    throw new Error('No transaction available to undo');
  }

  const [latest, ...rest] = state.transactions;

  const customers = state.customers.map((c) => {
    if (c.id !== latest.customerId) return c;
    let restoredBalance = c.balance;
    if (latest.type === 'CREDIT') {
      restoredBalance = round2(c.balance - latest.amount);
    } else if (latest.type === 'PAYMENT') {
      restoredBalance = round2(c.balance + latest.amount);
    }
    return {
      ...c,
      balance: restoredBalance,
    };
  });

  const inventory = state.inventory.map((inv) => {
    if (latest.type === 'PAYMENT') return inv;
    const deductedQty = latest.items
      .filter((item) => item.inventoryId === inv.id)
      .reduce((sum, item) => sum + item.quantity, 0);
    if (deductedQty === 0) return inv;
    return {
      ...inv,
      stock: round2(inv.stock + deductedQty),
    };
  });

  const nextState: ShopState = {
    ...state,
    customers,
    inventory,
    transactions: rest,
    kpis: computeKpis(customers, inventory, rest),
    updatedAt: new Date().toISOString(),
  };

  return { nextState, reverted: latest };
}

export function resetToSeedState(): ShopState {
  return createEmptyShopState();
}
