import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  History,
  MapPin,
  Package,
  Phone,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Truck,
  User,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../services/db';
import type {
  DeliveryCompany,
  Shipment,
  ShipmentStatus,
  ShipmentStatusHistoryEntry,
} from '../../types/delivery';
import {
  ALL_SHIPMENT_STATUSES,
  computeStagnationInfo,
  HISTORY_SOURCE_LABELS,
  STATUS_LABELS,
} from '../../utils/deliveryStatus';
import {
  confirmPhysicalReturnScan,
  fetchShipmentHistory,
  syncSingleShipmentStatus,
  updateShipmentStatusManual,
} from '../../services/deliveryService';

interface ShipmentDetailModalProps {
  shipment: Shipment | null;
  company?: DeliveryCompany | null;
  onClose: () => void;
  onUpdated: (shipment: Shipment) => void;
  onOpenReturnScanner?: () => void;
}

const statusToneClasses: Record<'neutral' | 'info' | 'warning' | 'success' | 'danger', string> = {
  neutral: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  info: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  warning: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  success: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  danger: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
};

export const ShipmentDetailModal: React.FC<ShipmentDetailModalProps> = ({
  shipment,
  company,
  onClose,
  onUpdated,
  onOpenReturnScanner,
}) => {
  const { business, user, lang, formatCurrency } = useApp();
  const isAr = lang === 'ar';

  const [history, setHistory] = useState<ShipmentStatusHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [manualStatus, setManualStatus] = useState<ShipmentStatus>('programme');
  const [manualNote, setManualNote] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [syncingApi, setSyncingApi] = useState(false);
  const [confirmingReturn, setConfirmingReturn] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  const linkedSale = useMemo(() => {
    if (!shipment) return null;
    const allSales = db.getSales(business.id);
    if (shipment.sale_id) {
      return allSales.find((s) => s.id === shipment.sale_id) || null;
    }
    if (shipment.order_number) {
      return (
        allSales.find(
          (s) => s.invoice_number.toLowerCase() === shipment.order_number!.toLowerCase()
        ) || null
      );
    }
    return null;
  }, [business.id, shipment]);

  const loadHistory = async (target: Shipment) => {
    setLoadingHistory(true);
    try {
      const res = await fetchShipmentHistory(target.id, business.id);
      if (!res.error) {
        setHistory(res.data);
      }
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (!shipment) return;
    setBanner(null);
    setManualNote('');
    setManualStatus(
      shipment.current_status === 'retourne_marchand' ? 'en_attente' : shipment.current_status
    );
    loadHistory(shipment);
  }, [shipment?.id, shipment?.current_status]);

  if (!shipment) return null;

  const stagnation = computeStagnationInfo(shipment);
  const statusMeta = STATUS_LABELS[shipment.current_status];
  const locale = isAr ? 'ar-MA' : 'fr-FR';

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

  const formatDateOnly = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  const handleManualUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingStatus) return;
    setSavingStatus(true);
    setBanner(null);
    try {
      const res = await updateShipmentStatusManual({
        shipment,
        newStatus: manualStatus,
        details: manualNote,
        actorName: user.name,
        urgentTriggersReturn: company?.urgent_triggers_return,
      });
      if (!res.ok || !res.shipment) {
        setBanner({ type: 'error', text: res.error || 'Erreur de mise à jour.' });
        return;
      }
      setManualNote('');
      setBanner({
        type: 'success',
        text: isAr
          ? 'تم تسجيل الحالة الجديدة في السجل الدائم للطرد.'
          : 'Nouveau statut ajouté à l’historique permanent du colis.',
      });
      onUpdated(res.shipment);
      await loadHistory(res.shipment);
    } finally {
      setSavingStatus(false);
    }
  };

  const handleApiSync = async () => {
    if (syncingApi) return;
    setSyncingApi(true);
    setBanner(null);
    try {
      const res = await syncSingleShipmentStatus(shipment.id, business.id);
      if (!res.ok) {
        setBanner({ type: 'error', text: res.error || 'Échec de synchronisation API.' });
        return;
      }
      if (res.skipped) {
        setBanner({
          type: 'info',
          text:
            res.message ||
            (isAr
              ? 'إعدادات API شركة التوصيل غير مكتملة بعد.'
              : 'Configuration API du transporteur incomplète.'),
        });
        return;
      }
      setBanner({
        type: 'success',
        text: res.updated
          ? isAr
            ? `تم تحديث الحالة من API: ${res.raw_status || res.status}`
            : `Statut mis à jour via API : ${res.raw_status || res.status}`
          : isAr
          ? 'لا يوجد تغيير جديد لدى شركة التوصيل.'
          : 'Aucun changement de statut détecté chez le transporteur.',
      });
      // Reload parent & history
      if (res.updated && res.status) {
        onUpdated({
          ...shipment,
          current_status: res.status,
          provider_raw_status: res.raw_status || shipment.provider_raw_status,
          last_status_at: new Date().toISOString(),
          last_synced_at: new Date().toISOString(),
        });
      }
      await loadHistory(shipment);
    } finally {
      setSyncingApi(false);
    }
  };

  const handleDirectReturnConfirm = async () => {
    if (confirmingReturn) return;
    setConfirmingReturn(true);
    setBanner(null);
    try {
      const res = await confirmPhysicalReturnScan({
        businessId: business.id,
        trackingNumber: shipment.tracking_number,
        actorName: user.name,
        note: 'Retour physique confirmé depuis la fiche colis',
      });
      if (!res.ok || !res.shipment) {
        setBanner({ type: 'error', text: res.error || 'Erreur confirmation retour.' });
        return;
      }
      setBanner({
        type: 'success',
        text: isAr
          ? 'تم تأكيد استلام المرتجع الفعلي وإزالته من قائمة المرتجعات المعلقة.'
          : 'Retour physique confirmé : colis marqué « Retourné au marchand ».',
      });
      onUpdated(res.shipment);
      await loadHistory(res.shipment);
    } finally {
      setConfirmingReturn(false);
    }
  };

  const selectableManualStatuses = ALL_SHIPMENT_STATUSES.filter((s) => s !== 'retourne_marchand');

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono font-extrabold text-base text-slate-900 dark:text-white">
                {shipment.tracking_number}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${statusToneClasses[statusMeta.tone]}`}
              >
                {isAr ? statusMeta.ar : statusMeta.fr}
              </span>
              {stagnation.isStagnant && (
                <span
                  className={`px-2 py-0.5 rounded-md text-xs font-bold font-mono tabular-nums ${
                    stagnation.level === 'critical_30'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                  }`}
                >
                  {isAr
                    ? `راكد ${stagnation.daysWithoutUpdate} يوم`
                    : `Stagnant ${stagnation.daysWithoutUpdate}j`}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-3 flex-wrap">
              <span>
                {isAr ? 'الطلبية:' : 'Commande :'}{' '}
                <strong className="font-mono text-slate-700 dark:text-slate-200">
                  {shipment.order_number || '—'}
                </strong>
              </span>
              <span>
                {isAr ? 'شركة التوصيل:' : 'Transporteur :'}{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {shipment.delivery_company_name || company?.name || '—'}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {shipment.delivery_company_id && (
              <button
                type="button"
                onClick={handleApiSync}
                disabled={syncingApi}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingApi ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">
                  {isAr ? 'مزامنة API' : 'Synchroniser API'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Pending Return Alert & Physical Return Confirmation */}
          {shipment.return_pending && (
            <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <RotateCcw className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <div className="font-extrabold text-rose-900 dark:text-rose-200">
                    {isAr
                      ? 'في انتظار الاسترجاع الفعلي (مرتجعات للاسترجاع)'
                      : 'En attente de récupération physique (Retours à récupérer)'}
                  </div>
                  <p className="text-rose-800 dark:text-rose-300 mt-0.5 leading-relaxed">
                    {isAr
                      ? 'يبقى هذا الطرد معلقاً حتى تستلمه فعلياً وتمسح رمز QR الخاص به.'
                      : 'Ce colis reste dans cette file tant que vous ne l’avez pas reçu physiquement et scanné son QR code.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onOpenReturnScanner && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenReturnScanner();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>{isAr ? 'مسح QR المرتجع' : 'Scanner QR retour'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDirectReturnConfirm}
                  disabled={confirmingReturn}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تأكيد الاستلام' : 'Confirmer réception'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Feedback Banner */}
          {banner && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                banner.type === 'success'
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  : banner.type === 'error'
                  ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                  : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
              }`}
            >
              {banner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{banner.text}</span>
            </div>
          )}

          {/* Shipment & Customer Details Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800">
              <div className="text-slate-400 flex items-center gap-1.5 font-semibold">
                <User className="w-3.5 h-3.5" />
                <span>{isAr ? 'الزبون' : 'Client'}</span>
              </div>
              <div className="font-bold text-slate-900 dark:text-white mt-1 truncate">
                {shipment.customer_name || '—'}
              </div>
              {shipment.customer_phone && (
                <div className="text-slate-500 font-mono mt-0.5 flex items-center gap-1">
                  <Phone className="w-3 h-3" />
                  <span>{shipment.customer_phone}</span>
                </div>
              )}
            </div>

            <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800">
              <div className="text-slate-400 flex items-center gap-1.5 font-semibold">
                <MapPin className="w-3.5 h-3.5" />
                <span>{isAr ? 'المدينة / المبلغ' : 'Ville & Montant COD'}</span>
              </div>
              <div className="font-bold text-slate-900 dark:text-white mt-1 truncate">
                {shipment.customer_city || '—'}
              </div>
              <div className="font-mono font-bold text-teal-600 dark:text-teal-400 tabular-nums mt-0.5">
                {formatCurrency(Number(shipment.cod_amount || 0))}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800">
              <div className="text-slate-400 flex items-center gap-1.5 font-semibold">
                <Calendar className="w-3.5 h-3.5" />
                <span>{isAr ? 'تاريخ المسح' : 'Scanné le'}</span>
              </div>
              <div className="font-mono font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                {formatDateTime(shipment.scanned_at)}
              </div>
              <div className="text-slate-500 mt-0.5 truncate">
                {shipment.scanned_by || '—'}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800">
              <div className="text-slate-400 flex items-center gap-1.5 font-semibold">
                <Clock className="w-3.5 h-3.5" />
                <span>{isAr ? 'آخر تحديث للحالة' : 'Dernier changement'}</span>
              </div>
              <div className="font-mono font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                {formatDateTime(shipment.last_status_at)}
              </div>
              {shipment.provider_raw_status && (
                <div className="text-slate-500 mt-0.5 truncate">
                  {isAr ? 'الخام:' : 'Brut :'} {shipment.provider_raw_status}
                </div>
              )}
            </div>
          </div>

          {/* Linked Sale Order Items (if linked) */}
          {linkedSale && linkedSale.items && linkedSale.items.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-teal-600" />
                  <span>
                    {isAr
                      ? `محتويات الطلبية ${linkedSale.invoice_number}`
                      : `Articles de la commande ${linkedSale.invoice_number}`}
                  </span>
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatCurrency(linkedSale.total)}
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {linkedSale.items.map((item, idx) => (
                  <div key={`${item.product_id}-${idx}`} className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300 truncate">
                      {item.product_name}
                      {item.size ? ` (${item.size})` : ''}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 shrink-0">
                      {item.quantity} × {formatCurrency(item.unit_price)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Manual Status Update Form (adds to immutable history) */}
          {shipment.current_status !== 'retourne_marchand' && (
            <form
              onSubmit={handleManualUpdate}
              className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-3"
            >
              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-teal-600" />
                <span>
                  {isAr
                    ? 'تسجيل تحديث يدوي للحالة (يحفظ السجل السابق كاملاً)'
                    : 'Ajouter une mise à jour de statut (conserve tout l’historique)'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={manualStatus}
                  onChange={(e) => setManualStatus(e.target.value as ShipmentStatus)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  {selectableManualStatuses.map((st) => (
                    <option key={st} value={st}>
                      {isAr ? STATUS_LABELS[st].ar : STATUS_LABELS[st].fr}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder={isAr ? 'تفاصيل أو سبب التغيير (اختياري)...' : 'Détails ou motif (optionnel)...'}
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingStatus}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingStatus ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{isAr ? 'حفظ التحديث في السجل' : 'Enregistrer dans l’historique'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Complete Permanent Status History Table */}
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-white">
                <History className="w-4 h-4 text-teal-600" />
                <span>
                  {isAr
                    ? 'السجل الدائم والكامل لتغيرات الحالة'
                    : 'Historique complet et permanent des statuts'}
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                {history.length} {isAr ? 'سجل' : 'événement(s)'}
              </span>
            </div>

            {loadingHistory ? (
              <div className="p-6 text-center text-xs text-slate-400">
                {isAr ? 'جاري تحميل السجل...' : 'Chargement de l’historique...'}
              </div>
            ) : history.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                {isAr ? 'لا توجد أحداث مسجلة بعد.' : 'Aucun événement enregistré.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900">
                      <th className="text-start font-bold px-4 py-2.5">
                        {isAr ? 'التاريخ' : 'Date'}
                      </th>
                      <th className="text-start font-bold px-4 py-2.5">
                        {isAr ? 'الحالة' : 'Statut'}
                      </th>
                      <th className="text-start font-bold px-4 py-2.5">
                        {isAr ? 'المصدر' : 'Source'}
                      </th>
                      <th className="text-start font-bold px-4 py-2.5">
                        {isAr ? 'التفاصيل' : 'Détails'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {history.map((entry) => {
                      const st = STATUS_LABELS[entry.status] || STATUS_LABELS.en_attente;
                      const src = HISTORY_SOURCE_LABELS[entry.source] || HISTORY_SOURCE_LABELS.manual;
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            <div>{formatDateOnly(entry.provider_event_at || entry.recorded_at)}</div>
                            <div className="text-[10px] text-slate-400">
                              {new Date(entry.recorded_at).toLocaleTimeString(locale, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md font-bold ${statusToneClasses[st.tone]}`}
                            >
                              {isAr ? st.ar : st.fr}
                            </span>
                            {entry.raw_status && (
                              <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                                {entry.raw_status}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            <div className="font-semibold">{isAr ? src.ar : src.fr}</div>
                            {entry.actor_name && (
                              <div className="text-[10px] text-slate-400">{entry.actor_name}</div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                            {entry.details || '—'}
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
      </div>
    </div>
  );
};
