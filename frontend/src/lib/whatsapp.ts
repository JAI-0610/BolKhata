import type { Customer, InventoryItem, ShopState, Transaction } from '../../../shared/types';

export function buildUpiPayUri(shopName: string, upiId: string, amount: number, note: string): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: shopName,
    am: String(Math.max(1, Math.round(amount))),
    cu: 'INR',
    tn: note,
  });
  return `upi://pay?${params.toString()}`;
}

export function buildTransactionWhatsAppUrl(
  tx: Transaction,
  state: ShopState,
  customer?: Customer
): string {
  const phone = customer?.phone || '';
  const itemSummary =
    tx.items.length > 0
      ? tx.items.map((i) => `${i.quantity} ${i.unit} ${i.name}`).join(', ')
      : 'Counter entry';

  const lines: string[] = [
    `*${state.shopName} — Digital Receipt*`,
    `Customer: ${tx.customerName}`,
    `Items: ${itemSummary}`,
    `Amount: ₹${tx.amount} (${tx.mode})`,
    `Time: ${tx.displayTime}`,
  ];

  if (customer) {
    lines.push(`Updated Udhaar Balance: ₹${Math.max(0, customer.balance)}`);
    if (customer.balance > 0) {
      const payUri = buildUpiPayUri(
        state.shopName,
        state.upiId || 'shop@upi',
        customer.balance,
        `Khata settlement - ${customer.name}`
      );
      lines.push('');
      lines.push(`Pay via UPI: ${payUri}`);
    }
  } else if (tx.mode === 'CASH' || tx.mode === 'UPI') {
    const payUri = buildUpiPayUri(state.shopName, state.upiId || 'shop@upi', tx.amount, `Bill receipt`);
    lines.push(`UPI Link: ${payUri}`);
  }

  lines.push('');
  lines.push('Dhanyawad! — Sent via BolKhata');

  const encoded = encodeURIComponent(lines.join('\n'));
  const digits = phone.replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildSupplierRestockWhatsAppUrl(
  lowStockItems: InventoryItem[],
  state: ShopState
): string {
  const lines: string[] = [
    `*Restock Order — ${state.shopName}*`,
    'Namaste ji, please send the following low-stock items today:',
    '',
  ];

  if (lowStockItems.length === 0) {
    lines.push('- Routine stock check: All items currently above threshold.');
  } else {
    for (const item of lowStockItems) {
      const orderQty = Math.max(10, item.lowStockThreshold * 3 - item.stock);
      lines.push(
        `• ${item.name}: Order ${orderQty} ${item.unit} (Current stock: ${item.stock} ${item.unit})`
      );
    }
  }

  lines.push('');
  lines.push('Please confirm delivery time. — BolKhata');

  const encoded = encodeURIComponent(lines.join('\n'));
  const digits = (state.supplierPhone || '').replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
