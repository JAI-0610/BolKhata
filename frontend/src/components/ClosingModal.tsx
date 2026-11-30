import { useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, MessageCircle, X } from 'lucide-react';
import type { ShopState } from '../../../shared/types';
import { buildSupplierRestockWhatsAppUrl } from '../lib/whatsapp';

interface ClosingModalProps {
  isOpen: boolean;
  shopState: ShopState;
  restockApproved: boolean;
  onApproveRestock: () => void;
  onClose: () => void;
}

export function ClosingModal({
  isOpen,
  shopState,
  restockApproved,
  onApproveRestock,
  onClose,
}: ClosingModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Progressive enhancement fallback for browsers without native `closedby="any"` (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCloseEvent = () => {
      dialog.returnValue = '';
      if (isOpen) {
        onClose();
      }
    };

    dialog.addEventListener('close', handleCloseEvent);

    if ('closedBy' in HTMLDialogElement.prototype) {
      return () => {
        dialog.removeEventListener('close', handleCloseEvent);
      };
    }

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);

    return () => {
      dialog.removeEventListener('close', handleCloseEvent);
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [isOpen, onClose]);

  const lowStockItems = shopState.inventory.filter(
    (item) => item.stock < item.lowStockThreshold
  );
  const restockWaUrl = buildSupplierRestockWhatsAppUrl(lowStockItems, shopState);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="closing-modal-title"
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-border bg-white p-0 text-slate-900 shadow-2xl"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
          <div>
            <h1 id="closing-modal-title" className="text-xl font-bold text-slate-900">
              Aaj Ka Hisaab — Daily Closing
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">{shopState.shopName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Aaj Ka Hisaab modal"
            className="rounded-lg border border-border p-1.5 text-slate-500 hover:bg-canvas hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-border bg-canvas p-3">
            <span className="text-xs font-medium text-slate-500">Cash Today</span>
            <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              ₹{shopState.kpis.cashToday.toLocaleString('en-IN')}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-canvas p-3">
            <span className="text-xs font-medium text-slate-500">UPI Today</span>
            <p className="mt-1 text-xl font-bold text-forest tabular-nums">
              ₹{shopState.kpis.upiToday.toLocaleString('en-IN')}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-canvas p-3">
            <span className="text-xs font-medium text-slate-500">New Udhaar Today</span>
            <p className="mt-1 text-xl font-bold text-amber tabular-nums">
              ₹{shopState.kpis.newUdhaarToday.toLocaleString('en-IN')}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-canvas p-3">
            <span className="text-xs font-medium text-slate-500">Total Pending Khata</span>
            <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              ₹{shopState.kpis.totalUdhaarDue.toLocaleString('en-IN')}
            </p>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-border bg-canvas p-4">
          <div className="flex items-center gap-2">
            {lowStockItems.length > 0 ? (
              <AlertTriangle className="h-4 w-4 text-danger" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-forest" aria-hidden="true" />
            )}
            <h2 className="text-sm font-bold text-slate-900">
              Low-Stock Items (&lt; 5 units): {lowStockItems.length}
            </h2>
          </div>

          {lowStockItems.length === 0 ? (
            <p className="mt-2 text-sm text-slate-600">
              All items are sufficiently stocked right now.
            </p>
          ) : (
            <ul className="mt-2.5 space-y-1.5">
              {lowStockItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-sm"
                >
                  <span className="font-medium text-slate-800">{item.name}</span>
                  <span className="font-bold text-danger tabular-nums">
                    {item.stock} {item.unit} left
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-4 rounded-xl border border-forest/25 bg-forest-soft p-3.5">
          <p className="text-sm font-semibold text-forest">
            “Kya supplier ko WhatsApp restock message draft karoon?”
          </p>
          <p className="mt-0.5 text-xs text-slate-700">
            Say <strong>“Haan bhej do”</strong> or tap the button below to open pre-filled WhatsApp.
          </p>
        </div>

        {restockApproved && (
          <div className="mt-3 rounded-lg border border-forest/30 bg-white px-3 py-2 text-xs font-semibold text-forest">
            Restock message ready! Tap “Open WhatsApp Restock” if popup was blocked.
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-canvas"
          >
            Close
          </button>
          <a
            href={restockWaUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onApproveRestock}
            className="inline-flex items-center gap-2 rounded-lg bg-forest px-4 py-2 text-sm font-semibold text-white hover:bg-forest-hover"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            <span>Draft Supplier WhatsApp Restock</span>
          </a>
        </div>
      </div>
    </dialog>
  );
}
