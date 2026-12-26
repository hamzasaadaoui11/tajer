import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Package,
  PackageCheck,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Truck,
  Webhook,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type {
  DeliveryAuthType,
  DeliveryCompany,
  DeliveryCompanyPayload,
  DeliverySyncLog,
  DeliveryWebhookEvent,
  Shipment,
  ShipmentStatus,
  WebhookSignatureMode,
} from '../../types/delivery';
import {
  ALL_SHIPMENT_STATUSES,
  computeStagnationInfo,
  IN_TRANSIT_STATUSES,
  STATUS_LABELS,
} from '../../utils/deliveryStatus';
import {
  deleteDeliveryCompany,
  fetchDeliveryCompanies,
  fetchDeliverySyncLogs,
  fetchDeliveryWebhookEvents,
  fetchShipments,
  getDeliveryServerHealth,
  revealDeliveryCompanyApiKey,
  saveDeliveryCompany,
  subscribeToDeliveryRealtime,
  triggerCarrierSync,
  type DeliveryServerHealth,
} from '../../services/deliveryService';
import { DeliveryQRScannerModal } from './DeliveryQRScannerModal';
import { ShipmentDetailModal } from './ShipmentDetailModal';

type DeliveryTab = 'shipments' | 'stagnant' | 'returns' | 'companies' | 'logs';

const statusToneClasses: Record<'neutral' | 'info' | 'warning' | 'success' | 'danger', string> = {
  neutral: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  info: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  warning: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  success: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  danger: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
};

interface CompanyFormState {
  id?: string;
  name: string;
  provider_code: string;
  api_base_url: string;
  tracking_endpoint_template: string;
  http_method: 'GET' | 'POST';
  auth_type: DeliveryAuthType;
  auth_header_name: string;
  api_key: string;
  has_api_key: boolean;
  api_key_last4: string | null;
  clear_api_key: boolean;
  api_secret: string;
  has_api_secret: boolean;
  clear_api_secret: boolean;
  webhook_enabled: boolean;
  webhook_secret: string;
  has_webhook_secret: boolean;
  clear_webhook_secret: boolean;
  webhook_signature_header: string;
  webhook_signature_mode: WebhookSignatureMode;
  polling_enabled: boolean;
  polling_interval_minutes: number;
  rate_limit_per_minute: number;
  status_field_path: string;
  tracking_field_path: string;
  updated_at_field_path: string;
  status_mapping_json: string;
  urgent_triggers_return: boolean;
  is_active: boolean;
}

const emptyCompanyForm = (): CompanyFormState => ({
  name: '',
  provider_code: 'custom',
  api_base_url: '',
  tracking_endpoint_template: '',
  http_method: 'GET',
  auth_type: 'bearer',
  auth_header_name: 'Authorization',
  api_key: '',
  has_api_key: false,
  api_key_last4: null,
  clear_api_key: false,
  api_secret: '',
  has_api_secret: false,
  clear_api_secret: false,
  webhook_enabled: false,
  webhook_secret: '',
  has_webhook_secret: false,
  clear_webhook_secret: false,
  webhook_signature_header: 'X-Webhook-Signature',
  webhook_signature_mode: 'hmac_sha256',
  polling_enabled: false,
  polling_interval_minutes: 30,
  rate_limit_per_minute: 30,
  status_field_path: 'status',
  tracking_field_path: 'tracking_number',
  updated_at_field_path: 'updated_at',
  status_mapping_json: '{}',
  urgent_triggers_return: false,
  is_active: true,
});

