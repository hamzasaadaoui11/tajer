import React, { useState } from 'react';
import {
  Store,
  Bell,
  ChevronDown,
  Globe,
  Sun,
  Moon,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  RefreshCw,
  Wifi,
  WifiOff
} from 'lucide-react';
import { useApp, AppView } from '../../context/AppContext';
import { forceFullCleanUpdate } from '../../services/appUpdater';

export const Header: React.FC = () => {
  const {
    business,
    user,
    lang,
    setLang,
    t,
    isDark,
    setIsDark,
    notifications,
    unreadNotifsCount,
    markNotificationRead,
    markAllNotificationsRead,
    currentView,
    setCurrentView,
    logout,
    authEmail,
    isOnline,
    syncStatus,
    triggerSync
  } = useApp();

  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);

  const isAr = lang === 'ar';

  const getViewTitle = (view: AppView): string => {
    const map: Record<AppView, string> = {
      dashboard: isAr ? 'لوحة التحكم والملخص' : 'Tableau de bord',
      pos: isAr ? 'نقطة البيع السريعة (POS)' : 'Caisse POS',
      products: isAr ? 'إدارة السلع والمخزون' : 'Produits & Stock',
      stock: isAr ? 'جرد وتنبيهات المخزون' : 'Gestion du Stock',
      sales: t('salesHistory'),
      deliveries: isAr ? 'تتبع التوصيل والمرتجعات' : 'Suivi des Livraisons',
      purchases: t('purchasesTitle'),
      customers: t('navCustomers'),
      suppliers: t('suppliersTitle'),
      debts: t('debtsTitle'),
      cash: t('cashTitle'),
      expenses: t('expensesTitle'),
      reports: t('reportsTitle'),
      users: t('usersManagement'),
      branches: isAr ? 'الفروع' : 'Succursales',
      settings: t('settingsTitle'),
      onboarding: isAr ? 'إعداد المتجر' : 'Configuration',
    };
    return map[view] || business.name;
  };

  return (
    <header className="sticky top-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 transition-colors">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-full flex items-center justify-between gap-3">
        
        {/* Mobile Brand Lockup (< lg) */}
        <div className="flex lg:hidden items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setCurrentView('dashboard')}
            className="flex items-center gap-2 text-start min-w-0 group cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="font-black text-sm text-slate-900 dark:text-white truncate max-w-[140px]">
                {business.name}
              </h1>
              <div className="text-[11px] text-slate-400 truncate">
                {business.city ? `${business.city} · ${business.currency}` : business.currency}
              </div>
            </div>
          </button>
        </div>

        {/* Desktop Contextual Breadcrumb (lg+) */}
        <div className="hidden lg:flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-400 font-medium">
            <span className="truncate max-w-[180px]">{business.name}</span>
            <span aria-hidden="true">/</span>
          </div>
          <h1 className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
            {getViewTitle(currentView)}
          </h1>
        </div>

        {/* Action Controls Zone */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Cloud Sync Button */}
          <button
            type="button"
            onClick={() => triggerSync()}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
            title={isAr ? 'مزامنة البيانات الآن' : 'Synchroniser maintenant'}
          >
            {isOnline ? (
              <Wifi className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'text-amber-500' : 'text-emerald-600 dark:text-emerald-400'}`} />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-rose-500" />
            )}
            <span className="whitespace-nowrap">
              {!isOnline
                ? (isAr ? 'غير متصل' : 'Hors ligne')
                : syncStatus === 'syncing'
                ? (isAr ? 'جاري المزامنة' : 'Synchro...')
                : (isAr ? 'متزامن' : 'Synchronisé')}
            </span>
          </button>

          {/* Notifications Bell */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowNotifMenu(!showNotifMenu);
                setShowLangMenu(false);
                setShowUserMenu(false);
              }}
              className="relative p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title={t('notifications')}
            >
              <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
              {unreadNotifsCount > 0 && (
                <span className="absolute top-1 end-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-slate-900 tabular-nums">
                  {unreadNotifsCount > 9 ? '9+' : unreadNotifsCount}
                </span>
              )}
            </button>

            {showNotifMenu && (
              <div className="absolute top-full mt-2 end-0 w-72 sm:w-96 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 overflow-hidden z-50">
                <div className="p-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60">
                  <div className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                    <Bell className="w-4 h-4 text-teal-600" />
                    <span>{t('notifications')}</span>
                    {unreadNotifsCount > 0 && (
                      <span className="text-rose-600 dark:text-rose-400 tabular-nums">({unreadNotifsCount})</span>
                    )}
                  </div>
                  {unreadNotifsCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-xs text-teal-600 hover:text-teal-700 font-bold cursor-pointer"
                    >
                      {isAr ? 'تحديد الكل كمقروء' : 'Tout marquer lu'}
                    </button>
                  )}
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-slate-400 text-xs">
                      {isAr ? 'لا توجد إشعارات جديدة حالياً' : 'Aucune nouvelle notification'}
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => markNotificationRead(n.id)}
                        className={`p-3 text-xs transition cursor-pointer ${isAr ? 'text-right' : 'text-left'} ${
                          !n.read
                            ? 'bg-teal-50/50 dark:bg-teal-950/20 font-medium'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${n.type === 'LOW_STOCK' ? 'text-amber-500' : 'text-teal-500'}`} />
                          <div className="flex-1">
                            <div className="font-bold text-slate-900 dark:text-white mb-0.5">{n.title}</div>
                            <div className="text-slate-600 dark:text-slate-300 leading-relaxed">{n.message}</div>
                            <div className="text-[10px] text-slate-400 mt-1 font-mono tabular-nums">
                              {new Date(n.created_at).toLocaleTimeString(isAr ? 'ar-MA' : 'fr-FR', { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Language Switcher */}
          <div className="relative hidden sm:block">
            <button
              type="button"
              onClick={() => {
                setShowLangMenu(!showLangMenu);
                setShowNotifMenu(false);
                setShowUserMenu(false);
              }}
              className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title={t('language')}
            >
              <Globe className="w-5 h-5" />
            </button>
            {showLangMenu && (
              <div className="absolute top-full mt-2 end-0 w-36 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 p-1.5 z-50">
                <button
                  type="button"
                  onClick={() => { setLang('ar'); setShowLangMenu(false); }}
                  className={`w-full text-start px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between cursor-pointer ${
                    lang === 'ar' ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300' : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span>العربية</span>
                  {lang === 'ar' && <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />}
                </button>
                <button
                  type="button"
                  onClick={() => { setLang('fr'); setShowLangMenu(false); }}
                  className={`w-full text-start px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between cursor-pointer ${
                    lang === 'fr' ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300' : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span>Français</span>
                  {lang === 'fr' && <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />}
                </button>
              </div>
            )}
          </div>

          {/* Dark / Light Mode Toggle */}
          <button
            type="button"
            onClick={() => setIsDark(!isDark)}
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title={isAr ? 'تبديل المظهر' : 'Changer de thème'}
          >
            {isDark ? <Sun className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5" />}
          </button>

          {/* User Profile */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowUserMenu(!showUserMenu);
                setShowNotifMenu(false);
                setShowLangMenu(false);
              }}
              className="flex items-center gap-1.5 sm:gap-2 p-1 sm:p-1.5 sm:ps-2.5 sm:pe-2 rounded-xl border border-slate-200/80 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <div className="w-7 h-7 rounded-lg bg-teal-600 text-white flex items-center justify-center font-bold text-xs">
                {user.name.charAt(0)}
              </div>
              <span className="hidden sm:inline text-xs font-bold text-slate-800 dark:text-slate-200 max-w-24 truncate">
                {user.name.split(' ')[0]}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {showUserMenu && (
              <div className="absolute top-full mt-2 end-0 w-56 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 p-2 z-50">
                <div className="p-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="font-bold text-sm text-slate-900 dark:text-white truncate">{user.name}</div>
                  <div className="text-xs text-slate-500 truncate">{authEmail || user.email}</div>
                  <div className="mt-1 text-[11px] font-bold text-teal-600 dark:text-teal-400">
                    {user.role}
                  </div>
                </div>
                <div className="pt-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => { setCurrentView('settings'); setShowUserMenu(false); }}
                    className="w-full text-start px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                  >
                    <span>{t('settingsTitle')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCurrentView('users'); setShowUserMenu(false); }}
                    className="w-full text-start px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                  >
                    <span>{t('usersManagement')}</span>
                  </button>
                  <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowUserMenu(false);
                        forceFullCleanUpdate();
                      }}
                      className="w-full text-start px-3 py-2 rounded-lg text-xs font-semibold text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 flex items-center justify-between cursor-pointer"
                      title={isAr ? 'مسح الكاش وتحديث التطبيق لأحدث نسخة' : 'Actualiser et vider le cache'}
                    >
                      <span>{isAr ? 'تحديث التطبيق وتنظيف الكاش' : 'Mettre à jour & vider cache'}</span>
                      <RefreshCw className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowUserMenu(false);
                        logout();
                      }}
                      className="w-full text-start px-3 py-2 rounded-lg text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-between cursor-pointer"
                    >
                      <span>{isAr ? 'تسجيل الخروج' : 'Se déconnecter'}</span>
                      <LogOut className="w-3.5 h-3.5 text-red-500" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
