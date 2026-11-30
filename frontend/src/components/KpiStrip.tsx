import { AlertTriangle, Banknote, BookOpen, Smartphone } from 'lucide-react';
import type { ShopKpis } from '../../../shared/types';

interface KpiStripProps {
  kpis: ShopKpis;
  onOpenClosingModal: () => void;
}

export function KpiStrip({ kpis, onOpenClosingModal }: KpiStripProps) {
  return (
    <section aria-label="Shop summary metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Cash Today
          </span>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-forest-soft text-forest">
            <Banknote className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
          ₹{kpis.cashToday.toLocaleString('en-IN')}
        </p>
        <p className="mt-1 text-xs text-slate-500">Counter cash sales &amp; settlements</p>
      </div>

      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            UPI Today
          </span>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-forest-soft text-forest">
            <Smartphone className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2 text-2xl font-bold text-forest tabular-nums">
          ₹{kpis.upiToday.toLocaleString('en-IN')}
        </p>
        <p className="mt-1 text-xs text-slate-500">Direct UPI &amp; khata payments</p>
      </div>

      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Udhaar Ledger
          </span>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-soft text-amber">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2 text-2xl font-bold text-amber tabular-nums">
          ₹{kpis.totalUdhaarDue.toLocaleString('en-IN')}
        </p>
        <p className="mt-1 text-xs text-slate-500 tabular-nums">
          Total due · +₹{kpis.newUdhaarToday.toLocaleString('en-IN')} today
        </p>
      </div>

      <button
        type="button"
        onClick={onOpenClosingModal}
        className={`rounded-xl border p-4 text-left shadow-sm transition-colors ${
          kpis.lowStockCount > 0
            ? 'border-danger/30 bg-danger-soft/40 hover:bg-danger-soft/70'
            : 'border-border bg-card hover:bg-slate-50'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Low Stock (&lt;5)
          </span>
          <span
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
              kpis.lowStockCount > 0
                ? 'bg-danger-soft text-danger'
                : 'bg-forest-soft text-forest'
            }`}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p
          className={`mt-2 text-2xl font-bold tabular-nums ${
            kpis.lowStockCount > 0 ? 'text-danger' : 'text-forest'
          }`}
        >
          {kpis.lowStockCount} {kpis.lowStockCount === 1 ? 'item' : 'items'}
        </p>
        <p className="mt-1 text-xs font-medium text-slate-600">
          Tap for Aaj Ka Hisaab &amp; restock
        </p>
      </button>
    </section>
  );
}
