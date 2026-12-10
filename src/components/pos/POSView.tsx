import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Search, 
  Barcode, 
  Trash2, 
  Plus, 
  Minus, 
  UserCheck, 
  User,
  CheckCircle2, 
  CreditCard, 
  Wallet, 
  DollarSign, 
  Receipt, 
  Percent, 
  ArrowLeft,
  X,
  AlertCircle,
  Tag,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Maximize2,
  Bluetooth,
  ScanBarcode
} from 'lucide-react';
import { useApp, CartItem } from '../../context/AppContext';
import { db } from '../../services/db';
import { PaymentMethod, Customer, Sale, Product } from '../../types';
import { playBeep } from '../../services/barcode';
import {
  bluetoothScannerService,
  handleBarcodeInputKeyDown,
  normalizeBarcodeText,
  resolveHardwareBarcodeKey,
} from '../../services/bluetoothScanner';
import { formatMAD, formatUnit } from '../../i18n/locales';
import { syncEngine } from '../../services/sync';
import { ProductImageModal } from '../common/ProductImageModal';
import { ProductImage } from '../common/ProductImage';
import { imageService } from '../../services/imageService';
import { getCartLineKey } from '../../utils/productSizes';

interface CartPriceInputProps {
  item: CartItem;
  updateCartPrice: (productId: string, unitPrice: number, size?: string) => void;
}

const CartPriceInput: React.FC<CartPriceInputProps> = ({ item, updateCartPrice }) => {
  const [textVal, setTextVal] = useState(item.unit_price.toString());

  useEffect(() => {
    setTextVal(item.unit_price.toString());
  }, [item.unit_price]);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={textVal}
      onChange={e => {
        const raw = e.target.value;
        setTextVal(raw);
        const parsed = parseFloat(raw.replace(',', '.'));
        if (!isNaN(parsed)) {
          updateCartPrice(item.product_id, parsed, item.size);
        }
      }}
      onBlur={() => {
        const parsed = parseFloat(textVal.replace(',', '.'));
        if (isNaN(parsed)) {
          setTextVal(item.unit_price.toString());
        } else {
          setTextVal(parsed.toString());
          updateCartPrice(item.product_id, parsed, item.size);
        }
      }}
      className="w-20 h-7 px-1.5 rounded-lg border border-teal-500 bg-white dark:bg-slate-900 text-xs font-extrabold text-teal-700 dark:text-teal-300 shadow-xs tabular-nums leading-normal"
    />
  );
};

interface CartQtyInputProps {
  item: CartItem;
  updateCartQty: (productId: string, quantity: number, size?: string) => void;
  removeFromCart: (productId: string, size?: string) => void;
}

const CartQtyInput: React.FC<CartQtyInputProps> = ({ item, updateCartQty, removeFromCart }) => {
  const [textVal, setTextVal] = useState(item.quantity.toString());

  useEffect(() => {
    const currentNum = parseFloat(textVal.replace(',', '.'));
    if (isNaN(currentNum) || currentNum !== item.quantity) {
      setTextVal(item.quantity.toString());
    }
  }, [item.quantity]);

  const commitValue = (val: string) => {
    const cleaned = val.trim().replace(',', '.');
    const parsed = parseFloat(cleaned);
    if (!isNaN(parsed) && parsed > 0) {
      const rounded = Math.round(parsed * 1000) / 1000;
      setTextVal(rounded.toString());
      updateCartQty(item.product_id, rounded, item.size);
    } else if (parsed === 0) {
      removeFromCart(item.product_id, item.size);
    } else {
      setTextVal(item.quantity.toString());
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={textVal}
      onChange={e => {
        const raw = e.target.value;
        // Allow typing numbers, and a single decimal point or comma (e.g. 1.5 or 1,5 or 0.25)
        if (/^[0-9]*[.,]?[0-9]*$/.test(raw)) {
          setTextVal(raw);
          const parsed = parseFloat(raw.replace(',', '.'));
          if (!isNaN(parsed) && parsed > 0) {
            updateCartQty(item.product_id, parsed, item.size);
          }
        }
      }}
      onBlur={() => {
        commitValue(textVal);
      }}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          (e.target as HTMLInputElement).blur();
        }
      }}
      onFocus={e => e.target.select()}
      className="w-12 sm:w-14 h-7 px-1 text-center font-bold text-xs rounded-lg border border-teal-500/40 focus:border-teal-500 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-teal-500 shadow-xs tabular-nums leading-normal"
      placeholder="1"
      title="كتابة الكمية (تدعم الفاصلة مثل 1.5 أو 0.25)"
    />
  );
};