export const DeliveriesView: React.FC = () => {
  const { business, lang, formatCurrency } = useApp();
  const isAr = lang === 'ar';
  const locale = isAr ? 'ar-MA' : 'fr-FR';

  const [activeTab, setActiveTab] = useState<DeliveryTab>('shipments');
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [companies, setCompanies] = useState<DeliveryCompany[]>([]);
  const [syncLogs, setSyncLogs] = useState<DeliverySyncLog[]>([]);
  const [webhookEvents, setWebhookEvents] = useState<DeliveryWebhookEvent[]>([]);
  const [serverHealth, setServerHealth] = useState<DeliveryServerHealth | null>(null);

  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [sqlCopied, setSqlCopied] = useState(false);
  const [migrationSqlPreview, setMigrationSqlPreview] = useState<string>('');
  const [showSqlModal, setShowSqlModal] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [stagnationSubFilter, setStagnationSubFilter] = useState<'all' | '15' | '30'>('all');

  // Modals & Action states
  const [scannerModal, setScannerModal] = useState<{
    open: boolean;
    mode: 'register' | 'return_confirm';
  }>({ open: false, mode: 'register' });
  const [selectedShipment, setSelectedShipment] = useState<Shipment | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Company editor state
  const companyFormRef = useRef<HTMLFormElement | null>(null);
  const [editingCompany, setEditingCompany] = useState<CompanyFormState | null>(null);
  const [showAdvancedCompanyFields, setShowAdvancedCompanyFields] = useState(false);
  const [showApiKeyPlain, setShowApiKeyPlain] = useState(true);
  const [loadingApiKey, setLoadingApiKey] = useState(false);
  const [apiKeyUnreadable, setApiKeyUnreadable] = useState(false);
  const [copiedApiKey, setCopiedApiKey] = useState(false);
  const [savingCompany, setSavingCompany] = useState(false);
  const [companyFormError, setCompanyFormError] = useState('');
  const [copiedCompanyWebhookId, setCopiedCompanyWebhookId] = useState<string | null>(null);

  const scrollToCompanyForm = useCallback(() => {
    requestAnimationFrame(() => {
      companyFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  const showToast = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  const loadAll = useCallback(async () => {
    if (!business?.id) return;
    setLoading(true);
    try {
      const [shipRes, compRes, logsRes, whkRes, health] = await Promise.all([
        fetchShipments(business.id),
        fetchDeliveryCompanies(business.id),
        fetchDeliverySyncLogs(business.id),
        fetchDeliveryWebhookEvents(business.id),
        getDeliveryServerHealth(),
      ]);

      const missing = Boolean(
        shipRes.schemaMissing || compRes.schemaMissing || logsRes.schemaMissing || whkRes.schemaMissing
      );
      setSchemaMissing(missing);
      setShipments(shipRes.data || []);
      setCompanies(compRes.data || []);
      setSyncLogs(logsRes.data || []);
      setWebhookEvents(whkRes.data || []);
      setServerHealth(health);
    } finally {
      setLoading(false);
    }
  }, [business?.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Realtime Supabase subscription for instant multi-device / webhook / polling updates
  useEffect(() => {
    if (!business?.id || schemaMissing) return;
    return subscribeToDeliveryRealtime(business.id, () => {
      loadAll();
    });
  }, [business?.id, schemaMissing, loadAll]);

  const companiesById = useMemo(() => {
    const map = new Map<string, DeliveryCompany>();
    for (const c of companies) map.set(c.id, c);
    return map;
  }, [companies]);

  // Dynamic Stagnation & KPI Computation
  const enrichedShipments = useMemo(() => {
    const nowMs = Date.now();
    return shipments.map((s) => ({
      shipment: s,
      stagnation: computeStagnationInfo(s, nowMs),
    }));
  }, [shipments]);

  const kpis = useMemo(() => {
    let total = enrichedShipments.length;
    let inTransit = 0;
    let delivered = 0;
    let stagnant15 = 0;
    let critical30 = 0;
    let returnsToRecover = 0;

    for (const item of enrichedShipments) {
      const st = item.shipment.current_status;
      if (IN_TRANSIT_STATUSES.has(st)) inTransit += 1;
      if (st === 'livre') delivered += 1;
      if (item.stagnation.level === 'stagnant_15') stagnant15 += 1;
      if (item.stagnation.level === 'critical_30') critical30 += 1;
      if (item.shipment.return_pending) returnsToRecover += 1;
    }

    return {
      total,
      inTransit,
      delivered,
      stagnant15: stagnant15 + critical30, // Total >15 days
      stagnant15Only: stagnant15,
      critical30,
      returnsToRecover,
    };
  }, [enrichedShipments]);

  // Filtered shipments for main tab
  const filteredShipments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedShipments.filter(({ shipment }) => {
      if (q) {
        const hit =
          shipment.tracking_number.toLowerCase().includes(q) ||
          (shipment.order_number || '').toLowerCase().includes(q) ||
          (shipment.customer_name || '').toLowerCase().includes(q) ||
          (shipment.customer_phone || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (companyFilter && shipment.delivery_company_id !== companyFilter) return false;
      if (statusFilter && shipment.current_status !== statusFilter) return false;
      if (dateFrom) {
        const fromMs = new Date(`${dateFrom}T00:00:00`).getTime();
        if (new Date(shipment.scanned_at).getTime() < fromMs) return false;
      }
      if (dateTo) {
        const toMs = new Date(`${dateTo}T23:59:59`).getTime();
        if (new Date(shipment.scanned_at).getTime() > toMs) return false;
      }
      return true;
    });
  }, [enrichedShipments, searchQuery, companyFilter, statusFilter, dateFrom, dateTo]);

  // Stagnant shipments (+15d and +30d), strictly excluding livre & retourne_marchand
  const stagnantShipments = useMemo(() => {
    return enrichedShipments
      .filter(({ stagnation }) => {
        if (!stagnation.isStagnant) return false;
        if (stagnationSubFilter === '15') return stagnation.level === 'stagnant_15';
        if (stagnationSubFilter === '30') return stagnation.level === 'critical_30';
        return true;
      })
      .sort((a, b) => b.stagnation.daysWithoutUpdate - a.stagnation.daysWithoutUpdate);
  }, [enrichedShipments, stagnationSubFilter]);

  // Returns to recover queue (strictly return_pending === true, never auto-expired)
  const pendingReturnShipments = useMemo(() => {
    return enrichedShipments
      .filter(({ shipment }) => shipment.return_pending)
      .sort((a, b) => {
        const aTime = new Date(a.shipment.return_pending_since || a.shipment.last_status_at).getTime();
        const bTime = new Date(b.shipment.return_pending_since || b.shipment.last_status_at).getTime();
        return aTime - bTime; // Oldest pending returns first
      });
  }, [enrichedShipments]);

  const handleManualSyncAll = async (companyId?: string) => {
    if (syncingAll) return;
    setSyncingAll(true);
    try {
      const res = await triggerCarrierSync(business.id, companyId);
      if (!res.ok) {
        showToast('error', res.error || 'Échec de synchronisation.');
        return;
      }
      if (!res.results || res.results.length === 0) {
        showToast(
          'info',
          res.message ||
            (isAr
              ? 'لا توجد شركة توصيل مفعلة ومضبوطة للمزامنة.'
              : 'Aucune société de livraison active configurée pour la synchronisation.')
        );
      } else {
        const totalUpdated = res.results.reduce((acc, r) => acc + (r.updated || 0), 0);
        const totalChecked = res.results.reduce((acc, r) => acc + (r.checked || 0), 0);
        const skippedCount = res.results.filter((r) => r.status === 'skipped').length;
        if (skippedCount === res.results.length) {
          showToast(
            'info',
            res.results[0]?.message ||
              (isAr
                ? 'تم تخطي المزامنة: أكمل إعدادات API لشركة التوصيل أولاً.'
                : 'Synchronisation ignorée : complétez d’abord la configuration API du transporteur.')
          );
        } else {
          showToast(
            'success',
            isAr
              ? `تم فحص ${totalChecked} طرد وتحديث ${totalUpdated} حالة.`
              : `${totalChecked} colis vérifié(s), ${totalUpdated} statut(s) mis à jour.`
          );
        }
      }
      await loadAll();
    } finally {
      setSyncingAll(false);
    }
  };

  const openNewCompanyForm = () => {
    setCompanyFormError('');
    setShowAdvancedCompanyFields(false);
    setShowApiKeyPlain(true);
    setLoadingApiKey(false);
    setApiKeyUnreadable(false);
    setCopiedApiKey(false);
    setEditingCompany(emptyCompanyForm());
    scrollToCompanyForm();
  };

  const openEditCompanyForm = (c: DeliveryCompany) => {
    setCompanyFormError('');
    setShowAdvancedCompanyFields(Boolean(c.api_base_url || c.webhook_enabled || c.polling_enabled));
    setShowApiKeyPlain(true);
    setApiKeyUnreadable(false);
    setCopiedApiKey(false);
    setEditingCompany({
      id: c.id,
      name: c.name,
      provider_code: c.provider_code || 'custom',
      api_base_url: c.api_base_url || '',
      tracking_endpoint_template: c.tracking_endpoint_template || '',
      http_method: c.http_method || 'GET',
      auth_type: c.auth_type || 'bearer',
      auth_header_name: c.auth_header_name || 'Authorization',
      api_key: '',
      has_api_key: Boolean(c.has_api_key),
      api_key_last4: c.api_key_last4 || null,
      clear_api_key: false,
      api_secret: '',
      has_api_secret: Boolean(c.has_api_secret),
      clear_api_secret: false,
      webhook_enabled: Boolean(c.webhook_enabled),
      webhook_secret: '',
      has_webhook_secret: Boolean(c.has_webhook_secret),
      clear_webhook_secret: false,
      webhook_signature_header: c.webhook_signature_header || 'X-Webhook-Signature',
      webhook_signature_mode: c.webhook_signature_mode || 'hmac_sha256',
      polling_enabled: Boolean(c.polling_enabled),
      polling_interval_minutes: c.polling_interval_minutes || 30,
      rate_limit_per_minute: c.rate_limit_per_minute || 30,
      status_field_path: c.status_field_path || 'status',
      tracking_field_path: c.tracking_field_path || 'tracking_number',
      updated_at_field_path: c.updated_at_field_path || 'updated_at',
      status_mapping_json: JSON.stringify(c.status_mapping || {}, null, 2),
      urgent_triggers_return: Boolean(c.urgent_triggers_return),
      is_active: c.is_active !== false,
    });
    scrollToCompanyForm();

    if (c.has_api_key && business?.id) {
      const targetId = c.id;
      setLoadingApiKey(true);
      revealDeliveryCompanyApiKey(targetId, business.id)
        .then((res) => {
          setEditingCompany((prev) => {
            if (!prev || prev.id !== targetId) return prev;
            if (prev.api_key.trim()) return prev;
            if (res.decryptable && res.api_key) {
              return { ...prev, api_key: res.api_key };
            }
            return prev;
          });
          if (res.has_api_key && !res.decryptable) {
            setApiKeyUnreadable(true);
          }
        })
        .finally(() => {
          setLoadingApiKey(false);
        });
    } else {
      setLoadingApiKey(false);
    }
  };

  const handleCopyApiKey = async (value: string) => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value.trim());
      setCopiedApiKey(true);
      setTimeout(() => setCopiedApiKey(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCompany || savingCompany) return;

    const trimmedName = editingCompany.name.trim();
    if (!trimmedName) {
      setCompanyFormError(
        isAr ? 'يرجى إدخال اسم شركة التوصيل.' : 'Veuillez saisir le nom de la société de livraison.'
      );
      scrollToCompanyForm();
      return;
    }

    let parsedMapping: Record<string, ShipmentStatus> = {};
    try {
      const trimmedMap = editingCompany.status_mapping_json.trim();
      parsedMapping = trimmedMap ? JSON.parse(trimmedMap) : {};
    } catch {
      setCompanyFormError(
        isAr
          ? 'تنسيق JSON لخريطة الحالات غير صالح.'
          : 'Le JSON de correspondance des statuts est invalide.'
      );
      scrollToCompanyForm();
      return;
    }

    setCompanyFormError('');
    setSavingCompany(true);
    try {
      const trimmedApiKey = editingCompany.api_key.trim();
      const trimmedApiSecret = editingCompany.api_secret.trim();
      const trimmedWebhookSecret = editingCompany.webhook_secret.trim();

      const payload: DeliveryCompanyPayload = {
        id: editingCompany.id,
        business_id: business.id,
        name: trimmedName,
        provider_code: editingCompany.provider_code.trim() || 'custom',
        api_base_url: editingCompany.api_base_url.trim() || undefined,
        tracking_endpoint_template: editingCompany.tracking_endpoint_template.trim() || undefined,
        http_method: editingCompany.http_method,
        auth_type: editingCompany.auth_type,
        auth_header_name: editingCompany.auth_header_name.trim() || 'Authorization',
        ...(trimmedApiKey
          ? { api_key: trimmedApiKey }
          : editingCompany.clear_api_key
          ? { clear_api_key: true }
          : {}),
        ...(trimmedApiSecret
          ? { api_secret: trimmedApiSecret }
          : editingCompany.clear_api_secret
          ? { clear_api_secret: true }
          : {}),
        webhook_enabled: editingCompany.webhook_enabled,
        ...(trimmedWebhookSecret
          ? { webhook_secret: trimmedWebhookSecret }
          : editingCompany.clear_webhook_secret
          ? { clear_webhook_secret: true }
          : {}),
        webhook_signature_header:
          editingCompany.webhook_signature_header.trim() || 'X-Webhook-Signature',
        webhook_signature_mode: editingCompany.webhook_signature_mode,
        polling_enabled: editingCompany.polling_enabled,
        polling_interval_minutes: Math.max(5, Math.min(1440, Number(editingCompany.polling_interval_minutes) || 30)),
        rate_limit_per_minute: Math.max(1, Math.min(600, Number(editingCompany.rate_limit_per_minute) || 30)),
        status_field_path: editingCompany.status_field_path.trim() || 'status',
        tracking_field_path: editingCompany.tracking_field_path.trim() || 'tracking_number',
        updated_at_field_path: editingCompany.updated_at_field_path.trim() || 'updated_at',
        status_mapping: parsedMapping,
        urgent_triggers_return: editingCompany.urgent_triggers_return,
        is_active: editingCompany.is_active,
      };

      const res = await saveDeliveryCompany(payload);
      if (res.error) {
        setCompanyFormError(res.error);
        scrollToCompanyForm();
        return;
      }

      if (res.company) {
        const saved = res.company;
        setCompanies((prev) => {
          const exists = prev.some((c) => c.id === saved.id);
          return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...prev];
        });
      }

      const wasEdit = Boolean(editingCompany.id);
      setEditingCompany(null);
      showToast(
        'success',
        wasEdit
          ? isAr
            ? 'تم تحديث إعدادات ومفتاح شركة التوصيل بنجاح.'
            : 'Configuration et clé du transporteur mises à jour avec succès.'
          : isAr
          ? 'تم حفظ إعدادات شركة التوصيل وتشفير المفاتيح على الخادم.'
          : 'Configuration transporteur enregistrée (identifiants chiffrés côté serveur).'
      );
      await loadAll();
    } finally {
      setSavingCompany(false);
    }
  };

  const handleDeleteCompany = async (company: DeliveryCompany) => {
    const res = await deleteDeliveryCompany(company.id, business.id);
    if (!res.ok) {
      showToast('error', res.error || 'Suppression impossible.');
      return;
    }
    showToast(
      'success',
      isAr ? `تم حذف شركة التوصيل ${company.name}.` : `Transporteur ${company.name} supprimé.`
    );
    await loadAll();
  };

  const handleCopyMigrationSql = async () => {
    try {
      let sql = migrationSqlPreview;
      if (!sql) {
        const res = await fetch('/supabase_delivery_migration.sql');
        sql = await res.text();
        setMigrationSqlPreview(sql);
      }
      await navigator.clipboard.writeText(sql);
      setSqlCopied(true);
      setTimeout(() => setSqlCopied(false), 3000);
    } catch {
      setShowSqlModal(true);
    }
  };

  const handleOpenSqlModal = async () => {
    if (!migrationSqlPreview) {
      try {
        const res = await fetch('/supabase_delivery_migration.sql');
        setMigrationSqlPreview(await res.text());
      } catch {
        setMigrationSqlPreview('-- Téléchargez /supabase_delivery_migration.sql depuis le projet');
      }
    }
    setShowSqlModal(true);
  };

  const copyWebhookUrl = async (companyId: string) => {
    const url = `${window.location.origin}/api/deliveries/webhooks/${companyId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCompanyWebhookId(companyId);
      setTimeout(() => setCopiedCompanyWebhookId(null), 2500);
    } catch {
      // ignore
    }
  };

  const formatShortDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  const formatDateTime = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const daysSince = (iso?: string | null) => {
    if (!iso) return 0;
    const ms = new Date(iso).getTime();
    if (!Number.isFinite(ms)) return 0;
    return Math.max(0, Math.floor((Date.now() - ms) / (1000 * 60 * 60 * 24)));
  };

  const clearFilters = () => {
    setSearchQuery('');
    setCompanyFilter('');
    setStatusFilter('');
    setDateFrom('');
    setDateTo('');
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-5 space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
            {isAr ? 'تتبع التوصيل والمرتجعات' : 'Suivi des Livraisons'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'مسح QR الطرود، المزامنة مع شركات التوصيل، الطلبات الراكدة والمرتجعات المعلقة'
              : 'Scan QR des colis, synchronisation transporteurs, commandes stagnantes et retours à récupérer'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => handleManualSyncAll()}
            disabled={syncingAll || schemaMissing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'مزامنة API' : 'Synchroniser'}</span>
          </button>

          <button
            type="button"
            onClick={() => setScannerModal({ open: true, mode: 'return_confirm' })}
            disabled={schemaMissing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-950 text-xs font-bold text-amber-800 dark:text-amber-300 transition cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isAr ? 'مسح مرتجع مستلم' : 'Scanner un retour'}</span>
          </button>

          <button
            type="button"
            onClick={() => setScannerModal({ open: true, mode: 'register' })}
            disabled={schemaMissing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
          >
            <QrCode className="w-4 h-4" />
            <span>{isAr ? 'مسح QR طرد جديد' : 'Scanner un colis (QR)'}</span>
          </button>
        </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            toast.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
              : toast.type === 'error'
              ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
              : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </span>
          <button type="button" onClick={() => setToast(null)} className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Missing Database Migration Banner */}
      {schemaMissing && (
        <div className="p-4 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-extrabold text-amber-900 dark:text-amber-200">
                {isAr
                  ? 'جداول تتبع التوصيل غير منشأة بعد في Supabase'
                  : 'Migration SQL requise dans Supabase'}
              </div>
              <p className="text-amber-800 dark:text-amber-300 mt-0.5 leading-relaxed">
                {isAr
                  ? 'قم بنسخ وتنفيذ ملف supabase_delivery_migration.sql في Supabase SQL Editor لإنشاء جداول الطرود وشركات التوصيل وسجل الحالات مع حماية RLS.'
                  : 'Exécutez le script supabase_delivery_migration.sql dans votre Supabase SQL Editor pour créer les tables shipments, delivery_companies et shipment_status_history avec RLS.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyMigrationSql}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>
                {sqlCopied
                  ? isAr
                    ? 'تم نسخ SQL!'
                    : 'SQL copié !'
                  : isAr
                  ? 'نسخ كود SQL'
                  : 'Copier le SQL'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleOpenSqlModal}
              className="px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-bold cursor-pointer"
            >
              {isAr ? 'عرض SQL' : 'Afficher SQL'}
            </button>
            <button
              type="button"
              onClick={loadAll}
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
            >
              {isAr ? 'إعادة الفحص' : 'Revérifier'}
            </button>
          </div>
        </div>
      )}

      {/* 6 KPI Indicators */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab('shipments');
            clearFilters();
          }}
          className="text-start p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-teal-400/70 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="truncate">{isAr ? 'إجمالي الممسوحة' : 'Total scannés'}</span>
            <Package className="w-4 h-4 text-slate-400 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
            {kpis.total}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('shipments');
            setStatusFilter('en_cours_livraison');
          }}
          className="text-start p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-sky-400/70 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="truncate">{isAr ? 'قيد التوصيل' : 'En transit'}</span>
            <Truck className="w-4 h-4 text-sky-500 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-sky-600 dark:text-sky-400">
            {kpis.inTransit}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('shipments');
            setStatusFilter('livre');
          }}
          className="text-start p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-400/70 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="truncate">{isAr ? 'تم التسليم' : 'Livrés'}</span>
            <PackageCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {kpis.delivered}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('stagnant');
            setStagnationSubFilter('15');
          }}
          className="text-start p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-amber-400/70 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="truncate">{isAr ? 'راكدة +15 يوم' : 'Stagnants +15j'}</span>
            <Clock className="w-4 h-4 text-amber-500 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {kpis.stagnant15}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('stagnant');
            setStagnationSubFilter('30');
          }}
          className="text-start p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-rose-400/70 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="truncate">{isAr ? 'حرجة +30 يوم' : 'Critiques +30j'}</span>
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400">
            {kpis.critical30}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('returns')}
          className="text-start p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-rose-400/70 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="truncate">{isAr ? 'مرتجعات للاسترجاع' : 'Retours à récupérer'}</span>
            <RotateCcw className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400">
            {kpis.returnsToRecover}
          </div>
        </button>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
        {(
          [
            {
              id: 'shipments' as DeliveryTab,
              label: isAr ? 'جميع الطرود' : 'Tous les colis',
              count: kpis.total,
            },
            {
              id: 'stagnant' as DeliveryTab,
              label: isAr ? 'الطلبات الراكدة (+15/+30)' : 'Commandes stagnantes',
              count: kpis.stagnant15,
            },
            {
              id: 'returns' as DeliveryTab,
              label: isAr ? 'مرتجعات للاسترجاع' : 'Retours à récupérer',
              count: kpis.returnsToRecover,
            },
            {
              id: 'companies' as DeliveryTab,
              label: isAr ? 'شركات التوصيل (API)' : 'Sociétés de livraison',
              count: companies.length,
            },
            {
              id: 'logs' as DeliveryTab,
              label: isAr ? 'السجلات والربط' : 'Journaux & Webhooks',
              count: syncLogs.length + webhookEvents.length,
            },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 transition flex items-center gap-2 cursor-pointer ${
                active
                  ? 'border-teal-600 text-teal-700 dark:text-teal-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  active ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ALL SHIPMENTS */}
      {activeTab === 'shipments' && (
        <div className="space-y-4">
          {/* Search & Filters */}
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isAr
                    ? 'بحث برقم التتبع، رقم الطلبية، أو الزبون...'
                    : 'Rechercher n° suivi, commande ou client...'
                }
                className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <select
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="">{isAr ? 'كل شركات التوصيل' : 'Tous transporteurs'}</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="">{isAr ? 'كل الحالات' : 'Tous statuts'}</option>
              {ALL_SHIPMENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {isAr ? STATUS_LABELS[st].ar : STATUS_LABELS[st].fr}
                </option>
              ))}
            </select>

            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label={isAr ? 'من تاريخ' : 'Date début'}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label={isAr ? 'إلى تاريخ' : 'Date fin'}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              {(searchQuery || companyFilter || statusFilter || dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={clearFilters}
                  title={isAr ? 'مسح الفلاتر' : 'Réinitialiser'}
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Shipments Table */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            {loading ? (
              <div className="p-10 text-center text-xs text-slate-400">
                {isAr ? 'جاري تحميل الطرود...' : 'Chargement des colis...'}
              </div>
            ) : filteredShipments.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Package className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <div className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'لا توجد طرود مطابقة' : 'Aucun colis trouvé'}
                </div>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  {isAr
                    ? 'ابدأ بمسح ملصق QR لأي طرد شحن لتسجيله وربطه بالطلبية ومتابعة حالته تلقائياً.'
                    : 'Scannez le QR code d’une étiquette d’expédition pour enregistrer votre premier colis et suivre son statut.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400">
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'رقم التتبع' : 'N° Suivi'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'الطلبية والزبون' : 'Commande & Client'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'شركة التوصيل' : 'Transporteur'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'الحالة' : 'Statut'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'آخر تحديث' : 'Dernière MÀJ'}
                      </th>
                      <th className="text-end font-bold px-4 py-3">
                        {isAr ? 'المبلغ COD' : 'COD'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredShipments.map(({ shipment, stagnation }) => {
                      const st = STATUS_LABELS[shipment.current_status] || STATUS_LABELS.en_attente;
                      return (
                        <tr
                          key={shipment.id}
                          onClick={() => setSelectedShipment(shipment)}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition cursor-pointer"
                        >
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-mono font-extrabold text-slate-900 dark:text-white">
                              {shipment.tracking_number}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                              {formatShortDate(shipment.scanned_at)}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-800 dark:text-slate-200">
                              {shipment.order_number ? (
                                <span className="font-mono me-1.5">{shipment.order_number}</span>
                              ) : null}
                              <span>{shipment.customer_name || '—'}</span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {[shipment.customer_city, shipment.customer_phone]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300 font-semibold">
                            {shipment.delivery_company_name ||
                              (shipment.delivery_company_id
                                ? companiesById.get(shipment.delivery_company_id)?.name
                                : null) ||
                              '—'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md font-bold ${statusToneClasses[st.tone]}`}
                              >
                                {isAr ? st.ar : st.fr}
                              </span>
                              {shipment.return_pending && (
                                <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                                  {isAr ? '· بانتظار الاسترجاع' : '· Retour à récupérer'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap font-mono tabular-nums">
                            <div className="text-slate-700 dark:text-slate-300">
                              {formatShortDate(shipment.last_status_at)}
                            </div>
                            {stagnation.isStagnant && (
                              <div
                                className={`text-[10px] font-bold mt-0.5 ${
                                  stagnation.level === 'critical_30'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {stagnation.daysWithoutUpdate}{' '}
                                {isAr ? 'يوم بدون تحديث' : 'j sans mise à jour'}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-end font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                            {formatCurrency(Number(shipment.cod_amount || 0))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: STAGNANT ORDERS (+15d / +30d) */}
      {activeTab === 'stagnant' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {isAr
                  ? 'الطلبات الراكدة بدون تحديث (+15 يوم و +30 يوم)'
                  : 'Commandes stagnantes sans mise à jour'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'تحسب تلقائياً من تاريخ آخر تحديث للحالة، مع استثناء الطرود المسلمة أو المرتجعة للتاجر.'
                  : 'Calculé dynamiquement à partir de la dernière date de statut. Exclut les colis livrés et retournés au marchand.'}
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-800/70 self-start">
              {(
                [
                  { id: 'all', label: isAr ? `الكل (${kpis.stagnant15})` : `Tous +15j (${kpis.stagnant15})` },
                  {
                    id: '15',
                    label: isAr
                      ? `15-29 يوم (${kpis.stagnant15Only})`
                      : `15–29 jours (${kpis.stagnant15Only})`,
                  },
                  {
                    id: '30',
                    label: isAr ? `حرجة +30 (${kpis.critical30})` : `Critiques +30j (${kpis.critical30})`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStagnationSubFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    stagnationSubFilter === f.id
                      ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            {stagnantShipments.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <div className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'لا توجد طلبات راكدة حالياً' : 'Aucune commande stagnante détectée'}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500">
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'أيام بدون تحديث' : 'Jours sans MÀJ'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'رقم التتبع' : 'N° Suivi'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'الطلبية والزبون' : 'Commande & Client'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'شركة التوصيل' : 'Transporteur'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'الحالة المتوقفة' : 'Dernier statut'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'تاريخ آخر تحديث' : 'Date dernier statut'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {stagnantShipments.map(({ shipment, stagnation }) => {
                      const st = STATUS_LABELS[shipment.current_status];
                      const isCritical = stagnation.level === 'critical_30';
                      return (
                        <tr
                          key={shipment.id}
                          onClick={() => setSelectedShipment(shipment)}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition cursor-pointer"
                        >
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2.5 py-1 rounded-md font-mono font-extrabold tabular-nums ${
                                isCritical
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                              }`}
                            >
                              {stagnation.daysWithoutUpdate} {isAr ? 'يوم' : 'jours'}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {shipment.tracking_number}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-800 dark:text-slate-200">
                              {shipment.order_number || '—'} · {shipment.customer_name || '—'}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {shipment.customer_phone || '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {shipment.delivery_company_name || '—'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md font-bold ${statusToneClasses[st.tone]}`}
                            >
                              {isAr ? st.ar : st.fr}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {formatShortDate(shipment.last_status_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: RETURNS TO RECOVER (RETOURS À RÉCUPÉRER) */}
      {activeTab === 'returns' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {isAr ? 'مرتجعات للاسترجاع الفعلي' : 'Retours à récupérer'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl leading-relaxed">
                {isAr
                  ? 'كل طرد بحالة "ملغى" أو "مرفوض" (أو "مستعجل" حسب الإعدادات) يدخل هنا تلقائياً ولا يُزال أبداً بمرور الوقت حتى تستلمه فعلياً وتمسح رمز QR الخاص به.'
                  : 'Tout colis Annulé, Refusé (ou Urgent si configuré) entre automatiquement ici et reste en attente quel que soit le délai, jusqu’au scan QR de réception physique par le marchand.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setScannerModal({ open: true, mode: 'return_confirm' })}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
              <span>{isAr ? 'مسح QR لتأكيد الاستلام' : 'Scanner QR retour reçu'}</span>
            </button>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            {pendingReturnShipments.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <div className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  {isAr
                    ? 'لا توجد مرتجعات معلقة للاسترجاع حالياً'
                    : 'Aucun retour en attente de récupération'}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500">
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'رقم التتبع' : 'N° Suivi'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'الطلبية والزبون' : 'Commande & Client'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'شركة التوصيل' : 'Transporteur'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'سبب الإرجاع' : 'Statut transporteur'}
                      </th>
                      <th className="text-start font-bold px-4 py-3">
                        {isAr ? 'في الانتظار منذ' : 'En attente depuis'}
                      </th>
                      <th className="text-end font-bold px-4 py-3">
                        {isAr ? 'الإجراء' : 'Action'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pendingReturnShipments.map(({ shipment }) => {
                      const st = STATUS_LABELS[shipment.current_status];
                      const waitDays = daysSince(
                        shipment.return_pending_since || shipment.last_status_at
                      );
                      return (
                        <tr
                          key={shipment.id}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition"
                        >
                          <td
                            onClick={() => setSelectedShipment(shipment)}
                            className="px-4 py-3 font-mono font-extrabold text-slate-900 dark:text-white whitespace-nowrap cursor-pointer"
                          >
                            {shipment.tracking_number}
                          </td>
                          <td
                            onClick={() => setSelectedShipment(shipment)}
                            className="px-4 py-3 cursor-pointer"
                          >
                            <div className="font-bold text-slate-800 dark:text-slate-200">
                              {shipment.order_number || '—'} · {shipment.customer_name || '—'}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {shipment.customer_city || '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {shipment.delivery_company_name || '—'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md font-bold ${statusToneClasses[st.tone]}`}
                            >
                              {isAr ? st.ar : st.fr}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                            <div>
                              {formatShortDate(
                                shipment.return_pending_since || shipment.last_status_at
                              )}
                            </div>
                            <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                              {waitDays} {isAr ? 'يوم في الانتظار' : 'j en attente'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-end whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSelectedShipment(shipment)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              {isAr ? 'التفاصيل / تأكيد' : 'Détails / Confirmer'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DELIVERY COMPANIES API & WEBHOOK CONFIGURATION */}
      {activeTab === 'companies' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {isAr
                  ? 'إعدادات شركات التوصيل والربط عبر API / Webhooks'
                  : 'Configuration des sociétés de livraison (API & Webhooks)'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl leading-relaxed">
                {isAr
                  ? 'أدخل رابط API ومفاتيح المصادقة وفق التوثيق الرسمي لكل شركة توصيل. يتم تشفير جميع المفاتيح على الخادم ولا تُكشف أبداً في المتصفح.'
                  : 'Renseignez les endpoints HTTPS et identifiants selon la documentation officielle de chaque transporteur. Les clés sont chiffrées côté serveur et jamais exposées au navigateur.'}
              </p>
            </div>
            <button
              type="button"
              onClick={openNewCompanyForm}
              disabled={schemaMissing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إضافة شركة توصيل' : 'Ajouter un transporteur'}</span>
            </button>
          </div>

          {/* Company Editor Form */}
          {editingCompany && (
            <form
              ref={companyFormRef}
              noValidate
              onSubmit={handleSaveCompany}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 space-y-4 scroll-mt-24"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {editingCompany.id
                    ? isAr
                      ? 'تعديل إعدادات شركة التوصيل'
                      : 'Modifier la société de livraison'
                    : isAr
                    ? 'إضافة شركة توصيل جديدة'
                    : 'Nouvelle société de livraison'}
                </h4>
                <button
                  type="button"
                  onClick={() => setEditingCompany(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {companyFormError && (
                <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  {companyFormError}
                </div>
              )}

              {/* Quick & Simple Setup: Just Name + API Key */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isAr ? 'اسم شركة التوصيل *' : 'Nom du transporteur *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={editingCompany.name}
                    onChange={(e) =>
                      setEditingCompany({ ...editingCompany, name: e.target.value })
                    }
                    placeholder={
                      isAr
                        ? 'مثال: شركة التوصيل الخاصة بك...'
                        : 'Ex : Ozons Express, Ameex, Cathedis...'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm leading-6 font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {isAr ? 'مفتاح الـ API (API Key)' : 'Clé API (API Key)'}
                    </label>
                    {editingCompany.id && editingCompany.has_api_key && !editingCompany.clear_api_key && (
                      <button
                        type="button"
                        onClick={() => {
                          setApiKeyUnreadable(false);
                          setEditingCompany({
                            ...editingCompany,
                            api_key: '',
                            clear_api_key: true,
                          });
                        }}
                        className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        {isAr ? 'حذف المفتاح الحالي' : 'Supprimer la clé'}
                      </button>
                    )}
                    {editingCompany.id && editingCompany.clear_api_key && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingCompany({
                            ...editingCompany,
                            clear_api_key: false,
                          })
                        }
                        className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        {isAr ? 'تراجع عن الحذف' : 'Annuler suppression'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus-within:ring-2 focus-within:ring-teal-500 focus-within:border-teal-500">
                    <KeyRound className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type={showApiKeyPlain ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      dir={editingCompany.api_key ? 'ltr' : undefined}
                      value={editingCompany.api_key}
                      onChange={(e) => {
                        setApiKeyUnreadable(false);
                        setEditingCompany({
                          ...editingCompany,
                          api_key: e.target.value,
                          clear_api_key: e.target.value.trim() ? false : editingCompany.clear_api_key,
                        });
                      }}
                      placeholder={
                        loadingApiKey
                          ? isAr
                            ? 'جاري تحميل المفتاح المحفوظ...'
                            : 'Chargement de la clé...'
                          : editingCompany.id && editingCompany.has_api_key
                          ? isAr
                            ? 'ألصق المفتاح هنا للتعديل...'
                            : 'Collez votre clé ici pour la modifier...'
                          : 'sk_live_...'
                      }
                      className={`flex-1 min-w-0 bg-transparent outline-none text-sm leading-6 text-slate-900 dark:text-white placeholder:text-slate-400 ${
                        editingCompany.api_key ? 'font-mono text-xs' : 'font-sans'
                      }`}
                    />
                    {loadingApiKey && (
                      <RefreshCw className="w-4 h-4 text-teal-600 animate-spin shrink-0" />
                    )}
                    {editingCompany.api_key.trim() && (
                      <button
                        type="button"
                        onClick={() => handleCopyApiKey(editingCompany.api_key)}
                        className="p-1 text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 shrink-0 cursor-pointer"
                        title={copiedApiKey ? (isAr ? 'تم النسخ!' : 'Copié !') : (isAr ? 'نسخ المفتاح' : 'Copier la clé')}
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowApiKeyPlain((v) => !v)}
                      className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0 cursor-pointer"
                      title={showApiKeyPlain ? (isAr ? 'إخفاء' : 'Masquer') : (isAr ? 'إظهار' : 'Afficher')}
                    >
                      {showApiKeyPlain ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {apiKeyUnreadable && !editingCompany.api_key.trim() && !editingCompany.clear_api_key ? (
                    <div className="mt-1.5 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-300 leading-relaxed">
                      {isAr
                        ? `المفتاح القديم محفوظ ومشفّر (${editingCompany.api_key_last4 ? `••••${editingCompany.api_key_last4}` : '••••'}) قبل إعادة تشغيل الخادم. ألصق المفتاح ديالك من جديد في الخانة أعلاه واضغط على «حفظ الإعدادات» باش يولي يبان وتقدر تعدّلو وقتما بغيتي.`
                        : `L’ancienne clé (${editingCompany.api_key_last4 ? `••••${editingCompany.api_key_last4}` : '••••'}) a été chiffrée avant le redémarrage du serveur. Collez votre clé ci-dessus puis cliquez sur Enregistrer pour la réafficher et la modifier librement.`}
                    </div>
                  ) : editingCompany.api_key.trim() ? (
                    <p className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 mt-1">
                      {editingCompany.id && editingCompany.has_api_key
                        ? isAr
                          ? 'تقدر تعدّل المفتاح مباشرة أعلاه ثم تضغط على «حفظ الإعدادات».'
                          : 'Vous pouvez modifier la clé ci-dessus puis cliquer sur Enregistrer.'
                        : isAr
                        ? 'سيتم تشفير هذا المفتاح وحفظه في الخادم فور الضغط على حفظ.'
                        : 'Cette clé sera chiffrée et enregistrée côté serveur.'}
                    </p>
                  ) : editingCompany.clear_api_key ? (
                    <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 mt-1">
                      {isAr
                        ? 'سيتم حذف المفتاح المحفوظ عند الضغط على حفظ الإعدادات.'
                        : 'La clé enregistrée sera supprimée lors de l’enregistrement.'}
                    </p>
                  ) : editingCompany.id && editingCompany.has_api_key ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {isAr
                        ? `المفتاح الحالي محفوظ (${editingCompany.api_key_last4 ? `••••${editingCompany.api_key_last4}` : '••••'}) — الصق مفتاحاً جديداً أعلاه لتغييره.`
                        : `Clé actuelle enregistrée (${editingCompany.api_key_last4 ? `••••${editingCompany.api_key_last4}` : '••••'}) — collez une nouvelle clé ci-dessus pour la remplacer.`}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400 mt-1">
                      {isAr
                        ? 'يتم تشفير المفتاح وحفظه في الخادم بأمان فور الضغط على حفظ.'
                        : 'Chiffrée et enregistrée côté serveur dès la sauvegarde.'}
                    </p>
                  )}
                </div>
              </div>

              {/* Copyable Webhook Endpoint directly visible when editing a saved company */}
              {editingCompany.id && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Webhook className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                      <span>
                        {isAr
                          ? 'رابط Webhook الخاص بهذه الشركة (مولّد تلقائياً — انسخه وأرسله لشركة التوصيل)'
                          : 'URL Webhook générée automatiquement (à copier et envoyer au transporteur)'}
                      </span>
                    </div>
                    <div
                      dir="ltr"
                      className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-1 truncate select-all"
                    >
                      {`${window.location.origin}/api/deliveries/webhooks/${editingCompany.id}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyWebhookUrl(editingCompany.id!)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-teal-700 dark:text-teal-300 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>
                      {copiedCompanyWebhookId === editingCompany.id
                        ? isAr
                          ? 'تم النسخ!'
                          : 'Copié !'
                        : isAr
                        ? 'نسخ الرابط'
                        : 'Copier le lien'}
                    </span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingCompany.urgent_triggers_return}
                    onChange={(e) =>
                      setEditingCompany({
                        ...editingCompany,
                        urgent_triggers_return: e.target.checked,
                      })
                    }
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>
                    {isAr
                      ? 'حالة "مستعجل" تدخل ضمن مرتجعات للاسترجاع'
                      : 'Statut « Urgent » déclenche Retours à récupérer'}
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => setShowAdvancedCompanyFields((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>
                    {isAr
                      ? 'إعدادات متقدمة (رابط API و Webhook — اختياري)'
                      : 'Options avancées (URL API & Webhook — optionnel)'}
                  </span>
                  {showAdvancedCompanyFields ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {/* Optional Collapsible Advanced API & Webhook Config */}
              {showAdvancedCompanyFields && (
                <>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <div className="text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-teal-600" />
                      <span>
                        {isAr
                          ? 'رابط API ومسار التتبع (عند توفر وثائق الشركة)'
                          : 'Endpoint API officiel (dès réception de la documentation du transporteur)'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr ? 'رابط API الأساسي (HTTPS)' : 'URL de base API (HTTPS)'}
                        </label>
                        <input
                          type="text"
                          inputMode="url"
                          dir="ltr"
                          value={editingCompany.api_base_url}
                          onChange={(e) =>
                            setEditingCompany({ ...editingCompany, api_base_url: e.target.value })
                          }
                          placeholder="https://api.transporteur.ma/v1"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr
                            ? 'مسار التتبع ({tracking_number})'
                            : 'Endpoint suivi ({tracking_number})'}
                        </label>
                        <input
                          type="text"
                          value={editingCompany.tracking_endpoint_template}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              tracking_endpoint_template: e.target.value,
                            })
                          }
                          placeholder="/parcels/{tracking_number}"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr ? 'طريقة الطلب HTTP' : 'Méthode HTTP'}
                        </label>
                        <select
                          value={editingCompany.http_method}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              http_method: e.target.value as 'GET' | 'POST',
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                        >
                          <option value="GET">GET</option>
                          <option value="POST">POST</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr ? 'نوع المصادقة' : 'Authentification API'}
                        </label>
                        <select
                          value={editingCompany.auth_type}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              auth_type: e.target.value as DeliveryAuthType,
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                        >
                          <option value="bearer">Bearer Token</option>
                          <option value="api_key_header">API Key Header</option>
                          <option value="basic">HTTP Basic Auth</option>
                          <option value="query_param">Query Parameter</option>
                          <option value="none">Aucune (None)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr ? 'اسم الترويسة / المعامل' : 'Nom Header / Param'}
                        </label>
                        <input
                          type="text"
                          value={editingCompany.auth_header_name}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              auth_header_name: e.target.value,
                            })
                          }
                          placeholder="Authorization / X-API-Key"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr ? 'API Secret (اختياري)' : 'API Secret (optionnel)'}
                        </label>
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={editingCompany.api_secret}
                          onChange={(e) =>
                            setEditingCompany({ ...editingCompany, api_secret: e.target.value })
                          }
                          placeholder="••••••••••••"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr ? 'رمز المزود' : 'Code fournisseur'}
                        </label>
                        <input
                          type="text"
                          value={editingCompany.provider_code}
                          onChange={(e) =>
                            setEditingCompany({ ...editingCompany, provider_code: e.target.value })
                          }
                          placeholder="custom"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    {/* JSON Response Mapping Paths */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr ? 'مسار حقل الحالة JSON' : 'Chemin JSON Statut'}
                        </label>
                        <input
                          type="text"
                          value={editingCompany.status_field_path}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              status_field_path: e.target.value,
                            })
                          }
                          placeholder="status ou data.parcel.status"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr ? 'مسار رقم التتبع JSON' : 'Chemin JSON N° Suivi'}
                        </label>
                        <input
                          type="text"
                          value={editingCompany.tracking_field_path}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              tracking_field_path: e.target.value,
                            })
                          }
                          placeholder="tracking_number"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {isAr ? 'مسار تاريخ التحديث JSON' : 'Chemin JSON Date MÀJ'}
                        </label>
                        <input
                          type="text"
                          value={editingCompany.updated_at_field_path}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              updated_at_field_path: e.target.value,
                            })
                          }
                          placeholder="updated_at"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Sync Mechanisms: Webhooks (Preferred) + API Polling (Fallback) */}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Webhooks */}
                    <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-3">
                      <label className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editingCompany.webhook_enabled}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              webhook_enabled: e.target.checked,
                            })
                          }
                          className="rounded border-slate-300 text-teal-600"
                        />
                        <Webhook className="w-4 h-4 text-teal-600" />
                        <span>
                          {isAr ? 'تفعيل Webhooks (الموصى به)' : 'Activer les Webhooks (Recommandé)'}
                        </span>
                      </label>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">
                            {isAr ? 'طريقة التحقق من التوقيع' : 'Mode de signature'}
                          </label>
                          <select
                            value={editingCompany.webhook_signature_mode}
                            onChange={(e) =>
                              setEditingCompany({
                                ...editingCompany,
                                webhook_signature_mode: e.target.value as WebhookSignatureMode,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                          >
                            <option value="hmac_sha256">HMAC-SHA256</option>
                            <option value="header_token">Header Token</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">
                            {isAr ? 'اسم ترويسة التوقيع' : 'Header de signature'}
                          </label>
                          <input
                            type="text"
                            value={editingCompany.webhook_signature_header}
                            onChange={(e) =>
                              setEditingCompany({
                                ...editingCompany,
                                webhook_signature_header: e.target.value,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {isAr ? 'مفتاح سر Webhook (مشفر)' : 'Secret Webhook (chiffré)'}
                        </label>
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={editingCompany.webhook_secret}
                          onChange={(e) =>
                            setEditingCompany({ ...editingCompany, webhook_secret: e.target.value })
                          }
                          placeholder={
                            editingCompany.id
                              ? isAr
                                ? 'اتركه فارغاً للإبقاء على السر الحالي'
                                : 'Laisser vide pour conserver le secret actuel'
                              : 'whsec_••••••••'
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    {/* Polling Fallback */}
                    <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-3">
                      <label className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editingCompany.polling_enabled}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              polling_enabled: e.target.checked,
                            })
                          }
                          className="rounded border-slate-300 text-teal-600"
                        />
                        <RefreshCw className="w-4 h-4 text-teal-600" />
                        <span>
                          {isAr
                            ? 'تفعيل المزامنة الدورية API Polling (بديل)'
                            : 'Activer le Polling API périodique (Fallback)'}
                        </span>
                      </label>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">
                            {isAr ? 'الفاصل الزمني (دقائق)' : 'Intervalle (minutes)'}
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={1440}
                            value={editingCompany.polling_interval_minutes}
                            onChange={(e) =>
                              setEditingCompany({
                                ...editingCompany,
                                polling_interval_minutes: Number(e.target.value),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono tabular-nums text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">
                            {isAr ? 'الحد الأقصى للطلبات/دقيقة' : 'Rate limit (req/min)'}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={600}
                            value={editingCompany.rate_limit_per_minute}
                            onChange={(e) =>
                              setEditingCompany({
                                ...editingCompany,
                                rate_limit_per_minute: Number(e.target.value),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono tabular-nums text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {isAr
                            ? 'خريطة تحويل حالات المزود (JSON اختياري)'
                            : 'Mapping personnalisé des statuts (JSON optionnel)'}
                        </label>
                        <textarea
                          rows={2}
                          value={editingCompany.status_mapping_json}
                          onChange={(e) =>
                            setEditingCompany({
                              ...editingCompany,
                              status_mapping_json: e.target.value,
                            })
                          }
                          placeholder='{"DELIVERED_OK": "livre", "CLIENT_CANCEL": "annule"}'
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingCompany(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={savingCompany}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingCompany ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{isAr ? 'حفظ الإعدادات' : 'Enregistrer'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Companies Grid */}
          {companies.length === 0 && !editingCompany ? (
            <div className="p-10 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-center space-y-3">
              <Truck className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-bold text-slate-700 dark:text-slate-300">
                {isAr ? 'لا توجد شركات توصيل مضافة بعد' : 'Aucune société de livraison configurée'}
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {isAr
                  ? 'اضغط على الزر أسفله، اكتب سمية شركة التوصيل والصق مفتاح الـ API ديالها فقط.'
                  : 'Cliquez ci-dessous, saisissez le nom du transporteur et collez simplement sa clé API.'}
              </p>
              <button
                type="button"
                onClick={openNewCompanyForm}
                disabled={schemaMissing}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{isAr ? 'إضافة شركة ومفتاح API' : 'Ajouter transporteur + Clé API'}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {companies.map((c) => {
                const isConfigured =
                  c.integration_status === 'configured' || c.integration_status === 'active';
                const hasKeyOnly = !isConfigured && c.has_api_key;
                const webhookUrl = `${window.location.origin}/api/deliveries/webhooks/${c.id}`;
                return (
                  <div
                    key={c.id}
                    className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                            {c.name}
                          </h4>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              isConfigured
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : hasKeyOnly
                                ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {isConfigured
                              ? isAr
                                ? 'API مربوطة ومفعّلة'
                                : 'API configurée'
                              : hasKeyOnly
                              ? isAr
                                ? `مفتاح API محفوظ (••••${c.api_key_last4 || '****'})`
                                : `Clé API enregistrée (••••${c.api_key_last4 || '****'})`
                              : isAr
                              ? 'في انتظار إعداد API'
                              : 'En attente de configuration API'}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-1 truncate">
                          {c.api_base_url
                            ? `${c.http_method} ${c.api_base_url}${c.tracking_endpoint_template || ''}`
                            : hasKeyOnly
                            ? isAr
                              ? 'المفتاح مشفّر ومحفوظ — أضف رابط API الشركة في الإعدادات المتقدمة لتفعيل المزامنة التلقائية'
                              : 'Clé chiffrée enregistrée — ajoutez l’URL API du transporteur dans Options avancées pour activer la synchro auto'
                            : isAr
                            ? 'لم يتم إدخال رابط API بعد (تتبع يدوي / مسح QR مفعل)'
                            : 'Aucun endpoint API configuré (suivi manuel / scan QR actif)'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isConfigured && (
                          <button
                            type="button"
                            onClick={() => handleManualSyncAll(c.id)}
                            disabled={syncingAll}
                            title={isAr ? 'مزامنة الآن' : 'Synchroniser maintenant'}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditCompanyForm(c)}
                          title={isAr ? 'تعديل' : 'Modifier'}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isAr ? 'تعديل' : 'Modifier'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCompany(c)}
                          title={isAr ? 'حذف' : 'Supprimer'}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div>
                        <span className="text-slate-400 block">
                          {isAr ? 'المصادقة' : 'Authentification'}
                        </span>
                        <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                          {c.auth_type}
                          {c.has_api_key && c.api_key_last4 ? ` (••••${c.api_key_last4})` : ''}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Polling</span>
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          {c.polling_enabled
                            ? `${c.polling_interval_minutes}m · ${c.rate_limit_per_minute}/m`
                            : isAr
                            ? 'معطل'
                            : 'Désactivé'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">
                          {isAr ? 'مستعجل → مرتجع' : 'Urgent → Retour'}
                        </span>
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          {c.urgent_triggers_return
                            ? isAr
                              ? 'نعم'
                              : 'Oui'
                            : isAr
                            ? 'لا'
                            : 'Non'}
                        </span>
                      </div>
                    </div>

                    {/* Webhook Endpoint Copy Box */}
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <div className="text-slate-400 font-semibold">
                          Webhook Endpoint ({c.webhook_enabled ? 'ON' : 'OFF'} ·{' '}
                          {c.webhook_signature_mode})
                        </div>
                        <div className="font-mono text-slate-700 dark:text-slate-200 truncate">
                          {webhookUrl}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyWebhookUrl(c.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer"
                      >
                        {copiedCompanyWebhookId === c.id
                          ? isAr
                            ? 'نُسخ'
                            : 'Copié'
                          : isAr
                          ? 'نسخ'
                          : 'Copier'}
                      </button>
                    </div>

                    {c.last_sync_error && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1.5 rounded-lg font-medium">
                        {c.last_sync_error}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: SYNC LOGS, WEBHOOK EVENTS & SERVER INTEGRATION STATUS */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          {/* Server Configuration Readiness */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
                <Server className="w-4 h-4 text-teal-600" />
                <span>
                  {isAr
                    ? 'حالة الخادم ومتطلبات التشغيل التلقائي'
                    : 'État du serveur & prérequis de synchronisation automatique'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleOpenSqlModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                <span>{isAr ? 'ملف ترحيل SQL' : 'Script SQL Migration'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800">
                <div className="text-slate-400 font-semibold">
                  {isAr ? 'خادم API التوصيل' : 'Serveur API Livraisons'}
                </div>
                <div className="font-bold mt-1 flex items-center gap-1.5 text-slate-900 dark:text-white">
                  {serverHealth?.ok ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      <span>{isAr ? 'متصل وجاهز' : 'Opérationnel'}</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                      <span>{isAr ? 'غير متصل' : 'Indisponible'}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800">
                <div className="text-slate-400 font-semibold">
                  Webhooks & Polling Auto (SUPABASE_SERVICE_ROLE_KEY)
                </div>
                <div className="font-bold mt-1 flex items-center gap-1.5 text-slate-900 dark:text-white">
                  {serverHealth?.hasServiceRoleKey ? (
                    <>
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      <span>{isAr ? 'مفعّل' : 'Configurée'}</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                      <span>
                        {isAr ? 'مطلوب للتشغيل في الخلفية' : 'À configurer (.env) pour webhooks'}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800">
                <div className="text-slate-400 font-semibold">
                  Chiffrement clés API (DELIVERY_ENCRYPTION_KEY)
                </div>
                <div className="font-bold mt-1 flex items-center gap-1.5 text-slate-900 dark:text-white">
                  {serverHealth?.hasPersistentEncryptionKey ? (
                    <>
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      <span>{isAr ? 'مفتاح دائم AES-256' : 'Clé persistante AES-256'}</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                      <span>
                        {isAr ? 'مفتاح مؤقت (أضف المتغير في الإنتاج)' : 'Clé éphémère (définir en prod)'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Sync Logs Table */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-white">
              <Activity className="w-4 h-4 text-teal-600" />
              <span>{isAr ? 'سجل عمليات المزامنة' : 'Journaux de synchronisation API'}</span>
            </div>
            {syncLogs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                {isAr ? 'لا توجد عمليات مزامنة مسجلة بعد.' : 'Aucune synchronisation enregistrée.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 dark:border-slate-800 text-slate-500">
                      <th className="text-start font-bold px-4 py-2.5">{isAr ? 'التاريخ' : 'Date'}</th>
                      <th className="text-start font-bold px-4 py-2.5">{isAr ? 'النوع' : 'Type'}</th>
                      <th className="text-start font-bold px-4 py-2.5">{isAr ? 'الحالة' : 'Statut'}</th>
                      <th className="text-start font-bold px-4 py-2.5">
                        {isAr ? 'فحص / تحديث' : 'Vérifiés / MÀJ'}
                      </th>
                      <th className="text-start font-bold px-4 py-2.5">{isAr ? 'الرسالة' : 'Message'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {syncLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {formatDateTime(log.started_at)}
                        </td>
                        <td className="px-4 py-2.5 font-mono whitespace-nowrap text-slate-700 dark:text-slate-200">
                          {log.trigger_type}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold ${
                              log.status === 'success'
                                ? statusToneClasses.success
                                : log.status === 'error'
                                ? statusToneClasses.danger
                                : statusToneClasses.warning
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-200">
                          {log.shipments_checked} / {log.shipments_updated}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                          {log.message || log.error_details || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Webhook Events Table */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-white">
              <Webhook className="w-4 h-4 text-teal-600" />
              <span>{isAr ? 'أحداث Webhooks المستلمة' : 'Événements Webhook reçus'}</span>
            </div>
            {webhookEvents.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                {isAr ? 'لم يتم استلام أي Webhook بعد.' : 'Aucun événement webhook reçu.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 dark:border-slate-800 text-slate-500">
                      <th className="text-start font-bold px-4 py-2.5">{isAr ? 'التاريخ' : 'Date'}</th>
                      <th className="text-start font-bold px-4 py-2.5">{isAr ? 'رقم التتبع' : 'N° Suivi'}</th>
                      <th className="text-start font-bold px-4 py-2.5">{isAr ? 'الحالة' : 'Statut'}</th>
                      <th className="text-start font-bold px-4 py-2.5">{isAr ? 'التفاصيل' : 'Détails'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {webhookEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {formatDateTime(ev.received_at)}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {ev.tracking_number || '—'}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold ${
                              ev.processing_status === 'processed'
                                ? statusToneClasses.success
                                : ev.processing_status === 'error'
                                ? statusToneClasses.danger
                                : statusToneClasses.neutral
                            }`}
                          >
                            {ev.processing_status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                          {ev.error_message || ev.external_event_id}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* QR Scanner Modal (Register OR Physical Return Confirm) */}
      {scannerModal.open && (
        <DeliveryQRScannerModal
          isOpen={scannerModal.open}
          mode={scannerModal.mode}
          companies={companies}
          existingShipments={shipments}
          onClose={() => setScannerModal((prev) => ({ ...prev, open: false }))}
          onRegistered={(created) => {
            setShipments((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
          }}
          onReturnConfirmed={(updated) => {
            setShipments((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
          }}
          onOpenShipmentDetail={(target) => setSelectedShipment(target)}
        />
      )}

      {/* Shipment Detail Modal */}
      {selectedShipment && (
        <ShipmentDetailModal
          shipment={selectedShipment}
          company={
            selectedShipment?.delivery_company_id
              ? companiesById.get(selectedShipment.delivery_company_id) || null
              : null
          }
          onClose={() => setSelectedShipment(null)}
          onUpdated={(updated) => {
            setShipments((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
            setSelectedShipment(updated);
          }}
          onOpenReturnScanner={() => setScannerModal({ open: true, mode: 'return_confirm' })}
        />
      )}

      {/* SQL Migration Preview Modal */}
      {showSqlModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSqlModal(false);
          }}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-900 dark:text-white font-mono">
                supabase_delivery_migration.sql
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyMigrationSql}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-bold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{sqlCopied ? 'Copié !' : 'Copier'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSqlModal(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <pre
              dir="ltr"
              className="p-4 overflow-auto text-[11px] font-mono text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 flex-1"
            >
              {migrationSqlPreview}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
