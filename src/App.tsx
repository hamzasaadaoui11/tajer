import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Header } from './components/common/Header';
import { Sidebar } from './components/common/Sidebar';
import { BottomNav } from './components/common/BottomNav';
import { OnboardingView } from './components/onboarding/OnboardingView';
import { DashboardView } from './components/dashboard/DashboardView';
import { POSView } from './components/pos/POSView';
import { ProductsView } from './components/products/ProductsView';
import { DebtsView } from './components/debts/DebtsView';
import { CashView } from './components/cash/CashView';
import { ExpensesView } from './components/expenses/ExpensesView';
import { SalesView } from './components/sales/SalesView';
import { DeliveriesView } from './components/deliveries/DeliveriesView';
import { PurchasesView } from './components/purchases/PurchasesView';
import { ContactsView } from './components/contacts/ContactsView';
import { ReportsView } from './components/reports/ReportsView';
import { SettingsView } from './components/settings/SettingsView';
import { ReceiptModal } from './components/common/ReceiptModal';
import { PWAInstallPrompt } from './components/common/PWAInstallPrompt';
import { BarcodeScannerModal } from './components/common/BarcodeScannerModal';
import { SizePickerModal } from './components/common/SizePickerModal';
import { LoginView } from './components/auth/LoginView';
import { BlockedAccountView } from './components/auth/BlockedAccountView';
import { LandingPage } from './components/landing/LandingPage';
import { isAccountBlocked } from './services/accessControl';

const AppContent: React.FC = () => {
  const { 
    isAuthenticated, 
    isAuthChecking, 
    isOnboardingComplete, 
    currentView, 
    activeSaleReceipt,
    authEmail,
    user,
    lang,
    setLang
  } = useApp();

  const [showLogin, setShowLogin] = React.useState(false);

  if (isAuthChecking) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-slate-50 text-slate-800 gap-3 font-sans">
        <div className="w-10 h-10 border-3 border-teal-600 border-t-transparent rounded-full animate-spin" />
        <span className="text-xs text-slate-500 font-bold tracking-wide">
          {lang === 'ar' ? 'جاري التحقق من الحساب...' : 'Vérification de la session...'}
        </span>
      </div>
    );
  }

  if (!isAuthenticated) {
    if (showLogin) {
      return <LoginView onBackToLanding={() => setShowLogin(false)} />;
    }
    return <LandingPage onOpenLogin={() => setShowLogin(true)} lang={lang} setLang={setLang} />;
  }

  // Check if account is blocked (e.g. zozo@gmail.com unpaid subscription)
  const currentEmail = (authEmail || user?.email || '').trim().toLowerCase();
  if (isAccountBlocked(currentEmail)) {
    return <BlockedAccountView email={currentEmail} />;
  }

  if (!isOnboardingComplete) {
    return <OnboardingView />;
  }

  return (
    <div className="min-h-screen bg-[#FAFBFD] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex font-sans transition-colors duration-200">
      {/* Desktop Persistent Sidebar */}
      <Sidebar />

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Application Header */}
        <Header />

        {/* Main Body View */}
        <main
          className={`flex-1 w-full ${
            currentView === 'pos'
              ? 'overflow-y-auto pb-20 lg:pb-0 lg:overflow-hidden lg:h-[calc(100vh-4rem)]'
              : 'overflow-y-auto pb-20 lg:pb-6'
          }`}
        >
          {currentView === 'dashboard' && <DashboardView />}
          {currentView === 'pos' && <POSView />}
          {(currentView === 'products' || currentView === 'stock') && <ProductsView />}
          {currentView === 'debts' && <DebtsView />}
          {currentView === 'cash' && <CashView />}
          {currentView === 'expenses' && <ExpensesView />}
          {currentView === 'sales' && <SalesView />}
          {currentView === 'deliveries' && <DeliveriesView />}
          {currentView === 'purchases' && <PurchasesView />}
          {currentView === 'customers' && <ContactsView key="customers" initialType="customers" />}
          {currentView === 'suppliers' && <ContactsView key="suppliers" initialType="suppliers" />}
          {currentView === 'reports' && <ReportsView />}
          {(currentView === 'settings' || currentView === 'users' || currentView === 'branches') && <SettingsView />}
        </main>
      </div>

      {/* Bottom Sticky Mobile Navigation */}
      <BottomNav />

      {/* Thermal & WhatsApp Invoice Modal */}
      {activeSaleReceipt && <ReceiptModal />}

      {/* Global Barcode Scanner Modal */}
      <BarcodeScannerModal />

      {/* Product Size Selection Modal */}
      <SizePickerModal />
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}
