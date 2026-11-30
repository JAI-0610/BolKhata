import { describe, expect, it } from 'vitest';
import { parseCommand } from '../shared/parser';
import type { Customer, InventoryItem } from '../shared/types';

const customers: Customer[] = [
  {
    id: 'cust-kiran-road',
    name: 'Kiran (Main Road)',
    phone: '919845011111',
    balance: 460,
    lastEntryLabel: 'Yesterday',
    lastEntryAt: new Date().toISOString(),
  },
  {
    id: 'cust-kiran-tailor',
    name: 'Kiran (Tailor)',
    phone: '919845022222',
    balance: 180,
    lastEntryLabel: '2 days ago',
    lastEntryAt: new Date().toISOString(),
  },
  {
    id: 'cust-vikram',
    name: 'Vikram',
    phone: '919845033333',
    balance: 500,
    lastEntryLabel: 'Yesterday',
    lastEntryAt: new Date().toISOString(),
  },
];

const inventory: InventoryItem[] = [
  {
    id: 'inv-rice',
    name: 'Basmati Rice',
    unit: 'kg',
    stock: 25,
    lowStockThreshold: 5,
    aliases: ['basmati rice', 'chawal', 'rice'],
  },
  {
    id: 'inv-milk',
    name: 'Nandini Milk',
    unit: 'packet',
    stock: 8,
    lowStockThreshold: 5,
    aliases: ['doodh', 'milk'],
  },
];

describe('BolKhata Offline Fallback Parser (shared/parser.ts)', () => {
  it('parses ADD_CREDIT, PAYMENT, CASH_SALE, EDIT, UNDO, CLOSING, APPROVE_RESTOCK', () => {
    const credit = parseCommand(
      'Vikram ke khate mein 2 kilo basmati rice 180 rupaye likh do',
      customers,
      inventory
    );
    expect(credit.status).toBe('OK');
    expect(credit.intent).toBe('ADD_CREDIT');
    expect(credit.customer?.name).toBe('Vikram');
    expect(credit.amount).toBe(180);

    const pay = parseCommand('Vikram ne 500 UPI bheja, balance clear karo', customers, inventory);
    expect(pay.status).toBe('OK');
    expect(pay.intent).toBe('RECORD_PAYMENT');
    expect(pay.mode).toBe('UPI');
    expect(pay.amount).toBe(500);

    const sale = parseCommand('Cash mein 2 packet doodh 120 rupaye', customers, inventory);
    expect(sale.status).toBe('OK');
    expect(sale.intent).toBe('CASH_SALE');
    expect(sale.mode).toBe('CASH');
    expect(sale.amount).toBe(120);

    const edit = parseCommand('Amount 180 nahi 160 hai', customers, inventory);
    expect(edit.status).toBe('OK');
    expect(edit.intent).toBe('EDIT_AMOUNT');
    expect(edit.amount).toBe(160);

    const undo = parseCommand('Last entry cancel karo', customers, inventory);
    expect(undo.intent).toBe('UNDO');

    const closing = parseCommand('Aaj ka hisaab batao', customers, inventory);
    expect(closing.intent).toBe('CLOSING_SUMMARY');

    const approve = parseCommand('Haan bhej do', customers, inventory, {
      awaitingRestockApproval: true,
    });
    expect(approve.intent).toBe('APPROVE_RESTOCK');
  });

  it('rejects noise cleanly', () => {
    const res = parseCommand('uh hmm', customers, inventory);
    expect(res.status).toBe('NOISE');
  });
});
