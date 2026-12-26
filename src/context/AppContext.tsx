import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Business,
  Branch,
  User,
  SaleItem,
  Customer,
  Sale,
  PrintSettings,
  NotificationItem,
  ProductSize
} from '../types';
import { translations, Language, formatMAD } from '../i18n/locales';
import { db } from '../services/db';
import { getSupabase, isSupabaseConfigured } from '../services/supabase';
import { syncEngine } from '../services/sync';
import { decodeSizesFromDescription, getCartLineKey, sumSizesStock } from '../utils/productSizes';
import {
  bluetoothScannerService,
  BtScannerStatus,
  ConnectDouchetteResult,
} from '../services/bluetoothScanner';

export type BarcodeScanMode = 'camera' | 'douchette';

export type AppView = 
  | 'dashboard' 
  | 'pos' 
  | 'products' 
  | 'stock' 
  | 'sales' 
  | 'deliveries'
  | 'purchases' 
  | 'customers' 
  | 'suppliers' 
  | 'debts' 
  | 'expenses' 
  | 'cash' 
  | 'reports' 
  | 'users' 
  | 'branches' 
  | 'settings'
  | 'onboarding';

export interface CartItem extends SaleItem {
  max_stock: number;
}

export interface CartProductInput {
  id: string;
  name: string;
  barcode: string;
  sale_price: number;
  purchase_price: number;
  current_stock: number;
  tax_rate?: number;
  sizes?: ProductSize[];
  unit?: string;
}

interface AppContextType {
  // Navigation & View
  currentView: AppView;
  setCurrentView: (view: AppView) => void;
  
  // Entities
  business: Business;
  setBusiness: (biz: Business) => void;
  updateBusiness: (bizData: Partial<Business>) => Promise<{ success: boolean; error?: string }> | void;
  branch: Branch;
  setBranch: (branch: Branch) => void;
  user: User;
  setUser: (user: User) => void;
  switchUser: (u: User) => void;
  branches: Branch[];

