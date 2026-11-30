import { describe, expect, it } from 'vitest';
import {
  applyEditLatestAmount,
  applyTransaction,
  applyUndoLatest,
  resetToSeedState,
} from '../shared/ledgerEngine';
import type { ShopState } from '../shared/types';

function makeTestShop(): ShopState {
  const base = resetToSeedState();
  return {
    ...base,
    shopName: 'Test Shop',
    customers: [
      {
        id: 'cust-1',
        name: 'Vikram',
        phone: '919000000001',
        balance: 100,
        lastEntryLabel: 'Yesterday',
        lastEntryAt: new Date().toISOString(),
      },
    ],
    inventory: [
      {
        id: 'inv-1',
        name: 'Basmati Rice',
        unit: 'kg',
        stock: 25,
        lowStockThreshold: 5,
        aliases: ['basmati rice'],
      },
    ],
  };
}

describe('BolKhata Ledger Engine (shared/ledgerEngine.ts)', () => {
  it('starts completely empty with zero dummy data', () => {
    const empty = resetToSeedState();
    expect(empty.customers).toHaveLength(0);
    expect(empty.inventory).toHaveLength(0);
    expect(empty.transactions).toHaveLength(0);
    expect(empty.kpis).toEqual({
      cashToday: 0,
      upiToday: 0,
      newUdhaarToday: 0,
      totalUdhaarDue: 0,
      lowStockCount: 0,
    });
  });

  it('commits CREDIT, updates customer balance & deducts inventory, then supports EDIT and UNDO', () => {
    const initial = makeTestShop();
    const { nextState: afterCredit } = applyTransaction(initial, {
      type: 'CREDIT',
      mode: 'UDHAAR',
      customerId: 'cust-1',
      customerName: 'Vikram',
      items: [{ inventoryId: 'inv-1', name: 'Basmati Rice', quantity: 2, unit: 'kg' }],
      amount: 180,
      rawTranscript: 'Vikram ke khate mein 2 kilo basmati rice 180 rupaye likh do',
    });

    expect(afterCredit.customers[0].balance).toBe(280);
    expect(afterCredit.inventory[0].stock).toBe(23);
    expect(afterCredit.kpis.newUdhaarToday).toBe(180);

    const { nextState: afterEdit } = applyEditLatestAmount(afterCredit, 200);
    expect(afterEdit.customers[0].balance).toBe(300);
    expect(afterEdit.kpis.newUdhaarToday).toBe(200);

    const { nextState: afterUndo } = applyUndoLatest(afterEdit);
    expect(afterUndo.customers[0].balance).toBe(100);
    expect(afterUndo.inventory[0].stock).toBe(25);
    expect(afterUndo.transactions).toHaveLength(0);
  });

  it('commits PAYMENT (UPI) and SALE (CASH) and updates KPIs accurately', () => {
    const initial = makeTestShop();
    const { nextState: afterPay } = applyTransaction(initial, {
      type: 'PAYMENT',
      mode: 'UPI',
      customerId: 'cust-1',
      customerName: 'Vikram',
      items: [],
      amount: 100,
      rawTranscript: 'Vikram ne 100 UPI bheja',
    });
    expect(afterPay.customers[0].balance).toBe(0);
    expect(afterPay.kpis.upiToday).toBe(100);

    const { nextState: afterCash } = applyTransaction(afterPay, {
      type: 'SALE',
      mode: 'CASH',
      customerId: null,
      customerName: 'Walk-in Customer',
      items: [{ inventoryId: 'inv-1', name: 'Basmati Rice', quantity: 2, unit: 'kg' }],
      amount: 180,
      rawTranscript: 'Cash mein 2 kilo basmati rice 180 rupaye',
    });
    expect(afterCash.kpis.cashToday).toBe(180);
    expect(afterCash.inventory[0].stock).toBe(23);
  });
});
