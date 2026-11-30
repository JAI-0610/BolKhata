import { AlertCircle, CheckCircle2, MessageCircle, RotateCcw, X } from 'lucide-react';
import type { Customer, ShopState, Transaction } from '../../../shared/types';
import { buildTransactionWhatsAppUrl } from '../lib/whatsapp';

export interface ToastNotice {
  id: string;
  kind: 'success' | 'error' | 'info';
  title: string;
  detail?: string;
  transaction?: Transaction;
}

interface FeedbackToastProps {
  toast: ToastNotice | null;
  undoSecondsLeft: number;
  shopState: ShopState;
  customers: Customer[];
  onUndo: () => void;
  onDismiss: () => void;
}

export function FeedbackToast({
  toast,
  undoSecondsLeft,
  shopState,
  customers,
  onUndo,
  onDismiss,
}: FeedbackToastProps) {
  if (!toast) return null;

  const isError = toast.kind === 'error';
  const customer = toast.transaction?.customerId
    ? customers.find((c) => c.id === toast.transaction!.customerId)
    : undefined;
  const waUrl = toast.transaction
    ? buildTransactionWhatsAppUrl(toast.transaction, shopState, customer)
    : null;

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      className={`rounded-2xl border p-3.5 shadow-sm sm:p-4 ${
        isError
          ? 'border-danger/40 bg-danger-soft/70 text-danger'
          : toast.kind === 'success'
            ? 'border-forest/30 bg-forest-soft text-slate-900'
            : 'border-amber/30 bg-amber-soft/70 text-slate-900'
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          {isError ? (
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-forest" aria-hidden="true" />
          )}
          <div>
            <p className="text-sm font-bold">{toast.title}</p>
            {toast.detail && <p className="mt-0.5 text-xs text-slate-700">{toast.detail}</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {toast.transaction && undoSecondsLeft > 0 && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-danger/30 bg-white px-3 py-1.5 text-xs font-bold text-danger shadow-sm hover:bg-danger-soft tabular-nums"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Undo ({undoSecondsLeft}s)</span>
            </button>
          )}

          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-forest-hover"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Send WhatsApp Receipt</span>
            </a>
          )}

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-white/60 hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
