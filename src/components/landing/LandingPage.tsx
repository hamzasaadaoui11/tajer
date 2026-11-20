import React, { useState } from 'react';
import {
  Store,
  Printer,
  Package,
  ArrowRight,
  Share2,
  LogIn,
  ChevronDown,
  Check,
  Receipt,
  CreditCard,
  Barcode,
  Wallet,
  Monitor,
  Smartphone,
  LayoutDashboard,
  ShoppingCart,
  ShoppingBag,
  Truck,
  DollarSign,
  Settings,
  Search,
  Plus,
  Minus,
  UserCheck,
  Wifi,
  Bell,
  Menu,
  X,
  FileSpreadsheet,
  SlidersHorizontal
} from 'lucide-react';
import {
  FlatPrinterIllustration,
  FlatCreditIllustration,
  FlatStockProfitIllustration,
  FlatDevicesSyncIllustration
} from './FlatIllustrations';

interface LandingPageProps {
  onOpenLogin: () => void;
  lang: string;
  setLang: (lang: any) => void;
}

type AppScreenId = 'pos' | 'dashboard' | 'debts' | 'cash';
type DeviceMode = 'desktop' | 'mobile';
type ReceiptFormat = '80mm' | '58mm';

export const LandingPage: React.FC<LandingPageProps> = ({ onOpenLogin, lang, setLang }) => {
  const [activeFaq, setActiveFaq] = useState<number | null>(0);
  const [activeScreen, setActiveScreen] = useState<AppScreenId>('pos');
  const [deviceMode, setDeviceMode] = useState<DeviceMode>('desktop');
  const [receiptFormat, setReceiptFormat] = useState<ReceiptFormat>('80mm');
  const [demoPayMode, setDemoPayMode] = useState<'CASH' | 'CARD' | 'CREDIT'>('CASH');
  const [demoDebtTab, setDemoDebtTab] = useState<'customers' | 'suppliers'>('customers');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [demoCart, setDemoCart] = useState<{ id: string; name: string; price: number; qty: number }[]>([
    { id: '1', name: 'زيت المائدة 2 لتر', price: 36, qty: 1 },
    { id: '2', name: 'شاي أخضر ممتاز 200غ', price: 18, qty: 2 },
  ]);

  const isAr = lang === 'ar';

  const demoProducts = [
    {
      id: '1',
      name: isAr ? 'زيت المائدة 2 لتر' : 'Huile de table 2L',
      barcode: '6111034001245',
      price: 36,
      stock: 24,
      unit: isAr ? 'قنينة' : 'btl',
      tone: 'bg-amber-50 text-amber-700 border-amber-100',
    },
    {
      id: '2',
      name: isAr ? 'شاي أخضر ممتاز 200غ' : 'Thé vert 200g',
      barcode: '6111245880192',
      price: 18,
      stock: 42,
      unit: isAr ? 'علبة' : 'bte',
      tone: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    },
    {
      id: '3',
      name: isAr ? 'دقيق ممتاز 5 كلغ' : 'Farine supérieure 5Kg',
      barcode: '6111890234110',
      price: 45,
      stock: 15,
      unit: isAr ? 'كيس' : 'sac',
      tone: 'bg-teal-50 text-teal-700 border-teal-100',
    },
    {
      id: '4',
      name: isAr ? 'حليب معقم 1 لتر' : 'Lait UHT 1L',
      barcode: '6111029384756',
      price: 9.5,
      stock: 58,
      unit: isAr ? 'علبة' : 'pcs',
      tone: 'bg-sky-50 text-sky-700 border-sky-100',
    },
  ];

  const handleDemoAdd = (prod: (typeof demoProducts)[number]) => {
    setDemoCart((prev) => {
      const existing = prev.find((i) => i.id === prod.id);
      if (existing) {
        return prev.map((i) => (i.id === prod.id ? { ...i, qty: i.qty + 1 } : i));
      }
      return [...prev, { id: prod.id, name: prod.name, price: prod.price, qty: 1 }];
    });
  };

  const handleDemoQty = (id: string, delta: number) => {
    setDemoCart((prev) =>
      prev
        .map((i) => (i.id === id ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  };

  const demoTotal = demoCart.reduce((acc, i) => acc + i.price * i.qty, 0);

  const screenTabs: { id: AppScreenId; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'pos', label: isAr ? 'نقطة البيع (POS)' : 'Caisse POS', icon: ShoppingCart },
    { id: 'dashboard', label: isAr ? 'لوحة القيادة' : 'Tableau de bord', icon: LayoutDashboard },
    { id: 'debts', label: isAr ? 'دفتر الكريدي' : 'Crédits & Dettes', icon: CreditCard },
    { id: 'cash', label: isAr ? 'الصندوق والطباعة' : 'Caisse Z & Ticket', icon: Receipt },
  ];

  const screenMeta: Record<AppScreenId, { title: string; desc: string; bullets: string[] }> = {
    pos: {
      title: isAr ? 'واجهة كاشير حقيقية — مصممة لسرعة الذروة' : 'Caisse tactile réelle — pensée pour la rapidité',
      desc: isAr
        ? 'أضف السلع بالضغط على (+) أو بالباركود، عدّل الكميات العشرية، واختر الدفع نقداً أو بالكريدي مباشرة.'
        : 'Ajoutez vos articles par clic (+) ou code-barres, ajustez les quantités et encaissez en espèces, carte ou crédit.',
      bullets: isAr
        ? ['بحث فوري بالاسم أو الباركود + كاميرا الهاتف', 'تعديل الأسعار والكميات العشرية (1.5 كلغ...)', 'دفع نقدي، بطاقة بنكية، أو تسجيل دين فوري']
        : ['Recherche instantanée & scan caméra mobile', 'Prix et quantités décimales modifiables', 'Paiement espèces, carte ou crédit client'],
    },
    dashboard: {
      title: isAr ? 'مبيعات اليوم، الربح الصافي، ورأس المال في شاشة واحدة' : 'Ventes du jour, marge nette et caisse en temps réel',
      desc: isAr
        ? 'لوحة قيادة دقيقة تحسب لك صافي الربح الحقيقي بعد خصم ثمن الشراء والمصاريف.'
        : 'Un tableau de bord clair qui calcule votre bénéfice réel après prix d’achat et charges.',
      bullets: isAr
        ? ['متابعة مبيعات اليوم وعدد الفواتير الصادرة', 'ترتيب السلع الأكثر طلباً في المتجر', 'تنبيه تلقائي للسلع القريبة من النفاد']
        : ['Suivi du chiffre d’affaires et tickets du jour', 'Classement automatique des meilleures ventes', 'Alertes de seuil critique du stock'],
    },
    debts: {
      title: isAr ? 'فصل تام بين كريدي الزبناء ومستحقات الموردين' : 'Séparation nette créances clients & dettes fournisseurs',
      desc: isAr
        ? 'سجّل الأقساط الجزئية بضغطة زر وأرسل كشف الحساب المفصل للزبون عبر الواتساب.'
        : 'Enregistrez les acomptes partiels en un clic et envoyez le relevé détaillé sur WhatsApp.',
      bullets: isAr
        ? ['تبديل سريع بين الزبناء والموردين', 'تتبع الأقساط المؤداة والباقي لكل فاتورة', 'إرسال التذكير وكشف الحساب في واتساب']
        : ['Bascule instantanée Clients / Fournisseurs', 'Historique des règlements et factures liées', 'Relance et relevé PDF / WhatsApp'],
    },
    cash: {
      title: isAr ? 'إغلاق الصندوق اليومي (Ticket Z) وتذاكر البلوتوث' : 'Clôture caisse (Ticket Z) & tickets Bluetooth',
      desc: isAr
        ? 'طابق الكاش الموجود بالدرج مع المبيعات والمصاريف واطبع التذكرة بمقاس 58mm / 80mm.'
        : 'Rapprochez les espèces du tiroir-caisse et imprimez en Bluetooth 58mm / 80mm.',
      bullets: isAr
        ? ['معاينة التذكرة الحرارية 58mm / 80mm مباشرة', 'تضمين شعار المحل ومعلومات ICE / IF / RC', 'تصدير بيانات المبيعات لملف Excel CSV']
        : ['Aperçu thermique 58mm et 80mm en direct', 'En-tête boutique + mentions ICE / IF / RC', 'Export comptable Excel CSV immédiat'],
    },
  };

  const faqs = [
    {
      q: isAr ? 'هل يعمل النظام على الهاتف والحاسوب بنفس البيانات؟' : 'Le système fonctionne-t-il sur téléphone et PC avec les mêmes données ?',
      a: isAr
        ? 'نعم بالكامل. تبيع من الحاسوب أو الطابليت في المتجر، وتتابع الصندوق والمخزون أو تطبع بالبلوتوث من هاتفك الأندرويد بمزامنة سحابية تلقائية.'
        : 'Oui, totalement. Vendez depuis le PC du comptoir et suivez caisse, stock ou impressions Bluetooth depuis votre smartphone avec synchro cloud automatique.',
    },
    {
      q: isAr ? 'ما هي الطابعات الحرارية المتوافقة عبر البلوتوث؟' : 'Quelles imprimantes thermiques Bluetooth sont compatibles ?',
      a: isAr
        ? 'تاجر متوافق مع جميع طابعات البلوتوث ESC/POS بمقاس 58mm / 80mm مثل WDLINK و Xprinter و Goojprt، بالإضافة إلى طباعة PDF ومقاس A4.'
        : 'Tajer est compatible avec toutes les imprimantes thermiques Bluetooth ESC/POS 58mm et 80mm (WDLINK, Xprinter, Goojprt), en plus du PDF et A4.',
    },
    {
      q: isAr ? 'هل يتوقف البيع إذا انقطعت شبكة الإنترنت؟' : 'La caisse continue-t-elle sans Internet ?',
      a: isAr
        ? 'لا، التطبيق مصمم للعمل محلياً حتى عند انقطاع الإنترنت، ثم يرفع الفواتير وتحديثات المخزون للسحابة بمجرد عودة الاتصال.'
        : 'Non, vos ventes sont enregistrées localement même hors ligne et synchronisées automatiquement dès le retour de la connexion.',
    },
    {
      q: isAr ? 'كيف يمكنني الدخول وبدء تجربة المتجر؟' : 'Comment accéder à l’application pour mon magasin ?',
      a: isAr
        ? 'اضغط على زر "دخول المتجر" في الأعلى، سجل الدخول بحسابك، واضبط اسم المحل والعملة لتبدأ البيع مباشرة.'
        : 'Cliquez sur « Espace Magasin » en haut de page, connectez-vous et configurez votre boutique pour encaisser immédiatement.',
    },
  ];

  // Renders real Tajer screens seamlessly inside Desktop or Phone viewport frames
  const renderInteractiveScreen = (isMobileFrame: boolean) => {
    if (activeScreen === 'pos') {
      return (
        <div className={`flex ${isMobileFrame ? 'flex-col gap-2.5' : 'flex-row gap-3'} h-full`}>
          {/* Catalog Panel */}
          <div className="flex-1 min-w-0 bg-white rounded-xl border border-slate-200/80 p-2.5 flex flex-col gap-2.5">
            {isMobileFrame && (
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg text-[10px] font-bold">
                <div className="bg-white text-teal-700 py-1 rounded-md text-center">
                  {isAr ? 'السلع (4)' : 'Produits (4)'}
                </div>
                <div className="text-slate-500 py-1 text-center tabular-nums">
                  {isAr ? `السلة (${demoCart.length})` : `Panier (${demoCart.length})`}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <div className="flex-1 h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center gap-1.5 text-[10px] text-slate-400">
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{isAr ? 'ابحث عن سلعة أو باركود...' : 'Rechercher produit...'}</span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0">
                <Barcode className="w-4 h-4" />
              </div>
            </div>

            <div className={`grid ${isMobileFrame ? 'grid-cols-2' : 'grid-cols-2 xl:grid-cols-4'} gap-2`}>
              {demoProducts.map((prod) => (
                <div
                  key={prod.id}
                  onClick={() => handleDemoAdd(prod)}
                  className="p-2 rounded-xl border border-slate-200/80 bg-white hover:border-teal-500 transition-colors cursor-pointer flex flex-col justify-between gap-2 select-none"
                >
                  <div className="space-y-1.5">
                    <div className={`h-12 rounded-lg border ${prod.tone} flex items-center justify-center`}>
                      <Package className="w-4 h-4 opacity-85" />
                    </div>
                    <div>
                      <div className="font-bold text-[11px] text-slate-900 line-clamp-1">{prod.name}</div>
                      <div className="text-[9px] text-slate-400 font-mono tabular-nums truncate">{prod.barcode}</div>
                    </div>
                  </div>
                  <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1">
                    <div className="min-w-0">
                      <div className="font-extrabold text-[11px] text-teal-700 font-mono tabular-nums truncate">
                        {prod.price.toFixed(2)} DH
                      </div>
                      <div className="text-[9px] text-slate-400 tabular-nums">
                        {prod.stock} {prod.unit}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDemoAdd(prod);
                      }}
                      aria-label={isAr ? `إضافة ${prod.name}` : `Ajouter ${prod.name}`}
                      className="w-7 h-7 rounded-lg bg-teal-600 hover:bg-teal-700 text-white flex items-center justify-center shrink-0 active:scale-90 transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Active Cart Panel */}
          <div className={`${isMobileFrame ? 'w-full' : 'w-60 xl:w-64 shrink-0'} bg-white rounded-xl border border-slate-200/80 p-2.5 flex flex-col justify-between gap-2.5`}>
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-100 text-[10px] font-bold text-slate-700">
                <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                <span>{isAr ? 'زبون عام (Comptoir)' : 'Client Comptoir'}</span>
              </div>
              <span className="text-[10px] font-mono font-bold text-slate-400 tabular-nums">
                {demoCart.length} {isAr ? 'سلع' : 'art.'}
              </span>
            </div>

            <div className="space-y-1.5 max-h-32 overflow-y-auto">
              {demoCart.length === 0 ? (
                <div className="py-4 text-center text-[10px] text-slate-400">
                  {isAr ? 'اضغط (+) لإضافة سلعة' : 'Cliquez sur (+) pour ajouter'}
                </div>
              ) : (
                demoCart.map((item) => (
                  <div key={item.id} className="p-2 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-between gap-1.5 text-[10px]">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 truncate">{item.name}</div>
                      <div className="text-slate-500 font-mono tabular-nums">
                        {item.price.toFixed(2)} × {item.qty}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-md px-1 py-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDemoQty(item.id, -1)}
                        className="p-0.5 text-slate-600 hover:text-rose-600 cursor-pointer"
                        aria-label="decrease"
                      >
                        <Minus className="w-2.5 h-2.5" />
                      </button>
                      <span className="font-bold font-mono tabular-nums px-1 text-slate-900">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => handleDemoQty(item.id, 1)}
                        className="p-0.5 text-slate-600 hover:text-teal-600 cursor-pointer"
                        aria-label="increase"
                      >
                        <Plus className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Live Payment Method Selector inside Preview */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="grid grid-cols-3 gap-1 text-[9px] font-bold">
                {(
                  [
                    { id: 'CASH', label: isAr ? 'نقداً' : 'Espèces' },
                    { id: 'CARD', label: isAr ? 'بطاقة' : 'Carte' },
                    { id: 'CREDIT', label: isAr ? 'كريدي' : 'Crédit' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDemoPayMode(m.id)}
                    className={`py-1 rounded-md border transition-colors cursor-pointer ${
                      demoPayMode === m.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between text-xs font-extrabold">
                <span className="text-slate-700">{isAr ? 'الإجمالي:' : 'Total :'}</span>
                <span className="text-teal-700 font-mono tabular-nums text-sm">{demoTotal.toFixed(2)} DH</span>
              </div>
              <button
                type="button"
                onClick={onOpenLogin}
                className="w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <span>{isAr ? 'أداء وطباعة التذكرة' : 'Encaisser & Imprimer'}</span>
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (activeScreen === 'dashboard') {
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] text-slate-500 font-semibold">{isAr ? 'اليوم · متجر البركة' : 'Aujourd’hui · Al Baraka'}</div>
              <div className="font-black text-sm text-slate-900">{isAr ? 'مرحباً حمزة، إليك ملخص اليوم' : 'Bonjour Hamza, aperçu du jour'}</div>
            </div>
            <span className="text-[10px] font-bold text-teal-700 hidden sm:inline">{isAr ? 'التقارير التحليلية' : 'Rapports'}</span>
          </div>

          <div className={`grid ${isMobileFrame ? 'grid-cols-2' : 'grid-cols-4'} gap-2.5`}>
            <div className="p-3 rounded-xl bg-white border border-slate-200/80">
              <div className="text-[10px] text-slate-500 font-semibold">{isAr ? 'مبيعات اليوم' : 'Ventes du jour'}</div>
              <div className="font-black font-mono text-sm text-slate-900 tabular-nums mt-1">4,820.00 DH</div>
              <div className="text-[10px] text-teal-700 font-semibold mt-0.5 tabular-nums">38 {isAr ? 'فاتورة' : 'tickets'}</div>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200/80">
              <div className="text-[10px] text-slate-500 font-semibold">{isAr ? 'الربح الصافي' : 'Bénéfice net'}</div>
              <div className="font-black font-mono text-sm text-emerald-700 tabular-nums mt-1">+1,190.00 DH</div>
              <div className="text-[10px] text-slate-400 font-semibold mt-0.5 tabular-nums">24.7% {isAr ? 'هامش' : 'marge'}</div>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200/80">
              <div className="text-[10px] text-slate-500 font-semibold">{isAr ? 'رصيد الصندوق' : 'Caisse espèces'}</div>
              <div className="font-black font-mono text-sm text-slate-900 tabular-nums mt-1">6,340.00 DH</div>
              <div className="text-[10px] text-slate-400 font-semibold mt-0.5">{isAr ? 'كاش بالدرج' : 'Solde actif'}</div>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200/80">
              <div className="text-[10px] text-slate-500 font-semibold">{isAr ? 'ديون الزبناء' : 'Crédits clients'}</div>
              <div className="font-black font-mono text-sm text-amber-700 tabular-nums mt-1">1,450.00 DH</div>
              <div className="text-[10px] text-slate-400 font-semibold mt-0.5 tabular-nums">7 {isAr ? 'حسابات' : 'comptes'}</div>
            </div>
          </div>

          <div className={`grid ${isMobileFrame ? 'grid-cols-1' : 'grid-cols-2'} gap-2.5`}>
            <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-2.5">
              <div className="text-xs font-extrabold text-slate-900">{isAr ? 'السلع الأكثر مبيعاً' : 'Top ventes'}</div>
              {[
                { name: isAr ? 'زيت المائدة 2 لتر' : 'Huile de table 2L', qty: '18', pct: '85%' },
                { name: isAr ? 'شاي أخضر ممتاز' : 'Thé vert 200g', qty: '14', pct: '68%' },
                { name: isAr ? 'دقيق ممتاز 5 كلغ' : 'Farine 5Kg', qty: '9', pct: '45%' },
              ].map((row, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex justify-between text-[11px] font-bold">
                    <span className="text-slate-700">{row.name}</span>
                    <span className="font-mono text-slate-900 tabular-nums">{row.qty}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-teal-600" style={{ width: row.pct }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-2">
              <div className="text-xs font-extrabold text-slate-900">{isAr ? 'آخر المبيعات المسجلة' : 'Dernières ventes'}</div>
              {[
                { id: 'FAC-2026-0042', time: '16:31', total: '245.00 DH', mode: isAr ? 'نقداً' : 'Espèces' },
                { id: 'FAC-2026-0041', time: '16:18', total: '90.00 DH', mode: isAr ? 'نقداً' : 'Espèces' },
                { id: 'FAC-2026-0040', time: '15:52', total: '180.00 DH', mode: isAr ? 'كريدي' : 'Crédit' },
              ].map((s) => (
                <div key={s.id} className="py-1.5 border-b last:border-b-0 border-slate-100 flex items-center justify-between text-[11px]">
                  <div>
                    <span className="font-mono font-bold text-slate-900">{s.id}</span>
                    <span className="text-slate-400 ms-2 font-mono tabular-nums">{s.time}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500 font-semibold">{s.mode}</span>
                    <span className="font-mono font-extrabold text-teal-700 tabular-nums">{s.total}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    if (activeScreen === 'debts') {
      const list = demoDebtTab === 'customers'
        ? [
            { name: isAr ? 'أحمد السملالي' : 'Ahmed Semlali', phone: '06 61 42 18 90', debt: '420.00 DH', inv: 'FAC-2026-0034' },
            { name: isAr ? 'خديجة بنجلون' : 'Khadija Benjelloun', phone: '06 64 11 09 22', debt: '680.00 DH', inv: 'FAC-2026-0029' },
            { name: isAr ? 'كريم العمراني' : 'Karim El Amrani', phone: '06 70 83 55 12', debt: '350.00 DH', inv: 'FAC-2026-0021' },
          ]
        : [
            { name: isAr ? 'شركة الأطلس للتوزيع' : 'Atlas Distribution', phone: '05 22 48 90 11', debt: '540.00 DH', inv: 'ACH-2026-0012' },
            { name: isAr ? 'تعاونية النور الغذائية' : 'Coopérative Al Nour', phone: '05 24 31 19 04', debt: '280.00 DH', inv: 'ACH-2026-0008' },
          ];

      return (
        <div className="space-y-3">
          {/* Interactive Customers vs Suppliers Switch */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-white border border-slate-200/80 rounded-xl text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setDemoDebtTab('customers')}
              className={`py-1.5 rounded-lg transition-colors cursor-pointer ${
                demoDebtTab === 'customers' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {isAr ? 'كريدي الزبناء (1,450 DH)' : 'Clients (1,450 DH)'}
            </button>
            <button
              type="button"
              onClick={() => setDemoDebtTab('suppliers')}
              className={`py-1.5 rounded-lg transition-colors cursor-pointer ${
                demoDebtTab === 'suppliers' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {isAr ? 'مستحقات الموردين (820 DH)' : 'Fournisseurs (820 DH)'}
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/80 divide-y divide-slate-100">
            {list.map((c) => (
              <div key={c.inv} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-extrabold text-slate-900">{c.name}</div>
                  <div className="text-[10px] text-slate-400 font-mono tabular-nums">{c.phone} · {c.inv}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-black text-amber-700 tabular-nums">{c.debt}</span>
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="px-2.5 py-1.5 rounded-lg bg-teal-600 text-white text-[10px] font-bold cursor-pointer"
                  >
                    {isAr ? 'تسجيل دفعة' : 'Régler'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-[10px] font-bold cursor-pointer"
                  >
                    WhatsApp
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className={`grid ${isMobileFrame ? 'grid-cols-1' : 'grid-cols-12'} gap-3`}>
        <div className={`${isMobileFrame ? '' : 'col-span-7'} bg-white rounded-xl border border-slate-200/80 p-3.5 space-y-2.5`}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <div className="text-[10px] text-slate-500 font-semibold">{isAr ? 'إغلاق الصندوق اليومي' : 'Clôture Caisse (Ticket Z)'}</div>
              <div className="font-black text-sm text-slate-900">{isAr ? 'تقرير الخزينة Z' : 'Rapport Z Journalier'}</div>
            </div>
            <span className="font-mono font-black text-sm text-teal-700 tabular-nums">6,340.00 DH</span>
          </div>
          <div className="space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-500">{isAr ? 'مبيعات نقدية (Espèces)' : 'Ventes espèces'}</span>
              <span className="font-mono font-bold text-slate-900 tabular-nums">+4,120.00 DH</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{isAr ? 'تحصيلات الكريدي' : 'Règlements crédits'}</span>
              <span className="font-mono font-bold text-emerald-700 tabular-nums">+650.00 DH</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{isAr ? 'المصاريف اليومية' : 'Charges du jour'}</span>
              <span className="font-mono font-bold text-rose-600 tabular-nums">-180.00 DH</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-100 font-extrabold">
              <span className="text-slate-900">{isAr ? 'الرصيد النظري بالدرج' : 'Solde théorique coffre'}</span>
              <span className="font-mono text-teal-700 tabular-nums">6,340.00 DH</span>
            </div>
          </div>
        </div>

        {/* Interactive 58mm / 80mm Thermal Receipt Preview */}
        <div className={`${isMobileFrame ? '' : 'col-span-5'} space-y-2`}>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-white border border-slate-200/80 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setReceiptFormat('80mm')}
              className={`py-1 rounded-md transition-colors cursor-pointer font-mono ${
                receiptFormat === '80mm' ? 'bg-teal-600 text-white' : 'text-slate-600'
              }`}
            >
              80mm
            </button>
            <button
              type="button"
              onClick={() => setReceiptFormat('58mm')}
              className={`py-1 rounded-md transition-colors cursor-pointer font-mono ${
                receiptFormat === '58mm' ? 'bg-teal-600 text-white' : 'text-slate-600'
              }`}
            >
              58mm
            </button>
          </div>
          <div
            className={`mx-auto bg-white rounded-xl border border-slate-200 p-3 font-mono text-[10px] text-slate-800 space-y-1.5 transition-all ${
              receiptFormat === '58mm' ? 'max-w-[190px]' : 'w-full'
            }`}
          >
            <div className="text-center border-b border-dashed border-slate-300 pb-1.5">
              <div className="font-black text-xs text-slate-900">{isAr ? 'متجر البركة' : 'ÉPICERIE AL BARAKA'}</div>
              <div className="text-[9px] text-slate-500">ICE: 002948192000041</div>
            </div>
            <div className="flex justify-between text-[9px] text-slate-500">
              <span>FAC-2026-0042</span>
              <span>BT {receiptFormat}</span>
            </div>
            <div className="border-t border-dashed border-slate-300 pt-1.5 space-y-1">
              <div className="flex justify-between">
                <span>{isAr ? 'زيت المائدة × 1' : 'Huile 2L × 1'}</span>
                <span className="font-bold tabular-nums">36.00</span>
              </div>
              <div className="flex justify-between">
                <span>{isAr ? 'شاي أخضر × 2' : 'Thé vert × 2'}</span>
                <span className="font-bold tabular-nums">36.00</span>
              </div>
            </div>
            <div className="border-t border-dashed border-slate-300 pt-1.5 flex justify-between font-black text-xs text-slate-900">
              <span>{isAr ? 'الإجمالي' : 'TOTAL'}</span>
              <span className="tabular-nums">72.00 DH</span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="min-h-screen bg-white text-slate-900 font-sans selection:bg-teal-600 selection:text-white overflow-x-hidden"
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Top Bar Contract: Strict 3-Zone Single Row */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            className="flex items-center gap-2.5 text-slate-900 whitespace-nowrap shrink-0"
          >
            <span className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center">
              <Store className="w-5 h-5" />
            </span>
            <span className="font-bold ltr:font-extrabold text-lg ltr:tracking-tight">
              {isAr ? 'تاجر' : 'TAJER'}
            </span>
          </a>

          {/* Zone 2: Clean Single-line Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-slate-600">
            <a href="#screens" className="hover:text-teal-700 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              {isAr ? 'شاشات التطبيق' : 'Écrans réels'}
            </a>
            <a href="#capabilities" className="hover:text-teal-700 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              {isAr ? 'المميزات' : 'Fonctionnalités'}
            </a>
            <a href="#testimonials" className="hover:text-teal-700 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              {isAr ? 'آراء التجار' : 'Témoignages'}
            </a>
            <a href="#faq" className="hover:text-teal-700 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              {isAr ? 'الأسئلة الشائعة' : 'FAQ'}
            </a>
          </nav>

          {/* Zone 3: Primary CTA (+ compact drawer toggle on mobile) */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenLogin}
              className="flex items-center gap-2 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>{isAr ? 'دخول المتجر' : 'Espace Magasin'}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden w-10 h-10 rounded-xl border border-slate-200 bg-white text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label={isAr ? 'القائمة' : 'Menu'}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-white border-t border-slate-200 px-4 py-3 space-y-2">
            <a href="#screens" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-semibold text-slate-700">
              {isAr ? 'شاشات التطبيق' : 'Écrans réels'}
            </a>
            <a href="#capabilities" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-semibold text-slate-700">
              {isAr ? 'المميزات' : 'Fonctionnalités'}
            </a>
            <a href="#testimonials" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-semibold text-slate-700">
              {isAr ? 'آراء التجار' : 'Témoignages'}
            </a>
            <a href="#faq" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-semibold text-slate-700">
              {isAr ? 'الأسئلة الشائعة' : 'FAQ'}
            </a>
          </div>
        )}
      </header>

      {/* 1. ARCHITECTURAL FLAGSHIP HERO + REAL DUAL-DEVICE STAGE */}
      <section
        id="top"
        className="relative pt-8 pb-16 lg:pt-12 lg:pb-24 border-b border-slate-200/80"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 75% 50% at 50% 0%, rgba(13, 148, 136, 0.08) 0%, rgba(255, 255, 255, 0) 75%), linear-gradient(to right, rgba(15, 23, 42, 0.025) 1px, transparent 1px), linear-gradient(to bottom, rgba(15, 23, 42, 0.025) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 48px 48px, 48px 48px',
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Clean Workspace Language & Platform Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-10">
            <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold text-slate-500 leading-normal">
              <span className="text-teal-700 font-bold">{isAr ? 'نظام إدارة نقاط البيع' : 'Système POS Cloud'}</span>
              <span aria-hidden="true">·</span>
              <span>{isAr ? 'الحاسوب والهاتف' : 'PC & Smartphone'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {isAr ? (
                  <>
                    بلوتوث <bdi dir="ltr" className="font-mono font-semibold text-slate-600">58mm / 80mm</bdi>
                  </>
                ) : (
                  'Bluetooth 58mm / 80mm'
                )}
              </span>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 border border-slate-200/70">
              <button
                type="button"
                onClick={() => setLang('ar')}
                className={`px-3.5 py-2 rounded-lg text-xs leading-normal font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isAr ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                العربية
              </button>
              <button
                type="button"
                onClick={() => setLang('fr')}
                className={`px-3.5 py-2 rounded-lg text-xs leading-normal font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  !isAr ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Français
              </button>
            </div>
          </div>

          {/* Centered Editorial Hero Headline */}
          <div className="max-w-4xl mx-auto text-center space-y-6">
            <h1
              className={`font-bold ltr:font-extrabold text-slate-900 mx-auto max-w-3xl text-balance ${
                isAr ? 'leading-[1.5]' : 'tracking-tight leading-[1.15]'
              }`}
              style={{ fontSize: 'clamp(1.9rem, 3.8vw, 3.2rem)' }}
            >
              {isAr ? (
                <>
                  من الكاشير إلى آخر درهم في الصندوق
                  <span className="block text-teal-600 mt-2">على الهاتف والحاسوب</span>
                </>
              ) : (
                <>
                  De la caisse jusqu’au dernier dirham
                  <span className="block text-teal-600 mt-1.5">sur PC et Smartphone</span>
                </>
              )}
            </h1>

            <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed font-medium">
              {isAr ? (
                <>
                  نقطة بيع سريعة، طباعة تذاكر حرارية بالبلوتوث{' '}
                  <bdi dir="ltr" className="font-mono text-sm sm:text-base font-semibold text-slate-700">58mm / 80mm</bdi>
                  ، دفتر الكريدي، جرد المخزون، وتقرير الأرباح الصافية في واجهة واحدة واضحة.
                </>
              ) : (
                'Encaissement rapide, impression thermique Bluetooth 58/80mm, suivi des crédits, gestion du stock et marge nette réunis dans une interface claire.'
              )}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex items-center justify-center gap-2.5 bg-teal-600 hover:bg-teal-700 text-white font-bold text-sm sm:text-base px-8 py-3.5 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[46px] shadow-[0_8px_20px_-6px_rgba(13,148,136,0.45)]"
              >
                <span>{isAr ? 'افتح متجرك الآن' : 'Ouvrir mon magasin'}</span>
                <ArrowRight className="w-4 h-4 rtl:rotate-180 shrink-0" />
              </button>

              <a
                href="#screens"
                className="inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-800 font-bold text-sm sm:text-base px-6 py-3.5 rounded-xl border border-slate-200/90 transition-colors whitespace-nowrap shrink-0 min-h-[46px]"
              >
                <span>{isAr ? 'جرّب شاشات التطبيق' : 'Explorer les écrans'}</span>
              </a>
            </div>
          </div>

          {/* Flagship Dual-Device Real App Stage (PC Window + Overlapping Mobile App) */}
          <div className="mt-12 lg:mt-14 relative max-w-6xl mx-auto">
            {/* Desktop App Window (Real Tajer Shell & Data) */}
            <div className="rounded-2xl border border-slate-200/90 bg-[#FAFBFD] shadow-[0_20px_60px_-15px_rgba(15,23,42,0.12)] overflow-hidden">
              <div className="h-9 px-4 bg-white border-b border-slate-200/80 flex items-center justify-between text-[11px] font-mono text-slate-400">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
                </div>
                <span className="font-semibold text-slate-500">tajer-pos · {isAr ? 'نسخة الحاسوب' : 'Version Bureau'}</span>
                <span className="text-emerald-700 font-bold">{isAr ? 'متزامن' : 'Synchronisé'}</span>
              </div>

              <div className="flex">
                {/* Real Tajer Sidebar */}
                <aside className="hidden md:flex flex-col w-48 shrink-0 bg-white border-e border-slate-200/80 p-3 justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-100">
                      <div className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0">
                        <Store className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-black text-xs text-slate-900 truncate">{isAr ? 'متجر البركة' : 'Al Baraka'}</div>
                        <div className="text-[10px] text-slate-400">MAD</div>
                      </div>
                    </div>

                    <div className="space-y-1 text-[11px] font-bold">
                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-600">
                        <LayoutDashboard className="w-3.5 h-3.5 text-slate-400" />
                        <span>{isAr ? 'الرئيسية' : 'Accueil'}</span>
                      </div>
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-teal-50 text-teal-700">
                        <span className="flex items-center gap-2">
                          <ShoppingCart className="w-3.5 h-3.5 text-teal-600" />
                          <span>{isAr ? 'نقطة البيع (POS)' : 'Caisse POS'}</span>
                        </span>
                        <span className="px-1.5 py-0.2 rounded bg-teal-600 text-white text-[9px] font-mono tabular-nums">{demoCart.length}</span>
                      </div>
                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-600">
                        <ShoppingBag className="w-3.5 h-3.5 text-slate-400" />
                        <span>{isAr ? 'سجل المبيعات' : 'Ventes'}</span>
                      </div>
                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-600">
                        <Package className="w-3.5 h-3.5 text-slate-400" />
                        <span>{isAr ? 'السلع والمخزون' : 'Stock'}</span>
                      </div>
                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-600">
                        <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                        <span>{isAr ? 'الديون والكريدي' : 'Crédits'}</span>
                      </div>
                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-600">
                        <Wallet className="w-3.5 h-3.5 text-slate-400" />
                        <span>{isAr ? 'الصندوق' : 'Caisse'}</span>
                      </div>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-100 flex items-center gap-2 px-2 text-[10px] font-bold text-slate-400">
                    <Settings className="w-3.5 h-3.5" />
                    <span>{isAr ? 'الإعدادات' : 'Paramètres'}</span>
                  </div>
                </aside>

                {/* Hero Real POS Workspace */}
                <div className="flex-1 min-w-0 p-3 sm:p-4">
                  <div className="flex flex-col md:flex-row gap-3">
                    {/* Product Cards matching exact POSView design */}
                    <div className="flex-1 min-w-0 bg-white rounded-xl border border-slate-200/80 p-3 space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-9 px-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-2 text-xs text-slate-400">
                          <Search className="w-4 h-4 shrink-0" />
                          <span className="truncate">{isAr ? 'ابحث عن سلعة بالاسم أو الباركود...' : 'Rechercher par nom ou code-barres...'}</span>
                        </div>
                        <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                          <Barcode className="w-4 h-4" />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {demoProducts.map((prod) => (
                          <div
                            key={prod.id}
                            onClick={() => handleDemoAdd(prod)}
                            className="p-2.5 rounded-xl border border-slate-200/80 bg-white hover:border-teal-500 transition-colors cursor-pointer flex flex-col justify-between gap-2 select-none"
                          >
                            <div className="space-y-1.5">
                              <div className={`h-14 rounded-lg border ${prod.tone} flex items-center justify-center`}>
                                <Package className="w-5 h-5 opacity-85" />
                              </div>
                              <div>
                                <div className="font-bold text-xs text-slate-900 line-clamp-1">{prod.name}</div>
                                <div className="text-[10px] text-slate-400 font-mono tabular-nums truncate">{prod.barcode}</div>
                              </div>
                            </div>
                            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
                              <div className="min-w-0">
                                <div className="font-extrabold text-xs text-teal-700 font-mono tabular-nums truncate">
                                  {prod.price.toFixed(2)} DH
                                </div>
                                <div className="text-[10px] text-slate-400 tabular-nums">
                                  {prod.stock} {prod.unit}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDemoAdd(prod);
                                }}
                                aria-label={isAr ? `إضافة ${prod.name}` : `Ajouter ${prod.name}`}
                                className="w-8 h-8 rounded-lg bg-teal-600 hover:bg-teal-700 text-white flex items-center justify-center shrink-0 active:scale-90 transition cursor-pointer"
                              >
                                <Plus className="w-4 h-4 stroke-[2.5]" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Desktop Cart Panel */}
                    <div className="w-full md:w-64 lg:w-72 shrink-0 bg-white rounded-xl border border-slate-200/80 p-3 flex flex-col justify-between gap-3">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                          <UserCheck className="w-4 h-4 text-teal-600" />
                          {isAr ? 'زبون عام (Comptoir)' : 'Client Comptoir'}
                        </span>
                        <span className="text-[11px] font-mono font-bold text-slate-400 tabular-nums">{demoCart.length}</span>
                      </div>
                      <div className="space-y-1.5">
                        {demoCart.map((item) => (
                          <div key={item.id} className="p-2 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-slate-900 truncate">{item.name}</div>
                              <div className="text-slate-500 font-mono tabular-nums">{item.price.toFixed(2)} × {item.qty}</div>
                            </div>
                            <span className="font-mono font-extrabold text-slate-900 tabular-nums shrink-0">
                              {(item.price * item.qty).toFixed(2)} DH
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <div className="flex justify-between items-center font-black text-sm">
                          <span className="text-slate-900">{isAr ? 'المجموع:' : 'Total :'}</span>
                          <span className="text-teal-700 font-mono tabular-nums">{demoTotal.toFixed(2)} DH</span>
                        </div>
                        <button
                          type="button"
                          onClick={onOpenLogin}
                          className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <span>{isAr ? 'أداء وإنهاء الفاتورة' : 'Payer et finaliser'}</span>
                          <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Overlapping Mobile Companion Ticket Frame (Desktop xl+ subtle accent card) */}
            <div className="hidden xl:block w-60 rounded-2xl border border-slate-200 bg-white shadow-[0_24px_48px_-12px_rgba(15,23,42,0.18)] p-3.5 absolute -bottom-8 end-6 z-10 font-mono text-[10px] text-slate-800 space-y-2">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 font-sans">
                <span className="font-extrabold text-[11px] text-slate-900 flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5 text-teal-600" />
                  {isAr ? 'تذكرة بلوتوث 80mm' : 'Ticket Bluetooth 80mm'}
                </span>
                <span className="text-[10px] font-bold text-emerald-700">ESC/POS</span>
              </div>
              <div className="text-center border-b border-dashed border-slate-300 pb-1.5">
                <div className="font-black text-xs text-slate-900">{isAr ? 'متجر البركة' : 'ÉPICERIE AL BARAKA'}</div>
                <div className="text-[9px] text-slate-400">FAC-2026-0042 · ICE 0029481</div>
              </div>
              <div className="space-y-1">
                {demoCart.slice(0, 2).map((item) => (
                  <div key={item.id} className="flex justify-between">
                    <span className="truncate max-w-[130px]">{item.name} × {item.qty}</span>
                    <span className="font-bold tabular-nums">{(item.price * item.qty).toFixed(2)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-dashed border-slate-300 pt-1.5 flex justify-between font-black text-xs text-slate-900">
                <span>{isAr ? 'الإجمالي' : 'TOTAL'}</span>
                <span className="tabular-nums text-teal-700">{demoTotal.toFixed(2)} DH</span>
              </div>
            </div>
          </div>

          {/* 4-Column Structural Value Row */}
          <div className="mt-14 pt-8 border-t border-slate-200/80 grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {[
              { n: '01', title: isAr ? 'نقطة بيع في 3 ثواني' : 'Caisse en 3 sec', sub: isAr ? 'باركود بالكاميرا وكميات عشرية' : 'Scan caméra & quantités libres' },
              { n: '02', title: '58mm / 80mm / A4', sub: isAr ? 'طباعة بلوتوث وفواتير PDF' : 'Bluetooth direct & export PDF' },
              { n: '03', title: isAr ? 'تتبع دقيق للكريدي' : 'Suivi crédits 100%', sub: isAr ? 'زبناء وموردون مع واتساب' : 'Clients/Fournisseurs & WhatsApp' },
              { n: '04', title: isAr ? 'تقرير Z والربح الصافي' : 'Ticket Z & Marge', sub: isAr ? 'مراقبة الصندوق والمصاريف' : 'Coffre, charges & export CSV' },
            ].map((stat) => (
              <div key={stat.n} className="space-y-1">
                <div className="text-[11px] font-mono font-bold text-teal-700">{stat.n}</div>
                <div className="font-extrabold text-base sm:text-lg text-slate-900 tabular-nums leading-snug">{stat.title}</div>
                <div className="text-xs text-slate-500">{stat.sub}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. INTERACTIVE REAL APP EXPLORER (PC & MOBILE SWITCHER) */}
      <section id="screens" className="py-16 lg:py-24 bg-[#FAFBFD] border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
            <div className="space-y-2 max-w-2xl">
              <span className="text-xs font-bold text-teal-700">
                {isAr ? 'شاشات حقيقية من داخل التطبيق' : 'Écrans réels de l’application'}
              </span>
              <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 ltr:tracking-tight leading-[1.35] ltr:leading-[1.18] text-balance">
                {isAr ? 'تصفح كل أقسام تاجر على الحاسوب والهاتف' : 'Explorez chaque module sur PC et Mobile'}
              </h2>
            </div>

            {/* PC vs Mobile Toggle */}
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white border border-slate-200/90 self-start lg:self-auto shrink-0">
              <button
                type="button"
                onClick={() => setDeviceMode('desktop')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  deviceMode === 'desktop' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>{isAr ? 'نسخة الحاسوب (PC)' : 'Version PC'}</span>
              </button>
              <button
                type="button"
                onClick={() => setDeviceMode('mobile')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  deviceMode === 'mobile' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>{isAr ? 'نسخة الهاتف (Mobile)' : 'Version Mobile'}</span>
              </button>
            </div>
          </div>

          {/* Module Tabs */}
          <div className="flex flex-wrap items-center gap-2 mb-6">
            {screenTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeScreen === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveScreen(tab.id)}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] ${
                    active
                      ? 'bg-teal-600 text-white'
                      : 'bg-white text-slate-700 border border-slate-200/90 hover:border-teal-400'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid lg:grid-cols-12 gap-6 items-start">
            {/* Live Interactive App Preview (8 cols) */}
            <div className="lg:col-span-8">
              {deviceMode === 'desktop' ? (
                <div className="rounded-2xl border border-slate-200/90 bg-[#FAFBFD] overflow-hidden shadow-xs">
                  <div className="flex min-h-[390px]">
                    <aside className="hidden sm:flex flex-col w-44 shrink-0 bg-white border-e border-slate-200/80 p-2.5 justify-between">
                      <div className="space-y-2.5">
                        <div className="flex items-center gap-2 px-1.5 pb-2 border-b border-slate-100">
                          <div className="w-7 h-7 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0">
                            <Store className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-black text-[11px] text-slate-900 truncate">{isAr ? 'متجر البركة' : 'Al Baraka'}</div>
                            <div className="text-[9px] text-slate-400">MAD</div>
                          </div>
                        </div>
                        <div className="space-y-0.5 text-[10px] font-bold">
                          {screenTabs.map((nav) => {
                            const NavIcon = nav.icon;
                            const isCur = activeScreen === nav.id;
                            return (
                              <button
                                key={nav.id}
                                type="button"
                                onClick={() => setActiveScreen(nav.id)}
                                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg transition-colors cursor-pointer ${
                                  isCur ? 'bg-teal-50 text-teal-700' : 'text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                <NavIcon className={`w-3.5 h-3.5 shrink-0 ${isCur ? 'text-teal-600' : 'text-slate-400'}`} />
                                <span className="truncate">{nav.label}</span>
                              </button>
                            );
                          })}
                          <div className="flex items-center gap-2 px-2 py-1 text-slate-400">
                            <Truck className="w-3.5 h-3.5" />
                            <span>{isAr ? 'المشتريات' : 'Achats'}</span>
                          </div>
                          <div className="flex items-center gap-2 px-2 py-1 text-slate-400">
                            <DollarSign className="w-3.5 h-3.5" />
                            <span>{isAr ? 'المصاريف' : 'Charges'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center gap-2 px-2 text-[10px] font-bold text-slate-400">
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>{isAr ? 'الإعدادات' : 'Paramètres'}</span>
                      </div>
                    </aside>

                    <div className="flex-1 min-w-0 flex flex-col">
                      <div className="h-11 px-3 bg-white border-b border-slate-200/80 flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-900 truncate">
                          {screenTabs.find((t) => t.id === activeScreen)?.label}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                          <Wifi className="w-3 h-3" />
                          {isAr ? 'متزامن' : 'Synchro OK'}
                        </span>
                      </div>
                      <div className="p-3 flex-1">{renderInteractiveScreen(false)}</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="max-w-[360px] mx-auto rounded-[2rem] border-[6px] border-slate-900 bg-[#FAFBFD] shadow-md overflow-hidden">
                  <div className="h-12 px-3 bg-white border-b border-slate-200/80 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-teal-600 text-white flex items-center justify-center">
                        <Store className="w-3.5 h-3.5" />
                      </div>
                      <span className="font-black text-xs text-slate-900">{isAr ? 'متجر البركة' : 'Al Baraka'}</span>
                    </div>
                    <Bell className="w-4 h-4 text-slate-500" />
                  </div>
                  <div className="p-2.5 max-h-[430px] overflow-y-auto">
                    {renderInteractiveScreen(true)}
                  </div>
                  <div className="h-14 px-2 bg-white border-t border-slate-200 grid grid-cols-4 items-center text-[9px] font-bold">
                    {screenTabs.map((nav) => {
                      const NavIcon = nav.icon;
                      const isCur = activeScreen === nav.id;
                      return (
                        <button
                          key={nav.id}
                          type="button"
                          onClick={() => setActiveScreen(nav.id)}
                          className={`flex flex-col items-center justify-center gap-0.5 py-1 cursor-pointer ${
                            isCur ? 'text-teal-700' : 'text-slate-400'
                          }`}
                        >
                          <NavIcon className="w-4 h-4" />
                          <span className="truncate max-w-[70px]">{nav.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Module Details Panel (4 cols) */}
            <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/90 p-6 space-y-5">
              <div className="space-y-2">
                <div className="text-xs font-mono font-bold text-teal-700">
                  {deviceMode === 'desktop'
                    ? (isAr ? 'واجهة الحاسوب والتابليت' : 'Vue Bureau & Tablette')
                    : (isAr ? 'واجهة الهاتف' : 'Vue Smartphone')}
                </div>
                <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-[1.4]">
                  {screenMeta[activeScreen].title}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {screenMeta[activeScreen].desc}
                </p>
              </div>

              <ul className="space-y-3 pt-1">
                {screenMeta[activeScreen].bullets.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-sm font-semibold text-slate-700">
                    <span className="w-5 h-5 rounded-md bg-teal-50 text-teal-700 border border-teal-200/80 flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[44px]"
                >
                  <span>{isAr ? 'دخول وتجربة التطبيق كاملاً' : 'Tester l’application complète'}</span>
                  <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. CUSTOM VECTOR FLAT DESIGN BENTO ARCHITECTURE */}
      <section id="capabilities" className="py-16 lg:py-24 bg-white border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl space-y-2 mb-12">
            <span className="text-xs font-bold text-teal-700">
              {isAr ? 'هندسة متكاملة لمتجرك' : 'Architecture métier'}
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 ltr:tracking-tight leading-[1.35] ltr:leading-[1.18] text-balance">
              {isAr ? 'كل أدوات المتجر متناسقة في نظام واحد' : 'Tous vos outils de gestion parfaitement synchronisés'}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            {/* 01 - Bluetooth Printing Flat Illustration Card (7 cols) */}
            <div className="md:col-span-7 bg-[#FAFBFD] border border-slate-200/90 rounded-2xl overflow-hidden grid sm:grid-cols-12 items-stretch">
              <div className="sm:col-span-7 p-6 sm:p-7 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-mono font-bold text-teal-700">01. {isAr ? 'طباعة البلوتوث' : 'Impression Bluetooth'}</div>
                  <h3 className="text-xl font-bold ltr:font-extrabold text-slate-900 leading-[1.45]">
                    {isAr ? (
                      <>
                        تذاكر <bdi dir="ltr" className="font-mono">58mm / 80mm</bdi> واضحة بالعربية والفرنسية
                      </>
                    ) : (
                      'Tickets thermiques 58mm & 80mm sans tracas'
                    )}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {isAr ? (
                      <>
                        اربط طابعتك الحرارية بالبلوتوث واطبع فواتير واضحة بشعار المحل و{' '}
                        <bdi dir="ltr" className="font-mono text-xs font-semibold">ICE / IF / RC</bdi>، أو أرسل التذكرة عبر واتساب فوراً.
                      </>
                    ) : (
                      'Connectez votre imprimante Bluetooth ESC/POS et imprimez vos reçus avec logo et mentions ICE/IF/RC en un geste.'
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-4 pt-3 border-t border-slate-200/70 text-xs font-semibold text-slate-600">
                  <span className="flex items-center gap-1.5"><Printer className="w-4 h-4 text-teal-600" /> WDLINK & Xprinter</span>
                  <span className="flex items-center gap-1.5"><Share2 className="w-4 h-4 text-teal-600" /> WhatsApp / PDF</span>
                </div>
              </div>
              <div className="sm:col-span-5 bg-[#F8FAFC] border-t sm:border-t-0 sm:border-s border-slate-200/80 min-h-[210px]">
                <FlatPrinterIllustration isAr={isAr} />
              </div>
            </div>

            {/* 02 - Digital Credit Notebook Flat Illustration Card (5 cols) */}
            <div className="md:col-span-5 bg-[#FAFBFD] border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col justify-between">
              <div className="h-48 bg-[#F8FAFC] border-b border-slate-200/80 overflow-hidden">
                <FlatCreditIllustration isAr={isAr} />
              </div>
              <div className="p-6 space-y-2">
                <div className="text-xs font-mono font-bold text-teal-700">02. {isAr ? 'دفتر الكريدي' : 'Crédits & Dettes'}</div>
                <h3 className="text-lg font-extrabold text-slate-900 leading-[1.4]">
                  {isAr ? 'انتهى زمن ضياع دفتر الكريدي الورقي' : 'Maîtrise totale des crédits clients'}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {isAr
                    ? 'متابعة دقيقة لديون الزبناء ومستحقات الموردين، مع تقسيط الأداء وإرسال كشف الحساب بالواتساب.'
                    : 'Soldes clients et fournisseurs toujours à jour, avec historique des paiements et relevés WhatsApp.'}
                </p>
              </div>
            </div>

            {/* 03 - Stock & Margins Flat Illustration Card (5 cols) */}
            <div className="md:col-span-5 bg-[#FAFBFD] border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col justify-between">
              <div className="h-48 bg-[#F8FAFC] border-b border-slate-200/80 overflow-hidden">
                <FlatStockProfitIllustration isAr={isAr} />
              </div>
              <div className="p-6 space-y-2">
                <div className="text-xs font-mono font-bold text-teal-700">03. {isAr ? 'المخزون والأرباح' : 'Stock & Marges'}</div>
                <h3 className="text-lg font-extrabold text-slate-900 leading-[1.4]">
                  {isAr ? 'قيمة البضاعة والربح الصافي يومياً' : 'Capital stock et bénéfice net réel'}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {isAr
                    ? 'جرد سريع بالباركود، تنبيهات النفاد، وحساب الأرباح الصافية بعد خصم ثمن الشراء والمصاريف.'
                    : 'Inventaire code-barres, alertes de seuil critique et marge calculée après coût et charges.'}
                </p>
              </div>
            </div>

            {/* 04 - Sync PC & Telephone Flat Diagram Card (7 cols) */}
            <div className="md:col-span-7 bg-[#FAFBFD] border border-slate-200/90 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div className="space-y-2 max-w-xl">
                <div className="text-xs font-mono font-bold text-teal-700">04. {isAr ? 'الحاسوب والهاتف' : 'PC & Smartphone'}</div>
                <h3 className="text-xl font-extrabold text-slate-900 leading-[1.4]">
                  {isAr ? 'يعمل بسلاسة في الكونطوار وعلى الهاتف حتى بدون إنترنت' : 'Synchronisé entre le comptoir et votre mobile, même hors ligne'}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {isAr
                    ? 'واجهة مخصصة لشاشات الحاسوب والتابليت أثناء الدوام، ونفس الحساب على هاتفك للطباعة بالبلوتوث ومراقبة الصندوق وتصدير ملفات Excel.'
                    : 'Interface optimisée pour PC au comptoir et smartphone en déplacement, avec sauvegarde locale et export CSV.'}
                </p>
              </div>

              <div className="rounded-xl bg-white border border-slate-200/80 p-3 h-32">
                <FlatDevicesSyncIllustration isAr={isAr} />
              </div>

              <div className="flex flex-wrap gap-5 pt-2 border-t border-slate-200/70 text-xs font-semibold text-slate-600">
                <span className="flex items-center gap-1.5"><Monitor className="w-4 h-4 text-teal-600" /> {isAr ? 'حاسوب وتابليت' : 'PC & Tablette'}</span>
                <span className="flex items-center gap-1.5"><Smartphone className="w-4 h-4 text-teal-600" /> {isAr ? 'هاتف أندرويد و iOS' : 'Smartphone'}</span>
                <span className="flex items-center gap-1.5"><FileSpreadsheet className="w-4 h-4 text-teal-600" /> {isAr ? 'تصدير Excel CSV' : 'Export CSV'}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. ATTRIBUTABLE MOROCCAN MERCHANT STORIES */}
      <section id="testimonials" className="py-16 lg:py-24 bg-[#FAFBFD] border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl space-y-2 mb-12">
            <span className="text-xs font-bold text-teal-700">
              {isAr ? 'تجارب ميدانية حقيقية' : 'Retours du terrain'}
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 ltr:tracking-tight leading-[1.35] ltr:leading-[1.18]">
              {isAr ? 'تجار مغاربة ينظمون محلاتهم بتاجر' : 'Des commerçants organisés au quotidien'}
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {[
              {
                quote: isAr
                  ? 'قبل تاجر كانت الطابعة الحرارية كتضيع لي الوقت. دابا كنطبع التذكرة بالبلوتوث 58mm / 80mm بالعربية وبشعار المحل في 3 ثواني.'
                  : 'Avant Tajer, l’impression Bluetooth prenait trop de temps. Maintenant mes tickets 58/80mm sortent en 3 secondes.',
                name: isAr ? 'محمد العلوي' : 'Mohamed Alaoui',
                role: isAr ? 'متجر البركة للمواد الغذائية · الدار البيضاء' : 'Épicerie Al Baraka · Casablanca',
                initial: isAr ? 'م' : 'M',
                badge: 'bg-teal-600',
              },
              {
                quote: isAr
                  ? 'كنخدم بالحاسوب فالمحل وبالهاتف فاش كنكون خارج؛ دفتر الكريدي نظم لي حسابات الزبناء ونقصت كاع الأخطاء ديال الورق.'
                  : 'J’utilise le PC au magasin et mon téléphone dehors. Le carnet de crédits a éliminé les erreurs papier.',
                name: isAr ? 'يوسف بناني' : 'Youssef Bennani',
                role: isAr ? 'بوتيك الألبسة الجاهزة · مراكش' : 'Prêt-à-porter · Marrakech',
                initial: isAr ? 'ي' : 'Y',
                badge: 'bg-slate-900',
              },
              {
                quote: isAr
                  ? 'تقرير إغلاق الصندوق في نهاية اليوم عطاني حساب صافي للمداخيل والمصاريف والأرباح الحقيقية بلا تخمين.'
                  : 'La clôture Z du soir donne le détail exact des recettes, des charges et de la marge nette.',
                name: isAr ? 'عمر التازي' : 'Omar Tazi',
                role: isAr ? 'مخبزة وسناك · الرباط' : 'Boulangerie & Snack · Rabat',
                initial: isAr ? 'ع' : 'O',
                badge: 'bg-emerald-600',
              },
            ].map((item, idx) => (
              <article
                key={idx}
                className="bg-white border border-slate-200/90 rounded-2xl p-6 flex flex-col justify-between gap-6"
              >
                <p className="text-sm text-slate-700 leading-relaxed font-medium">
                  « {item.quote} »
                </p>
                <div className="pt-4 border-t border-slate-100 flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl ${item.badge} text-white font-bold text-sm flex items-center justify-center shrink-0`}>
                    {item.initial}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 truncate">{item.name}</div>
                    <div className="text-xs text-slate-500 truncate">{item.role}</div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 5. FAQ SECTION */}
      <section id="faq" className="py-16 lg:py-24 bg-white border-b border-slate-200/80">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center space-y-2 mb-10">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 leading-[1.35]">
              {isAr ? 'الأسئلة الشائعة' : 'Questions fréquentes'}
            </h2>
            <p className="text-sm text-slate-600">
              {isAr ? 'إجابات واضحة حول الطابعات الحرارية والاستخدام على الهاتف والحاسوب.' : 'Réponses directes sur les imprimantes et l’usage PC / Mobile.'}
            </p>
          </div>

          <div className="space-y-3">
            {faqs.map((item, idx) => (
              <div
                key={idx}
                className="bg-[#FAFBFD] border border-slate-200/90 rounded-2xl overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setActiveFaq(activeFaq === idx ? null : idx)}
                  className="w-full px-5 py-4 text-start flex items-center justify-between gap-4 font-bold text-sm text-slate-900 hover:text-teal-700 transition-colors cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                      activeFaq === idx ? 'rotate-180 text-teal-600' : ''
                    }`}
                  />
                </button>
                {activeFaq === idx && (
                  <div className="px-5 pb-4 pt-2 text-sm text-slate-600 leading-relaxed bg-white border-t border-slate-100">
                    {item.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. FINAL CONVERSION BAND */}
      <section className="py-16 lg:py-20 bg-[#FAFBFD]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-white border border-slate-200/90 rounded-3xl p-8 sm:p-12 text-center space-y-5">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 leading-[1.35] text-balance">
              {isAr ? 'ابدأ تنظيم مبيعات ومخزون متجرك اليوم' : 'Passez à une gestion claire de votre commerce dès aujourd’hui'}
            </h2>
            <p className="text-sm sm:text-base text-slate-600 max-w-xl mx-auto">
              {isAr
                ? 'سجل الدخول لحسابك وافتح نقطة البيع على الهاتف أو الحاسوب خلال ثوانٍ.'
                : 'Connectez-vous à votre espace sur PC ou téléphone et démarrez en quelques secondes.'}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex items-center gap-2.5 bg-teal-600 hover:bg-teal-700 text-white font-bold text-sm sm:text-base px-8 py-3.5 rounded-xl transition-colors cursor-pointer whitespace-nowrap min-h-[46px]"
              >
                <span>{isAr ? 'دخول المتجر الآن' : 'Accéder à l’application'}</span>
                <ArrowRight className="w-4 h-4 rtl:rotate-180" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-slate-200/80 py-8 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 font-bold text-slate-800">
            <span className="w-7 h-7 rounded-lg bg-teal-600 text-white flex items-center justify-center text-xs">ت</span>
            <span>{isAr ? 'تاجر · TAJER POS © 2026' : 'TAJER POS © 2026'}</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-6 font-medium">
            <a href="#screens" className="hover:text-slate-900 transition-colors whitespace-nowrap">{isAr ? 'شاشات التطبيق' : 'Écrans réels'}</a>
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap">{isAr ? 'المميزات' : 'Fonctionnalités'}</a>
            <a href="#testimonials" className="hover:text-slate-900 transition-colors whitespace-nowrap">{isAr ? 'آراء التجار' : 'Avis'}</a>
            <a href="#faq" className="hover:text-slate-900 transition-colors whitespace-nowrap">{isAr ? 'الأسئلة' : 'FAQ'}</a>
          </div>

          <div>
            <span>{isAr ? 'مصمم للتجار المغاربة' : 'Conçu pour les commerçants'}</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