  // Localization & Theme
  lang: Language;
  setLang: (lang: Language) => void;
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: keyof typeof translations.ar) => string;
  formatCurrency: (amount: number) => string;
  isDark: boolean;
  setIsDark: (dark: boolean) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;

  // Onboarding
  isOnboardingComplete: boolean;
  completeOnboarding: (bizData: Partial<Business>, userData?: Partial<User>) => void;

  // Authentication & Supabase User
  isAuthenticated: boolean;
  isAuthChecking: boolean;
  authEmail: string;
  loginWithSupabase: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  loginOfflineDemo: () => void;
  logout: () => Promise<void>;
  updatePassword: (newPassword: string, currentPassword?: string) => Promise<{ success: boolean; error?: string }>;

  // Offline & Sync
  isOnline: boolean;
  syncStatus: 'synced' | 'syncing' | 'offline';
  triggerSync: () => void;

  // Notifications
  notifications: NotificationItem[];
  unreadNotifsCount: number;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  // POS State
  cart: CartItem[];
  addToCart: (product: CartProductInput, size?: string) => void;
  removeFromCart: (productId: string, size?: string) => void;
  updateCartQty: (productId: string, quantity: number, size?: string) => void;
  updateCartPrice: (productId: string, unitPrice: number, size?: string) => void;
  updateCartDiscount: (productId: string, discount: number, size?: string) => void;
  pendingSizeProduct: CartProductInput | null;
  setPendingSizeProduct: (product: CartProductInput | null) => void;
  cartDiscount: number;
  setCartDiscount: (discount: number) => void;
  cartCustomer: Customer | null;
  setCartCustomer: (customer: Customer | null) => void;
  clearCart: () => void;
  cartTotals: {
    subtotal: number;
    discount: number;
    taxTotal: number;
    total: number;
  };

  // Modals & Triggers
  activeSaleReceipt: Sale | null;
  setActiveSaleReceipt: (sale: Sale | null) => void;
  isBarcodeScannerOpen: boolean;
  setIsBarcodeScannerOpen: (open: boolean) => void;
  barcodeScanTarget: 'pos' | 'product_search' | 'stock_check' | 'custom';
  setBarcodeScanTarget: (target: 'pos' | 'product_search' | 'stock_check' | 'custom') => void;
  barcodeScanCallback: ((code: string) => void) | null;
  setBarcodeScanCallback: (cb: ((code: string) => void) | null) => void;
  openBarcodeScanner: (target?: 'pos' | 'product_search' | 'stock_check' | 'custom', callback?: (code: string) => void) => void;
  preferredScanMode: BarcodeScanMode;
  setPreferredScanMode: (mode: BarcodeScanMode) => void;
  btScannerStatus: BtScannerStatus;
  connectBtScanner: () => Promise<ConnectDouchetteResult>;
  disconnectBtScanner: () => void;

  // Print settings
  printSettings: PrintSettings;
  updatePrintSettings: (settings: PrintSettings) => void;

  // Data Refresh Trigger
  dataVersion: number;
  refreshData: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Concurrency guard to avoid onAuthStateChange and loginWithSupabase colliding
  const isManualLoggingInRef = useRef<boolean>(false);
  const isDemoModeRef = useRef<boolean>(false);

  // 1. Initial State from DB
  const [initData] = useState(() => db.initialize());
  const [business, setBusinessState] = useState<Business>(initData.business);
  const [branch, setBranchState] = useState<Branch>(initData.branch);
  const [user, setUserState] = useState<User>(initData.user);

  // 1.1 Supabase Authentication State (declared first to avoid Temporal Dead Zone reference errors in routing hooks)
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const [authEmail, setAuthEmail] = useState<string>('');

  const [isOnboardingComplete, setIsOnboardingComplete] = useState<boolean>(() => {
    return db.isOnboardingComplete();
  });

  const [lang, setLangState] = useState<Language>('ar');

  const [isDark, setIsDarkState] = useState<boolean>(false);

  const [preferredScanMode, setPreferredScanModeState] = useState<BarcodeScanMode>('camera');
  const [btScannerStatus, setBtScannerStatus] = useState<BtScannerStatus>(() => bluetoothScannerService.getStatus());

  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline'>(
    navigator.onLine ? 'synced' : 'offline'
  );

  // Synchronize state with URL hash
  const parseHash = (): AppView => {
    const hash = window.location.hash.replace(/^#\/?/, '');
    const validViews: AppView[] = [
      'dashboard', 'pos', 'products', 'stock', 'sales', 'deliveries', 'purchases',
      'customers', 'suppliers', 'debts', 'expenses', 'cash', 'reports',
      'users', 'branches', 'settings', 'onboarding'
    ];
    if (validViews.includes(hash as AppView)) {
      return hash as AppView;
    }
    return 'dashboard';
  };

  const [currentView, setCurrentView] = useState<AppView>(() => {
    if (!db.isOnboardingComplete()) {
      return 'onboarding';
    }
    return parseHash();
  });

  // Sync state changes to URL Hash
  useEffect(() => {
    if (isAuthenticated) {
      if (currentView === 'onboarding') {
        window.location.hash = '';
      } else {
        window.location.hash = `/${currentView}`;
      }
    }
  }, [currentView, isAuthenticated]);

  // Listen to browser Back/Forward navigation (hashchange)
  useEffect(() => {
    const handleHashChange = () => {
      if (!isAuthenticated) return;
      if (!db.isOnboardingComplete()) {
        setCurrentView('onboarding');
        return;
      }
      const view = parseHash();
      if (view !== currentView) {
        setCurrentView(view);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [currentView, isAuthenticated]);

  const [dataVersion, setDataVersion] = useState<number>(1);

  // Reactive listener: whenever syncEngine pushes or pulls data, automatically bump dataVersion across all views
  useEffect(() => {
    const unsub = syncEngine.onSyncComplete(() => {
      setDataVersion(v => v + 1);
    });
    return unsub;
  }, []);

  // Helper to check onboarding across local device AND cloud (Supabase metadata and businesses table)
  const resolveOnboardingStatusAndRestore = async (
    userId: string,
    userMetadata?: any,
    userEmail?: string
  ): Promise<{ completed: boolean; restoredBusiness?: Business }> => {
    // 1. Query Supabase 'businesses' table directly in the cloud first to get the authoritative store
    const supabase = getSupabase();
    if (supabase) {
      try {
        const cleanEmail = (userEmail || '').trim().toLowerCase();
        let query = supabase.from('businesses').select('*').order('created_at', { ascending: false });
        if (cleanEmail) {
          query = query.or(`id.eq.${userId},id.eq.biz-${userId.substring(0, 8)},email.eq.${cleanEmail}`);
        } else {
          query = query.or(`id.eq.${userId},id.eq.biz-${userId.substring(0, 8)}`);
        }
        const { data: bizList, error } = await query;
        let remoteBiz = null;

        if (!error && bizList && bizList.length > 0) {
          if (bizList.length === 1) {
            remoteBiz = bizList[0];
          } else {
            // Find the active business that actually contains products in the cloud
            for (const b of bizList) {
              const { data: pCheck } = await supabase.from('products').select('id').eq('business_id', b.id).limit(1);
              if (pCheck && pCheck.length > 0) {
                remoteBiz = b;
                break;
              }
            }
            if (!remoteBiz) {
              remoteBiz = bizList[0];
            }
          }
        }

        // If bizList was empty or had no products, check if products exist under candidateBiz
        if (!remoteBiz) {
          const candidateBiz = [userId, `biz-${userId.substring(0, 8)}`];
          const { data: pCheck } = await supabase.from('products').select('business_id').in('business_id', candidateBiz).limit(1);
          if (pCheck && pCheck.length > 0 && pCheck[0].business_id) {
            const { data: foundBiz } = await supabase.from('businesses').select('*').eq('id', pCheck[0].business_id).maybeSingle();
            if (foundBiz) {
              remoteBiz = foundBiz;
            }
          }
        }

        // Additional recovery for legacy businesses created with email: null
        if (!remoteBiz && cleanEmail) {
          const emailPrefix = cleanEmail.split('@')[0].trim();
          if (emailPrefix && emailPrefix.length >= 4) {
            const { data: matchedBiz } = await supabase
              .from('businesses')
              .select('*')
              .is('email', null)
              .ilike('name', `%${emailPrefix}%`)
              .limit(1);
            if (matchedBiz && matchedBiz.length > 0) {
              remoteBiz = matchedBiz[0];
            }
          }
        }

        if (remoteBiz && !remoteBiz.email && cleanEmail) {
          supabase.from('businesses').update({ email: cleanEmail }).eq('id', remoteBiz.id).then(() => {});
        }

        if (!error && remoteBiz) {
          const localBiz = db.getBusiness(remoteBiz.id) || db.get<Business>('businesses')[0];
          const finalName = (localBiz?.name && localBiz.name.trim() && !localBiz.name.includes('@'))
            ? localBiz.name
            : ((remoteBiz.name && remoteBiz.name.trim() && !remoteBiz.name.includes('@') && !remoteBiz.name.startsWith('متجر')) 
                ? remoteBiz.name 
                : (localBiz?.name || ''));

          const finalActivity = localBiz?.activity || (remoteBiz.activity !== 'general_store' ? remoteBiz.activity : '') || '';
          const finalPhone = localBiz?.phone || remoteBiz.phone || '';
          const finalAddress = localBiz?.address || remoteBiz.address || '';
          const finalCity = localBiz?.city || remoteBiz.city || '';

          const finalLogo = localBiz?.logo || remoteBiz.logo || '';
          const finalStamp = (remoteBiz.stamp && remoteBiz.stamp !== 'DISABLED')
            ? remoteBiz.stamp
            : (remoteBiz.stamp === 'DISABLED' ? '' : (localBiz?.stamp === 'DISABLED' ? '' : (localBiz?.stamp || '')));
          const finalStampEnabled = remoteBiz.stamp === 'DISABLED'
            ? false
            : (remoteBiz.stamp_enabled ?? (localBiz?.stampEnabled ?? true));

          const finalInvoiceColor = (localBiz?.invoiceColor && localBiz.invoiceColor.trim())
            ? localBiz.invoiceColor
            : ((remoteBiz.invoice_color && remoteBiz.invoice_color.trim()) ? remoteBiz.invoice_color : '#C02626');

          const finalLogoSize = Number(localBiz?.logoSize ?? remoteBiz.logo_size ?? 85);

          const restored: Business = {
            id: remoteBiz.id,
            name: finalName,
            activity: finalActivity,
            currency: remoteBiz.currency || 'MAD',
            phone: finalPhone,
            address: finalAddress,
            city: finalCity,
            ice: localBiz?.ice || remoteBiz.ice || '',
            ifNumber: localBiz?.ifNumber || remoteBiz.if_number || '',
            rc: localBiz?.rc || remoteBiz.rc || '',
            patente: localBiz?.patente || remoteBiz.patente || '',
            cnss: localBiz?.cnss || remoteBiz.cnss || '',
            logo: finalLogo,
            logoSize: finalLogoSize,
            stamp: finalStamp,
            stampEnabled: finalStampEnabled,
            invoiceColor: finalInvoiceColor,
            amountInWordsEnabled: remoteBiz.amount_in_words_enabled !== undefined 
              ? (remoteBiz.amount_in_words_enabled ?? true) 
              : (localBiz?.amountInWordsEnabled ?? true),
            receiptFooter: localBiz?.receiptFooter || remoteBiz.receipt_footer || '',
            a4Footer: localBiz?.a4Footer || remoteBiz.a4_footer || '',
            bankInfo: localBiz?.bankInfo || remoteBiz.bank_info || '',
            capital: localBiz?.capital || remoteBiz.capital || '',
            email: remoteBiz.email || cleanEmail || '',
            taxEnabled: localBiz?.taxEnabled ?? (remoteBiz.tax_enabled ?? false),
            defaultTaxRate: Number(localBiz?.defaultTaxRate ?? remoteBiz.default_tax_rate ?? 20),
            scanMode:
              userMetadata?.scan_mode === 'douchette' || userMetadata?.scan_mode === 'camera'
                ? userMetadata.scan_mode
                : (remoteBiz.scan_mode === 'douchette' || remoteBiz.scan_mode === 'camera'
                    ? remoteBiz.scan_mode
                    : localBiz?.scanMode || 'camera'),
            btScannerName:
              userMetadata?.bt_scanner_name ?? remoteBiz.bt_scanner_name ?? localBiz?.btScannerName ?? '',
            created_at: remoteBiz.created_at || new Date().toISOString(),
            updated_at: remoteBiz.updated_at || new Date().toISOString(),
          };

          if (restored.scanMode === 'douchette' || restored.scanMode === 'camera') {
            setPreferredScanModeState(restored.scanMode);
          }
          if (restored.btScannerName) {
            bluetoothScannerService.setSavedDeviceName(restored.btScannerName);
          }

          db.saveBusiness(restored);
          // If local had a logo, stamp, or invoiceColor that was not in Supabase yet, push it up to Supabase immediately
          if (
            (!remoteBiz.logo && finalLogo) || 
            (!remoteBiz.stamp && finalStamp) ||
            (!remoteBiz.invoice_color && finalInvoiceColor && finalInvoiceColor !== '#C02626')
          ) {
            syncEngine.saveBusinessEverywhere(restored).catch(() => {});
          }

          db.setOnboardingComplete(true);

          // Preserve existing local tables; only initialize if empty
          if (db.get('products').length === 0) db.set('products', []);
          if (db.get('categories').length === 0) db.set('categories', []);
          if (db.get('cash_transactions').length === 0) db.set('cash_transactions', []);
          if (db.get('suppliers').length === 0) db.set('suppliers', []);
          if (db.get('customers').length === 0) db.set('customers', []);

          // Restore branches if any
          try {
            const { data: remoteBranches } = await supabase
              .from('branches')
              .select('*')
              .eq('business_id', restored.id);
            if (remoteBranches && remoteBranches.length > 0) {
              for (const rb of remoteBranches) {
                db.addBranch({
                  id: rb.id,
                  business_id: rb.business_id,
                  name: rb.name,
                  city: rb.city || '',
                  address: rb.address || '',
                  phone: rb.phone || '',
                  is_main: rb.is_main ?? true,
                  created_at: rb.created_at,
                });
              }
            }
          } catch {}

          return { completed: true, restoredBusiness: restored };
        }

        // If no business row yet, check if there are existing products in cloud
        const candidateBiz = [userId, `biz-${userId.substring(0, 8)}`];
        const { data: cloudProds } = await supabase
          .from('products')
          .select('id, business_id')
          .in('business_id', candidateBiz)
          .limit(1);

        if (cloudProds && cloudProds.length > 0) {
          db.setOnboardingComplete(true);
          syncEngine.syncAll().catch(() => {});
          return { completed: true };
        }
      } catch (e) {
        console.warn('Error resolving cloud onboarding status:', e);
      }
    }

    // 2. Fallback to local storage if marked complete
    if (db.isOnboardingComplete()) {
      return { completed: true };
    }

    // 3. Check Supabase Auth user_metadata
    const hasMetadataFlag = !!userMetadata?.onboarding_completed;
    if (hasMetadataFlag) {
      db.setOnboardingComplete(true);
      syncEngine.syncAll().catch(e => console.warn('Sync on metadata hit notice:', e));
      return { completed: true };
    }

    // 4. Authenticated users with email and password are valid store owners
    if (userId && userEmail) {
      db.setOnboardingComplete(true);
      return { completed: true };
    }

    return { completed: false };
  };

  // Check Supabase session on app mount
  useEffect(() => {
    let isMounted = true;

    const checkSession = async () => {
      setIsAuthChecking(true);
      const supabase = getSupabase();
      if (supabase) {
        try {
          const { data: { session }, error } = await supabase.auth.getSession();
          if (!error && session?.user) {
            if (isMounted) {
              db.setTenantId(session.user.id);
              const tenantInit = db.initialize({
                id: session.user.id,
                email: session.user.email,
                name: session.user.user_metadata?.name || session.user.user_metadata?.full_name,
              });
              setBranchState(tenantInit.branch);
              setUserState(tenantInit.user);
              setAuthEmail(session.user.email || '');

              if (session.user.user_metadata?.lang === 'fr' || session.user.user_metadata?.lang === 'ar') {
                setLangState(session.user.user_metadata.lang);
              }
              if (session.user.user_metadata?.theme === 'dark' || session.user.user_metadata?.theme === 'light') {
                setIsDarkState(session.user.user_metadata.theme === 'dark');
              }
              if (session.user.user_metadata?.scan_mode === 'douchette' || session.user.user_metadata?.scan_mode === 'camera') {
                setPreferredScanModeState(session.user.user_metadata.scan_mode);
              }
              if (session.user.user_metadata?.bt_scanner_name) {
                bluetoothScannerService.setSavedDeviceName(String(session.user.user_metadata.bt_scanner_name));
              }

              // Check if account already completed onboarding in cloud/previous device
              const res = await resolveOnboardingStatusAndRestore(session.user.id, session.user.user_metadata, session.user.email);
              if (res.restoredBusiness) {
                setBusinessState(res.restoredBusiness);
              } else {
                setBusinessState(tenantInit.business);
              }

              // Purge any unwanted mock demo contacts
              db.cleanupDemoContacts(res.restoredBusiness?.id || tenantInit.business.id);

              if (isMounted) {
                setIsOnboardingComplete(res.completed);
                setIsAuthenticated(true);
                const targetHashView = parseHash();
                setCurrentView(res.completed ? (targetHashView === 'onboarding' ? 'dashboard' : targetHashView) : 'onboarding');

                // Direct online database synchronization before unveiling the view
                try {
                  const targetBizId = res.restoredBusiness?.id || tenantInit.business.id;
                  await syncEngine.pullProductsDirectly(targetBizId);
                  await Promise.race([
                    syncEngine.syncAll(),
                    new Promise(resolve => setTimeout(resolve, 12000))
                  ]);
                } catch (e) {
                  console.warn('Initial online sync notice:', e);
                }

                if (isMounted) {
                  setDataVersion(v => v + 1);
                  setIsAuthChecking(false);
                  return;
                }
              }
            }
          }
        } catch (err) {
          console.warn('Session verification notice:', err);
        }
      }

      if (isMounted) {
        setIsAuthenticated(false);
        setIsAuthChecking(false);
      }
    };

    checkSession();

    // Listen to Supabase auth events
    const supabase = getSupabase();
    if (supabase) {
      const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (event === 'SIGNED_IN' && session?.user) {
          // If manual loginWithSupabase is currently running, skip to avoid double execution and memory spikes
          if (isManualLoggingInRef.current) return;

          db.setTenantId(session.user.id);
          const tenantInit = db.initialize({
            id: session.user.id,
            email: session.user.email,
            name: session.user.user_metadata?.name || session.user.user_metadata?.full_name,
          });
          setBranchState(tenantInit.branch);
          setUserState(tenantInit.user);
          setAuthEmail(session.user.email || '');
          if (session.user.user_metadata?.lang === 'fr' || session.user.user_metadata?.lang === 'ar') {
            setLangState(session.user.user_metadata.lang);
          }
          if (session.user.user_metadata?.theme === 'dark' || session.user.user_metadata?.theme === 'light') {
            setIsDarkState(session.user.user_metadata.theme === 'dark');
          }
          if (session.user.user_metadata?.scan_mode === 'douchette' || session.user.user_metadata?.scan_mode === 'camera') {
            setPreferredScanModeState(session.user.user_metadata.scan_mode);
          }
          if (session.user.user_metadata?.bt_scanner_name) {
            bluetoothScannerService.setSavedDeviceName(String(session.user.user_metadata.bt_scanner_name));
          }

          const res = await resolveOnboardingStatusAndRestore(session.user.id, session.user.user_metadata, session.user.email);
          if (res.restoredBusiness) {
            setBusinessState(res.restoredBusiness);
          } else {
            setBusinessState(tenantInit.business);
          }
          db.cleanupDemoContacts(res.restoredBusiness?.id || tenantInit.business.id);
          db.migrateGuestDataTo(session.user.id, res.restoredBusiness?.id || tenantInit.business.id);
          setIsOnboardingComplete(res.completed);
          setIsAuthenticated(true);
          const targetHashView = parseHash();
          setCurrentView(res.completed ? (targetHashView === 'onboarding' ? 'dashboard' : targetHashView) : 'onboarding');
          try {
            const targetBizId = res.restoredBusiness?.id || tenantInit.business.id;
            await syncEngine.pullProductsDirectly(targetBizId);
            await Promise.race([
              syncEngine.syncAll(),
              new Promise(resolve => setTimeout(resolve, 12000))
            ]);
          } catch {}
          setDataVersion(v => v + 1);
        } else if (event === 'SIGNED_OUT') {
          isDemoModeRef.current = false;
          db.clearTenantMemory();
          setIsAuthenticated(false);
          setIsOnboardingComplete(false);
          setAuthEmail('');
        }
      });

      return () => {
        isMounted = false;
        subscription.unsubscribe();
      };
    }

    return () => {
      isMounted = false;
    };
  }, []);

  const loginWithSupabase = async (email: string, pass: string): Promise<{ success: boolean; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return { 
        success: false, 
        error: lang === 'ar' ? 'تعذر الاتصال بالخادم. يرجى التحقق من الاتصال بالإنترنت.' : 'Connexion au serveur impossible. Vérifiez votre connexion internet.' 
      };
    }

    isManualLoggingInRef.current = true;
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: pass,
      });

      if (error) {
        let msg = lang === 'ar' ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' : 'Email ou mot de passe incorrect.';
        if (!error.message?.toLowerCase().includes('invalid login credentials')) {
          msg = error.message;
        }
        return { success: false, error: msg };
      }

      if (data.user) {
        isDemoModeRef.current = false;
        db.setTenantId(data.user.id);
        const tenantInit = db.initialize({
          id: data.user.id,
          email: data.user.email,
          name: data.user.user_metadata?.name || data.user.user_metadata?.full_name,
        });
        setBranchState(tenantInit.branch);
        setUserState(tenantInit.user);
        setAuthEmail(data.user.email || '');
        if (data.user.user_metadata?.lang === 'fr' || data.user.user_metadata?.lang === 'ar') {
          setLangState(data.user.user_metadata.lang);
        }
        if (data.user.user_metadata?.theme === 'dark' || data.user.user_metadata?.theme === 'light') {
          setIsDarkState(data.user.user_metadata.theme === 'dark');
        }
        if (data.user.user_metadata?.scan_mode === 'douchette' || data.user.user_metadata?.scan_mode === 'camera') {
          setPreferredScanModeState(data.user.user_metadata.scan_mode);
        }
        if (data.user.user_metadata?.bt_scanner_name) {
          bluetoothScannerService.setSavedDeviceName(String(data.user.user_metadata.bt_scanner_name));
        }

        // Resolve onboarding from cloud to see if this account already finished on PC or another phone
        const res = await resolveOnboardingStatusAndRestore(data.user.id, data.user.user_metadata, data.user.email);
        if (res.restoredBusiness) {
          setBusinessState(res.restoredBusiness);
        } else {
          setBusinessState(tenantInit.business);
        }
        db.cleanupDemoContacts(res.restoredBusiness?.id || tenantInit.business.id);
        db.migrateGuestDataTo(data.user.id, res.restoredBusiness?.id || tenantInit.business.id);

        setIsOnboardingComplete(res.completed);
        setIsAuthenticated(true);
        setCurrentView(res.completed ? 'dashboard' : 'onboarding');

        // Await online database synchronization before concluding login so products are ready
        try {
          const targetBizId = res.restoredBusiness?.id || tenantInit.business.id;
          await syncEngine.pullProductsDirectly(targetBizId);
          await Promise.race([
            syncEngine.syncAll(),
            new Promise(resolve => setTimeout(resolve, 12000))
          ]);
        } catch (e) {
          console.warn('Login sync notice:', e);
        }
        setDataVersion(v => v + 1);
        return { success: true };
      }

      return { success: false, error: lang === 'ar' ? 'فشل تسجيل الدخول' : 'Échec de connexion' };
    } catch (err: any) {
      return { success: false, error: err?.message || (lang === 'ar' ? 'حدث خطأ غير متوقع' : 'Une erreur est survenue') };
    } finally {
      isManualLoggingInRef.current = false;
    }
  };

  const loginOfflineDemo = () => {
    isDemoModeRef.current = true;
    db.setTenantId('demo');
    const demoInit = db.initialize();
    setBusinessState(demoInit.business);
    setBranchState(demoInit.branch);
    setUserState(demoInit.user);
    setAuthEmail('demo@tajer.ma');
    setIsAuthenticated(true);
    setCurrentView('dashboard');
  };

  const logout = async () => {
    isDemoModeRef.current = false;
    const supabase = getSupabase();
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.warn('Sign out error:', e);
      }
    }
    db.clearTenantMemory();
    setCart([]);
    setCartCustomer(null);
    setCartDiscount(0);
    setIsOnboardingComplete(false);
    setIsAuthenticated(false);
    setAuthEmail('');
    setCurrentView('dashboard');
    if (typeof window !== 'undefined') {
      window.location.hash = '';
    }
  };

  const updatePassword = async (
    newPassword: string, 
    currentPassword?: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (isDemoModeRef.current) {
      return { success: true };
    }

    const supabase = getSupabase();
    if (!supabase) {
      return {
        success: false,
        error: lang === 'ar' ? 'تعذر الاتصال بالسيرفر. يرجى التأكد من الاتصال بالإنترنت.' : 'Connexion au serveur impossible. Vérifiez votre connexion internet.',
      };
    }

    try {
      // If current password provided and user has email, verify current password first
      if (currentPassword && authEmail) {
        const { error: verifyErr } = await supabase.auth.signInWithPassword({
          email: authEmail.trim(),
          password: currentPassword,
        });

        if (verifyErr) {
          return {
            success: false,
            error: lang === 'ar' ? 'كلمة المرور الحالية غير صحيحة.' : 'Le mot de passe actuel est incorrect.',
          };
        }
      }

      // Update password in Supabase Auth
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        let msg = error.message;
        if (msg.toLowerCase().includes('password should be at least')) {
          msg = lang === 'ar' ? 'يجب أن تحتوي كلمة المرور على 6 أحرف على الأقل.' : 'Le mot de passe doit comporter au moins 6 caractères.';
        }
        return { success: false, error: msg };
      }

      return { success: true };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || (lang === 'ar' ? 'حدث خطأ أثناء تحديث كلمة المرور.' : 'Une erreur est survenue.'),
      };
    }
  };

  // 2. Localization and Online Status (moved to top of provider)

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setSyncStatus('syncing');
      setTimeout(() => setSyncStatus('synced'), 1200);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const triggerSync = useCallback(async () => {
    setSyncStatus('syncing');
    try {
      const res = await syncEngine.syncAll();
      if (res.success) {
        setSyncStatus('synced');
        setDataVersion(v => v + 1);
        if (res.processed > 0) {
          alert(lang === 'ar' ? `تمت المزامنة بنجاح! تم تحديث ${res.processed} من العمليات والسلع.` : `Mise à jour réussie ! ${res.processed} éléments synchronisés.`);
        }
      } else {
        setSyncStatus(navigator.onLine ? 'synced' : 'offline');
        const fatalErrors = (res.errors || []).filter(
          err => !err.includes('المزامنة جارية') && !err.includes('Synchronisation en cours')
        );
        if (fatalErrors.length > 0) {
          console.error('Sync errors:', fatalErrors);
          alert(
            (lang === 'ar' ? 'فشلت المزامنة بسبب الأخطاء التالية من Supabase (غالباً RLS أو جداول ناقصة):\n\n' : 'Échec de synchronisation (Erreurs Supabase/RLS) :\n\n') + 
            fatalErrors.join('\n')
          );
        }
      }
    } catch (e: any) {
      setSyncStatus(navigator.onLine ? 'synced' : 'offline');
      alert('Error: ' + (e?.message || e));
    }
  }, [lang]);

  // Continuous Auto-Sync: Runs periodically and on app resume/focus
  useEffect(() => {
    if (!isAuthenticated) return;

    // Debounced sync runner to avoid hammering Supabase or stacking calls
    let lastSyncTime = 0;
    const runDebouncedSync = () => {
      const now = Date.now();
      if (now - lastSyncTime < 15000) return; // 15-second minimum cooldown
      lastSyncTime = now;
      if (navigator.onLine) {
        syncEngine.syncAll().then(res => {
          if (res.success && res.processed > 0) setDataVersion(v => v + 1);
        }).catch(() => {});
      }
    };

    // 1. Initial cleanup and sync after login
    db.cleanupDemoContacts(business.id);
    syncEngine.syncAll().then(res => {
      db.cleanupDemoContacts(business.id);
      if (res.success || res.processed > 0) setDataVersion(v => v + 1);
    }).catch(() => {});

    // 2. Gentle safety sync every 5 minutes (reduced from aggressive 10s to prevent Supabase Egress spike)
    const interval = setInterval(() => {
      runDebouncedSync();
    }, 300000);

    // 3. Sync on app focus / tab resume (throttled to at least 60 seconds)
    const handleResumeOrFocus = () => {
      const now = Date.now();
      if (now - lastSyncTime >= 60000) {
        runDebouncedSync();
      }
    };

    window.addEventListener('focus', handleResumeOrFocus);
    window.addEventListener('online', handleResumeOrFocus);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleResumeOrFocus();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // 4. Realtime subscription: Direct local state updates without triggering re-upload cascades
    const supabase = getSupabase();
    let realtimeChannel: any = null;
    let rtDebounceTimer: any = null;
    const triggerDebouncedDataUpdate = () => {
      if (rtDebounceTimer) clearTimeout(rtDebounceTimer);
      rtDebounceTimer = setTimeout(() => {
        setDataVersion(v => v + 1);
      }, 150);
    };

    if (supabase && isSupabaseConfigured()) {
      try {
        realtimeChannel = supabase
          .channel('tajer_realtime_db')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'products' },
            (payload: any) => {
              if (payload.eventType === 'DELETE') {
                const deletedId = payload.old?.id;
                if (deletedId && db.getProductById(deletedId)) {
                  db.removeProductLocally(deletedId);
                  triggerDebouncedDataUpdate();
                }
              } else if (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT') {
                const p = payload.new;
                const isOurBiz = p && (
                  p.business_id === business.id || 
                  p.business_id === db.getTenantId() ||
                  (business.id.startsWith('biz-') && p.business_id === business.id.replace('biz-', ''))
                );
                if (isOurBiz) {
                  if (p.is_active === false) {
                    db.removeProductLocally(p.id);
                  } else {
                    const decoded = decodeSizesFromDescription(p.description);
                    db.saveProduct({
                      id: p.id,
                      business_id: p.business_id || business.id,
                      branch_id: p.branch_id || branch.id,
                      category_id: p.category_id,
                      barcode: p.barcode || '',
                      sku: p.sku || '',
                      name: p.name,
                      description: p.description,
                      sizes: decoded.sizes,
                      purchase_price: Number(p.purchase_price || 0),
                      sale_price: Number(p.sale_price || 0),
                      wholesale_price: p.wholesale_price ? Number(p.wholesale_price) : undefined,
                      current_stock: decoded.sizes && decoded.sizes.length > 0 ? sumSizesStock(decoded.sizes) : Number(p.current_stock || 0),
                      min_stock: Number(p.min_stock || 0),
                      unit: p.unit || 'قطعة',
                      tax_rate: Number(p.tax_rate ?? 20),
                      is_active: p.is_active !== false,
                      image_url: p.image_url,
                      created_at: p.created_at || new Date().toISOString(),
                      updated_at: p.updated_at || new Date().toISOString(),
                    }, 'مزامنة السحابة', true);
                  }
                  triggerDebouncedDataUpdate();
                }
              }
            }
          )
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'deleted_records' },
            (payload: any) => {
              if (payload.new) {
                const { table_name, record_id, business_id } = payload.new;
                const isOurBiz = !business_id || business_id === business.id || business_id === db.getTenantId();
                if (!isOurBiz) return;

                if (table_name === 'products') {
                  db.removeProductLocally(record_id);
                } else if (table_name === 'categories') {
                  db.removeCategoryLocally(record_id);
                } else if (table_name === 'customers') {
                  db.removeCustomerLocally(record_id);
                } else if (table_name === 'suppliers') {
                  db.removeSupplierLocally(record_id);
                }
                triggerDebouncedDataUpdate();
              }
            }
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'categories' },
            (payload: any) => {
              if (payload.eventType === 'DELETE' && payload.old?.id) {
                db.removeCategoryLocally(payload.old.id);
                setDataVersion(v => v + 1);
              } else if (payload.new && payload.new.business_id === business.id) {
                const c = payload.new;
                db.saveCategory({
                  id: c.id,
                  business_id: c.business_id,
                  name: c.name,
                  color: c.color || '#0d9488',
                  icon: c.icon || 'tag',
                  created_at: c.created_at || new Date().toISOString(),
                });
                setDataVersion(v => v + 1);
              }
            }
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'customers' },
            (payload: any) => {
              if (payload.eventType === 'DELETE' && payload.old?.id) {
                db.removeCustomerLocally(payload.old.id);
                setDataVersion(v => v + 1);
              } else if (payload.new && payload.new.business_id === business.id) {
                const c = payload.new;
                db.saveCustomer({
                  id: c.id,
                  business_id: c.business_id,
                  name: c.name,
                  phone: c.phone || '',
                  address: c.address,
                  city: c.city,
                  ice: c.ice,
                  ifNumber: c.if_number,
                  notes: c.notes,
                  credit_limit: Number(c.credit_limit || 0),
                  total_spent: Number(c.total_spent || 0),
                  total_debt: Number(c.total_debt || 0),
                  created_at: c.created_at || new Date().toISOString(),
                  updated_at: c.updated_at || new Date().toISOString(),
                });
                setDataVersion(v => v + 1);
              }
            }
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'suppliers' },
            (payload: any) => {
              if (payload.eventType === 'DELETE' && payload.old?.id) {
                db.removeSupplierLocally(payload.old.id);
                setDataVersion(v => v + 1);
              } else if (payload.new && payload.new.business_id === business.id) {
                const s = payload.new;
                db.saveSupplier({
                  id: s.id,
                  business_id: s.business_id,
                  name: s.name,
                  phone: s.phone || '',
                  address: s.address,
                  city: s.city,
                  ice: s.ice,
                  ifNumber: s.if_number,
                  notes: s.notes,
                  total_purchased: Number(s.total_purchased || 0),
                  total_debt: Number(s.total_debt || 0),
                  created_at: s.created_at || new Date().toISOString(),
                  updated_at: s.updated_at || new Date().toISOString(),
                });
                setDataVersion(v => v + 1);
              }
            }
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'sales' },
            (payload: any) => {
              if (payload.eventType === 'DELETE' && payload.old?.id) {
                const currentSales = db.getSales(business.id);
                const nextSales = currentSales.filter(s => s.id !== payload.old.id);
                if (nextSales.length !== currentSales.length) {
                  db.set('sales', nextSales);
                  setDataVersion(v => v + 1);
                }
              } else if ((payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') && payload.new && payload.new.business_id === business.id) {
                const rs = payload.new;
                const mappedSale: Sale = {
                  id: rs.id,
                  business_id: rs.business_id,
                  branch_id: rs.branch_id || branch.id,
                  invoice_number: rs.invoice_number,
                  customer_id: rs.customer_id,
                  customer_name: rs.customer_name || 'زبون عام',
                  items: rs.items || [],
                  subtotal: Number(rs.subtotal || 0),
                  discount: Number(rs.discount || 0),
                  tax_total: Number(rs.tax_total || 0),
                  total: Number(rs.total || 0),
                  amount_paid: Number(rs.amount_paid || 0),
                  amount_due: Number(rs.amount_due || 0),
                  payment_method: rs.payment_method || 'CASH',
                  status: rs.status || 'COMPLETED',
                  user_name: rs.user_name || 'كاشير',
                  notes: rs.notes,
                  created_at: rs.created_at || new Date().toISOString(),
                };
                const currentSales = db.getSales(business.id);
                const idx = currentSales.findIndex(s => s.id === rs.id);
                if (idx === -1) {
                  db.set('sales', [mappedSale, ...currentSales]);
                } else {
                  currentSales[idx] = mappedSale;
                  db.set('sales', [...currentSales]);
                }
                setDataVersion(v => v + 1);
              }
            }
          )
          .subscribe();
      } catch (e) {
        console.warn('Realtime subscription notice:', e);
      }
    }

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleResumeOrFocus);
      window.removeEventListener('online', handleResumeOrFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (realtimeChannel && supabase) {
        try {
          supabase.removeChannel(realtimeChannel);
        } catch {
          // ignore
        }
      }
    };
  }, [isAuthenticated]);

  // Set HTML dir and lang based on chosen language
  useEffect(() => {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  const setLang = (newLang: Language) => {
    setLangState(newLang);
    if (isAuthenticated && !isDemoModeRef.current) {
      const supabase = getSupabase();
      if (supabase) {
        supabase.auth.updateUser({ data: { lang: newLang } }).catch(() => {});
      }
    }
  };
  const setIsDark = (val: boolean) => {
    setIsDarkState(val);
    if (isAuthenticated && !isDemoModeRef.current) {
      const supabase = getSupabase();
      if (supabase) {
        supabase.auth.updateUser({ data: { theme: val ? 'dark' : 'light' } }).catch(() => {});
      }
    }
  };
  const toggleTheme = () => setIsDark(!isDark);

  // Onboarding status (moved to top of provider)

  const completeOnboarding = (bizData: Partial<Business>, userData?: Partial<User>) => {
    const updatedBiz = { ...business, ...bizData };
    setBusinessState(updatedBiz);
    db.saveBusiness(updatedBiz);
    if (userData) {
      const updatedUser = { ...user, ...userData };
      setUserState(updatedUser);
      db.saveUser(updatedUser);
    }
    db.setOnboardingComplete(true);
    setIsOnboardingComplete(true);
    setCurrentView('dashboard');
    refreshData();

    // Persist onboarding status to Supabase so ANY other phone or PC knows it's already done
    const supabase = getSupabase();
    if (supabase) {
      supabase.auth.updateUser({
        data: {
          onboarding_completed: true,
          business_name: updatedBiz.name,
        }
      }).catch(e => console.warn('Supabase updateUser meta error:', e));

      syncEngine.syncAll().catch(e => console.warn('Initial sync after onboarding error:', e));
    }
  };

  const updateBusiness = async (bizData: Partial<Business>): Promise<{ success: boolean; error?: string }> => {
    const updated: Business = { 
      ...business, 
      ...bizData,
      phone: bizData.phone !== undefined ? bizData.phone : (business.phone || ''),
      city: bizData.city !== undefined ? bizData.city : (business.city || ''),
      address: bizData.address !== undefined ? bizData.address : (business.address || ''),
    };


    setBusinessState(updated);
    db.saveBusiness(updated);
    if (user && bizData.name) {
      const updatedUser = { ...user, name: bizData.name };
      setUserState(updatedUser);
      db.saveUser(updatedUser);
    }

    // Keep the main branch synchronized with the business address/city/phone
    try {
      const branches = db.getBranches(business.id);
      const mainBranch = branches.find(b => b.is_main) || branches[0];
      if (mainBranch) {
        const updatedBranch: Branch = {
          ...mainBranch,
          ...(bizData.city !== undefined ? { city: bizData.city } : {}),
          ...(bizData.address !== undefined ? { address: bizData.address } : {}),
          ...(bizData.phone !== undefined ? { phone: bizData.phone } : {}),
        };
        db.addBranch(updatedBranch);
        setBranchState(updatedBranch);
      }
    } catch (bErr) {
      console.warn('Update branch in updateBusiness error:', bErr);
    }

    refreshData();
    // Directly push to Supabase so it is permanently stored in the cloud
    const result = await syncEngine.saveBusinessEverywhere(updated);
    return result;
  };

  const switchUser = (u: User) => {
    setUserState(u);
    refreshData();
  };

  const t = useCallback(
    (key: keyof typeof translations.ar): string => {
      return translations[lang]?.[key] || translations.ar[key] || (key as string);
    },
    [lang]
  );

  const formatCurrency = useCallback(
    (amount: number): string => {
      return formatMAD(amount, lang);
    },
    [lang]
  );

  const refreshData = useCallback(() => {
    setDataVersion(v => v + 1);
  }, []);

  // Update business
  const setBusiness = (biz: Business) => {
    db.updateBusiness(biz);
    setBusinessState(biz);
    refreshData();
  };

  const setBranch = (b: Branch) => {
    setBranchState(b);
    refreshData();
  };

  const setUser = (u: User) => {
    db.saveUser(u);
    setUserState(u);
    refreshData();
  };

  const branches = useMemo(() => {
    const raw = db.getBranches(business.id);
    const seen = new Set<string>();
    return raw.filter(b => {
      if (!b.id || seen.has(b.id)) return false;
      seen.add(b.id);
      return true;
    });
  }, [business.id, dataVersion]);

  // Notifications
  const notifications = useMemo(() => {
    return db.getNotifications(business.id);
  }, [business.id, dataVersion]);

  const unreadNotifsCount = useMemo(() => {
    return notifications.filter(n => !n.read).length;
  }, [notifications]);

  const markNotificationRead = (id: string) => {
    db.markNotificationAsRead(id);
    refreshData();
  };

  const markAllNotificationsRead = () => {
    db.markAllNotificationsAsRead(business.id);
    refreshData();
  };

  // --- POS CART ---
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartDiscount, setCartDiscount] = useState<number>(0);
  const [cartCustomer, setCartCustomer] = useState<Customer | null>(null);
  const [activeSaleReceipt, setActiveSaleReceipt] = useState<Sale | null>(null);
  const [pendingSizeProduct, setPendingSizeProduct] = useState<CartProductInput | null>(null);

  // Barcode Scanner Modal State
  const [isBarcodeScannerOpen, setIsBarcodeScannerOpen] = useState(false);
  const [barcodeScanTarget, setBarcodeScanTarget] = useState<'pos' | 'product_search' | 'stock_check' | 'custom'>('pos');
  const [barcodeScanCallback, setBarcodeScanCallback] = useState<((code: string) => void) | null>(null);

  const openBarcodeScanner = useCallback((
    target: 'pos' | 'product_search' | 'stock_check' | 'custom' = 'pos',
    callback?: (code: string) => void
  ) => {
    setBarcodeScanTarget(target);
    setBarcodeScanCallback(() => (callback ? callback : null));
    setIsBarcodeScannerOpen(true);
  }, []);

  // Bluetooth Douchette status subscription & global HID capture lifecycle
  useEffect(() => {
    const unsub = bluetoothScannerService.subscribeStatus((status) => {
      setBtScannerStatus(status);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      bluetoothScannerService.startHidListening();
    } else {
      bluetoothScannerService.stopHidListening();
      bluetoothScannerService.disconnect();
    }
  }, [isAuthenticated]);

  const setPreferredScanMode = useCallback((mode: BarcodeScanMode) => {
    setPreferredScanModeState(mode);
    if (mode === 'douchette') {
      bluetoothScannerService.startHidListening();
    }
    setBusinessState(prev => {
      const updated: Business = { ...prev, scanMode: mode, updated_at: new Date().toISOString() };
      db.saveBusiness(updated);
      if (isAuthenticated && !isDemoModeRef.current) {
        syncEngine.saveBusinessEverywhere(updated).catch(() => {});
      }
      return updated;
    });
    if (isAuthenticated && !isDemoModeRef.current) {
      const supabase = getSupabase();
      if (supabase) {
        supabase.auth.updateUser({ data: { scan_mode: mode } }).catch(() => {});
      }
    }
  }, [isAuthenticated]);

  const connectBtScanner = useCallback(async (): Promise<ConnectDouchetteResult> => {
    const res = await bluetoothScannerService.connectBluetoothDouchette();
    if (res.success) {
      const savedName = res.deviceName || 'Douchette Bluetooth';
      setPreferredScanModeState('douchette');
      setBusinessState(prev => {
        const updated: Business = {
          ...prev,
          scanMode: 'douchette',
          btScannerName: savedName,
          updated_at: new Date().toISOString(),
        };
        db.saveBusiness(updated);
        if (isAuthenticated && !isDemoModeRef.current) {
          syncEngine.saveBusinessEverywhere(updated).catch(() => {});
        }
        return updated;
      });
      if (isAuthenticated && !isDemoModeRef.current) {
        const supabase = getSupabase();
        if (supabase) {
          supabase.auth
            .updateUser({
              data: {
                scan_mode: 'douchette',
                bt_scanner_name: savedName,
              },
            })
            .catch(() => {});
        }
      }
    }
    return res;
  }, [isAuthenticated]);

  const disconnectBtScanner = useCallback(() => {
    bluetoothScannerService.disconnect();
    setBusinessState(prev => {
      const updated: Business = { ...prev, btScannerName: '', updated_at: new Date().toISOString() };
      db.saveBusiness(updated);
      if (isAuthenticated && !isDemoModeRef.current) {
        syncEngine.saveBusinessEverywhere(updated).catch(() => {});
      }
      return updated;
    });
    if (isAuthenticated && !isDemoModeRef.current) {
      const supabase = getSupabase();
      if (supabase) {
        supabase.auth.updateUser({ data: { bt_scanner_name: '' } }).catch(() => {});
      }
    }
  }, [isAuthenticated]);

  // Print settings
  const [printSettings, setPrintSettingsState] = useState<PrintSettings>(() => db.getPrintSettings());
  const updatePrintSettings = (settings: PrintSettings) => {
    db.savePrintSettings(settings);
    setPrintSettingsState(settings);
  };

  const addToCart = (product: CartProductInput, size?: string) => {
    const hasSizes = Array.isArray(product.sizes) && product.sizes.length > 0;
    if (hasSizes && !size) {
      setPendingSizeProduct(product);
      return;
    }

    const cleanSize = size?.trim() || undefined;
    const sizeStock = cleanSize && hasSizes
      ? (product.sizes!.find(s => s.size.trim().toUpperCase() === cleanSize.toUpperCase())?.stock ?? product.current_stock)
      : product.current_stock;
    const targetKey = getCartLineKey(product.id, cleanSize);

    setCart(prev => {
      const existing = prev.find(item => getCartLineKey(item.product_id, item.size) === targetKey);
      if (existing) {
        return prev.map(item =>
          getCartLineKey(item.product_id, item.size) === targetKey
            ? {
                ...item,
                quantity: item.quantity + 1,
                subtotal: (item.quantity + 1) * item.unit_price,
                total: (item.quantity + 1) * item.unit_price - item.discount,
              }
            : item
        );
      }
      const newItem: CartItem = {
        product_id: product.id,
        product_name: product.name,
        barcode: product.barcode,
        size: cleanSize,
        quantity: 1,
        unit_price: product.sale_price,
        purchase_price: product.purchase_price,
        discount: 0,
        subtotal: product.sale_price,
        tax_amount: 0,
        total: product.sale_price,
        max_stock: sizeStock,
      };
      return [...prev, newItem];
    });
  };

  const removeFromCart = (productId: string, size?: string) => {
    const targetKey = getCartLineKey(productId, size);
    setCart(prev => prev.filter(item => getCartLineKey(item.product_id, item.size) !== targetKey));
  };

  const updateCartQty = (productId: string, quantity: number, size?: string) => {
    if (quantity <= 0) {
      removeFromCart(productId, size);
      return;
    }
    const cleanQty = Math.round(quantity * 1000) / 1000;
    const targetKey = getCartLineKey(productId, size);
    setCart(prev =>
      prev.map(item =>
        getCartLineKey(item.product_id, item.size) === targetKey
          ? {
              ...item,
              quantity: cleanQty,
              subtotal: Math.round(cleanQty * item.unit_price * 100) / 100,
              total: Math.max(0, Math.round((cleanQty * item.unit_price - item.discount) * 100) / 100),
            }
          : item
      )
    );
  };

  const updateCartPrice = (productId: string, unitPrice: number, size?: string) => {
    const cleanPrice = Math.max(0, Math.round(unitPrice * 100) / 100);
    const targetKey = getCartLineKey(productId, size);
    setCart(prev =>
      prev.map(item =>
        getCartLineKey(item.product_id, item.size) === targetKey
          ? {
              ...item,
              unit_price: cleanPrice,
              subtotal: Math.round(item.quantity * cleanPrice * 100) / 100,
              total: Math.max(0, Math.round((item.quantity * cleanPrice - item.discount) * 100) / 100),
            }
          : item
      )
    );
  };

  const updateCartDiscount = (productId: string, discount: number, size?: string) => {
    const targetKey = getCartLineKey(productId, size);
    setCart(prev =>
      prev.map(item =>
        getCartLineKey(item.product_id, item.size) === targetKey
          ? {
              ...item,
              discount,
              total: Math.max(0, item.quantity * item.unit_price - discount),
            }
          : item
      )
    );
  };

  const clearCart = () => {
    setCart([]);
    setCartDiscount(0);
    setCartCustomer(null);
  };

  const cartTotals = useMemo(() => {
    const rawSubtotal = cart.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
    const itemDiscounts = cart.reduce((sum, item) => sum + item.discount, 0);
    const totalDiscount = itemDiscounts + cartDiscount;
    const finalTotal = Math.max(0, rawSubtotal - totalDiscount);
    const rate = business.defaultTaxRate ?? 20;
    const taxTotal = business.taxEnabled ? (finalTotal * rate) / (100 + rate) : 0; // tax included calculation

    return {
      subtotal: Math.round(rawSubtotal * 100) / 100,
      discount: Math.round(totalDiscount * 100) / 100,
      taxTotal: Math.round(taxTotal * 100) / 100,
      total: Math.round(finalTotal * 100) / 100,
    };
  }, [cart, cartDiscount, business.taxEnabled, business.defaultTaxRate]);

  return (
    <AppContext.Provider
      value={{
        currentView,
        setCurrentView,
        business,
        setBusiness,
        updateBusiness,
        branch,
        setBranch,
        user,
        setUser,
        switchUser,
        branches,
        lang,
        setLang,
        language: lang,
        setLanguage: setLang,
        t,
        formatCurrency,
        isDark,
        setIsDark,
        theme: isDark ? 'dark' : 'light',
        toggleTheme,
        isOnboardingComplete,
        completeOnboarding,
        isAuthenticated,
        isAuthChecking,
        authEmail,
        loginWithSupabase,
        loginOfflineDemo,
        logout,
        updatePassword,
        isOnline,
        syncStatus,
        triggerSync,
        notifications,
        unreadNotifsCount,
        markNotificationRead,
        markAllNotificationsRead,
        cart,
        addToCart,
        removeFromCart,
        updateCartQty,
        updateCartPrice,
        updateCartDiscount,
        pendingSizeProduct,
        setPendingSizeProduct,
        cartDiscount,
        setCartDiscount,
        cartCustomer,
        setCartCustomer,
        clearCart,
        cartTotals,
        activeSaleReceipt,
        setActiveSaleReceipt,
        isBarcodeScannerOpen,
        setIsBarcodeScannerOpen,
        barcodeScanTarget,
        setBarcodeScanTarget,
        barcodeScanCallback,
        setBarcodeScanCallback,
        openBarcodeScanner,
        preferredScanMode,
        setPreferredScanMode,
        btScannerStatus,
        connectBtScanner,
        disconnectBtScanner,
        printSettings,
        updatePrintSettings,
        dataVersion,
        refreshData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
