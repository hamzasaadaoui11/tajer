import React from 'react';
import { X, Ruler, CheckCircle2, ShoppingBag } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { playBeep } from '../../services/barcode';
import { formatUnit } from '../../i18n/locales';
import { getCartLineKey } from '../../utils/productSizes';

export const SizePickerModal: React.FC = () => {
  const {
    pendingSizeProduct,
    setPendingSizeProduct,
    addToCart,
    cart,
    formatCurrency,
    lang,
  } = useApp();

  if (!pendingSizeProduct || !pendingSizeProduct.sizes || pendingSizeProduct.sizes.length === 0) {
    return null;
  }

  const handleSelectSize = (sizeName: string) => {
    playBeep();
    addToCart(pendingSizeProduct, sizeName);
    setPendingSizeProduct(null);
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setPendingSizeProduct(null);
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center tajer-modal-backdrop p-4 animate-in fade-in duration-150"
    >
      <div
        className={`w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 ${
          lang === 'ar' ? 'text-right' : 'text-left'
        } animate-in zoom-in-95`}
      >
        <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Ruler className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                {pendingSizeProduct.name}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                <span>{lang === 'ar' ? 'اختر المقاس (Taille)' : 'Choisir la taille'}</span>
                <span>•</span>
                <span className="font-extrabold text-teal-600 dark:text-teal-400 tabular-nums">
                  {formatCurrency(pendingSizeProduct.sale_price)}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPendingSizeProduct(null)}
            className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto pe-0.5">
          {pendingSizeProduct.sizes.map((entry) => {
            const lineKey = getCartLineKey(pendingSizeProduct.id, entry.size);
            const inCartQty = cart.find(c => getCartLineKey(c.product_id, c.size) === lineKey)?.quantity || 0;
            const remaining = Math.max(0, entry.stock - inCartQty);
            const isOut = entry.stock <= 0;

            return (
              <button
                key={entry.size}
                type="button"
                disabled={isOut}
                onClick={() => handleSelectSize(entry.size)}
                className={`p-3 rounded-2xl border text-center transition flex flex-col items-center justify-center gap-1 relative ${
                  isOut
                    ? 'border-rose-200/80 dark:border-rose-900/40 bg-rose-50/40 dark:bg-rose-950/20 text-slate-400 opacity-60 cursor-not-allowed'
                    : inCartQty > 0
                    ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/50 text-slate-900 dark:text-white hover:bg-teal-100/70 shadow-xs active:scale-95 cursor-pointer'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 hover:border-teal-500 hover:bg-teal-50/40 dark:hover:bg-teal-950/30 text-slate-900 dark:text-white active:scale-95 cursor-pointer'
                }`}
              >
                <span className="font-black text-base tracking-normal text-slate-900 dark:text-white">
                  {entry.size}
                </span>

                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-lg tabular-nums ${
                    isOut
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                      : remaining <= 3
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}
                >
                  {isOut
                    ? (lang === 'ar' ? 'نفد (0)' : 'Épuisé (0)')
                    : `${entry.stock} ${formatUnit(pendingSizeProduct.unit || 'قطعة', lang)}`}
                </span>

                {inCartQty > 0 && (
                  <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-extrabold text-teal-700 dark:text-teal-300">
                    <ShoppingBag className="w-3 h-3" />
                    <span>{lang === 'ar' ? `بالسلة: ${inCartQty}` : `Panier: ${inCartQty}`}</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
          <span className="flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
            <span>{lang === 'ar' ? 'اضغط على المقاس لإضافته فوراً للسلة' : 'Appuyez sur une taille pour l’ajouter'}</span>
          </span>
          <button
            type="button"
            onClick={() => setPendingSizeProduct(null)}
            className="font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 cursor-pointer"
          >
            {lang === 'ar' ? 'إغلاق' : 'Fermer'}
          </button>
        </div>
      </div>
    </div>
  );
};
