import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageCircle, UserPlus, Users, X } from 'lucide-react';
import type { Customer, ShopState } from '../../../shared/types';
import { buildUpiPayUri } from '../lib/whatsapp';

interface CustomerLedgerProps {
  customers: Customer[];
  shopState: ShopState;
  onSelectCustomer: (customer: Customer) => void;
  onAddCustomer: (payload: { name: string; tag: string; phone: string }) => Promise<void>;
}

export function CustomerLedger({
  customers,
  shopState,
  onSelectCustomer,
  onAddCustomer,
}: CustomerLedgerProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (modalOpen && !dialog.open) dialog.showModal();
    else if (!modalOpen && dialog.open) dialog.close();
  }, [modalOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCloseEvt = () => {
      dialog.returnValue = '';
      if (modalOpen) setModalOpen(false);
    };
    dialog.addEventListener('close', onCloseEvt);
    return () => dialog.removeEventListener('close', onCloseEvt);
  }, [modalOpen]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    setSaving(true);
    try {
      await onAddCustomer({ name: clean, tag: tag.trim(), phone: phone.trim() });
      setName('');
      setTag('');
      setPhone('');
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Customer Udhaar ledger"
      className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-amber" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">Customers ({customers.length})</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">Tap a customer for ledger &amp; payments</p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1 rounded-lg bg-forest px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-hover"
        >
          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add Customer</span>
        </button>
      </div>

      {customers.length === 0 ? (
        <div className="py-6 text-center">
          <p className="text-sm font-medium text-slate-600">No customers added yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Speak “Vikram ke khate mein 350 rupaye likh do” or tap <strong>+ Add Customer</strong>.
          </p>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {customers.map((customer) => {
            const hasDue = customer.balance > 0;
            const reminderUrl = (() => {
              const upiLink = buildUpiPayUri(
                shopState.shopName,
                shopState.upiId || 'shop@upi',
                Math.max(1, customer.balance),
                `Khata payment - ${customer.name}`
              );
              const msg = encodeURIComponent(
                `Namaste ${customer.name},\nYour pending khata balance at *${shopState.shopName}* is *₹${customer.balance}*.\n\nPay easily via UPI: ${upiLink}\n\nDhanyawad!`
              );
              const digits = customer.phone.replace(/\D/g, '');
              return digits ? `https://wa.me/${digits}?text=${msg}` : `https://wa.me/?text=${msg}`;
            })();

            return (
              <li key={customer.id} className="flex items-center justify-between gap-2 py-2.5">
                <button
                  type="button"
                  onClick={() => onSelectCustomer(customer)}
                  className="min-w-0 flex-1 text-left hover:text-forest"
                >
                  <p className="truncate font-semibold text-slate-900">{customer.name}</p>
                  <p className="text-xs text-slate-500">
                    {customer.phone || 'Tap to view ledger'} · {customer.lastEntryLabel}
                  </p>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectCustomer(customer)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums ${
                      hasDue ? 'bg-amber-soft text-amber' : 'bg-forest-soft text-forest'
                    }`}
                  >
                    ₹{Math.max(0, customer.balance).toLocaleString('en-IN')}
                  </button>

                  {hasDue && (
                    <a
                      href={reminderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Send WhatsApp UPI reminder to ${customer.name}`}
                      className="inline-flex items-center rounded-lg border border-border bg-white p-1.5 text-forest hover:border-forest hover:bg-forest-soft"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* + Add Customer Native Modal */}
      <dialog
        ref={dialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby="add-customer-modal-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-white p-0 text-slate-900 shadow-2xl"
      >
        <div className="p-5">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h1 id="add-customer-modal-title" className="text-base font-bold text-slate-900">
              Add New Customer
            </h1>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              aria-label="Close add customer modal"
              className="rounded-lg border border-border p-1 text-slate-500 hover:bg-canvas"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div>
              <label htmlFor="add-cust-name" className="block text-xs font-semibold text-slate-700">
                Customer Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="add-cust-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Vikram"
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="add-cust-tag" className="block text-xs font-semibold text-slate-700">
                Tag / Landmark (Optional — helps disambiguate same names)
              </label>
              <input
                id="add-cust-tag"
                type="text"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="e.g. 3rd Cross or Electrician"
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="add-cust-phone" className="block text-xs font-semibold text-slate-700">
                WhatsApp Phone Number (Optional)
              </label>
              <input
                id="add-cust-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 919845012345"
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-forest px-4 py-2 text-xs font-bold text-white hover:bg-forest-hover disabled:opacity-60"
              >
                Save Customer
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </section>
  );
}