export const POSView: React.FC = () => {
  const {
    business,
    branch,
    user,
    cart,
    addToCart,
    removeFromCart,
    updateCartQty,
    updateCartPrice,
    clearCart,
    cartDiscount,
    setCartDiscount,
    cartCustomer,
    setCartCustomer,
    cartTotals,
    setActiveSaleReceipt,
    isBarcodeScannerOpen,
    setIsBarcodeScannerOpen,
    setBarcodeScanTarget,
    pendingSizeProduct,
    preferredScanMode,
    setPreferredScanMode,
    btScannerStatus,
    formatCurrency,
    refreshData,
    dataVersion,
    lang
  } = useApp();

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [mobileTab, setMobileTab] = useState<'products' | 'cart'>('products');
  const [scanFeedback, setScanFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const searchBurstRef = useRef<{ buffer: string; lastTime: number; maxGap: number }>({
    buffer: '',
    lastTime: 0,
    maxGap: 0,
  });

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);

  // Reset page when search query or selected category changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategoryId]);

  // Payment Drawer Modal
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('CASH');
  const [amountPaidInput, setAmountPaidInput] = useState<string>('');
  const [saleNotes, setSaleNotes] = useState<string>('');
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [selectedImageProduct, setSelectedImageProduct] = useState<Product | null>(null);

  // Products and Categories
  const products = useMemo(() => {
    const list = db.getProducts(business.id, branch.id);
    return [...list].sort((a, b) => new Date(b.updated_at || b.created_at || 0).getTime() - new Date(a.updated_at || a.created_at || 0).getTime());
  }, [business.id, branch.id, dataVersion]);
  const categories = useMemo(() => db.getCategories(business.id), [business.id, dataVersion]);
  const customers = useMemo(() => db.getCustomers(business.id), [business.id, dataVersion]);

  // Filtered Products (supports AZERTY-garbled douchette input automatically)
  const filteredProducts = useMemo(() => {
    let result = products;
    if (selectedCategoryId !== 'all') {
      result = result.filter(p => p.category_id === selectedCategoryId);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const normalizedBarcodeQ = normalizeBarcodeText(searchQuery, { mapArabicLetters: false }).toLowerCase();
      result = result.filter(
        p =>
          p.name.toLowerCase().includes(q) ||
          p.barcode.includes(q) ||
          (normalizedBarcodeQ && p.barcode.toLowerCase().includes(normalizedBarcodeQ)) ||
          (p.sku && (p.sku.toLowerCase().includes(q) || (normalizedBarcodeQ && p.sku.toLowerCase().includes(normalizedBarcodeQ))))
      );
    }
    return result;
  }, [products, selectedCategoryId, searchQuery]);

  // Self-healing check: if products list is empty, trigger a direct pull from Supabase immediately
  useEffect(() => {
    const list = db.getProducts(business.id);
    if (list.length === 0) {
      syncEngine.pullProductsDirectly(business.id).then(res => {
        if (res.count > 0) {
          refreshData();
        }
      });
    }
  }, [business.id, refreshData]);

  // Paginated Products calculation
  const itemsPerPage = 8;
  const totalPages = useMemo(() => {
    return Math.ceil(filteredProducts.length / itemsPerPage);
  }, [filteredProducts.length]);

  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedProducts = useMemo(() => {
    return filteredProducts.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredProducts, startIndex]);

  useEffect(() => {
    imageService.loadImagesForProducts(paginatedProducts);
  }, [paginatedProducts]);

  // Process barcode lookup & cart addition (shared between direct input and Bluetooth douchette)
  const processScannedBarcode = (rawCode: string): boolean => {
    const clean = normalizeBarcodeText(rawCode, { mapArabicLetters: true });
    if (!clean) return false;

    const prod =
      db.getProductByBarcode(clean, business.id) ||
      products.find((p) => p.sku && p.sku.toLowerCase() === clean.toLowerCase());

    if (prod) {
      playBeep();
      addToCart(prod);
      setScanFeedback({
        ok: true,
        text: lang === 'ar' ? `تمت إضافة: ${prod.name}` : `Ajouté : ${prod.name}`,
      });
      return true;
    }

    setScanFeedback({
      ok: false,
      text:
        lang === 'ar'
          ? `السلعة غير مسجلة بالباركود: ${clean}`
          : `Article non trouvé avec ce code-barres : ${clean}`,
    });
    return false;
  };

  useEffect(() => {
    if (!scanFeedback) return;
    const t = setTimeout(() => setScanFeedback(null), 3200);
    return () => clearTimeout(t);
  }, [scanFeedback]);

  // Listen to background Bluetooth Douchette scans (BLE GATT or HID) when on POS
  useEffect(() => {
    const unsub = bluetoothScannerService.subscribeScans((scannedCode) => {
      // Skip if any modal is currently handling scanning or blocking POS
      if (
        isBarcodeScannerOpen ||
        isPaymentOpen ||
        customerModalOpen ||
        pendingSizeProduct ||
        selectedImageProduct
      ) {
        return;
      }
      processScannedBarcode(scannedCode);
    });
    return unsub;
  }, [
    isBarcodeScannerOpen,
    isPaymentOpen,
    customerModalOpen,
    pendingSizeProduct,
    selectedImageProduct,
    business.id,
    products,
    lang,
  ]);

  // Handle direct barcode scanner enter
  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcodeInput.trim()) return;
    if (processScannedBarcode(barcodeInput)) {
      setBarcodeInput('');
    }
  };

  // Open payment dialog
  const handleProceedToPayment = () => {
    if (cart.length === 0) return;
    setAmountPaidInput(cartTotals.total.toString());
    setIsPaymentOpen(true);
  };

  // Calculate change to return (الصرف)
  const paidAmountNumber = parseFloat(amountPaidInput) || 0;
  const changeToReturn = Math.max(0, paidAmountNumber - cartTotals.total);
  const creditRemaining = selectedMethod === 'CREDIT' 
    ? cartTotals.total 
    : Math.max(0, cartTotals.total - paidAmountNumber);

  // Finalize Sale Transaction
  const handleFinalizeSale = () => {
    if (cart.length === 0) return;

    const isCredit = selectedMethod === 'CREDIT';
    const actualAmountPaid = isCredit ? 0 : Math.min(paidAmountNumber, cartTotals.total);
    const finalAmountDue = isCredit ? cartTotals.total : Math.max(0, cartTotals.total - actualAmountPaid);

    if (finalAmountDue > 0 && !cartCustomer) {
      alert(lang === 'ar' ? '⚠️ يرجى تحديد العميل أولاً لتسجيل عملية البيع بالدين (الكريدي) أو المبلغ المتبقي في حسابه!' : '⚠️ Veuillez d\'abord sélectionner un client pour enregistrer la vente à crédit ou le montant restant sur son compte !');
      return;
    }

    const invoiceNumber = db.generateNextInvoiceNumber(business.id);

    const newSale: Sale = {
      id: 'sale-' + Date.now(),
      business_id: business.id,
      branch_id: branch.id,
      invoice_number: invoiceNumber,
      customer_id: cartCustomer ? cartCustomer.id : undefined,
      customer_name: cartCustomer ? cartCustomer.name : (lang === 'ar' ? 'زبون عام (Comptoir)' : 'Client Comptoir'),
      subtotal: cartTotals.subtotal,
      discount: cartTotals.discount,
      tax_total: cartTotals.taxTotal,
      total: cartTotals.total,
      amount_paid: actualAmountPaid,
      amount_due: finalAmountDue,
      payment_method: selectedMethod,
      status: 'COMPLETED',
      user_name: user.name,
      notes: saleNotes,
      items: cart.map(item => ({
        product_id: item.product_id,
        product_name: item.product_name,
        barcode: item.barcode,
        size: item.size,
        quantity: item.quantity,
        unit_price: item.unit_price,
        purchase_price: item.purchase_price,
        discount: item.discount,
        subtotal: item.subtotal,
        tax_amount: item.tax_amount,
        total: item.total,
      })),
      created_at: new Date().toISOString(),
    };

    // Save transaction in database
    db.createSale(newSale);

    // Supermarket feedback
    playBeep();

    // Clear cart and UI state
    clearCart();
    setIsPaymentOpen(false);
    setAmountPaidInput('');
    setSaleNotes('');

    // Trigger Print Receipt Modal automatically
    setActiveSaleReceipt(newSale);
    refreshData();

    // Immediately push sale, updated customer, and decremented product stocks directly to cloud
    if (cartCustomer) {
      const updatedCust = db.getCustomerById(cartCustomer.id);
      if (updatedCust) {
        syncEngine.saveCustomerEverywhere(updatedCust).catch(() => {});
      }
    }
    syncEngine.syncSaleAndStockEverywhere(newSale).catch(() => {});
  };

  return (
    <div className={`max-w-[1480px] mx-auto p-3 sm:p-4 lg:p-5 pb-24 lg:pb-5 ${lang === 'ar' ? 'text-right' : 'text-left'} flex flex-col h-auto lg:h-[calc(100vh-4.25rem)] lg:overflow-hidden`}>
      
      {/* Mobile Tab Switcher */}
      <div className="flex lg:hidden bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl mb-2 shrink-0">
        <button
          type="button"
          onClick={() => setMobileTab('products')}
          className={`flex-1 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
            mobileTab === 'products'
              ? 'bg-white dark:bg-slate-900 text-teal-600 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <span>{lang === 'ar' ? '📦 السلع والمنتجات' : '📦 Produits'}</span>
          <span className="px-1.5 py-0.2 rounded-full bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 text-[10px]">
            {products.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('cart')}
          className={`flex-1 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
            mobileTab === 'cart'
              ? 'bg-white dark:bg-slate-900 text-teal-600 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <span>{lang === 'ar' ? '🛒 السلة والطلب' : '🛒 Panier'}</span>
          {cart.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px]">
              {cart.length}
            </span>
          )}
        </button>
      </div>

       <div className="flex-1 lg:min-h-0 flex flex-col lg:flex-row gap-3 overflow-visible lg:overflow-hidden">
        {/* LEFT / CENTER: Products Catalog & Search (60%) */}
        <div className={`flex-1 min-w-0 lg:min-h-0 flex-col bg-transparent lg:bg-white lg:dark:bg-slate-900 rounded-2xl p-1 sm:p-4 border-none lg:border lg:border-slate-200/80 lg:dark:border-slate-800 shadow-none lg:shadow-xs overflow-visible lg:overflow-hidden ${
          mobileTab === 'products' ? 'flex' : 'hidden lg:flex'
        }`}>
        
        {/* Search Bar + Barcode Scanner Trigger */}
        <div className="flex gap-2 mb-3 shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => {
                const now = Date.now();
                const burst = searchBurstRef.current;

                if (e.key === 'Enter') {
                  if (burst.buffer.length >= 4 && burst.maxGap <= 90 && now - burst.lastTime <= 180) {
                    e.preventDefault();
                    const decoded = normalizeBarcodeText(burst.buffer, { mapArabicLetters: true });
                    searchBurstRef.current = { buffer: '', lastTime: 0, maxGap: 0 };
                    processScannedBarcode(decoded);
                    setSearchQuery('');
                    return;
                  }
                  searchBurstRef.current = { buffer: '', lastTime: 0, maxGap: 0 };

                  if (searchQuery.trim()) {
                    const normalized = normalizeBarcodeText(searchQuery.trim(), { mapArabicLetters: false });
                    const exactMatch =
                      db.getProductByBarcode(searchQuery.trim(), business.id) ||
                      (normalized ? db.getProductByBarcode(normalized, business.id) : undefined);
                    if (exactMatch) {
                      e.preventDefault();
                      if (processScannedBarcode(normalized || searchQuery.trim())) {
                        setSearchQuery('');
                      }
                    }
                  }
                  return;
                }

                const resolved = resolveHardwareBarcodeKey(e);
                if (resolved) {
                  const gap = burst.lastTime > 0 ? now - burst.lastTime : 0;
                  if (burst.lastTime > 0 && gap > 110) {
                    searchBurstRef.current = { buffer: resolved, lastTime: now, maxGap: 0 };
                  } else {
                    searchBurstRef.current = {
                      buffer: burst.buffer + resolved,
                      lastTime: now,
                      maxGap: Math.max(burst.maxGap, gap),
                    };
                  }
                } else if (e.key === 'Backspace' || e.key === 'Delete') {
                  searchBurstRef.current = { buffer: '', lastTime: 0, maxGap: 0 };
                }
              }}
              placeholder={lang === 'ar' ? 'ابحث عن سلعة بالاسم أو الرمز...' : 'Rechercher un produit...'}
              className="w-full h-10 ps-9 pe-8 rounded-2xl bg-white dark:bg-slate-800 text-xs leading-normal focus:ring-2 focus:ring-teal-500 outline-hidden border border-slate-200/80 dark:border-slate-700 shadow-xs font-medium"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Quick Hardware Barcode Enter */}
          <form onSubmit={handleBarcodeSubmit} className="hidden sm:flex shrink-0">
            <input
              type="text"
              value={barcodeInput}
              onKeyDown={e => handleBarcodeInputKeyDown(e, setBarcodeInput)}
              onChange={e => setBarcodeInput(normalizeBarcodeText(e.target.value, { mapArabicLetters: true }))}
              placeholder={lang === 'ar' ? 'الباركود...' : 'Code-barres...'}
              className="w-28 xl:w-32 h-10 px-3 rounded-2xl bg-white dark:bg-slate-800 text-xs leading-normal font-mono border border-slate-200/80 dark:border-slate-700 shadow-xs outline-hidden focus:ring-2 focus:ring-teal-500"
            />
          </form>

          {/* Bluetooth Douchette Quick Button */}
          <button
            type="button"
            onClick={() => {
              setPreferredScanMode('douchette');
              setBarcodeScanTarget('pos');
              setIsBarcodeScannerOpen(true);
            }}
            className={`relative h-10 px-2.5 sm:px-3 rounded-2xl flex items-center justify-center gap-1.5 shrink-0 font-bold text-xs shadow-xs active:scale-95 transition cursor-pointer border ${
              btScannerStatus.connected || preferredScanMode === 'douchette'
                ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600 shadow-blue-600/20'
                : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700'
            }`}
            title={
              lang === 'ar'
                ? 'مسح الباركود بدوشيت البلوتوث (Douchette)'
                : 'Scanner avec douchette Bluetooth'
            }
          >
            <Bluetooth className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">
              {lang === 'ar' ? 'دوشيت' : 'Douchette'}
            </span>
            {btScannerStatus.connected && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-white/80 shrink-0" />
            )}
          </button>

          {/* Camera / Default Scanner Button */}
          <button
            type="button"
            onClick={() => {
              setPreferredScanMode('camera');
              setBarcodeScanTarget('pos');
              setIsBarcodeScannerOpen(true);
            }}
            className="w-10 h-10 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white flex items-center justify-center shrink-0 shadow-md shadow-teal-600/20 active:scale-95 transition cursor-pointer"
            title={lang === 'ar' ? 'فتح كاميرا الهاتف لمسح الباركود (EAN-13)' : 'Ouvrir la caméra pour scanner'}
          >
            <Barcode className="w-5 h-5" />
          </button>
        </div>

        {/* Non-blocking Barcode Scan Feedback Banner */}
        {scanFeedback && (
          <div
            className={`mb-2.5 px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 shrink-0 animate-in fade-in duration-150 ${
              scanFeedback.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {scanFeedback.ok ? (
                <ScanBarcode className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span className="truncate">{scanFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setScanFeedback(null)}
              className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Category Selector Dropdown */}
        <div className="mb-3 shrink-0 select-none flex items-center gap-2 px-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs">
          <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5 text-xs font-bold shrink-0">
            <Tag className="w-4 h-4 text-teal-600" />
            <span>{lang === 'ar' ? 'عرض فئة:' : 'Catégorie :'}</span>
          </div>
          <div className="relative flex-1 min-w-0 flex items-center">
            <select
              value={selectedCategoryId}
              onChange={e => setSelectedCategoryId(e.target.value)}
              className={`w-full h-10 pe-6 bg-transparent text-xs leading-normal font-bold text-slate-800 dark:text-white outline-hidden appearance-none cursor-pointer ${lang === 'ar' ? 'text-right' : 'text-left'}`}
            >
              <option value="all" className="bg-white dark:bg-slate-900">{lang === 'ar' ? `جميع السلع والمنتجات (${products.length})` : `Tous les produits (${products.length})`}</option>
              {categories.map(cat => (
                <option key={cat.id} value={cat.id} className="bg-white dark:bg-slate-900">
                  {cat.icon || '🏷️'} {cat.name}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute end-0" />
          </div>
        </div>

        {/* Products Grid */}
        <div className="flex-1 overflow-visible lg:overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 auto-rows-max gap-2.5 sm:gap-3 pe-1 pb-2">
          {filteredProducts.length === 0 ? (
            <div className="col-span-full flex flex-col items-center justify-center p-12 text-slate-400 text-xs">
              <Tag className="w-8 h-8 text-slate-300 mb-2" />
              <span>{lang === 'ar' ? 'لم يتم العثور على سلع تطابق البحث' : 'Aucun produit ne correspond à la recherche'}</span>
            </div>
          ) : (
            paginatedProducts.map(product => {
              const isOutOfStock = product.current_stock <= 0;
              return (
                <div
                  key={product.id}
                  onClick={() => {
                    if (isOutOfStock) return;
                    if (!product.sizes || product.sizes.length === 0) playBeep();
                    addToCart(product);
                  }}
                  className={`p-2.5 sm:p-3 rounded-2xl border ${lang === 'ar' ? 'text-right' : 'text-left'} transition flex flex-col justify-between gap-2.5 group relative ${
                    isOutOfStock
                      ? 'border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 opacity-75 cursor-not-allowed'
                      : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-teal-500 hover:shadow-sm active:scale-[0.98] cursor-pointer'
                  }`}
                >
                  <div className="space-y-2 min-w-0">
                    {/* Image on Top - Click to Zoom */}
                    <div
                      className="relative rounded-xl overflow-hidden cursor-zoom-in group/img bg-slate-100 dark:bg-slate-800"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedImageProduct(product);
                      }}
                      title={lang === 'ar' ? 'تكبير صورة السلعة' : 'Agrandir l\'image'}
                    >
                      <ProductImage
                        productId={product.id}
                        productName={product.name}
                        initialImageUrl={product.image_url}
                        className="w-full h-20 sm:h-24 object-cover border border-slate-100 dark:border-slate-800 transition duration-200 group-hover/img:scale-105 shadow-xs"
                      />
                      <div className="absolute top-1.5 start-1.5 p-1 rounded-lg bg-black/50 text-white opacity-0 group-hover/img:opacity-100 transition shadow-xs">
                        <Maximize2 className="w-3 h-3" />
                      </div>
                    </div>

                    {/* Product Name, Sizes & Barcode */}
                    <div className={`min-w-0 ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
                      <div className="font-bold text-xs text-slate-900 dark:text-white line-clamp-2 leading-snug">
                        {product.name}
                      </div>
                      {product.sizes && product.sizes.length > 0 ? (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {product.sizes.slice(0, 4).map(sz => (
                            <span
                              key={sz.size}
                              className={`text-[9.5px] px-1.5 py-0.5 rounded font-bold tabular-nums ${
                                sz.stock <= 0
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                              }`}
                            >
                              {sz.size}:{sz.stock}
                            </span>
                          ))}
                          {product.sizes.length > 4 && (
                            <span className="text-[9.5px] px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-bold">
                              +{product.sizes.length - 4}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5 truncate">
                          {product.barcode}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Pricing and Stock info + Add to cart plus button */}
                  <div className="pt-2 border-t border-slate-100/80 dark:border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex-1 min-w-0">
                      <div className="font-extrabold text-xs sm:text-sm text-teal-600 dark:text-teal-400 tabular-nums leading-tight truncate">
                        {formatCurrency(product.sale_price)}
                      </div>
                      <span className={`inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded font-semibold whitespace-nowrap ${
                        product.current_stock <= product.min_stock
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          : 'text-slate-400'
                      }`}>
                        {product.current_stock} {formatUnit(product.unit, lang)}
                      </span>
                    </div>

                    {/* Dedicated Add to Cart Button (+) */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isOutOfStock) return;
                        if (!product.sizes || product.sizes.length === 0) playBeep();
                        addToCart(product);
                      }}
                      disabled={isOutOfStock}
                      title={lang === 'ar' ? 'إضافة إلى السلة' : 'Ajouter au panier'}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center transition shadow-xs active:scale-90 cursor-pointer shrink-0 ${
                        isOutOfStock
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                          : 'bg-teal-600 hover:bg-teal-700 text-white shadow-teal-600/30 hover:scale-105'
                      }`}
                    >
                      <Plus className="w-4 h-4 stroke-[3]" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Pagination Controls */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-200/50 dark:border-slate-800/60 shrink-0 text-xs font-bold text-slate-700 dark:text-slate-300 select-none">
            <button
              disabled={currentPage === 1}
              onClick={() => {
                setCurrentPage(prev => Math.max(1, prev - 1));
                const gridElement = document.querySelector('.content-start');
                if (gridElement) gridElement.scrollIntoView({ behavior: 'smooth' });
              }}
              className={`px-3 py-1.5 rounded-xl border border-slate-200/60 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center gap-1 cursor-pointer transition ${
                currentPage === 1 
                  ? 'opacity-40 cursor-not-allowed' 
                  : 'hover:bg-slate-50 active:scale-95'
              }`}
            >
              <ChevronRight className="w-4 h-4 ltr:rotate-180" />
              <span>{lang === 'ar' ? 'الصفحة السابقة' : 'Page précédente'}</span>
            </button>

            <div className="flex items-center gap-1 font-bold text-slate-600 dark:text-slate-400 tabular-nums">
              <span>{lang === 'ar' ? 'صفحة' : 'Page'}</span>
              <span className="text-teal-600 dark:text-teal-400 font-extrabold">{currentPage}</span>
              <span>{lang === 'ar' ? 'من' : 'sur'}</span>
              <span>{totalPages}</span>
            </div>

            <button
              disabled={currentPage === totalPages}
              onClick={() => {
                setCurrentPage(prev => Math.min(totalPages, prev + 1));
                const gridElement = document.querySelector('.content-start');
                if (gridElement) gridElement.scrollIntoView({ behavior: 'smooth' });
              }}
              className={`px-3 py-1.5 rounded-xl border border-slate-200/60 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center gap-1 cursor-pointer transition ${
                currentPage === totalPages 
                  ? 'opacity-40 cursor-not-allowed' 
                  : 'hover:bg-slate-50 active:scale-95'
              }`}
            >
              <span>{lang === 'ar' ? 'الصفحة التالية' : 'Page suivante'}</span>
              <ChevronLeft className="w-4 h-4 ltr:rotate-180" />
            </button>
          </div>
        )}

      </div>

      {/* RIGHT: Active Cart, Customer & Total (40%) */}
      <div className={`w-full lg:w-80 xl:w-96 flex-col bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-xs shrink-0 ${
        mobileTab === 'cart' ? 'flex' : 'hidden lg:flex'
      }`}>
        
        {/* Customer Header Selector */}
        <div className="pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <button
            onClick={() => setCustomerModalOpen(true)}
            className="flex items-center gap-2 p-1.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-bold text-slate-800 dark:text-slate-200 transition cursor-pointer max-w-[200px] truncate"
          >
            <UserCheck className="w-4 h-4 text-teal-600 shrink-0" />
            <span className="truncate">
              {cartCustomer ? cartCustomer.name : (lang === 'ar' ? 'زبون عام (Comptoir)' : 'Client Comptoir')}
            </span>
          </button>

          {cartCustomer && (
            <div className="text-[11px] text-amber-600 font-bold">
              {lang === 'ar' ? 'كريدي سابق:' : 'Crédit précédent :'} {formatCurrency(cartCustomer.total_debt)}
            </div>
          )}

          {cart.length > 0 && (
            <button
              onClick={clearCart}
              className="text-xs text-rose-500 hover:text-rose-600 flex items-center gap-1 font-medium cursor-pointer"
              title={lang === 'ar' ? 'إفراغ السلة' : 'Vider le panier'}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'إفراغ' : 'Vider'}</span>
            </button>
          )}
        </div>

        {/* Cart Items List */}
        <div className="max-h-48 lg:max-h-none flex-1 overflow-y-auto py-2 space-y-2 pe-1">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-slate-400 text-xs text-center">
              <Receipt className="w-10 h-10 text-slate-300 dark:text-slate-700 mb-2 stroke-1" />
              <p className="font-semibold text-slate-600 dark:text-slate-300">
                {lang === 'ar' ? 'السلة فارغة' : 'Panier vide'}
              </p>
              <span className="text-[11px] text-slate-400 mt-1">
                {lang === 'ar' ? 'اختر السلع من القائمة أو امسح الباركود للبدء' : 'Sélectionnez des produits ou scannez le code-barres pour commencer'}
              </span>
            </div>
          ) : (
            cart.map(item => (
              <div
                key={getCartLineKey(item.product_id, item.size)}
                className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 text-xs flex items-center justify-between gap-2"
              >
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 min-w-0">
                    <span className="truncate">{item.product_name}</span>
                    {item.size && (
                      <span className="px-1.5 py-0.5 rounded-md bg-teal-100 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 font-black text-[10px] shrink-0">
                        {item.size}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CartPriceInput item={item} updateCartPrice={updateCartPrice} />
                    <span className="text-[10px] text-slate-500">
                      × {item.quantity} = <strong className="text-slate-900 dark:text-white">{formatCurrency(item.total)}</strong>
                    </span>
                  </div>
                </div>

                {/* Qty increment / decrement with editable decimal input */}
                <div className="flex items-center gap-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-0.5 shadow-xs">
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.product_id, Math.max(0, Math.round((item.quantity - 1) * 1000) / 1000), item.size)}
                    className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600 dark:text-slate-300 transition cursor-pointer"
                    title={lang === 'ar' ? 'إنقاص الكمية' : 'Diminuer la quantité'}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>

                  <CartQtyInput
                    item={item}
                    updateCartQty={updateCartQty}
                    removeFromCart={removeFromCart}
                  />

                  <button
                    type="button"
                    onClick={() => updateCartQty(item.product_id, Math.round((item.quantity + 1) * 1000) / 1000, item.size)}
                    className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-600 dark:text-slate-300 transition cursor-pointer"
                    title={lang === 'ar' ? 'زيادة الكمية' : 'Augmenter la quantité'}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  onClick={() => removeFromCart(item.product_id, item.size)}
                  className="p-1 text-slate-400 hover:text-rose-500 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Totals Summary and Checkout */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          
          {/* Quick Discount Input */}
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{lang === 'ar' ? 'الخصم المطبق (DH):' : 'Remise appliquée (DH) :'}</span>
            <input
              type="number"
              min="0"
              value={cartDiscount || ''}
              onChange={e => setCartDiscount(Math.max(0, parseFloat(e.target.value) || 0))}
              placeholder="0"
              className="w-20 h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-left font-bold text-xs leading-normal tabular-nums bg-slate-50 dark:bg-slate-800 text-emerald-600"
            />
          </div>

          <div className="flex justify-between items-center text-xs text-slate-500">
            <span>{lang === 'ar' ? 'المجموع:' : 'Total :'}</span>
            <span>{formatCurrency(cartTotals.subtotal)}</span>
          </div>

          {business.taxEnabled && (
            <div className="flex justify-between items-center text-[11px] text-slate-400">
              <span>{lang === 'ar' ? `الضريبة TVA (${business.defaultTaxRate}%):` : `TVA (${business.defaultTaxRate}%) :`}</span>
              <span>{formatCurrency(cartTotals.taxTotal)}</span>
            </div>
          )}

          <div className="flex justify-between items-center pt-2 border-t border-slate-200 dark:border-slate-700">
            <span className="font-bold text-sm text-slate-900 dark:text-white">{lang === 'ar' ? 'المجموع الإجمالي:' : 'Total Général :'}</span>
            <span className="font-extrabold text-lg text-teal-600 dark:text-teal-400">
              {formatCurrency(cartTotals.total)}
            </span>
          </div>

          {/* Big Checkout Button (Desktop only, mobile uses floating bottom bar) */}
          <button
            disabled={cart.length === 0}
            onClick={handleProceedToPayment}
            className={`w-full py-3.5 rounded-2xl font-extrabold text-sm hidden lg:flex items-center justify-center gap-2 shadow-lg transition active:scale-98 cursor-pointer ${
              cart.length === 0
                ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed shadow-none'
                : 'bg-teal-600 hover:bg-teal-700 text-white shadow-teal-600/30'
            }`}
          >
            <span>{lang === 'ar' ? 'أداء وإنهاء الفاتورة' : 'Payer et finaliser'}</span>
            <ArrowLeft className="w-4 h-4 ltr:rotate-180" />
          </button>
        </div>

      </div>

      </div>

      {/* Customer Selection Modal */}
      {customerModalOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setCustomerModalOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center tajer-modal-backdrop p-4 animate-in fade-in duration-150"
        >
          <div className={`w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 ${lang === 'ar' ? 'text-right' : 'text-left'} animate-in zoom-in-95`}>
            <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800 mb-3">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                {lang === 'ar' ? 'تحديد العميل للعملية' : 'Sélectionner le client pour la vente'}
              </h3>
              <button onClick={() => setCustomerModalOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {/* Default Walk-in Customer */}
              <button
                onClick={() => {
                  setCartCustomer(null);
                  setCustomerModalOpen(false);
                }}
                className={`w-full p-2.5 rounded-xl border ${lang === 'ar' ? 'text-right' : 'text-left'} text-xs font-bold transition flex items-center justify-between ${
                  !cartCustomer ? 'bg-teal-50 border-teal-500 text-teal-800' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>{lang === 'ar' ? 'زبون عام (Comptoir)' : 'Client Comptoir'}</span>
                {!cartCustomer && <CheckCircle2 className="w-4 h-4 text-teal-600" />}
              </button>

              {customers.map(c => (
                <button
                  key={c.id}
                  onClick={() => {
                    setCartCustomer(c);
                    setCustomerModalOpen(false);
                  }}
                  className={`w-full p-2.5 rounded-xl border ${lang === 'ar' ? 'text-right' : 'text-left'} text-xs transition flex items-center justify-between ${
                    cartCustomer?.id === c.id ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-500 text-teal-800 dark:text-teal-200 font-bold' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div>
                    <div className="font-bold">{c.name}</div>
                    <div className="text-[10px] text-slate-500">{c.phone}</div>
                  </div>
                  {c.total_debt > 0 && (
                    <span className="text-[11px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">
                      {lang === 'ar' ? 'كريدي:' : 'Crédit :'} {formatMAD(c.total_debt)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Payment Drawer Modal */}
      {isPaymentOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsPaymentOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center tajer-modal-backdrop p-3 animate-in fade-in duration-150"
        >
          <div className={`w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 ${lang === 'ar' ? 'text-right' : 'text-left'} animate-in zoom-in-95`}>
            
            <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <div>
                <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'طريقة الأداء والتسوية' : 'Mode de paiement et règlement'}
                </h3>
                <span className="text-xs text-slate-400">
                  {lang === 'ar' ? 'المبلغ المطلوب:' : 'Montant requis :'} {formatCurrency(cartTotals.total)}
                </span>
              </div>
              <button onClick={() => setIsPaymentOpen(false)} className="text-slate-400 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Customer info header in payment modal if selected */}
            {cartCustomer && (
              <div className="mb-3.5 p-2.5 rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <User className="w-4 h-4 text-teal-600" />
                  <span className="font-extrabold text-slate-800 dark:text-slate-200">{cartCustomer.name}</span>
                </div>
                <div className="text-amber-600 dark:text-amber-400 font-bold">
                  {lang === 'ar' ? 'كريدي سابق:' : 'Crédit précédent :'} {formatCurrency(cartCustomer.total_debt)}
                </div>
              </div>
            )}

            {/* Payment Method Selector */}
            <div className="grid grid-cols-3 gap-2 mb-4">
              <button
                type="button"
                onClick={() => {
                  setSelectedMethod('CASH');
                  setAmountPaidInput(cartTotals.total.toString());
                }}
                className={`p-3 rounded-2xl border text-center transition flex flex-col items-center gap-1 cursor-pointer ${
                  selectedMethod === 'CASH'
                    ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-500 text-teal-900 dark:text-teal-200 font-bold ring-2 ring-teal-500'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700'
                }`}
              >
                <Wallet className="w-5 h-5 text-teal-600" />
                <span className="text-xs">{lang === 'ar' ? 'نقداً (Espèces)' : 'Espèces'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedMethod('CREDIT');
                  setAmountPaidInput('0');
                  if (!cartCustomer) {
                    setCustomerModalOpen(true);
                  }
                }}
                className={`p-3 rounded-2xl border text-center transition flex flex-col items-center gap-1 cursor-pointer ${
                  selectedMethod === 'CREDIT'
                    ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-500 text-amber-900 dark:text-amber-200 font-bold ring-2 ring-amber-500'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700'
                }`}
              >
                <DollarSign className="w-5 h-5 text-amber-600" />
                <span className="text-xs font-black">{lang === 'ar' ? 'كريدي (دفتر)' : 'Crédit (Dette)'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedMethod('CARD');
                  setAmountPaidInput(cartTotals.total.toString());
                }}
                className={`p-3 rounded-2xl border text-center transition flex flex-col items-center gap-1 cursor-pointer ${
                  selectedMethod === 'CARD'
                    ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-500 text-blue-900 dark:text-blue-200 font-bold ring-2 ring-blue-500'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700'
                }`}
              >
                <CreditCard className="w-5 h-5 text-blue-600" />
                <span className="text-xs">{lang === 'ar' ? 'بطاقة بنكية' : 'Carte Bancaire'}</span>
              </button>
            </div>

            {/* Cash Input & Quick Bills Helper */}
            {selectedMethod === 'CASH' && (
              <div className="space-y-3 bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-2xl mb-4 border border-slate-100 dark:border-slate-800">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {lang === 'ar' ? 'المبلغ المستلم من الزبون (DH):' : 'Montant reçu du client (DH) :'}
                  </label>
                  <input
                    type="number"
                    value={amountPaidInput}
                    onChange={e => setAmountPaidInput(e.target.value)}
                    className="w-28 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 text-left font-bold text-sm bg-white dark:bg-slate-800"
                  />
                </div>

                {/* Quick Bills for Morocco (20, 50, 100, 200 DH) */}
                <div className={`flex gap-1.5 ${lang === 'ar' ? 'justify-end' : 'justify-start'}`}>
                  {[20, 50, 100, 200].map(bill => (
                    <button
                      key={bill}
                      type="button"
                      onClick={() => setAmountPaidInput(bill.toString())}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-teal-50"
                    >
                      {bill} DH
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setAmountPaidInput(cartTotals.total.toString())}
                    className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-bold"
                  >
                    {lang === 'ar' ? 'الضبط' : 'Exact'}
                  </button>
                </div>

                {/* Change return output */}
                {changeToReturn > 0 && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-xs flex justify-between items-center font-bold text-emerald-800 dark:text-emerald-300">
                    <span>{lang === 'ar' ? 'الصرف الواجب إرجاعه للزبون:' : 'Monnaie à rendre au client :'}</span>
                    <span className="text-sm">{formatCurrency(changeToReturn)}</span>
                  </div>
                )}

                {/* Remaining debt warning */}
                {creditRemaining > 0 && (
                  <div className={`p-2.5 rounded-xl text-xs flex flex-col gap-1.5 border ${
                    !cartCustomer 
                      ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 text-rose-800 dark:text-rose-300'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 text-amber-800 dark:text-amber-300'
                  }`}>
                    <div className="flex justify-between items-center font-bold">
                      <span>{lang === 'ar' ? 'المبلغ المتبقي كدين (كريدي):' : 'Reste à payer (Dette / Crédit) :'}</span>
                      <span className="text-sm font-extrabold">{formatCurrency(creditRemaining)}</span>
                    </div>
                    {!cartCustomer && (
                      <span className="text-[10px] text-rose-600 dark:text-rose-400 font-extrabold">
                        {lang === 'ar' ? '⚠️ يرجى تحديد العميل أولاً لتسجيل هذا الدين في حسابه!' : '⚠️ Veuillez sélectionner un client pour enregistrer cette dette sur son compte !'}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Credit Warning if applicable */}
            {selectedMethod === 'CREDIT' && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 text-xs mb-4 text-amber-900 dark:text-amber-200 leading-relaxed">
                {!cartCustomer ? (
                  <span className="font-bold text-rose-600">
                    {lang === 'ar' ? '⚠️ تنبيه: يجب اختيار العميل أولاً لتسجيل الدين في ذمته!' : '⚠️ Attention: Vous devez sélectionner un client pour lui accorder un crédit !'}
                  </span>
                ) : (
                  <div>
                    {lang === 'ar' ? (
                      <>
                        سيتم إضافة مبلغ <strong>{formatCurrency(cartTotals.total)}</strong> إلى دين العميل{' '}
                        <strong>{cartCustomer.name}</strong>.
                      </>
                    ) : (
                      <>
                        Le montant de <strong>{formatCurrency(cartTotals.total)}</strong> sera ajouté aux dettes du client{' '}
                        <strong>{cartCustomer.name}</strong>.
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Note Input */}
            <div className="mb-4">
              <input
                type="text"
                value={saleNotes}
                onChange={e => setSaleNotes(e.target.value)}
                placeholder={lang === 'ar' ? 'ملاحظات اختيارية على الفاتورة...' : 'Notes optionnelles sur la facture...'}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs bg-slate-50 dark:bg-slate-800"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleFinalizeSale}
                className="flex-1 py-3 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-sm shadow-md shadow-teal-600/30 flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{lang === 'ar' ? 'تأكيد وطباعة الفاتورة' : 'Confirmer et imprimer la facture'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsPaymentOpen(false)}
                className="px-4 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs"
              >
                {lang === 'ar' ? 'إلغاء' : 'Annuler'}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Floating Quick Checkout Bar for Mobile */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-16 left-3 right-3 z-40 bg-teal-700 text-white p-3 rounded-2xl shadow-xl flex items-center justify-between gap-3 animate-in slide-in-from-bottom-4">
          <div className="flex flex-col">
            <span className="text-[10px] text-teal-200">
              {lang === 'ar' ? `الإجمالي (${cart.length} سلع):` : `Total (${cart.length} art.) :`}
            </span>
            <span className="font-extrabold text-base">{formatCurrency(cartTotals.total)}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setMobileTab('cart');
              handleProceedToPayment();
            }}
            className="px-4 py-2.5 rounded-xl bg-white text-teal-800 font-extrabold text-xs shadow-md hover:bg-teal-50 active:scale-95 transition cursor-pointer flex items-center gap-1.5"
          >
            <span>{lang === 'ar' ? 'أداء وإنهاء الفاتورة' : 'Payer et finaliser'}</span>
            <ArrowLeft className={`w-4 h-4 ${lang === 'fr' ? 'rotate-180' : ''}`} />
          </button>
        </div>
      )}

      {/* Product Image Fullscreen Modal */}
      <ProductImageModal
        isOpen={!!selectedImageProduct}
        onClose={() => setSelectedImageProduct(null)}
        product={selectedImageProduct}
        lang={lang}
        formatCurrency={formatCurrency}
        onAddToCart={
          selectedImageProduct && selectedImageProduct.current_stock > 0
            ? (p) => {
                playBeep();
                addToCart(p);
              }
            : undefined
        }
      />

    </div>
  );
};
