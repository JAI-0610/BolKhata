import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Minus, Package, Plus, X } from 'lucide-react';
import type { InventoryItem } from '../../../shared/types';

interface InventoryPanelProps {
  inventory: InventoryItem[];
  onQuickCommand: (phrase: string) => void;
  onAddProduct: (payload: {
    name: string;
    unit: string;
    stock: number;
    pricePerUnit: number;
    lowStockThreshold: number;
  }) => Promise<void>;
  onAdjustStock: (itemId: string, delta: number) => Promise<void>;
}

const UNITS = ['kg', 'L', 'packet', 'piece', 'box', 'strip', 'bottle', 'bag'];

export function InventoryPanel({
  inventory,
  onQuickCommand,
  onAddProduct,
  onAdjustStock,
}: InventoryPanelProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [stock, setStock] = useState('10');
  const [price, setPrice] = useState('0');
  const [threshold, setThreshold] = useState('5');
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
      await onAddProduct({
        name: clean,
        unit,
        stock: Math.max(0, Number(stock) || 0),
        pricePerUnit: Math.max(0, Number(price) || 0),
        lowStockThreshold: Math.max(0, Number(threshold) || 5),
      });
      setName('');
      setStock('10');
      setPrice('0');
      setThreshold('5');
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Shop Inventory"
      className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-forest" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">Inventory ({inventory.length})</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">Live stock · Low alerts</p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1 rounded-lg bg-forest px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-hover"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add Product</span>
        </button>
      </div>

      {inventory.length === 0 ? (
        <div className="py-6 text-center">
          <p className="text-sm font-medium text-slate-600">No products in inventory</p>
          <p className="mt-1 text-xs text-slate-500">
            Speak “Stock mein 25 kilo basmati rice add karo” or tap <strong>+ Add Product</strong>.
          </p>
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Current shop products and stock levels</caption>
            <thead>
              <tr className="border-b border-border text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th scope="col" className="pb-2 pr-2">
                  Product
                </th>
                <th scope="col" className="pb-2 pr-2 text-right">
                  Stock
                </th>
                <th scope="col" className="pb-2 text-right">
                  Adjust
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {inventory.map((item) => {
                const isLow = item.stock < item.lowStockThreshold;
                const barPct = Math.min(
                  100,
                  Math.round((item.stock / Math.max(10, item.lowStockThreshold * 3)) * 100)
                );
                return (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-2">
                      <button
                        type="button"
                        onClick={() => onQuickCommand(`${item.name} kitna bacha hai?`)}
                        className="text-left hover:text-forest"
                      >
                        <p className="font-semibold text-slate-900">{item.name}</p>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200">
                            <div
                              style={{ width: `${barPct}%` }}
                              className={`h-full ${isLow ? 'bg-danger' : 'bg-forest'}`}
                            />
                          </div>
                          {item.pricePerUnit && item.pricePerUnit > 0 ? (
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              ₹{item.pricePerUnit}/{item.unit}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    </td>
                    <td className="py-2.5 pr-2 text-right">
                      <span
                        className={`font-bold tabular-nums ${
                          isLow ? 'text-danger' : 'text-slate-900'
                        }`}
                      >
                        {item.stock} {item.unit}
                      </span>
                      <div>
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            isLow ? 'bg-danger-soft text-danger' : 'bg-forest-soft text-forest'
                          }`}
                        >
                          {isLow ? 'Low Stock' : 'OK'}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void onAdjustStock(item.id, -1)}
                          aria-label={`Decrease ${item.name} stock by 1`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-white text-slate-700 hover:bg-danger-soft hover:text-danger"
                        >
                          <Minus className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onAdjustStock(item.id, 1)}
                          aria-label={`Increase ${item.name} stock by 1`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-white text-slate-700 hover:bg-forest-soft hover:text-forest"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* + Add Product Native Modal */}
      <dialog
        ref={dialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby="add-product-modal-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-white p-0 text-slate-900 shadow-2xl"
      >
        <div className="p-5">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h1 id="add-product-modal-title" className="text-base font-bold text-slate-900">
              Add New Product
            </h1>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              aria-label="Close add product modal"
              className="rounded-lg border border-border p-1 text-slate-500 hover:bg-canvas"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div>
              <label htmlFor="add-prod-name" className="block text-xs font-semibold text-slate-700">
                Product Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="add-prod-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Basmati Rice or Maggi"
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="add-prod-unit" className="block text-xs font-semibold text-slate-700">
                  Unit
                </label>
                <select
                  id="add-prod-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="add-prod-stock" className="block text-xs font-semibold text-slate-700">
                  Opening Stock
                </label>
                <input
                  id="add-prod-stock"
                  type="number"
                  min="0"
                  step="0.5"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="add-prod-price" className="block text-xs font-semibold text-slate-700">
                  Unit Price ₹
                </label>
                <input
                  id="add-prod-price"
                  type="number"
                  min="0"
                  step="1"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="add-prod-thresh" className="block text-xs font-semibold text-slate-700">
                  Low-Stock Alert (&lt;)
                </label>
                <input
                  id="add-prod-thresh"
                  type="number"
                  min="0"
                  step="1"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm tabular-nums"
                />
              </div>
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
                Save Product
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </section>
  );
}
