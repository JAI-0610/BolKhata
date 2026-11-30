import type { Customer, InventoryItem, ShopKpis, ShopState, Transaction } from './types';

export function computeKpis(
  customers: Customer[],
  inventory: InventoryItem[],
  transactions: Transaction[]
): ShopKpis {
  let cashToday = 0;
  let upiToday = 0;
  let newUdhaarToday = 0;

  for (const tx of transactions) {
    if (tx.type === 'SALE' || tx.type === 'PAYMENT') {
      if (tx.mode === 'CASH') cashToday += tx.amount;
      else if (tx.mode === 'UPI') upiToday += tx.amount;
    } else if (tx.type === 'CREDIT') {
      newUdhaarToday += tx.amount;
    }
  }

  const totalUdhaarDue = customers.reduce((sum, c) => sum + Math.max(0, c.balance), 0);
  const lowStockCount = inventory.filter((item) => item.stock < item.lowStockThreshold).length;

  return {
    cashToday,
    upiToday,
    newUdhaarToday,
    totalUdhaarDue,
    lowStockCount,
  };
}

export function createEmptyShopState(shopName = 'My Shop Counter'): ShopState {
  return {
    shopName,
    upiId: '',
    supplierPhone: '',
    customers: [],
    inventory: [],
    transactions: [],
    voiceLogs: [],
    kpis: {
      cashToday: 0,
      upiToday: 0,
      newUdhaarToday: 0,
      totalUdhaarDue: 0,
      lowStockCount: 0,
    },
    updatedAt: new Date().toISOString(),
  };
}
