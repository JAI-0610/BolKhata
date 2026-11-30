import { useMemo, useState } from 'react';
import { CloudOff, Download, MessageCircle, ReceiptText, Search } from 'lucide-react';
import type { Customer, PaymentMode, ShopState, Transaction } from '../../../shared/types';
import { exportLedgerCsv } from '../lib/csv';
import { buildTransactionWhatsAppUrl } from '../lib/whatsapp';

interface TransactionFeedProps {
  transactions: Transaction[];
  customers: Customer[];
  shopState: ShopState;
}

const MODE_BADGE_STYLES: Record<Transaction['mode'], string> = {
  UDHAAR: 'bg-amber-soft text-amber border-amber/20',
  CASH: 'bg-forest-soft text-forest border-forest/20',
  UPI: 'bg-forest-soft text-forest border-forest/20',
};

const TYPE_LABEL: Record<Transaction['type'], string> = {
  CREDIT: 'Khata Credit',
  PAYMENT: 'Khata Settlement',
  SALE: 'Counter Sale',
};

type ModeFilter = 'ALL' | PaymentMode;

export function TransactionFeed({ transactions, customers, shopState }: TransactionFeedProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('ALL');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (modeFilter !== 'ALL' && tx.mode !== modeFilter) return false;
      if (!q) return true;
      const itemsText = tx.items.map((i) => i.name).join(' ').toLowerCase();
      return (
        tx.customerName.toLowerCase().includes(q) ||
        itemsText.includes(q) ||
        tx.rawTranscript.toLowerCase().includes(q)
      );
    });
  }, [modeFilter, searchQuery, transactions]);

  return (
    <section
      aria-label="Live counter transactions"
      className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <ReceiptText className="h-4 w-4 text-forest" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900">
            Counter Feed ({filtered.length})
          </h2>
        </div>

        <button
          type="button"
          onClick={() => exportLedgerCsv(shopState)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-canvas"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Search & Mode Filter Controls */}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <search className="relative flex-1">
          <label htmlFor="tx-search" className="sr-only">
            Search transactions by customer or item
          </label>
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="tx-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search customer, item, or transcript…"
            className="w-full rounded-lg border border-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-forest focus:bg-white focus:outline-none"
          />
        </search>

        <div className="flex items-center gap-1 rounded-lg border border-border bg-canvas p-0.5">
          {(['ALL', 'CASH', 'UPI', 'UDHAAR'] as ModeFilter[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setModeFilter(mode)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                modeFilter === mode
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {mode === 'ALL' ? 'All' : mode === 'CASH' ? 'Cash' : mode === 'UPI' ? 'UPI' : 'Udhaar'}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-sm font-medium text-slate-600">
            {transactions.length === 0 ? 'No transactions yet' : 'No matching transactions'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {transactions.length === 0
              ? 'Hold Space and speak your first Udhaar, Cash, or UPI entry.'
              : 'Try clearing your search or switching the mode filter.'}
          </p>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {filtered.map((tx, idx) => {
            const customer = tx.customerId
              ? customers.find((c) => c.id === tx.customerId)
              : undefined;
            const waUrl = buildTransactionWhatsAppUrl(tx, shopState, customer);
            const isPayment = tx.type === 'PAYMENT';

            return (
              <li
                key={tx.id}
                className={`flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between ${
                  idx === 0 && modeFilter === 'ALL' && !searchQuery
                    ? 'bg-forest-soft/25 -mx-2 rounded-lg px-2'
                    : ''
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{tx.customerName}</span>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        MODE_BADGE_STYLES[tx.mode]
                      }`}
                    >
                      {tx.mode}
                    </span>
                    <span className="text-xs text-slate-500">{TYPE_LABEL[tx.type]}</span>
                    {tx.offlineQueued && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-soft px-2 py-0.5 text-[11px] font-semibold text-amber">
                        <CloudOff className="h-3 w-3" aria-hidden="true" />
                        Offline Queued
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-sm text-slate-700">
                    {tx.items.length > 0
                      ? tx.items.map((i) => `${i.quantity} ${i.unit} ${i.name}`).join(' + ')
                      : tx.rawTranscript}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">{tx.displayTime}</p>
                </div>

                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span
                    className={`text-lg font-bold tabular-nums ${
                      tx.mode === 'UDHAAR'
                        ? 'text-amber'
                        : isPayment
                          ? 'text-forest'
                          : 'text-slate-900'
                    }`}
                  >
                    {isPayment ? '−' : ''}₹{tx.amount.toLocaleString('en-IN')}
                  </span>

                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Send WhatsApp receipt for ${tx.customerName}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-forest transition-colors hover:border-forest hover:bg-forest-soft"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Receipt</span>
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
