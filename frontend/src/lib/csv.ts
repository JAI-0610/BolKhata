import type { ShopState } from '../../../shared/types';

function csvEscape(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportLedgerCsv(state: ShopState): void {
  const lines: string[] = [];

  lines.push('SECTION,DETAIL,MODE,CUSTOMER,ITEMS,AMOUNT_INR,TIME');
  for (const tx of state.transactions) {
    const itemText = tx.items.map((i) => `${i.quantity} ${i.unit} ${i.name}`).join('; ');
    lines.push(
      [
        'TRANSACTION',
        tx.type,
        tx.mode,
        tx.customerName,
        itemText || '-',
        tx.amount,
        tx.displayTime,
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('SECTION,CUSTOMER,PHONE,PENDING_BALANCE_INR,LAST_ENTRY');
  for (const cust of state.customers) {
    lines.push(
      ['CUSTOMER', cust.name, cust.phone, cust.balance, cust.lastEntryLabel]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('SECTION,ITEM,STOCK,UNIT,STATUS');
  for (const inv of state.inventory) {
    const status = inv.stock < inv.lowStockThreshold ? 'LOW_STOCK' : 'OK';
    lines.push(['INVENTORY', inv.name, inv.stock, inv.unit, status].map(csvEscape).join(','));
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateStr = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `bolkhata-ledger-${dateStr}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
