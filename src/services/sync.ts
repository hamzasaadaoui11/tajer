import { getSupabase, isSupabaseConfigured } from './supabase';
import { db } from './db';
import { imageService } from './imageService';
import { Product, Customer, Supplier, Sale, Business, Category, CashClosing } from '../types';
import {
  encodeSizesToDescription,
  decodeSizesFromDescription,
  sumSizesStock,
} from '../utils/productSizes';

export interface SyncResult {
  success: boolean;
  processed: number;
  errors: string[];
}

class SyncEngine {
  private currentSyncPromise: Promise<SyncResult> | null = null;
  private queuedSyncPromise: Promise<SyncResult> | null = null;
  private syncListeners: Set<(result: SyncResult) => void> = new Set();
  private demoCleanedTenants: Set<string> = new Set();
  private suppCleanedTenants: Set<string> = new Set();
  private lastSyncMap: Map<string, string> = new Map();

  public isSyncingNow(): boolean {
    return this.currentSyncPromise !== null;
  }

  public onSyncComplete(callback: (result: SyncResult) => void): () => void {
    this.syncListeners.add(callback);
    return () => {
      this.syncListeners.delete(callback);
    };
  }

  private notifySyncListeners(result: SyncResult): void {
    for (const listener of this.syncListeners) {
      try {
        listener(result);
      } catch (e) {
        console.warn('Sync listener notice:', e);
      }
    }
  }

  public async syncAll(): Promise<SyncResult> {
    if (!navigator.onLine) {
      const offlineRes = { success: false, processed: 0, errors: ['الجهاز غير متصل بالإنترنت حالياً (Mode hors-ligne)'] };
      this.notifySyncListeners(offlineRes);
      return offlineRes;
    }

    const supabase = getSupabase();
    if (!supabase || !isSupabaseConfigured()) {
      const errRes = { 
        success: false, 
        processed: 0, 
        errors: ['يرجى إدخال إعدادات Supabase (Project URL & Anon Key) في الإعدادات أولاً.'] 
      };
      this.notifySyncListeners(errRes);
      return errRes;
    }

    // If a sync is already running, wait for it or queue one follow-up pass
    if (this.currentSyncPromise) {
      if (!this.queuedSyncPromise) {
        this.queuedSyncPromise = (async () => {
          try {
            await this.currentSyncPromise;
          } catch {
            // ignore previous run errors
          }
          this.queuedSyncPromise = null;
          return this.syncAll();
        })();
      }
      return this.queuedSyncPromise;
    }

    this.currentSyncPromise = this.performSync(supabase);
    try {
      const res = await this.currentSyncPromise;
      this.notifySyncListeners(res);
      return res;
    } finally {
      this.currentSyncPromise = null;
    }
  }

