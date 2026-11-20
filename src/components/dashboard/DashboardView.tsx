import React, { useMemo } from 'react';
import {
  TrendingUp,
  ShoppingCart,
  Wallet,
  Users,
  AlertTriangle,
  PlusCircle,
  Barcode,
  DollarSign,
  ChevronLeft,
  Receipt,
  Clock,
  Sparkles,
  Package,
  BarChart3
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../services/db';
import { formatUnit } from '../../i18n/locales';

export const DashboardView: React.FC = () => {
  const {
    business,
    branch,
    user,
    setCurrentView,
    formatCurrency,
    setIsBarcodeScannerOpen,
    setBarcodeScanTarget,
    setActiveSaleReceipt,
    dataVersion,
    lang
  } = useApp();

  const isAr = lang === 'ar';

  // Compute live dashboard metrics from database using local calendar date
  const metrics = useMemo(() => {
    const todayDateStr = new Date().toDateString();
    const allSales = db.getSales(business.id, branch.id);
    const allProducts = db.getProducts(business.id, branch.id);
    const allCustomers = db.getCustomers(business.id);
    const allSuppliers = db.getSuppliers(business.id);

    // Sales of today (local calendar day)
    const todaySales = allSales.filter(
      (s) => new Date(s.created_at).toDateString() === todayDateStr
    );
    const todaySalesTotal = todaySales.reduce((acc, s) => acc + s.total, 0);

    // Real gross profit of today = Sum of (Item unit_price - Item purchase_price) * qty - discounts
    let todayProfit = 0;
    for (const sale of todaySales) {
      let saleProfit = 0;
      const items = Array.isArray(sale.items) ? sale.items : [];
      for (const item of items) {
        saleProfit += (item.unit_price - item.purchase_price) * item.quantity;
      }
      saleProfit -= sale.discount || 0;
      todayProfit += Math.max(0, saleProfit);
    }

    const currentCash = db.getCurrentCashBalance(business.id, branch.id);
    const totalCustomerDebt = allCustomers.reduce((acc, c) => acc + (c.total_debt || 0), 0);
    const totalSupplierDebt = allSuppliers.reduce((acc, s) => acc + (s.total_debt || 0), 0);
    const lowStockProducts = allProducts.filter((p) => p.current_stock <= p.min_stock);

    // Top selling products
    const productSalesMap = new Map<string, { name: string; count: number; total: number }>();
    for (const s of allSales) {
      const sItems = Array.isArray(s.items) ? s.items : [];
      for (const it of sItems) {
        const existing = productSalesMap.get(it.product_name) || {
          name: it.product_name,
          count: 0,
          total: 0,
        };
        existing.count += it.quantity;
        existing.total += it.total;
        productSalesMap.set(it.product_name, existing);
      }
    }
    const topProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);

    const maxTopCount = topProducts.length > 0 ? Math.max(...topProducts.map((p) => p.count), 1) : 1;

    // Stock Valuation
    const stockPurchaseValue = allProducts.reduce(
      (acc, p) => acc + Math.max(0, p.current_stock) * (p.purchase_price || 0),
      0
    );
    const stockSaleValue = allProducts.reduce(
      (acc, p) => acc + Math.max(0, p.current_stock) * (p.sale_price || 0),
      0
    );

    return {
      todaySalesCount: todaySales.length,
      todaySalesTotal,
      todayProfit,
      currentCash,
      totalCustomerDebt,
      totalSupplierDebt,
      stockPurchaseValue,
      stockSaleValue,
      productsCount: allProducts.length,
      lowStockCount: lowStockProducts.length,
      lowStockProducts: lowStockProducts.slice(0, 3),
      recentSales: allSales.slice(0, 5),
      topProducts,
      maxTopCount,
    };
  }, [business.id, branch.id, dataVersion]);

  const formattedToday = useMemo(() => {
    return new Date().toLocaleDateString(isAr ? 'ar-MA' : 'fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  }, [isAr]);

  return (
    <div className={`max-w-7xl mx-auto p-3 sm:p-6 space-y-6 pb-24 lg:pb-8 ${isAr ? 'text-right' : 'text-left'}`}>
      {/* Editorial Greeting & Date Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {formattedToday} · {business.name}
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
            {isAr ? `مرحباً ${user.name.split(' ')[0]}، إليك ملخص اليوم` : `Bonjour ${user.name.split(' ')[0]}, aperçu du jour`}
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setCurrentView('reports')}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-400 hover:text-teal-800 transition-colors self-start sm:self-auto cursor-pointer"
        >
          <BarChart3 className="w-4 h-4" />
          <span>{isAr ? 'فتح التقارير التحليلية' : 'Ouvrir les rapports'}</span>
          <ChevronLeft className="w-3.5 h-3.5 ltr:rotate-180" />
        </button>
      </div>

      {/* Quick Action Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* POS Sale Card (Primary Hero Action) */}
        <button
          type="button"
          onClick={() => setCurrentView('pos')}
          className="group p-4 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white shadow-xs transition-all duration-150 active:scale-[0.99] text-start w-full flex items-center gap-3.5 cursor-pointer"
        >
          <div className="p-2.5 rounded-xl bg-white/15 text-white shrink-0">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="block text-sm font-black text-white leading-tight truncate">
              {isAr ? 'بيع سريع (POS)' : 'Vente Caisse POS'}
            </span>
            <span className="block text-[11px] text-teal-100 mt-0.5 truncate">
              {isAr ? 'فتح نقطة البيع وتسجيل طلبية' : 'Ouvrir la caisse maintenant'}
            </span>
          </div>
          <ChevronLeft className="w-4 h-4 text-white/80 shrink-0 ltr:rotate-180 transition-transform rtl:group-hover:-translate-x-0.5 ltr:group-hover:translate-x-0.5" />
        </button>

        {/* Scan Barcode Card */}
        <button
          type="button"
          onClick={() => {
            setBarcodeScanTarget('pos');
            setIsBarcodeScannerOpen(true);
          }}
          className="group p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-150 active:scale-[0.99] text-start w-full flex items-center gap-3.5 cursor-pointer"
        >
          <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 shrink-0">
            <Barcode className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="block text-sm font-black text-slate-900 dark:text-slate-100 leading-tight truncate">
              {isAr ? 'مسح باركود سلعة' : 'Scanner Code-barres'}
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {isAr ? 'قراءة الكود عبر الكاميرا' : 'Lire avec votre caméra'}
            </span>
          </div>
          <ChevronLeft className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-indigo-600 shrink-0 ltr:rotate-180 transition-colors" />
        </button>

        {/* Add Product Card */}
        <button
          type="button"
          onClick={() => setCurrentView('products')}
          className="group p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-150 active:scale-[0.99] text-start w-full flex items-center gap-3.5 cursor-pointer"
        >
          <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 shrink-0">
            <PlusCircle className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="block text-sm font-black text-slate-900 dark:text-slate-100 leading-tight truncate">
              {isAr ? 'إدارة السلع والمخزون' : 'Produits & Stock'}
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {isAr ? 'إضافة سلع وتحديث المخزون' : 'Ajouter et gérer les articles'}
            </span>
          </div>
          <ChevronLeft className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-sky-600 shrink-0 ltr:rotate-180 transition-colors" />
        </button>

        {/* Debts / Credit Card */}
        <button
          type="button"
          onClick={() => setCurrentView('debts')}
          className="group p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-150 active:scale-[0.99] text-start w-full flex items-center gap-3.5 cursor-pointer"
        >
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-500 shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="block text-sm font-black text-slate-900 dark:text-slate-100 leading-tight truncate">
              {isAr ? 'دفتر الكريدي والديون' : 'Registre des Crédits'}
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {isAr ? 'تتبع ديون الزبناء والسداد' : 'Suivi des dettes & règlements'}
            </span>
          </div>
          <ChevronLeft className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-amber-600 shrink-0 ltr:rotate-180 transition-colors" />
        </button>
      </div>

      {/* Primary Financial Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Today's Sales */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-3">
            <span className="font-bold">{isAr ? 'مبيعات اليوم' : "Ventes du jour"}</span>
            <TrendingUp className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums">
            {formatCurrency(metrics.todaySalesTotal)}
          </div>
          <div className="mt-2 text-[11px] text-teal-700 dark:text-teal-400 font-bold tabular-nums">
            {metrics.todaySalesCount} {isAr ? 'عملية بيع مسجلة' : 'vente(s) enregistrée(s)'}
          </div>
        </div>

        {/* Real Net Profit */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-3">
            <span className="font-bold">{isAr ? 'الأرباح الصافية اليوم' : 'Bénéfice Net Réel'}</span>
            <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 tracking-tight tabular-nums">
            {formatCurrency(metrics.todayProfit)}
          </div>
          <div className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
            {isAr ? 'بعد خصم تكلفة الشراء' : "Après déduction du coût d'achat"}
          </div>
        </div>

        {/* Cash in Drawer / Treasury */}
        <button
          type="button"
          onClick={() => setCurrentView('cash')}
          className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 transition-colors text-start flex flex-col justify-between cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-3 w-full">
            <span className="font-bold">{isAr ? 'رصيد الصندوق (الخزينة)' : 'Solde Caisse'}</span>
            <Wallet className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums">
            {formatCurrency(metrics.currentCash)}
          </div>
          <div className="mt-2 text-[11px] text-blue-600 dark:text-blue-400 font-bold flex items-center gap-1">
            <span>{isAr ? 'تفاصيل وإغلاق الصندوق' : 'Détails & Clôture'}</span>
            <ChevronLeft className="w-3 h-3 ltr:rotate-180" />
          </div>
        </button>

        {/* Customer Debts (الكريدي) */}
        <button
          type="button"
          onClick={() => setCurrentView('debts')}
          className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-600 transition-colors text-start flex flex-col justify-between cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-3 w-full">
            <span className="font-bold">{isAr ? 'ديون العملاء (كريدي)' : 'Créances Clients'}</span>
            <Users className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-amber-600 dark:text-amber-400 tracking-tight tabular-nums">
            {formatCurrency(metrics.totalCustomerDebt)}
          </div>
          <div className="mt-2 text-[11px] text-amber-600 dark:text-amber-400 font-bold flex items-center gap-1">
            <span>{isAr ? 'استخلاص الديون الآن' : 'Recouvrer maintenant'}</span>
            <ChevronLeft className="w-3 h-3 ltr:rotate-180" />
          </div>
        </button>
      </div>

      {/* Stock Valuation Summary Banner */}
      <button
        type="button"
        onClick={() => setCurrentView('products')}
        className="w-full text-start bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 transition-colors group cursor-pointer"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-bold">
                {isAr ? 'تقييم رأس مال المخزون الحالي بالمحل' : 'Valorisation du Stock Actuel'}
              </div>
              <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 tabular-nums">
                <span>{isAr ? 'قيمة الشراء (رأس المال):' : "Valeur d'achat :"}</span>
                <span className="text-emerald-600 dark:text-emerald-400">{formatCurrency(metrics.stockPurchaseValue)}</span>
                <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">·</span>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-bold">
                  {isAr ? 'قيمة البيع المتوقعة:' : 'Valeur de vente :'} {formatCurrency(metrics.stockSaleValue)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 self-start sm:self-auto text-xs font-bold text-teal-600 dark:text-teal-400">
            <span className="tabular-nums">{isAr ? `إدارة المخزون (${metrics.productsCount} سلعة)` : `Gérer le stock (${metrics.productsCount})`}</span>
            <ChevronLeft className="w-4 h-4 ltr:rotate-180" />
          </div>
        </div>
      </button>

      {/* Low Stock Warning Banner */}
      {metrics.lowStockCount > 0 && (
        <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-sm text-amber-900 dark:text-amber-200 tabular-nums">
                {isAr ? `تنبيه: ${metrics.lowStockCount} سلع قاربت على النفاد من المحل` : `Alerte : ${metrics.lowStockCount} article(s) en seuil critique`}
              </div>
              <div className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                {metrics.lowStockProducts
                  .map((p) => `${p.name} (${p.current_stock} ${formatUnit(p.unit, lang)})`)
                  .join(isAr ? '، ' : ', ')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCurrentView('stock')}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 self-start sm:self-auto cursor-pointer transition-colors"
          >
            {isAr ? 'إعادة تزويد المخزون' : 'Réapprovisionner'}
          </button>
        </div>
      )}

      {/* Main Grid: Recent Sales & Top Products */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recent Sales List (2 Cols) */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-teal-600" />
              <h2 className="font-bold text-sm text-slate-900 dark:text-white">
                {isAr ? 'آخر فواتير المبيعات' : 'Dernières factures de vente'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setCurrentView('sales')}
              className="text-xs text-teal-600 hover:text-teal-700 font-bold flex items-center gap-1 cursor-pointer"
            >
              <span>{isAr ? 'سجل المبيعات بالكامل' : 'Tout l’historique'}</span>
              <ChevronLeft className="w-3.5 h-3.5 ltr:rotate-180" />
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {metrics.recentSales.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                {isAr
                  ? 'لا توجد مبيعات بعد اليوم. افتح شاشة البيع POS وابدأ أول عملية بيع.'
                  : 'Aucune vente enregistrée pour le moment.'}
              </div>
            ) : (
              metrics.recentSales.map((sale) => (
                <div
                  key={sale.id}
                  onClick={() => setActiveSaleReceipt(sale)}
                  className="py-3 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-xl px-2.5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-mono font-bold text-xs text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                      {sale.items?.length || 0}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white font-mono tabular-nums truncate">
                        {sale.invoice_number}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5 truncate">
                        <span className="truncate">{sale.customer_name || (isAr ? 'زبون عام (Comptoir)' : 'Client Comptoir')}</span>
                        <span aria-hidden="true">·</span>
                        <span className="flex items-center gap-1 font-mono tabular-nums shrink-0">
                          <Clock className="w-3 h-3" />
                          {new Date(sale.created_at).toLocaleTimeString(isAr ? 'ar-MA' : 'fr-FR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className={`shrink-0 ${isAr ? 'text-left' : 'text-right'}`}>
                    <div className="font-extrabold text-xs text-slate-900 dark:text-white tabular-nums">
                      {formatCurrency(sale.total)}
                    </div>
                    <div
                      className={`text-[11px] font-bold mt-0.5 ${
                        sale.payment_method === 'CASH'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : sale.payment_method === 'CREDIT'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {sale.payment_method === 'CASH'
                        ? isAr ? 'نقداً' : 'Espèces'
                        : sale.payment_method === 'CREDIT'
                        ? isAr ? 'كريدي' : 'Crédit'
                        : sale.payment_method}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Top Selling Products (1 Col) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              <h2 className="font-bold text-sm text-slate-900 dark:text-white">
                {isAr ? 'السلع الأكثر مبيعاً' : 'Top des ventes'}
              </h2>
            </div>
          </div>

          <div className="space-y-4">
            {metrics.topProducts.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                {isAr
                  ? 'سيتم ترتيب المنتجات الأكثر طلباً عند تسجيل عمليات بيع'
                  : 'Les produits les plus demandés s’afficheront ici.'}
              </div>
            ) : (
              metrics.topProducts.map((p, idx) => {
                const pct = Math.min(100, Math.round((p.count / metrics.maxTopCount) * 100));
                return (
                  <div key={idx} className="space-y-1.5">
                    <div className="flex justify-between items-center text-xs gap-2">
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        {p.name}
                      </span>
                      <span className="font-bold text-teal-600 dark:text-teal-400 text-[11px] tabular-nums shrink-0">
                        {p.count} {isAr ? 'مباعة' : 'vendus'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{isAr ? 'إجمالي المبيعات' : 'Total ventes'}</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">{formatCurrency(p.total)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
