import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LogOut, Save, X } from 'lucide-react';
import type { ShopProfile, SupportedLanguage, UserAccount } from '../../../shared/types';

interface ShopSettingsModalProps {
  isOpen: boolean;
  user: UserAccount;
  shop: ShopProfile;
  onSave: (payload: {
    shopName: string;
    category: string;
    upiId: string;
    supplierPhone: string;
    defaultLanguage: SupportedLanguage;
  }) => Promise<void>;
  onLogout: () => void;
  onClose: () => void;
}

export function ShopSettingsModal({
  isOpen,
  user,
  shop,
  onSave,
  onLogout,
  onClose,
}: ShopSettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [shopName, setShopName] = useState(shop.shopName);
  const [category, setCategory] = useState(shop.category);
  const [upiId, setUpiId] = useState(shop.upiId);
  const [supplierPhone, setSupplierPhone] = useState(shop.supplierPhone);
  const [defaultLanguage, setDefaultLanguage] = useState<SupportedLanguage>(shop.defaultLanguage);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShopName(shop.shopName);
      setCategory(shop.category);
      setUpiId(shop.upiId);
      setSupplierPhone(shop.supplierPhone);
      setDefaultLanguage(shop.defaultLanguage);
    }
  }, [isOpen, shop]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    else if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCloseEvt = () => {
      dialog.returnValue = '';
      if (isOpen) onClose();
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
  }, [isOpen, onClose]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ shopName, category, upiId, supplierPhone, defaultLanguage });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="shop-settings-title"
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-white p-0 text-slate-900 shadow-2xl"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
          <div>
            <h1 id="shop-settings-title" className="text-lg font-bold text-slate-900">
              Shop Account &amp; Settings
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Signed in as {user.ownerName} ({user.identifier})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings modal"
            className="rounded-lg border border-border p-1.5 text-slate-500 hover:bg-canvas hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label htmlFor="settings-shop-name" className="block text-xs font-semibold text-slate-700">
              Shop Name
            </label>
            <input
              id="settings-shop-name"
              type="text"
              required
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="settings-category" className="block text-xs font-semibold text-slate-700">
                Category
              </label>
              <select
                id="settings-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
              >
                <option value="Kirana / Grocery">Kirana / Grocery</option>
                <option value="Pharmacy">Pharmacy</option>
                <option value="Hardware">Hardware</option>
                <option value="General Store">General Store</option>
              </select>
            </div>
            <div>
              <label htmlFor="settings-lang" className="block text-xs font-semibold text-slate-700">
                Default Language
              </label>
              <select
                id="settings-lang"
                value={defaultLanguage}
                onChange={(e) => setDefaultLanguage(e.target.value as SupportedLanguage)}
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
              >
                <option value="en-IN">Hinglish / en-IN</option>
                <option value="hi-IN">Hindi / hi-IN</option>
                <option value="kn-IN">Kannada / kn-IN</option>
                <option value="ta-IN">Tamil / ta-IN</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="settings-upi" className="block text-xs font-semibold text-slate-700">
              Shop UPI ID (for WhatsApp Payment Links)
            </label>
            <input
              id="settings-upi"
              type="text"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="e.g. myshop@okaxis"
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="settings-supplier" className="block text-xs font-semibold text-slate-700">
              Supplier WhatsApp Phone (for Restock Orders)
            </label>
            <input
              id="settings-supplier"
              type="text"
              value={supplierPhone}
              onChange={(e) => setSupplierPhone(e.target.value)}
              placeholder="e.g. 919845099999"
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-danger/30 bg-danger-soft/50 px-3.5 py-2 text-xs font-bold text-danger hover:bg-danger-soft"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Log Out</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2 text-xs font-bold text-white hover:bg-forest-hover disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Settings</span>
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