  private async performSync(supabase: any): Promise<SyncResult> {
    const errors: string[] = [];
    let processed = 0;

    try {
      const init = db.initialize();
      const bizId = init.business.id;
      const branchId = init.branch.id;

      // Reconcile debts locally before any push
      db.reconcileCustomerDebts(bizId);
      db.reconcileSupplierDebts(bizId);

      // ==========================================
      // PHASE 1: FLUSH PENDING DELETIONS TO CLOUD FIRST
      // ==========================================
      const deletedProducts = db.getDeleteQueue('products');
      if (deletedProducts.length > 0) {
        const { error } = await supabase.from('products').delete().in('id', deletedProducts);
        if (!error) {
          db.clearDeleteQueue('products', deletedProducts);
          processed += deletedProducts.length;
        } else {
          console.warn('Error syncing deleted products:', error.message);
          errors.push(`حذف المنتجات: ${error.message}`);
        }
      }

      const deletedCategories = db.getDeleteQueue('categories');
      if (deletedCategories.length > 0) {
        const { error } = await supabase.from('categories').delete().in('id', deletedCategories);
        if (!error) {
          db.clearDeleteQueue('categories', deletedCategories);
          processed += deletedCategories.length;
        } else {
          console.warn('Error syncing deleted categories:', error.message);
          errors.push(`حذف الفئات: ${error.message}`);
        }
      }

      const deletedCustomers = db.getDeleteQueue('customers');
      if (deletedCustomers.length > 0) {
        const { error } = await supabase.from('customers').delete().in('id', deletedCustomers);
        if (!error) {
          db.clearDeleteQueue('customers', deletedCustomers);
          processed += deletedCustomers.length;
        } else {
          console.warn('Error syncing deleted customers:', error.message);
          errors.push(`حذف الزبائن: ${error.message}`);
        }
      }

      const deletedSuppliers = db.getDeleteQueue('suppliers');
      if (deletedSuppliers.length > 0) {
        const { error } = await supabase.from('suppliers').delete().in('id', deletedSuppliers);
        if (!error) {
          db.clearDeleteQueue('suppliers', deletedSuppliers);
          processed += deletedSuppliers.length;
        } else {
          console.warn('Error syncing deleted suppliers:', error.message);
          errors.push(`حذف الموردين: ${error.message}`);
        }
      }

      const deletedSales = db.getDeleteQueue('sales');
      if (deletedSales.length > 0) {
        const { error } = await supabase.from('sales').delete().in('id', deletedSales);
        if (!error) {
          db.clearDeleteQueue('sales', deletedSales);
          processed += deletedSales.length;
        } else {
          console.warn('Error syncing deleted sales:', error.message);
        }
      }

      const deletedExpenses = db.getDeleteQueue('expenses');
      if (deletedExpenses.length > 0) {
        const { error } = await supabase.from('expenses').delete().in('id', deletedExpenses);
        if (!error) {
          db.clearDeleteQueue('expenses', deletedExpenses);
          processed += deletedExpenses.length;
        } else {
          console.warn('Error syncing deleted expenses:', error.message);
        }
      }

      const deletedClosings = db.getDeleteQueue('cash_closings');
      if (deletedClosings.length > 0) {
        try {
          const { error } = await supabase.from('cash_closings').delete().in('id', deletedClosings);
          if (!error) {
            db.clearDeleteQueue('cash_closings', deletedClosings);
            processed += deletedClosings.length;
          }
        } catch {
          // cash_closings table is optional
        }
      }

      // ==========================================
      // PHASE 2: PUSH CURRENT LOCAL DATA TO SERVER
      // ==========================================

      // C1. Push Business Profile (guard against pushing blank uninitialized shell)
      if (init.business.name && init.business.name.trim().length > 0) {
        try {
          const bizPayload = {
            id: init.business.id,
            name: init.business.name,
            activity: init.business.activity,
            currency: init.business.currency || 'MAD',
            phone: init.business.phone || null,
            address: init.business.address || null,
            city: init.business.city || null,
            ice: init.business.ice || null,
            if_number: init.business.ifNumber || null,
            rc: init.business.rc || null,
            patente: init.business.patente || null,
            cnss: init.business.cnss || null,
            logo: init.business.logo || null,
            logo_size: init.business.logoSize || 85,
            stamp: (init.business.stampEnabled === false || init.business.stamp === 'DISABLED')
              ? 'DISABLED' 
              : (init.business.stamp || null),
            invoice_color: init.business.invoiceColor || '#C02626',
            amount_in_words_enabled: init.business.amountInWordsEnabled !== false,
            receipt_footer: init.business.receiptFooter || null,
            a4_footer: init.business.a4Footer || null,
            bank_info: init.business.bankInfo || null,
            capital: init.business.capital || null,
            email: init.business.email || null,
            tax_enabled: init.business.taxEnabled || false,
            default_tax_rate: init.business.defaultTaxRate ?? 20,
            scan_mode: init.business.scanMode || 'camera',
            bt_scanner_name: init.business.btScannerName || null,
            updated_at: new Date().toISOString(),
          };
          let { error: bizErr } = await supabase.from('businesses').upsert(bizPayload);
          if (bizErr && (bizErr.message?.includes('amount_in_words_enabled') || bizErr.message?.includes('invoice_color') || bizErr.message?.includes('logo_size') || bizErr.message?.includes('scan_mode') || bizErr.message?.includes('bt_scanner_name'))) {
            const fb = { ...bizPayload };
            delete (fb as any).amount_in_words_enabled;
            delete (fb as any).invoice_color;
            delete (fb as any).logo_size;
            delete (fb as any).scan_mode;
            delete (fb as any).bt_scanner_name;
            const retry = await supabase.from('businesses').upsert(fb);
            bizErr = retry.error;
          }
          if (bizErr) {
            errors.push(`المتجر (Business): ${bizErr.message}`);
          } else {
            processed += 1;
          }
        } catch (e: any) {
          console.warn('Sync business error:', e);
        }
      }

      // C2. Push Branches
      try {
        const branches = db.getBranches(bizId);
        if (branches.length > 0) {
          const branchPayload = branches.map(b => ({
            id: b.id,
            business_id: b.business_id,
            name: b.name,
            city: b.city || null,
            address: b.address || null,
            phone: b.phone || null,
            is_main: b.is_main ?? true,
            created_at: b.created_at || new Date().toISOString(),
          }));
          const { error: brErr } = await supabase.from('branches').upsert(branchPayload);
          if (brErr) {
            errors.push(`الفروع (Branches): ${brErr.message}`);
          }
        }
      } catch (e: any) {
        console.warn('Sync branches error:', e);
      }

      // C3. Push Categories
      const localCategories = db.getCategories(bizId);
      const catTombstones = new Set(db.getTombstones('categories'));
      const catPendingDeletes = new Set(db.getDeleteQueue('categories'));
      const validCategories = localCategories.filter(c => !catTombstones.has(c.id) && !catPendingDeletes.has(c.id));

      if (validCategories.length > 0) {
        const catPayload = validCategories.map(c => ({
          id: c.id,
          business_id: c.business_id,
          name: c.name,
          color: c.color || '#0d9488',
          icon: c.icon || 'tag',
          created_at: c.created_at || new Date().toISOString(),
        }));
        const { error: catErr } = await supabase.from('categories').upsert(catPayload);
        if (catErr) {
          errors.push(`الفئات (Categories): ${catErr.message}`);
        } else {
          processed += validCategories.length;
          db.clearPendingCreates('categories', validCategories.map(c => c.id));
          const currentSynced = db.getSyncedIds('categories');
          const newSynced = Array.from(new Set([...currentSynced, ...validCategories.map(c => c.id)]));
          db.setSyncedIds('categories', newSynced);
        }
      }

      // C4. Push Products - ONLY push products that are pending creation/update!
      const pendingCreateIds = new Set(db.getPendingCreates('products'));
      const localProducts = db.getProducts(bizId);
      const prodTombstones = new Set(db.getTombstones('products'));
      const prodPendingDeletes = new Set(db.getDeleteQueue('products'));
      const validLocalProducts = localProducts.filter(p => 
        pendingCreateIds.has(p.id) &&
        !prodTombstones.has(p.id) && 
        !prodPendingDeletes.has(p.id) && 
        p.is_active !== false
      );

      if (validLocalProducts.length > 0) {
        const prodPayload = validLocalProducts.map(p => ({
          id: p.id,
          business_id: p.business_id,
          branch_id: p.branch_id,
          category_id: p.category_id || null,
          barcode: p.barcode || null,
          sku: p.sku || null,
          name: p.name,
          description: encodeSizesToDescription(p.description, p.sizes),
          purchase_price: p.purchase_price || 0,
          sale_price: p.sale_price || 0,
          wholesale_price: p.wholesale_price || null,
          current_stock: p.sizes && p.sizes.length > 0 ? sumSizesStock(p.sizes) : (p.current_stock || 0),
          min_stock: p.min_stock || 0,
          unit: p.unit || 'قطعة',
          tax_rate: p.tax_rate ?? 20,
          supplier_id: p.supplier_id || null,
          expiry_date: p.expiry_date || null,
          image_url: p.image_url || null,
          is_active: p.is_active !== false,
          created_at: p.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }));
        // Push in batches of 5 to never exceed PostgREST HTTP body limits with images
        const CHUNK_SIZE = 5;
        for (let i = 0; i < prodPayload.length; i += CHUNK_SIZE) {
          const chunk = prodPayload.slice(i, i + CHUNK_SIZE);
          const { error: prodErr } = await supabase.from('products').upsert(chunk);
          if (prodErr) {
            console.warn(`Product upsert batch [${i}] error:`, prodErr.message);
            errors.push(`السلع (Products): ${prodErr.message}`);
          } else {
            processed += chunk.length;
            const chunkIds = chunk.map(c => c.id);
            db.clearPendingCreates('products', chunkIds);
            const currentSynced = db.getSyncedIds('products');
            const newSynced = Array.from(new Set([...currentSynced, ...chunkIds]));
            db.setSyncedIds('products', newSynced);
          }
        }
      }

      // C5. Push Customers
      const custTombstones = new Set(db.getTombstones('customers'));
      const custPendingDeletes = new Set(db.getDeleteQueue('customers'));
      const localCustomers = db.getCustomers(bizId).filter(c => 
        !['cust-1', 'cust-2', 'cust-3'].includes(c.id) &&
        !['السيد أحمد الإدريسي', 'السيدة فاطمة الزهراء العلوي', 'مقهى الأندلس (السيد رشيد)'].includes(c.name) &&
        !custTombstones.has(c.id) &&
        !custPendingDeletes.has(c.id)
      );
      if (localCustomers.length > 0) {
        const custPayload = localCustomers.map(c => ({
          id: c.id,
          business_id: c.business_id,
          name: c.name,
          phone: c.phone || '',
          address: c.address || null,
          city: c.city || null,
          ice: c.ice || null,
          if_number: c.ifNumber || null,
          notes: c.notes || null,
          credit_limit: c.credit_limit || 0,
          total_spent: c.total_spent || 0,
          total_debt: c.total_debt || 0,
          created_at: c.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }));
        const { error: custErr } = await supabase.from('customers').upsert(custPayload);
        if (custErr) {
          errors.push(`الزبائن (Customers): ${custErr.message}`);
        } else {
          processed += localCustomers.length;
          // Add successfully pushed IDs to synced_customers list
          const currentSynced = db.getSyncedIds('customers');
          const newSynced = Array.from(new Set([...currentSynced, ...localCustomers.map(c => c.id)]));
          db.setSyncedIds('customers', newSynced);
        }
      }

      // C6. Push Suppliers
      const suppTombstones = new Set(db.getTombstones('suppliers'));
      const suppPendingDeletes = new Set(db.getDeleteQueue('suppliers'));
      const localSuppliers = db.getSuppliers(bizId).filter(s => 
        !['sup-1', 'sup-2'].includes(s.id) &&
        !['شركة توزيع الألبان المركزية', 'شركة التوزيع السريع المغرب', 'مجموعة المشروبات والمياه المعدنية'].includes(s.name) &&
        !suppTombstones.has(s.id) &&
        !suppPendingDeletes.has(s.id)
      );
      if (localSuppliers.length > 0) {
        const suppPayload = localSuppliers.map(s => ({
          id: s.id,
          business_id: s.business_id,
          name: s.name,
          phone: s.phone || '',
          address: s.address || null,
          city: s.city || null,
          ice: s.ice || null,
          if_number: s.ifNumber || null,
          notes: s.notes || null,
          total_purchased: s.total_purchased || 0,
          total_debt: s.total_debt || 0,
          created_at: s.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }));
        const { error: suppErr } = await supabase.from('suppliers').upsert(suppPayload);
        if (suppErr) {
          errors.push(`الموردين (Suppliers): ${suppErr.message}`);
        } else {
          processed += localSuppliers.length;
          // Add successfully pushed IDs to synced_suppliers list
          const currentSynced = db.getSyncedIds('suppliers');
          const newSynced = Array.from(new Set([...currentSynced, ...localSuppliers.map(s => s.id)]));
          db.setSyncedIds('suppliers', newSynced);
        }
      }

      // C7. Push Sales & Invoices
      const localSales = db.getSales(bizId);
      const syncedSaleIds = new Set(db.getSyncedIds('sales'));
      const unsyncedSales = localSales.filter(s => !syncedSaleIds.has(s.id));
      if (unsyncedSales.length > 0) {
        const salesPayload = unsyncedSales.map(s => ({
          id: s.id,
          business_id: s.business_id,
          branch_id: s.branch_id,
          invoice_number: s.invoice_number,
          customer_id: s.customer_id || null,
          customer_name: s.customer_name || 'زبون عام',
          items: s.items || [],
          subtotal: s.subtotal || 0,
          discount: s.discount || 0,
          tax_total: s.tax_total || 0,
          total: s.total || 0,
          amount_paid: s.amount_paid || 0,
          amount_due: s.amount_due || 0,
          payment_method: s.payment_method || 'CASH',
          status: s.status || 'COMPLETED',
          user_name: s.user_name || 'كاشير',
          notes: s.notes || null,
          created_at: s.created_at || new Date().toISOString(),
        }));
        const { error: salesErr } = await supabase.from('sales').upsert(salesPayload);
        if (salesErr) {
          errors.push(`المبيعات (Sales): ${salesErr.message}`);
        } else {
          processed += unsyncedSales.length;
          db.setSyncedIds('sales', Array.from(new Set([...Array.from(syncedSaleIds), ...unsyncedSales.map(s => s.id)])));
        }
      }

      // C8. Push Sale Returns
      const localSaleReturns = db.getSaleReturns(bizId);
      const syncedSRIds = new Set(db.getSyncedIds('sale_returns'));
      const unsyncedSR = localSaleReturns.filter(sr => !syncedSRIds.has(sr.id));
      if (unsyncedSR.length > 0) {
        const saleReturnPayload = unsyncedSR.map(sr => ({
          id: sr.id,
          business_id: sr.business_id,
          branch_id: sr.branch_id,
          sale_id: sr.sale_id,
          invoice_number: sr.invoice_number,
          customer_id: sr.customer_id || null,
          customer_name: sr.customer_name || null,
          items: sr.items || [],
          total_refund: sr.total_refund || 0,
          reason: sr.reason || '',
          user_name: sr.user_name || '',
          created_at: sr.created_at || new Date().toISOString(),
        }));
        const { error: srErr } = await supabase.from('sale_returns').upsert(saleReturnPayload);
        if (srErr) {
          errors.push(`مرتجعات المبيعات (Sale Returns): ${srErr.message}`);
        } else {
          processed += unsyncedSR.length;
          db.setSyncedIds('sale_returns', Array.from(new Set([...Array.from(syncedSRIds), ...unsyncedSR.map(sr => sr.id)])));
        }
      }

      // C9. Push Purchases
      const localPurchases = db.getPurchases(bizId);
      const syncedPurchIds = new Set(db.getSyncedIds('purchases'));
      const unsyncedPurch = localPurchases.filter(p => !syncedPurchIds.has(p.id));
      if (unsyncedPurch.length > 0) {
        const purchasesPayload = unsyncedPurch.map(p => ({
          id: p.id,
          business_id: p.business_id,
          branch_id: p.branch_id,
          invoice_number: p.invoice_number,
          supplier_id: p.supplier_id || null,
          supplier_name: p.supplier_name || 'مورد عام',
          items: p.items || [],
          subtotal: p.subtotal || 0,
          extra_fees: p.extra_fees || 0,
          discount: p.discount || 0,
          total: p.total || 0,
          amount_paid: p.amount_paid || 0,
          amount_due: p.amount_due || 0,
          payment_method: p.payment_method || 'CASH',
          user_name: p.user_name || 'مسؤول المشتريات',
          notes: p.notes || null,
          created_at: p.created_at || new Date().toISOString(),
        }));
        const { error: purchErr } = await supabase.from('purchases').upsert(purchasesPayload);
        if (purchErr) {
          errors.push(`المشتريات (Purchases): ${purchErr.message}`);
        } else {
          processed += unsyncedPurch.length;
          db.setSyncedIds('purchases', Array.from(new Set([...Array.from(syncedPurchIds), ...unsyncedPurch.map(p => p.id)])));
        }
      }

      // C10. Push Purchase Returns
      const localPurchaseReturns = db.getPurchaseReturns(bizId);
      const syncedPRIds = new Set(db.getSyncedIds('purchase_returns'));
      const unsyncedPR = localPurchaseReturns.filter(pr => !syncedPRIds.has(pr.id));
      if (unsyncedPR.length > 0) {
        const purchReturnPayload = unsyncedPR.map(pr => ({
          id: pr.id,
          business_id: pr.business_id,
          branch_id: pr.branch_id,
          purchase_id: pr.purchase_id,
          supplier_id: pr.supplier_id,
          supplier_name: pr.supplier_name,
          items: pr.items || [],
          total_refund: pr.total_refund || 0,
          reason: pr.reason || '',
          user_name: pr.user_name || '',
          created_at: pr.created_at || new Date().toISOString(),
        }));
        const { error: prErr } = await supabase.from('purchase_returns').upsert(purchReturnPayload);
        if (prErr) {
          errors.push(`مرتجعات المشتريات (Purchase Returns): ${prErr.message}`);
        } else {
          processed += unsyncedPR.length;
          db.setSyncedIds('purchase_returns', Array.from(new Set([...Array.from(syncedPRIds), ...unsyncedPR.map(pr => pr.id)])));
        }
      }

      // C11. Push Expenses
      const localExpenses = db.getExpenses(bizId);
      const syncedExpIds = new Set(db.getSyncedIds('expenses'));
      const unsyncedExp = localExpenses.filter(e => !syncedExpIds.has(e.id));
      if (unsyncedExp.length > 0) {
        const expPayload = unsyncedExp.map(e => ({
          id: e.id,
          business_id: e.business_id,
          branch_id: e.branch_id,
          category: e.category,
          amount: e.amount || 0,
          payment_method: e.payment_method || 'CASH',
          description: e.description || null,
          user_name: e.user_name || 'مسؤول',
          receipt_url: e.receipt_url || null,
          created_at: e.created_at || new Date().toISOString(),
        }));
        const { error: expErr } = await supabase.from('expenses').upsert(expPayload);
        if (expErr) {
          errors.push(`المصاريف (Expenses): ${expErr.message}`);
        } else {
          processed += unsyncedExp.length;
          db.setSyncedIds('expenses', Array.from(new Set([...Array.from(syncedExpIds), ...unsyncedExp.map(e => e.id)])));
        }
      }

      // C12. Push Cash Transactions
      const localCash = db.getCashTransactions(bizId);
      const syncedCashIds = new Set(db.getSyncedIds('cash_transactions'));
      const unsyncedCash = localCash.filter(c => !syncedCashIds.has(c.id));
      if (unsyncedCash.length > 0) {
        const cashPayload = unsyncedCash.map(c => ({
          id: c.id,
          business_id: c.business_id,
          branch_id: c.branch_id,
          type: c.type,
          category: c.category,
          amount: c.amount || 0,
          balance_after: c.balance_after || 0,
          reference: c.reference || null,
          description: c.description || null,
          user_name: c.user_name || 'كاشير',
          created_at: c.created_at || new Date().toISOString(),
        }));
        const { error: cashErr } = await supabase.from('cash_transactions').upsert(cashPayload);
        if (cashErr) {
          errors.push(`الصندوق (Cash): ${cashErr.message}`);
        } else {
          processed += unsyncedCash.length;
          db.setSyncedIds('cash_transactions', Array.from(new Set([...Array.from(syncedCashIds), ...unsyncedCash.map(c => c.id)])));
        }
      }

      // C13. Push Payment Transactions
      const localPayments = db.getPaymentTransactions(bizId);
      const syncedPayIds = new Set(db.getSyncedIds('payment_transactions'));
      const unsyncedPay = localPayments.filter(p => !syncedPayIds.has(p.id));
      if (unsyncedPay.length > 0) {
        const payPayload = unsyncedPay.map(p => ({
          id: p.id,
          business_id: p.business_id,
          branch_id: p.branch_id,
          type: p.type,
          entity_id: p.entity_id,
          entity_name: p.entity_name,
          reference_id: p.reference_id || null,
          amount: p.amount || 0,
          payment_method: p.payment_method || 'CASH',
          notes: p.notes || null,
          user_name: p.user_name || 'كاشير',
          created_at: p.created_at || new Date().toISOString(),
        }));
        const { error: payErr } = await supabase.from('payment_transactions').upsert(payPayload);
        if (payErr) {
          errors.push(`تسديدات الديون (Payments): ${payErr.message}`);
        } else {
          processed += unsyncedPay.length;
          db.setSyncedIds('payment_transactions', Array.from(new Set([...Array.from(syncedPayIds), ...unsyncedPay.map(p => p.id)])));
        }
      }

      // C14. Push Stock Movements
      const localStockMovements = db.getStockMovements(bizId);
      const syncedSMIds = new Set(db.getSyncedIds('stock_movements'));
      const unsyncedSM = localStockMovements.filter(sm => !syncedSMIds.has(sm.id));
      if (unsyncedSM.length > 0) {
        const CHUNK = 100;
        for (let i = 0; i < unsyncedSM.length; i += CHUNK) {
          const batch = unsyncedSM.slice(i, i + CHUNK);
          const smPayload = batch.map(sm => ({
            id: sm.id,
            business_id: sm.business_id,
            branch_id: sm.branch_id,
            product_id: sm.product_id,
            product_name: sm.product_name,
            type: sm.type,
            quantity_before: sm.quantity_before || 0,
            quantity_change: sm.quantity_change || 0,
            quantity_after: sm.quantity_after || 0,
            reference_id: sm.reference_id || null,
            notes: sm.notes || null,
            user_name: sm.user_name || '',
            created_at: sm.created_at || new Date().toISOString(),
          }));
          const { error: smErr } = await supabase.from('stock_movements').upsert(smPayload);
          if (smErr) {
            errors.push(`حركات المخزون (Stock Movements): ${smErr.message}`);
            break;
          } else {
            processed += batch.length;
            batch.forEach(sm => syncedSMIds.add(sm.id));
            db.setSyncedIds('stock_movements', Array.from(syncedSMIds));
          }
        }
      }

      // C15. Push Cash Closings (optional table if present in Supabase)
      try {
        const localClosings = db.getCashClosings(bizId);
        const syncedClosingIds = new Set(db.getSyncedIds('cash_closings'));
        const unsyncedClosings = localClosings.filter(c => !syncedClosingIds.has(c.id));
        if (unsyncedClosings.length > 0) {
          const closingPayload = unsyncedClosings.map(c => ({
            id: c.id,
            business_id: c.business_id,
            branch_id: c.branch_id,
            closing_date: c.closing_date,
            closed_at: c.closed_at,
            user_name: c.user_name,
            opening_balance: c.opening_balance || 0,
            total_cash_sales: c.total_cash_sales || 0,
            total_card_sales: c.total_card_sales || 0,
            total_credit_sales: c.total_credit_sales || 0,
            total_cash_in: c.total_cash_in || 0,
            total_debt_recovered: c.total_debt_recovered || 0,
            total_cash_out: c.total_cash_out || 0,
            total_expenses: c.total_expenses || 0,
            theoretical_balance: c.theoretical_balance || 0,
            actual_balance: c.actual_balance || 0,
            difference: c.difference || 0,
            sales_count: c.sales_count || 0,
            notes: c.notes || null,
            created_at: c.created_at || new Date().toISOString(),
          }));
          const { error: ccErr } = await supabase.from('cash_closings').upsert(closingPayload);
          if (!ccErr) {
            processed += unsyncedClosings.length;
            db.setSyncedIds('cash_closings', Array.from(new Set([...Array.from(syncedClosingIds), ...unsyncedClosings.map(c => c.id)])));
          }
        }
      } catch {
        // Optional cash_closings table
      }

      // ==========================================
      // PHASE 3: PULL MASTER DATA & SYNC DELETIONS FROM CLOUD
      // ==========================================

      // 2.0 Pull persistent tombstones from deleted_records if available
      try {
        const { data: remoteDeletes } = await supabase
          .from('deleted_records')
          .select('record_id, table_name')
          .eq('business_id', bizId);

        if (remoteDeletes && remoteDeletes.length > 0) {
          for (const dr of remoteDeletes) {
            if (dr.table_name === 'products') {
              db.removeProductLocally(dr.record_id);
              processed++;
            } else if (dr.table_name === 'categories') {
              db.removeCategoryLocally(dr.record_id);
              processed++;
            } else if (dr.table_name === 'customers') {
              db.removeCustomerLocally(dr.record_id);
              processed++;
            } else if (dr.table_name === 'suppliers') {
              db.removeSupplierLocally(dr.record_id);
              processed++;
            }
          }
        }
      } catch (e) {
        // deleted_records table is optional until user runs the SQL migration script
      }

      // 2.1 Pull Categories
      try {
        const { data: remoteCategories, error: catPullErr } = await supabase
          .from('categories')
          .select('*')
          .eq('business_id', bizId);
        if (!catPullErr && remoteCategories) {
          const remoteIds = new Set<string>((remoteCategories as any[]).map((rc: any) => rc.id as string));
          const pendingCatCreates = new Set(db.getPendingCreates('categories'));
          const tombstones = new Set(db.getTombstones('categories'));
          const pendingDeletes = new Set(db.getDeleteQueue('categories'));
          const syncedCatIds = new Set(db.getSyncedIds('categories'));

          // Filter local categories: remove if deleted remotely or tombstoned
          const localCats = db.getCategories(bizId);
          const filteredLocal = localCats.filter(c => {
            if (pendingDeletes.has(c.id) || tombstones.has(c.id)) return false;
            if (remoteIds.has(c.id)) return true;
            
            // If never synced to cloud, it is a new local item created on this device! Always keep it!
            const wasSynced = syncedCatIds.has(c.id);
            if (!wasSynced) return true;

            // Only if previously synced and now absent from remote, it was deleted on another device!
            db.addToTombstones('categories', c.id);
            db.removePendingCreate('categories', c.id);
            db.removeSyncedId('categories', c.id);
            processed++;
            return false;
          });

          if (filteredLocal.length !== localCats.length) {
            db.set('categories', filteredLocal);
            processed++;
          }

          // Save/update remote categories locally
          for (const rc of remoteCategories) {
            if (pendingDeletes.has(rc.id) || tombstones.has(rc.id)) continue;

            const existing = filteredLocal.find(lc => lc.id === rc.id);
            if (existing) {
              const localTime = (existing as any).updated_at ? new Date((existing as any).updated_at).getTime() : 0;
              const remoteTime = rc.updated_at ? new Date(rc.updated_at).getTime() : 0;
              if (localTime > remoteTime) {
                continue;
              }
            }
            if (!existing || existing.name !== rc.name || existing.color !== rc.color) {
              processed++;
            }

            db.saveCategory({
              id: rc.id,
              business_id: rc.business_id,
              name: rc.name,
              color: rc.color || '#0d9488',
              icon: rc.icon || 'tag',
              created_at: rc.created_at || new Date().toISOString(),
            });
          }

          db.setSyncedIds('categories', Array.from(remoteIds));
        }
      } catch (e) {
        console.warn('Pull categories notice:', e);
      }

      // 2.2 Pull Products & Merge safely without deleting valid local products
      try {
        let candidateBizIds = Array.from(new Set([
          bizId,
          db.getTenantId(),
          bizId.startsWith('biz-') ? bizId.replace('biz-', '') : `biz-${bizId}`
        ])).filter(Boolean);

        try {
          const { data: { session } } = await supabase.auth.getSession();
          if (session?.user) {
            const uid = session.user.id;
            const uemail = (session.user.email || '').trim().toLowerCase();
            candidateBizIds.push(uid, `biz-${uid.substring(0, 8)}`);
            if (uemail) {
              const { data: userBizList } = await supabase
                .from('businesses')
                .select('id')
                .or(`id.eq.${uid},id.eq.biz-${uid.substring(0, 8)},email.eq.${uemail}`);
              if (userBizList) {
                for (const ub of userBizList) {
                  if (ub.id) candidateBizIds.push(ub.id);
                }
              }
            }
          }
        } catch {}
        candidateBizIds = Array.from(new Set(candidateBizIds)).filter(Boolean);

        const localProducts = db.getProducts(bizId);
        const localProductsMap = new Map(localProducts.map(p => [p.id, p]));
        const prodTombstones = new Set(db.getTombstones('products'));
        const prodPendingDeletes = new Set(db.getDeleteQueue('products'));

        // Pull lightweight metadata (only 35KB!) to ensure 0.05s instant startup without mobile memory spikes
        const { data: remoteProducts, error: prodPullErr } = await supabase
          .from('products')
          .select('id, business_id, branch_id, category_id, barcode, sku, name, description, purchase_price, sale_price, wholesale_price, current_stock, min_stock, unit, tax_rate, is_active, created_at, updated_at')
          .in('business_id', candidateBizIds);

        if (!prodPullErr && remoteProducts) {
          const remoteIds = new Set<string>((remoteProducts as any[]).map((rp: any) => rp.id as string));
          const pendingCreates = new Set(db.getPendingCreates('products'));

          // Direct mapping of all active products from Supabase - Single Source of Truth
          const activeRemoteProducts: Product[] = (remoteProducts as any[])
            .filter((rp: any) => rp.is_active !== false)
            .map((rp: any) => {
              db.removeFromTombstones('products', rp.id);
              const localProd = localProductsMap.get(rp.id);
              const hasLocalPending = pendingCreates.has(rp.id);
              const localIsNewer = localProd && new Date(localProd.updated_at || 0).getTime() > new Date(rp.updated_at || 0).getTime();
              const keepLocal = localProd && (hasLocalPending || localIsNewer);

              const decoded = decodeSizesFromDescription(rp.description);
              const resolvedSizes = keepLocal ? localProd.sizes : decoded.sizes;

              return {
                id: rp.id,
                business_id: rp.business_id || bizId,
                branch_id: rp.branch_id || branchId,
                category_id: rp.category_id,
                barcode: rp.barcode || '',
                sku: rp.sku || '',
                name: rp.name,
                description: keepLocal ? localProd.description : rp.description,
                sizes: resolvedSizes,
                purchase_price: Number(rp.purchase_price || 0),
                sale_price: Number(rp.sale_price || 0),
                wholesale_price: rp.wholesale_price ? Number(rp.wholesale_price) : undefined,
                current_stock: keepLocal
                  ? localProd.current_stock
                  : (resolvedSizes && resolvedSizes.length > 0 ? sumSizesStock(resolvedSizes) : Number(rp.current_stock || 0)),
                min_stock: Number(rp.min_stock || 0),
                unit: rp.unit || 'قطعة',
                tax_rate: Number(rp.tax_rate ?? 20),
                is_active: true,
                image_url: localProd?.image_url || '',
                created_at: rp.created_at || new Date().toISOString(),
                updated_at: keepLocal ? localProd.updated_at : (rp.updated_at || new Date().toISOString()),
              };
            });

          // SAFE MERGE & ANTI-WIPE PROTECTION:
          // 1. If remote returned 0 products, but local products exist: NEVER WIPE!
          if (activeRemoteProducts.length === 0 && localProducts.length > 0) {
            console.warn('Sync notice: Remote returned 0 products while local has', localProducts.length, 'products. Preserving all local products.');
            for (const lp of localProducts) {
              if (!prodTombstones.has(lp.id) && !prodPendingDeletes.has(lp.id)) {
                db.addPendingCreate('products', lp.id);
              }
            }
          } else {
            // 2. Build merged map starting with active remote products
            const mergedMap = new Map<string, Product>();
            for (const rp of activeRemoteProducts) {
              mergedMap.set(rp.id, rp);
            }

            // 3. Keep any local product that was NOT explicitly deleted by the user
            for (const lp of localProducts) {
              if (prodTombstones.has(lp.id) || prodPendingDeletes.has(lp.id)) {
                continue; // User explicitly deleted this product
              }
              if (!mergedMap.has(lp.id)) {
                // Product exists locally but not on remote: preserve it and queue to upload
                mergedMap.set(lp.id, lp);
                db.addPendingCreate('products', lp.id);
              }
            }

            const finalProducts = Array.from(mergedMap.values());
            db.set('products', finalProducts);
            processed += finalProducts.length;

            const currentSynced = db.getSyncedIds('products');
            const newSynced = Array.from(new Set([...currentSynced, ...Array.from(remoteIds)]));
            db.setSyncedIds('products', newSynced);
          }
        }
      } catch (e) {
        console.warn('Pull products notice:', e);
      }

      // 2.3 Pull Customers & Delete any removed on other devices
      try {
        if (!this.demoCleanedTenants.has(bizId)) {
          await supabase
            .from('customers')
            .delete()
            .eq('business_id', bizId)
            .in('name', ['السيد أحمد الإدريسي', 'السيدة فاطمة الزهراء العلوي', 'مقهى الأندلس (السيد رشيد)']);
          await supabase
            .from('customers')
            .delete()
            .in('id', ['cust-1', 'cust-2', 'cust-3']);
          this.demoCleanedTenants.add(bizId);
        }

        const { data: remoteCustomers, error: custPullErr } = await supabase
          .from('customers')
          .select('*')
          .eq('business_id', bizId);
        if (!custPullErr && remoteCustomers) {
          const remoteIds = new Set<string>((remoteCustomers as any[]).map((rc: any) => rc.id as string));
          const pendingCustCreates = new Set(db.getPendingCreates('customers'));
          const tombstones = new Set(db.getTombstones('customers'));
          const pendingDeletes = new Set(db.getDeleteQueue('customers'));
          const syncedCustIds = new Set(db.getSyncedIds('customers'));

          // Filter local customers: remove if deleted on another device
          const localCusts = db.getCustomers(bizId);
          const filteredLocal = localCusts.filter(c => {
            if (pendingDeletes.has(c.id) || tombstones.has(c.id)) return false;
            if (remoteIds.has(c.id)) return true;

            // If never synced to cloud, it is a new local customer created on this device! Always keep it!
            const wasSynced = syncedCustIds.has(c.id);
            if (!wasSynced) return true;

            db.addToTombstones('customers', c.id);
            db.removePendingCreate('customers', c.id);
            db.removeSyncedId('customers', c.id);
            processed++;
            return false;
          });

          if (filteredLocal.length !== localCusts.length) {
            db.set('customers', filteredLocal);
            processed++;
          }

          const forbiddenCustNames = new Set([
            'السيد أحمد الإدريسي',
            'السيدة فاطمة الزهراء العلوي',
            'مقهى الأندلس (السيد رشيد)'
          ]);

          for (const rc of remoteCustomers) {
            if (['cust-1', 'cust-2', 'cust-3'].includes(rc.id) || forbiddenCustNames.has(rc.name)) {
              continue;
            }
            if (pendingDeletes.has(rc.id) || tombstones.has(rc.id)) continue;

            const existing = filteredLocal.find(lc => lc.id === rc.id);
            if (!existing || existing.name !== rc.name || existing.phone !== rc.phone || existing.total_debt !== Number(rc.total_debt)) {
              processed++;
            }

            db.saveCustomer({
              id: rc.id,
              business_id: rc.business_id,
              name: rc.name,
              phone: rc.phone || '',
              address: rc.address,
              city: rc.city,
              ice: rc.ice,
              ifNumber: rc.if_number,
              notes: rc.notes,
              credit_limit: Number(rc.credit_limit || 0),
              total_spent: Number(rc.total_spent || 0),
              total_debt: Number(rc.total_debt || 0),
              created_at: rc.created_at || new Date().toISOString(),
              updated_at: rc.updated_at || new Date().toISOString(),
            });
          }

          db.setSyncedIds('customers', Array.from(remoteIds));
        }
      } catch (e) {
        console.warn('Pull customers notice:', e);
      }

      // 2.4 Pull Suppliers & Delete any removed on other devices
      try {
        if (!this.suppCleanedTenants.has(bizId)) {
          await supabase
            .from('suppliers')
            .delete()
            .eq('business_id', bizId)
            .in('name', ['شركة توزيع الألبان المركزية', 'شركة التوزيع السريع المغرب', 'مجموعة المشروبات والمياه المعدنية']);
          await supabase
            .from('suppliers')
            .delete()
            .in('id', ['sup-1', 'sup-2']);
          this.suppCleanedTenants.add(bizId);
        }

        const { data: remoteSuppliers, error: suppPullErr } = await supabase
          .from('suppliers')
          .select('*')
          .eq('business_id', bizId);
        if (!suppPullErr && remoteSuppliers) {
          const remoteIds = new Set<string>((remoteSuppliers as any[]).map((rs: any) => rs.id as string));
          const pendingSuppCreates = new Set(db.getPendingCreates('suppliers'));
          const tombstones = new Set(db.getTombstones('suppliers'));
          const pendingDeletes = new Set(db.getDeleteQueue('suppliers'));
          const syncedSuppIds = new Set(db.getSyncedIds('suppliers'));

          // Filter local suppliers: remove if deleted on another device
          const localSupps = db.getSuppliers(bizId);
          const filteredLocal = localSupps.filter(s => {
            if (pendingDeletes.has(s.id) || tombstones.has(s.id)) return false;
            if (remoteIds.has(s.id)) return true;

            // If never synced to cloud, it is a new local supplier created on this device! Always keep it!
            const wasSynced = syncedSuppIds.has(s.id);
            if (!wasSynced) return true;

            db.addToTombstones('suppliers', s.id);
            db.removePendingCreate('suppliers', s.id);
            db.removeSyncedId('suppliers', s.id);
            processed++;
            return false;
          });

          if (filteredLocal.length !== localSupps.length) {
            db.set('suppliers', filteredLocal);
            processed++;
          }

          const forbiddenSuppNames = new Set([
            'شركة توزيع الألبان المركزية',
            'شركة التوزيع السريع المغرب',
            'مجموعة المشروبات والمياه المعدنية'
          ]);
          for (const rs of remoteSuppliers) {
            if (['sup-1', 'sup-2'].includes(rs.id) || forbiddenSuppNames.has(rs.name)) {
              continue;
            }
            if (pendingDeletes.has(rs.id) || tombstones.has(rs.id)) continue;

            const existing = filteredLocal.find(ls => ls.id === rs.id);
            if (existing) {
              const localTime = existing.updated_at ? new Date(existing.updated_at).getTime() : 0;
              const remoteTime = rs.updated_at ? new Date(rs.updated_at).getTime() : 0;
              if (localTime > remoteTime) {
                continue;
              }
            }
            if (!existing || existing.name !== rs.name || existing.phone !== rs.phone || existing.total_debt !== Number(rs.total_debt)) {
              processed++;
            }

            db.saveSupplier({
              id: rs.id,
              business_id: rs.business_id,
              name: rs.name,
              phone: rs.phone || '',
              address: rs.address,
              city: rs.city,
              ice: rs.ice,
              ifNumber: rs.if_number,
              notes: rs.notes,
              total_purchased: Number(rs.total_purchased || 0),
              total_debt: Number(rs.total_debt || 0),
              created_at: rs.created_at || new Date().toISOString(),
              updated_at: rs.updated_at || new Date().toISOString(),
            });
          }

          db.setSyncedIds('suppliers', Array.from(remoteIds));
        }
      } catch (e) {
        console.warn('Pull suppliers notice:', e);
      }

      // ==========================================
      // PHASE D: PULL HISTORICAL DATA FROM SUPABASE
      // ==========================================
      const lastSyncIso = this.lastSyncMap.get(bizId) || null;
      const effectiveBizIds = Array.from(new Set([bizId, init.user?.id, db.getTenantId()].filter(id => id && id !== 'default')));

      // D1. Pull Remote Sales (including edits to existing invoices)
      try {
        const localSales = db.getSales(bizId);
        let salesQuery = supabase
          .from('sales')
          .select('*')
          .order('created_at', { ascending: false });

        if (effectiveBizIds.length > 1) {
          salesQuery = salesQuery.in('business_id', effectiveBizIds);
        } else if (effectiveBizIds.length === 1) {
          salesQuery = salesQuery.eq('business_id', effectiveBizIds[0]);
        }

        if (localSales.length > 0 && lastSyncIso) {
          salesQuery = salesQuery.gt('created_at', lastSyncIso).limit(100);
        } else {
          salesQuery = salesQuery.limit(500);
        }

        const { data: remoteSales } = await salesQuery;

        if (remoteSales && remoteSales.length > 0) {
          const localMap = new Map(localSales.map(s => [s.id, s]));
          const pendingSaleCreates = new Set(db.getPendingCreates('sales'));
          const salesTombstones = new Set(db.getTombstones('sales'));
          const salesPendingDeletes = new Set(db.getDeleteQueue('sales'));
          const toAdd: Sale[] = [];
          const syncedIds = new Set(db.getSyncedIds('sales'));
          let updatedExisting = false;

          for (const rs of remoteSales) {
            if (salesTombstones.has(rs.id) || salesPendingDeletes.has(rs.id)) continue;
            const mappedSale: Sale = {
              id: rs.id,
              business_id: rs.business_id,
              branch_id: rs.branch_id || branchId,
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

            const existing = localMap.get(rs.id);
            if (!existing) {
              toAdd.push(mappedSale);
              syncedIds.add(rs.id);
            } else if (!pendingSaleCreates.has(rs.id)) {
              const changed =
                existing.total !== mappedSale.total ||
                existing.amount_paid !== mappedSale.amount_paid ||
                existing.amount_due !== mappedSale.amount_due ||
                existing.status !== mappedSale.status ||
                existing.payment_method !== mappedSale.payment_method ||
                existing.notes !== mappedSale.notes ||
                (existing.items?.length || 0) !== (mappedSale.items?.length || 0);
              if (changed) {
                localMap.set(rs.id, mappedSale);
                updatedExisting = true;
                processed++;
              }
              syncedIds.add(rs.id);
            }
          }

          if (toAdd.length > 0 || updatedExisting) {
            db.set('sales', [...toAdd, ...Array.from(localMap.values())]);
            processed += toAdd.length;
          }
          db.setSyncedIds('sales', Array.from(syncedIds));
        }
      } catch (e) {
        console.warn('Pull sales notice:', e);
      }

      // D2. Pull Remote Expenses
      try {
        const localExp = db.getExpenses(bizId);
        let expQuery = supabase
          .from('expenses')
          .select('*')
          .eq('business_id', bizId)
          .order('created_at', { ascending: false });

        if (localExp.length > 0 && lastSyncIso) {
          expQuery = expQuery.gt('created_at', lastSyncIso).limit(100);
        } else {
          expQuery = expQuery.limit(500);
        }

        const { data: remoteExpenses } = await expQuery;

        if (remoteExpenses && remoteExpenses.length > 0) {
          const localExpIds = new Set(localExp.map(e => e.id));
          const expTombstones = new Set(db.getTombstones('expenses'));
          const expPendingDeletes = new Set(db.getDeleteQueue('expenses'));
          const syncedExp = new Set(db.getSyncedIds('expenses'));
          const toAddExp: any[] = [];

          for (const re of remoteExpenses) {
            if (!localExpIds.has(re.id) && !expTombstones.has(re.id) && !expPendingDeletes.has(re.id)) {
              toAddExp.push({
                id: re.id,
                business_id: re.business_id,
                branch_id: re.branch_id || branchId,
                category: re.category,
                amount: Number(re.amount || 0),
                payment_method: re.payment_method || 'CASH',
                description: re.description,
                user_name: re.user_name,
                receipt_url: re.receipt_url,
                created_at: re.created_at || new Date().toISOString(),
              });
            }
            syncedExp.add(re.id);
          }
          if (toAddExp.length > 0) {
            db.set('expenses', [...toAddExp, ...localExp]);
            processed += toAddExp.length;
          }
          db.setSyncedIds('expenses', Array.from(syncedExp));
        }
      } catch (e) {
        console.warn('Pull expenses notice:', e);
      }

      // D3. Pull Remote Cash Transactions
      try {
        const localCash = db.getCashTransactions(bizId);
        let cashQuery = supabase
          .from('cash_transactions')
          .select('*')
          .eq('business_id', bizId)
          .order('created_at', { ascending: false });

        if (localCash.length > 0 && lastSyncIso) {
          cashQuery = cashQuery.gt('created_at', lastSyncIso).limit(100);
        } else {
          cashQuery = cashQuery.limit(500);
        }

        const { data: remoteCash } = await cashQuery;

        if (remoteCash && remoteCash.length > 0) {
          const localCashIds = new Set(localCash.map(c => c.id));
          const syncedCash = new Set(db.getSyncedIds('cash_transactions'));
          const toAddCash: any[] = [];

          for (const rc of remoteCash) {
            if (!localCashIds.has(rc.id)) {
              toAddCash.push({
                id: rc.id,
                business_id: rc.business_id,
                branch_id: rc.branch_id || branchId,
                type: rc.type,
                category: rc.category,
                amount: Number(rc.amount || 0),
                balance_after: Number(rc.balance_after || 0),
                reference: rc.reference,
                description: rc.description,
                user_name: rc.user_name,
                created_at: rc.created_at || new Date().toISOString(),
              });
            }
            syncedCash.add(rc.id);
          }
          if (toAddCash.length > 0) {
            db.set('cash_transactions', [...toAddCash, ...localCash]);
            processed += toAddCash.length;
          }
          db.setSyncedIds('cash_transactions', Array.from(syncedCash));
        }
      } catch (e) {
        console.warn('Pull cash notice:', e);
      }

      // D4. Pull Remote Payment Transactions
      try {
        const localPay = db.getPaymentTransactions(bizId);
        let payQuery = supabase
          .from('payment_transactions')
          .select('*')
          .eq('business_id', bizId)
          .order('created_at', { ascending: false });

        if (localPay.length > 0 && lastSyncIso) {
          payQuery = payQuery.gt('created_at', lastSyncIso).limit(100);
        } else {
          payQuery = payQuery.limit(500);
        }

        const { data: remotePayments } = await payQuery;

        if (remotePayments && remotePayments.length > 0) {
          const localPayIds = new Set(localPay.map(p => p.id));
          const syncedPay = new Set(db.getSyncedIds('payment_transactions'));
          const toAddPay: any[] = [];

          for (const rp of remotePayments) {
            if (!localPayIds.has(rp.id)) {
              toAddPay.push({
                id: rp.id,
                business_id: rp.business_id,
                branch_id: rp.branch_id || branchId,
                type: rp.type,
                entity_id: rp.entity_id,
                entity_name: rp.entity_name,
                reference_id: rp.reference_id,
                amount: Number(rp.amount || 0),
                payment_method: rp.payment_method || 'CASH',
                notes: rp.notes,
                user_name: rp.user_name,
                created_at: rp.created_at || new Date().toISOString(),
              });
            }
            syncedPay.add(rp.id);
          }
          if (toAddPay.length > 0) {
            db.set('payments', [...toAddPay, ...localPay]);
            processed += toAddPay.length;
          }
          db.setSyncedIds('payment_transactions', Array.from(syncedPay));
        }
      } catch (e) {
        console.warn('Pull payments notice:', e);
      }

      // D5. Pull Remote Sale Returns
      try {
        const localSR = db.getSaleReturns(bizId);
        let srQuery = supabase
          .from('sale_returns')
          .select('*')
          .eq('business_id', bizId)
          .order('created_at', { ascending: false });

        if (localSR.length > 0 && lastSyncIso) {
          srQuery = srQuery.gt('created_at', lastSyncIso).limit(100);
        } else {
          srQuery = srQuery.limit(500);
        }

        const { data: remoteSR } = await srQuery;
        if (remoteSR && remoteSR.length > 0) {
          const localSRIds = new Set(localSR.map(sr => sr.id));
          const syncedSR = new Set(db.getSyncedIds('sale_returns'));
          const toAddSR: any[] = [];

          for (const rsr of remoteSR) {
            if (!localSRIds.has(rsr.id)) {
              toAddSR.push({
                id: rsr.id,
                business_id: rsr.business_id,
                branch_id: rsr.branch_id || branchId,
                sale_id: rsr.sale_id,
                invoice_number: rsr.invoice_number,
                customer_id: rsr.customer_id,
                customer_name: rsr.customer_name,
                items: rsr.items || [],
                total_refund: Number(rsr.total_refund || 0),
                reason: rsr.reason || '',
                user_name: rsr.user_name || '',
                created_at: rsr.created_at || new Date().toISOString(),
              });
            }
            syncedSR.add(rsr.id);
          }
          if (toAddSR.length > 0) {
            db.set('sale_returns', [...toAddSR, ...localSR]);
            processed += toAddSR.length;
          }
          db.setSyncedIds('sale_returns', Array.from(syncedSR));
        }
      } catch (e) {
        console.warn('Pull sale_returns notice:', e);
      }

      // D6. Pull Remote Purchases
      try {
        const localPurch = db.getPurchases(bizId);
        let purchQuery = supabase
          .from('purchases')
          .select('*')
          .order('created_at', { ascending: false });

        if (effectiveBizIds.length > 1) {
          purchQuery = purchQuery.in('business_id', effectiveBizIds);
        } else if (effectiveBizIds.length === 1) {
          purchQuery = purchQuery.eq('business_id', effectiveBizIds[0]);
        }

        if (localPurch.length > 0 && lastSyncIso) {
          purchQuery = purchQuery.gt('created_at', lastSyncIso).limit(100);
        } else {
          purchQuery = purchQuery.limit(500);
        }

        const { data: remotePurch } = await purchQuery;
        if (remotePurch && remotePurch.length > 0) {
          const localPurchIds = new Set(localPurch.map(p => p.id));
          const syncedPurch = new Set(db.getSyncedIds('purchases'));
          const toAddPurch: any[] = [];

          for (const rp of remotePurch) {
            if (!localPurchIds.has(rp.id)) {
              toAddPurch.push({
                id: rp.id,
                business_id: rp.business_id,
                branch_id: rp.branch_id || branchId,
                invoice_number: rp.invoice_number,
                supplier_id: rp.supplier_id,
                supplier_name: rp.supplier_name || 'مورد عام',
                items: rp.items || [],
                subtotal: Number(rp.subtotal || 0),
                extra_fees: Number(rp.extra_fees || 0),
                discount: Number(rp.discount || 0),
                total: Number(rp.total || 0),
                amount_paid: Number(rp.amount_paid || 0),
                amount_due: Number(rp.amount_due || 0),
                payment_method: rp.payment_method || 'CASH',
                user_name: rp.user_name || 'مسؤول المشتريات',
                notes: rp.notes,
                created_at: rp.created_at || new Date().toISOString(),
              });
            }
            syncedPurch.add(rp.id);
          }
          if (toAddPurch.length > 0) {
            db.set('purchases', [...toAddPurch, ...localPurch]);
            processed += toAddPurch.length;
          }
          db.setSyncedIds('purchases', Array.from(syncedPurch));
        }
      } catch (e) {
        console.warn('Pull purchases notice:', e);
      }

      // D7. Pull Remote Purchase Returns
      try {
        const localPR = db.getPurchaseReturns(bizId);
        let prQuery = supabase
          .from('purchase_returns')
          .select('*')
          .eq('business_id', bizId)
          .order('created_at', { ascending: false });

        if (localPR.length > 0 && lastSyncIso) {
          prQuery = prQuery.gt('created_at', lastSyncIso).limit(100);
        } else {
          prQuery = prQuery.limit(500);
        }

        const { data: remotePR } = await prQuery;
        if (remotePR && remotePR.length > 0) {
          const localPRIds = new Set(localPR.map(pr => pr.id));
          const syncedPR = new Set(db.getSyncedIds('purchase_returns'));
          const toAddPR: any[] = [];

          for (const rpr of remotePR) {
            if (!localPRIds.has(rpr.id)) {
              toAddPR.push({
                id: rpr.id,
                business_id: rpr.business_id,
                branch_id: rpr.branch_id || branchId,
                purchase_id: rpr.purchase_id,
                supplier_id: rpr.supplier_id,
                supplier_name: rpr.supplier_name,
                items: rpr.items || [],
                total_refund: Number(rpr.total_refund || 0),
                reason: rpr.reason || '',
                user_name: rpr.user_name || '',
                created_at: rpr.created_at || new Date().toISOString(),
              });
            }
            syncedPR.add(rpr.id);
          }
          if (toAddPR.length > 0) {
            db.set('purchase_returns', [...toAddPR, ...localPR]);
            processed += toAddPR.length;
          }
          db.setSyncedIds('purchase_returns', Array.from(syncedPR));
        }
      } catch (e) {
        console.warn('Pull purchase_returns notice:', e);
      }

      // D8. Pull Remote Stock Movements
      try {
        const localSM = db.getStockMovements(bizId);
        let smQuery = supabase
          .from('stock_movements')
          .select('*')
          .eq('business_id', bizId)
          .order('created_at', { ascending: false });

        if (localSM.length > 0 && lastSyncIso) {
          smQuery = smQuery.gt('created_at', lastSyncIso).limit(100);
        } else {
          smQuery = smQuery.limit(500);
        }

        const { data: remoteSM } = await smQuery;
        if (remoteSM && remoteSM.length > 0) {
          const localSMIds = new Set(localSM.map(sm => sm.id));
          const syncedSM = new Set(db.getSyncedIds('stock_movements'));
          const toAddSM: any[] = [];

          for (const rsm of remoteSM) {
            if (!localSMIds.has(rsm.id)) {
              toAddSM.push({
                id: rsm.id,
                business_id: rsm.business_id,
                branch_id: rsm.branch_id || branchId,
                product_id: rsm.product_id,
                product_name: rsm.product_name,
                type: rsm.type,
                quantity_before: Number(rsm.quantity_before || 0),
                quantity_change: Number(rsm.quantity_change || 0),
                quantity_after: Number(rsm.quantity_after || 0),
                reference_id: rsm.reference_id,
                notes: rsm.notes,
                user_name: rsm.user_name || '',
                created_at: rsm.created_at || new Date().toISOString(),
              });
            }
            syncedSM.add(rsm.id);
          }
          if (toAddSM.length > 0) {
            db.set('stock_movements', [...toAddSM, ...localSM]);
            processed += toAddSM.length;
          }
          db.setSyncedIds('stock_movements', Array.from(syncedSM));
        }
      } catch (e) {
        console.warn('Pull stock_movements notice:', e);
      }

      // D9. Pull Remote Cash Closings (optional table if present in Supabase)
      try {
        const localCC = db.getCashClosings(bizId);
        const { data: remoteCC, error: ccErr } = await supabase
          .from('cash_closings')
          .select('*')
          .eq('business_id', bizId)
          .order('created_at', { ascending: false })
          .limit(200);

        if (!ccErr && remoteCC && remoteCC.length > 0) {
          const localCCIds = new Set(localCC.map(c => c.id));
          const ccTombstones = new Set(db.getTombstones('cash_closings'));
          const ccDeletes = new Set(db.getDeleteQueue('cash_closings'));
          const syncedCC = new Set(db.getSyncedIds('cash_closings'));
          const toAddCC: CashClosing[] = [];

          for (const rcc of remoteCC) {
            if (!localCCIds.has(rcc.id) && !ccTombstones.has(rcc.id) && !ccDeletes.has(rcc.id)) {
              toAddCC.push({
                id: rcc.id,
                business_id: rcc.business_id,
                branch_id: rcc.branch_id || branchId,
                closing_date: rcc.closing_date,
                closed_at: rcc.closed_at,
                user_name: rcc.user_name || '',
                opening_balance: Number(rcc.opening_balance || 0),
                total_cash_sales: Number(rcc.total_cash_sales || 0),
                total_card_sales: Number(rcc.total_card_sales || 0),
                total_credit_sales: Number(rcc.total_credit_sales || 0),
                total_cash_in: Number(rcc.total_cash_in || 0),
                total_debt_recovered: Number(rcc.total_debt_recovered || 0),
                total_cash_out: Number(rcc.total_cash_out || 0),
                total_expenses: Number(rcc.total_expenses || 0),
                theoretical_balance: Number(rcc.theoretical_balance || 0),
                actual_balance: Number(rcc.actual_balance || 0),
                difference: Number(rcc.difference || 0),
                sales_count: Number(rcc.sales_count || 0),
                notes: rcc.notes,
                created_at: rcc.created_at || new Date().toISOString(),
              });
            }
            syncedCC.add(rcc.id);
          }
          if (toAddCC.length > 0) {
            db.set('cash_closings', [...toAddCC, ...localCC]);
            processed += toAddCC.length;
          }
          db.setSyncedIds('cash_closings', Array.from(syncedCC));
        }
      } catch {
        // Optional cash_closings table
      }

      // Record successful sync time in memory to enable delta pulling during active session
      this.lastSyncMap.set(bizId, new Date().toISOString());

      // Reconcile all customer and supplier debts based on synced transactions
      db.reconcileCustomerDebts(bizId);
      db.reconcileSupplierDebts(bizId);
      return {
        success: errors.length === 0,
        processed,
        errors,
      };
    } catch (err: any) {
      return {
        success: false,
        processed,
        errors: [err.message || 'فشلت عملية المزامنة السحابية'],
      };
    }
  }

  // Instant multi-device product delete (Direct Cloud Delete + Local Tombstone)
  public async deleteProductEverywhere(id: string, businessId: string, userName: string = 'النظام'): Promise<{ success: boolean }> {
    // 1. Remove locally immediately and mark tombstone
    db.deleteProduct(id, businessId, userName);
    db.removePendingCreate('products', id);

    // 2. Direct cloud deletion if online
    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        // Step 2a: Update is_active to false first. 
        // This fires an UPDATE event via Supabase Realtime which always delivers payload.new even without REPLICA IDENTITY FULL!
        await supabase
          .from('products')
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .eq('id', id);

        // Step 2b: Delete from cloud
        const { error } = await supabase.from('products').delete().eq('id', id);
        if (!error) {
          db.clearDeleteQueue('products', [id]);
        } else {
          console.warn('Direct delete product error:', error.message);
        }

        // Step 2c: Record in deleted_records for offline device synchronization
        try {
          await supabase
            .from('deleted_records')
            .insert({
              id: `del-products-${id}-${Date.now()}`,
              table_name: 'products',
              record_id: id,
              business_id: businessId,
              deleted_at: new Date().toISOString(),
            });
        } catch {
          // Ignore if table not yet created
        }
      } catch (err) {
        console.warn('Direct delete product failed:', err);
      }
    }
    return { success: true };
  }

  // Instant multi-device business profile & logo save/update
  public async saveBusinessEverywhere(business: Business): Promise<{ success: boolean; error?: string }> {
    // 1. Save locally
    db.saveBusiness(business);

    // 2. Direct cloud upsert if online
    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        const payload = {
          id: business.id,
          name: business.name,
          activity: business.activity || 'general_store',
          currency: business.currency || 'MAD',
          phone: business.phone || null,
          address: business.address || null,
          city: business.city || null,
          ice: business.ice || null,
          if_number: business.ifNumber || null,
          rc: business.rc || null,
          patente: business.patente || null,
          cnss: business.cnss || null,
          logo: business.logo || null,
          logo_size: business.logoSize || 85,
          stamp: (business.stampEnabled === false || business.stamp === 'DISABLED')
            ? 'DISABLED'
            : (business.stamp || null),
          invoice_color: business.invoiceColor || '#C02626',
          amount_in_words_enabled: business.amountInWordsEnabled !== false,
          receipt_footer: business.receiptFooter || null,
          a4_footer: business.a4Footer || null,
          bank_info: business.bankInfo || null,
          capital: business.capital || null,
          email: business.email || null,
          tax_enabled: business.taxEnabled ?? false,
          default_tax_rate: business.defaultTaxRate ?? 20,
          scan_mode: business.scanMode || 'camera',
          bt_scanner_name: business.btScannerName || null,
          updated_at: new Date().toISOString(),
        };

        let { error } = await supabase.from('businesses').upsert(payload, { onConflict: 'id' });
        if (error && (error.message?.includes('invoice_color') || error.message?.includes('logo_size') || error.message?.includes('amount_in_words_enabled') || error.message?.includes('scan_mode') || error.message?.includes('bt_scanner_name'))) {
          console.warn('New settings columns missing in Supabase schema, retrying without them:', error.message);
          const fallbackPayload = { ...payload };
          delete (fallbackPayload as any).invoice_color;
          delete (fallbackPayload as any).logo_size;
          delete (fallbackPayload as any).amount_in_words_enabled;
          delete (fallbackPayload as any).scan_mode;
          delete (fallbackPayload as any).bt_scanner_name;
          const retry = await supabase.from('businesses').upsert(fallbackPayload, { onConflict: 'id' });
          error = retry.error;
        }

        if (error) {
          console.warn('Direct save business error:', error.message);
          return { success: false, error: error.message };
        }

        // Also sync main branch
        try {
          const branches = db.getBranches(business.id);
          const mainBranch = branches.find(b => b.is_main) || branches[0];
          if (mainBranch) {
            const branchPayload = {
              id: mainBranch.id,
              business_id: business.id,
              name: mainBranch.name || 'الفرع الرئيسي',
              city: business.city || null,
              address: business.address || null,
              phone: business.phone || null,
              is_main: true,
              created_at: mainBranch.created_at || new Date().toISOString(),
            };
            await supabase.from('branches').upsert(branchPayload, { onConflict: 'id' });
          }
        } catch (brErr) {
          console.warn('Sync branch during saveBusinessEverywhere error:', brErr);
        }

        return { success: true };
      } catch (err: any) {
        console.warn('Direct save business failed:', err);
        return { success: false, error: err?.message || 'خطأ في الاتصال' };
      }
    }
    return { success: true };
  }

  // Instant multi-device product save/update
  public async saveProductEverywhere(product: Product, userName: string = 'النظام'): Promise<{ success: boolean; error?: string }> {
    // 1. Save locally
    db.saveProduct(product, userName);
    if (product.image_url) {
      imageService.setImage(product.id, product.image_url);
    }

    // 2. Direct cloud upsert if online
    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        // Ensure business exists in Supabase to satisfy foreign keys without overwriting customized properties
        try {
          const currentBiz = db.getBusiness(product.business_id) || db.get<Business>('businesses')[0];
          await supabase.from('businesses').upsert({
            id: product.business_id,
            name: currentBiz?.name || 'المحل التجاري',
            currency: currentBiz?.currency || 'MAD',
            invoice_color: currentBiz?.invoiceColor || '#C02626',
            tax_enabled: currentBiz?.taxEnabled ?? true,
            default_tax_rate: currentBiz?.defaultTaxRate ?? 20,
            created_at: new Date().toISOString(),
          }, { onConflict: 'id' });
        } catch {}

        // Ensure category exists in Supabase if category_id is present
        if (product.category_id) {
          try {
            const cat = db.getCategories(product.business_id).find(c => c.id === product.category_id);
            await supabase.from('categories').upsert({
              id: product.category_id,
              business_id: product.business_id,
              name: cat ? cat.name : 'عام',
              icon: cat?.icon || 'tag',
              color: cat?.color || '#0284c7',
              created_at: cat?.created_at || new Date().toISOString(),
            }, { onConflict: 'id' });
          } catch {}
        }

        const payload = {
          id: product.id,
          business_id: product.business_id,
          branch_id: product.branch_id,
          category_id: product.category_id || null,
          barcode: product.barcode || null,
          sku: product.sku || null,
          name: product.name,
          description: encodeSizesToDescription(product.description, product.sizes),
          purchase_price: product.purchase_price || 0,
          sale_price: product.sale_price || 0,
          wholesale_price: product.wholesale_price || null,
          current_stock: product.sizes && product.sizes.length > 0 ? sumSizesStock(product.sizes) : (product.current_stock || 0),
          min_stock: product.min_stock || 0,
          unit: product.unit || 'قطعة',
          tax_rate: product.tax_rate ?? 20,
          supplier_id: product.supplier_id || null,
          expiry_date: product.expiry_date || null,
          image_url: product.image_url || null,
          is_active: product.is_active !== false,
          created_at: product.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const { error } = await supabase.from('products').upsert(payload, { onConflict: 'id' });
        if (!error) {
          db.addSyncedId('products', product.id);
          db.clearPendingCreates('products', [product.id]);
          return { success: true };
        } else {
          console.warn('Direct save product error:', error.message);
          db.addPendingCreate('products', product.id);
          return { success: false, error: error.message };
        }
      } catch (err: any) {
        console.warn('Direct save product failed:', err);
        db.addPendingCreate('products', product.id);
        return { success: false, error: err?.message || 'خطأ في الاتصال' };
      }
    } else {
      db.addPendingCreate('products', product.id);
    }
    return { success: true };
  }

  // Instant multi-device customer save/update
  public async saveCustomerEverywhere(customer: Customer): Promise<{ success: boolean }> {
    db.saveCustomer(customer);
    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        const payload = {
          id: customer.id,
          business_id: customer.business_id,
          name: customer.name,
          phone: customer.phone || '',
          address: customer.address || null,
          city: customer.city || null,
          ice: customer.ice || null,
          if_number: customer.ifNumber || null,
          notes: customer.notes || null,
          credit_limit: customer.credit_limit || 0,
          total_spent: customer.total_spent || 0,
          total_debt: customer.total_debt || 0,
          created_at: customer.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const { error } = await supabase.from('customers').upsert(payload);
        if (!error) {
          db.addSyncedId('customers', customer.id);
          db.clearPendingCreates('customers', [customer.id]);
        } else {
          console.warn('Direct save customer error:', error.message);
          db.addPendingCreate('customers', customer.id);
        }
      } catch (err) {
        console.warn('Direct save customer failed:', err);
        db.addPendingCreate('customers', customer.id);
      }
    } else {
      db.addPendingCreate('customers', customer.id);
    }
    return { success: true };
  }

  // Instant multi-device supplier save/update
  public async saveSupplierEverywhere(supplier: Supplier): Promise<{ success: boolean }> {
    db.saveSupplier(supplier);
    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        const payload = {
          id: supplier.id,
          business_id: supplier.business_id,
          name: supplier.name,
          phone: supplier.phone || '',
          address: supplier.address || null,
          city: supplier.city || null,
          ice: supplier.ice || null,
          if_number: supplier.ifNumber || null,
          notes: supplier.notes || null,
          total_purchased: supplier.total_purchased || 0,
          total_debt: supplier.total_debt || 0,
          created_at: supplier.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const { error } = await supabase.from('suppliers').upsert(payload);
        if (!error) {
          db.addSyncedId('suppliers', supplier.id);
          db.clearPendingCreates('suppliers', [supplier.id]);
        } else {
          console.warn('Direct save supplier error:', error.message);
          db.addPendingCreate('suppliers', supplier.id);
        }
      } catch (err) {
        console.warn('Direct save supplier failed:', err);
        db.addPendingCreate('suppliers', supplier.id);
      }
    } else {
      db.addPendingCreate('suppliers', supplier.id);
    }
    return { success: true };
  }

  public async saveCategoryEverywhere(category: Category): Promise<{ success: boolean }> {
    db.saveCategory(category);
    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        const { error } = await supabase.from('categories').upsert({
          id: category.id,
          business_id: category.business_id,
          name: category.name,
          color: category.color || '#0d9488',
          icon: category.icon || 'tag',
          created_at: category.created_at || new Date().toISOString(),
        });
        if (!error) {
          db.addSyncedId('categories', category.id);
          db.clearPendingCreates('categories', [category.id]);
        } else {
          db.addPendingCreate('categories', category.id);
        }
      } catch (err) {
        console.warn('Direct save category failed:', err);
        db.addPendingCreate('categories', category.id);
      }
    } else {
      db.addPendingCreate('categories', category.id);
    }
    return { success: true };
  }

  public async deleteCategoryEverywhere(id: string, businessId?: string): Promise<{ success: boolean }> {
    db.deleteCategory(id);
    db.removePendingCreate('categories', id);
    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        const { error } = await supabase.from('categories').delete().eq('id', id);
        if (!error) db.clearDeleteQueue('categories', [id]);
        if (businessId) {
          try {
            await supabase.from('deleted_records').insert({
              id: `del-categories-${id}-${Date.now()}`,
              table_name: 'categories',
              record_id: id,
              business_id: businessId,
              deleted_at: new Date().toISOString(),
            });
          } catch {
            // Ignore if deleted_records not created
          }
        }
      } catch (e) {
        console.warn('Cloud delete category notice:', e);
      }
    }
    return { success: true };
  }

  public async deleteCustomerEverywhere(id: string, businessId?: string): Promise<{ success: boolean }> {
    db.deleteCustomer(id);
    db.removePendingCreate('customers', id);
    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        const { error } = await supabase.from('customers').delete().eq('id', id);
        if (!error) db.clearDeleteQueue('customers', [id]);
        if (businessId) {
          try {
            await supabase.from('deleted_records').insert({
              id: `del-customers-${id}-${Date.now()}`,
              table_name: 'customers',
              record_id: id,
              business_id: businessId,
              deleted_at: new Date().toISOString(),
            });
          } catch {
            // Ignore if table not yet created
          }
        }
      } catch (e) {
        console.warn('Cloud delete customer notice:', e);
      }
    }
    return { success: true };
  }

  public async deleteSupplierEverywhere(id: string, businessId?: string): Promise<{ success: boolean }> {
    db.deleteSupplier(id);
    db.removePendingCreate('suppliers', id);
    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        const { error } = await supabase.from('suppliers').delete().eq('id', id);
        if (!error) db.clearDeleteQueue('suppliers', [id]);
        if (businessId) {
          try {
            await supabase.from('deleted_records').insert({
              id: `del-suppliers-${id}-${Date.now()}`,
              table_name: 'suppliers',
              record_id: id,
              business_id: businessId,
              deleted_at: new Date().toISOString(),
            });
          } catch {
            // Ignore if table not yet created
          }
        }
      } catch (e) {
        console.warn('Cloud delete supplier notice:', e);
      }
    }
    return { success: true };
  }

  public async deleteSaleEverywhere(
    saleId: string, 
    businessId: string, 
    branchId?: string, 
    userName: string = 'النظام'
  ): Promise<{ success: boolean; restoredItemsCount: number }> {
    const res = db.deleteSale(saleId, businessId, branchId, userName);
    if (!res.success) return { success: false, restoredItemsCount: 0 };

    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        const { error } = await supabase.from('sales').delete().eq('id', saleId);
        if (!error) {
          db.clearDeleteQueue('sales', [saleId]);
        }
        if (businessId) {
          try {
            await supabase.from('deleted_records').insert({
              id: `del-sales-${saleId}-${Date.now()}`,
              table_name: 'sales',
              record_id: saleId,
              business_id: businessId,
              deleted_at: new Date().toISOString(),
            });
          } catch {
            // Ignore if deleted_records table doesn't exist
          }
        }
        // Sync updated products in background to push restored stock to cloud
        this.syncAll().catch(e => console.warn('Sync after delete sale error:', e));
      } catch (e) {
        console.warn('Cloud delete sale notice:', e);
      }
    }

    return { success: true, restoredItemsCount: res.restoredItemsCount };
  }

  public async deleteExpenseEverywhere(
    expenseId: string, 
    businessId: string, 
    userName: string = 'Admin'
  ): Promise<{ success: boolean }> {
    db.deleteExpense(expenseId, businessId, userName);

    const supabase = getSupabase();
    if (supabase && isSupabaseConfigured() && navigator.onLine) {
      try {
        const { error } = await supabase.from('expenses').delete().eq('id', expenseId);
        if (!error) {
          db.clearDeleteQueue('expenses', [expenseId]);
        }
      } catch (e) {
        console.warn('Cloud delete expense notice:', e);
      }
    }

    return { success: true };
  }

  // Fast direct pull for sales on view entry or manual refresh
  public async pullSalesDirectly(bizId?: string): Promise<{ success: boolean; count: number }> {
    const supabase = getSupabase();
    if (!supabase || !isSupabaseConfigured() || !navigator.onLine) {
      return { success: false, count: 0 };
    }

    try {
      const init = db.initialize();
      const effectiveBizId = bizId || init.business.id;
      const effectiveBizIds = Array.from(new Set([effectiveBizId, init.user?.id, db.getTenantId()].filter(id => id && id !== 'default')));

      let salesQuery = supabase
        .from('sales')
        .select('*')
        .order('created_at', { ascending: false });

      if (effectiveBizIds.length > 1) {
        salesQuery = salesQuery.in('business_id', effectiveBizIds);
      } else if (effectiveBizIds.length === 1) {
        salesQuery = salesQuery.eq('business_id', effectiveBizIds[0]);
      }

      salesQuery = salesQuery.limit(200);

      const { data: remoteSales, error } = await salesQuery;
      if (error || !remoteSales) return { success: false, count: 0 };

      const localSales = db.getSales(effectiveBizId);
      const localIds = new Set(localSales.map(s => s.id));
      const salesTombstones = new Set(db.getTombstones('sales'));
      const salesPendingDeletes = new Set(db.getDeleteQueue('sales'));
      const toAdd: any[] = [];

      for (const rs of remoteSales) {
        if (!localIds.has(rs.id) && !salesTombstones.has(rs.id) && !salesPendingDeletes.has(rs.id)) {
          toAdd.push({
            id: rs.id,
            business_id: rs.business_id,
            branch_id: rs.branch_id || init.branch.id,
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
          });
        }
      }

      if (toAdd.length > 0) {
        db.set('sales', [...toAdd, ...localSales]);
        this.notifySyncListeners({
          success: true,
          processed: toAdd.length,
          errors: []
        });
      }
      return { success: true, count: toAdd.length };
    } catch (e) {
      console.warn('pullSalesDirectly error:', e);
      return { success: false, count: 0 };
    }
  }

  public async syncSaleAndStockEverywhere(sale: Sale): Promise<void> {
    const supabase = getSupabase();
    if (!supabase || !isSupabaseConfigured() || !navigator.onLine) {
      return;
    }
    try {
      const salePayload = {
        id: sale.id,
        business_id: sale.business_id,
        branch_id: sale.branch_id,
        invoice_number: sale.invoice_number,
        customer_id: sale.customer_id || null,
        customer_name: sale.customer_name || 'زبون عام',
        items: sale.items || [],
        subtotal: sale.subtotal || 0,
        discount: sale.discount || 0,
        tax_total: sale.tax_total || 0,
        total: sale.total || 0,
        amount_paid: sale.amount_paid || 0,
        amount_due: sale.amount_due || 0,
        payment_method: sale.payment_method || 'CASH',
        status: sale.status || 'COMPLETED',
        user_name: sale.user_name || 'كاشير',
        notes: sale.notes || null,
        created_at: sale.created_at || new Date().toISOString(),
      };
      await supabase.from('sales').upsert(salePayload);
      db.addSyncedId('sales', sale.id);

      const productUpdates = sale.items.map(async (item: any) => {
        const prod = db.getProductById(item.product_id);
        if (prod) {
          const { error } = await supabase
            .from('products')
            .update({ 
              current_stock: prod.current_stock,
              description: encodeSizesToDescription(prod.description, prod.sizes),
              updated_at: prod.updated_at || new Date().toISOString() 
            })
            .eq('id', prod.id);
          if (!error) {
            db.clearPendingCreates('products', [prod.id]);
          }
        }
      });
      await Promise.allSettled(productUpdates);
      this.syncAll().catch(() => {});
    } catch (e) {
      console.warn('Sync sale and stock notice:', e);
    }
  }

  private activePullPromise: Promise<{ success: boolean; count: number }> | null = null;

  public async pullProductsDirectly(targetBizId?: string): Promise<{ success: boolean; count: number }> {
    if (this.activePullPromise) {
      return this.activePullPromise;
    }

    this.activePullPromise = (async () => {
      const supabase = getSupabase();
      if (!supabase || !isSupabaseConfigured() || !navigator.onLine) {
        return { success: false, count: db.getProducts().length };
      }

      try {
        const bizId = targetBizId || db.get<Business>('businesses')[0]?.id || db.getTenantId();
        let candidateBizIds = Array.from(new Set([
          bizId,
          db.getTenantId(),
          bizId && bizId.startsWith('biz-') ? bizId.replace('biz-', '') : `biz-${bizId}`
        ])).filter(Boolean);

        try {
          const { data: { session } } = await supabase.auth.getSession();
          if (session?.user) {
            const uid = session.user.id;
            const uemail = (session.user.email || '').trim().toLowerCase();
            candidateBizIds.push(uid, `biz-${uid.substring(0, 8)}`);
            if (uemail) {
              const { data: userBizList } = await supabase
                .from('businesses')
                .select('id')
                .or(`id.eq.${uid},id.eq.biz-${uid.substring(0, 8)},email.eq.${uemail}`);
              if (userBizList) {
                for (const ub of userBizList) {
                  if (ub.id) candidateBizIds.push(ub.id);
                }
              }
            }
          }
        } catch {}
        candidateBizIds = Array.from(new Set(candidateBizIds)).filter(Boolean);

        // Fetch lightweight fields to prevent memory crashes and browser freezes on login
        const { data: remoteProducts, error } = await supabase
          .from('products')
          .select('id, business_id, branch_id, category_id, barcode, sku, name, description, purchase_price, sale_price, wholesale_price, current_stock, min_stock, unit, tax_rate, is_active, created_at, updated_at')
          .in('business_id', candidateBizIds);

        if (!error && remoteProducts && remoteProducts.length > 0) {
          const localProducts = db.getProducts();
          const localMap = new Map(localProducts.map(p => [p.id, p]));
          const prodTombstones = new Set(db.getTombstones('products'));
          const prodPendingDeletes = new Set(db.getDeleteQueue('products'));

          const pendingCreates = new Set(db.getPendingCreates('products'));

          const activeRemote: Product[] = (remoteProducts as any[])
            .filter((rp: any) => rp.is_active !== false && !prodTombstones.has(rp.id) && !prodPendingDeletes.has(rp.id))
            .map((rp: any) => {
              const lp = localMap.get(rp.id);
              const hasLocalPending = pendingCreates.has(rp.id);
              const localIsNewer = lp && new Date(lp.updated_at || 0).getTime() > new Date(rp.updated_at || 0).getTime();
              const keepLocal = lp && (hasLocalPending || localIsNewer);
              const decoded = decodeSizesFromDescription(rp.description);
              const resolvedSizes = keepLocal ? lp.sizes : decoded.sizes;
              return {
                id: rp.id,
                business_id: rp.business_id || bizId,
                branch_id: rp.branch_id || lp?.branch_id || '',
                category_id: rp.category_id,
                barcode: rp.barcode || '',
                sku: rp.sku || '',
                name: rp.name,
                description: keepLocal ? lp.description : rp.description,
                sizes: resolvedSizes,
                purchase_price: Number(rp.purchase_price || 0),
                sale_price: Number(rp.sale_price || 0),
                wholesale_price: rp.wholesale_price ? Number(rp.wholesale_price) : undefined,
                current_stock: keepLocal ? lp.current_stock : (resolvedSizes && resolvedSizes.length > 0 ? sumSizesStock(resolvedSizes) : Number(rp.current_stock || 0)),
                min_stock: Number(rp.min_stock || 0),
                unit: rp.unit || 'قطعة',
                tax_rate: Number(rp.tax_rate ?? 20),
                is_active: true,
                image_url: lp?.image_url || '',
                created_at: rp.created_at || new Date().toISOString(),
                updated_at: keepLocal ? lp.updated_at : (rp.updated_at || new Date().toISOString()),
              };
            });

          const mergedMap = new Map<string, Product>();
          for (const rp of activeRemote) {
            mergedMap.set(rp.id, rp);
          }
          for (const lp of localProducts) {
            if (!prodTombstones.has(lp.id) && !prodPendingDeletes.has(lp.id) && !mergedMap.has(lp.id)) {
              mergedMap.set(lp.id, lp);
            }
          }

          const mergedProducts = Array.from(mergedMap.values());
          db.set('products', mergedProducts);
          db.setSyncedIds('products', Array.from(new Set([...db.getSyncedIds('products'), ...activeRemote.map(p => p.id)])));
          this.notifySyncListeners({
            success: true,
            processed: activeRemote.length,
            errors: []
          });
          return { success: true, count: mergedProducts.length };
        }
      } catch (e) {
        console.warn('pullProductsDirectly error:', e);
      } finally {
        this.activePullPromise = null;
      }
      return { success: false, count: db.getProducts().length };
    })();

    return this.activePullPromise;
  }
}

export const syncEngine = new SyncEngine();
