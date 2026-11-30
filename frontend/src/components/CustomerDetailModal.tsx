import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Banknote, MessageCircle, Smartphone, X } from 'lucide-react';
import type { Customer, PaymentMode, ShopState, Transaction } from '../../../shared/types';
import { buildUpiPayUri } from '../lib/whatsapp';

interface CustomerDetailModalProps {
  customer: Customer | null;
  transactions: Transaction[];
  shopState: ShopState;
  onRecordPayment: (customer: Customer, amount: number, mode: PaymentMode) => Promise<void>;
  onClose: () => void;
}

export function CustomerDetailModal({
  customer,
  transactions,
  shopState,
  onRecordPayment,
  onClose,
}: CustomerDetailModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'UPI' | 'CASH'>('UPI');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (customer && !dialog.open) {
      setPayAmount(customer.balance > 0 ? String(customer.balance) : '');
      dialog.showModal();
    } else if (!customer && dialog.open) {
      dialog.close();
    }
  }, [customer]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCloseEvt = () => {
      dialog.returnValue = '';
      if (customer) onClose();
    };
    dialog.addEventListener('close', onCloseEvt);

    if ('closedBy' in HTMLDialogElement.prototype) {
      return () => dialog.removeEventListener('close', onCloseEvt);
    }

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let outsideDown = false;
    const onDown = (e: PointerEvent) => {
      outsideDown = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (outsideDown && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('close', onCloseEvt);
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, [customer, onClose]);

  if (!customer) {
    return <dialog ref={dialogRef} className="hidden" />;
  }

  const custTx = transactions.filter((t) => t.customerId === customer.id);
  const hasDue = customer.balance > 0;
  const reminderUrl = (() => {
    const upiLink = buildUpiPayUri(
      shopState.shopName,
      shopState.upiId || 'shop@upi',
      Math.max(1, customer.balance),
      `Khata payment - ${customer.name}`
    );
    const msg = encodeURIComponent(
      `Namaste ${customer.name},\nYour pending khata balance at *${shopState.shopName}* is *₹${customer.balance}*.\n\nPay via UPI: ${upiLink}\n\nDhanyawad!`
    );
    const digits = customer.phone.replace(/\D/g, '');
    return digits ? `https://wa.me/${digits}?text=${msg}` : `https://wa.me/?text=${msg}`;
  })();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setSubmitting(true);
    try {
      await onRecordPayment(customer, amt, payMode);
      setPayAmount('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="customer-modal-title"
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-border bg-white p-0 text-slate-900 shadow-2xl"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
          <div>
            <h1 id="customer-modal-title" className="text-lg font-bold text-slate-900">
              {customer.name}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {customer.phone ? `Phone: ${customer.phone}` : 'No phone saved'} · Last:{' '}
              {customer.lastEntryLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer details"
            className="rounded-lg border border-border p-1.5 text-slate-500 hover:bg-canvas hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas p-3.5">
          <div>
            <span className="text-xs font-medium text-slate-500">Current Udhaar Balance</span>
            <p
              className={`text-2xl font-extrabold tabular-nums ${
                hasDue ? 'text-amber' : 'text-forest'
              }`}
            >
              ₹{Math.max(0, customer.balance).toLocaleString('en-IN')}
            </p>
          </div>
          {hasDue && (
            <a
              href={reminderUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-forest px-3.5 py-2 text-xs font-semibold text-white hover:bg-forest-hover"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>Send WhatsApp UPI Reminder</span>
            </a>
          )}
        </div>

        {/* Quick Payment Form */}
        <form onSubmit={handleSubmit} className="mt-4 rounded-xl border border-border bg-canvas p-3.5">
          <p className="text-xs font-bold text-slate-800">Record Payment</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <label htmlFor="cust-pay-amount" className="sr-only">
              Payment amount in rupees
            </label>
            <input
              id="cust-pay-amount"
              type="number"
              min="1"
              step="1"
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              placeholder="Amount ₹"
              className="min-w-0 flex-1 rounded-lg border border-border bg-white px-3 py-2 text-sm tabular-nums"
            />
            <div className="flex rounded-lg border border-border bg-white p-0.5">
              <button
                type="button"
                onClick={() => setPayMode('UPI')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                  payMode === 'UPI' ? 'bg-forest text-white' : 'text-slate-600'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                <span>UPI</span>
              </button>
              <button
                type="button"
                onClick={() => setPayMode('CASH')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                  payMode === 'CASH' ? 'bg-forest text-white' : 'text-slate-600'
                }`}
              >
                <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cash</span>
              </button>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-forest px-4 py-2 text-xs font-bold text-white hover:bg-forest-hover disabled:opacity-50"
            >
              Save Payment
            </button>
          </div>
        </form>

        {/* Customer Transaction History */}
        <div className="mt-4">
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Transaction History ({custTx.length})
          </h2>
          {custTx.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No transactions recorded yet for {customer.name}.</p>
          ) : (
            <ul className="mt-2 max-h-52 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-canvas px-3">
              {custTx.map((tx) => (
                <li key={tx.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-slate-800">
                      {tx.type === 'PAYMENT' ? `Payment (${tx.mode})` : `Udhaar (${tx.mode})`}
                    </p>
                    <p className="text-slate-500">
                      {tx.items.length > 0
                        ? tx.items.map((i) => `${i.quantity} ${i.unit} ${i.name}`).join(', ')
                        : tx.rawTranscript}{' '}
                      · {tx.displayTime}
                    </p>
                  </div>
                  <span
                    className={`font-bold tabular-nums ${
                      tx.type === 'PAYMENT' ? 'text-forest' : 'text-amber'
                    }`}
                  >
                    {tx.type === 'PAYMENT' ? '−' : '+'}₹{tx.amount.toLocaleString('en-IN')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
}
