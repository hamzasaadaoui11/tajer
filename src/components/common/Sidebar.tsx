import React from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  PackageCheck,
  ShoppingBag,
  Truck,
  Users,
  CreditCard,
  Wallet,
  DollarSign,
  BarChart3,
  Settings,
  Store,
  LogOut
} from 'lucide-react';
import { useApp, AppView } from '../../context/AppContext';

export const Sidebar: React.FC = () => {
  const { currentView, setCurrentView, business, cart, t, lang, logout } = useApp();
  const isAr = lang === 'ar';

  const groups: {
    title: string;
    items: { id: AppView; label: string; icon: React.FC<{ className?: string }>; badge?: number }[];
  }[] = [
    {
      title: isAr ? 'التشغيل اليومي' : 'Opérations',
      items: [
        { id: 'dashboard', label: t('navHome'), icon: LayoutDashboard },
        { id: 'pos', label: isAr ? 'نقطة البيع (POS)' : 'Caisse POS', icon: ShoppingCart, badge: cart.length },
        { id: 'sales', label: t('salesHistory'), icon: ShoppingBag },
        { id: 'deliveries', label: isAr ? 'تتبع التوصيل' : 'Suivi des Livraisons', icon: PackageCheck },
      ],
    },
    {
      title: isAr ? 'المخزون والشركاء' : 'Catalogue & Tiers',
      items: [
        { id: 'products', label: isAr ? 'السلع والمخزون' : 'Produits & Stock', icon: Package },
        { id: 'purchases', label: t('purchasesTitle'), icon: Truck },
        { id: 'customers', label: t('navCustomers'), icon: Users },
        { id: 'suppliers', label: t('suppliersTitle'), icon: Truck },
      ],
    },
    {
      title: isAr ? 'المالية والتقارير' : 'Finance & Analyse',
      items: [
        { id: 'debts', label: t('debtsTitle'), icon: CreditCard },
        { id: 'cash', label: t('cashTitle'), icon: Wallet },
        { id: 'expenses', label: t('expensesTitle'), icon: DollarSign },
        { id: 'reports', label: t('reportsTitle'), icon: BarChart3 },
      ],
    },
    {
      title: isAr ? 'الإدارة' : 'Administration',
      items: [
        { id: 'settings', label: t('settingsTitle'), icon: Settings },
      ],
    },
  ];

  return (
    <aside className="hidden lg:flex flex-col lg:w-56 xl:w-64 shrink-0 bg-white dark:bg-slate-900 border-e border-slate-200/80 dark:border-slate-800 h-screen sticky top-0 select-none">
      {/* Store Identity Header */}
      <div className="h-16 px-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setCurrentView('dashboard')}
          className="flex items-center gap-3 min-w-0 flex-1 text-start cursor-pointer group"
        >
          <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:bg-teal-700 transition-colors">
            <Store className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-black text-sm text-slate-900 dark:text-white truncate leading-tight">
              {business.name}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {business.city ? `${business.city} · ${business.currency}` : business.currency}
            </div>
          </div>
        </button>
      </div>

      {/* Primary POS Quick Action */}
      <div className="p-3.5 border-b border-slate-100 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => setCurrentView('pos')}
          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl font-bold text-xs transition-all cursor-pointer ${
            currentView === 'pos'
              ? 'bg-teal-700 text-white shadow-sm'
              : 'bg-teal-600 hover:bg-teal-700 text-white shadow-xs'
          }`}
        >
          <span className="flex items-center gap-2">
            <ShoppingCart className="w-4 h-4" />
            <span>{isAr ? 'فتح شاشة البيع POS' : 'Ouvrir la Caisse'}</span>
          </span>
          {cart.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-md bg-white/20 text-white text-[10px] font-mono tabular-nums">
              {cart.length}
            </span>
          )}
        </button>
      </div>

      {/* Scrollable Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-3 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500">
              {group.title}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive =
                currentView === item.id ||
                (item.id === 'products' && currentView === 'stock') ||
                (item.id === 'settings' && (currentView === 'users' || currentView === 'branches'));

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCurrentView(item.id)}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400 dark:text-slate-500'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-mono tabular-nums shrink-0">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Quiet Logout Action */}
      <div className="p-3 border-t border-slate-200/80 dark:border-slate-800">
        <button
          type="button"
          onClick={() => logout()}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>{isAr ? 'تسجيل الخروج' : 'Déconnexion'}</span>
        </button>
      </div>
    </aside>
  );
};
