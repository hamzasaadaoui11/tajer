import type {
  Shipment,
  ShipmentStatus,
  ShipmentHistorySource,
  StagnationInfo,
} from '../types/delivery.ts';

export const ALL_SHIPMENT_STATUSES: ShipmentStatus[] = [
  'en_attente',
  'programme',
  'en_cours_traitement',
  'en_cours_livraison',
  'pas_de_reponse',
  'livre',
  'annule',
  'refuse',
  'urgent',
  'retourne_marchand',
];

export const TERMINAL_DELIVERY_STATUSES: ReadonlySet<ShipmentStatus> = new Set([
  'livre',
  'retourne_marchand',
]);

export const IN_TRANSIT_STATUSES: ReadonlySet<ShipmentStatus> = new Set([
  'en_attente',
  'programme',
  'en_cours_traitement',
  'en_cours_livraison',
  'pas_de_reponse',
  'urgent',
]);

export const STATUS_LABELS: Record<
  ShipmentStatus,
  { fr: string; ar: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }
> = {
  en_attente: { fr: 'En attente', ar: 'في الانتظار', tone: 'neutral' },
  programme: { fr: 'Programmé', ar: 'مبرمج للتوصيل', tone: 'info' },
  en_cours_traitement: { fr: 'En cours de traitement', ar: 'قيد المعالجة', tone: 'info' },
  en_cours_livraison: { fr: 'En cours de livraison', ar: 'قيد التوصيل', tone: 'info' },
  pas_de_reponse: { fr: 'Pas de réponse', ar: 'لا يجيب', tone: 'warning' },
  livre: { fr: 'Livré', ar: 'تم التسليم', tone: 'success' },
  annule: { fr: 'Annulé', ar: 'ملغى', tone: 'danger' },
  refuse: { fr: 'Refusé', ar: 'مرفوض', tone: 'danger' },
  urgent: { fr: 'Urgent', ar: 'مستعجل', tone: 'warning' },
  retourne_marchand: { fr: 'Retourné au marchand', ar: 'تم إرجاعه للتاجر', tone: 'neutral' },
};

export const HISTORY_SOURCE_LABELS: Record<ShipmentHistorySource, { fr: string; ar: string }> = {
  qr_scan: { fr: 'Scan QR', ar: 'مسح QR' },
  manual: { fr: 'Action manuelle', ar: 'تحديث يدوي' },
  api_poll: { fr: 'API Transporteur', ar: 'مزامنة API' },
  webhook: { fr: 'Webhook', ar: 'Webhook تلقائي' },
  return_scan: { fr: 'Scan retour physique', ar: 'مسح استلام المرتجع' },
};

/**
 * Strip accents, collapse whitespace, and lowercase for reliable provider status normalization.
 */
function foldText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalize an external delivery company's raw status string into Tajer's internal ShipmentStatus.
 * First checks company-specific custom mappings, then standard multilingual carrier patterns.
 */
export function normalizeProviderStatus(
  rawStatus: string | null | undefined,
  customMapping?: Record<string, ShipmentStatus> | null
): ShipmentStatus {
  const trimmed = (rawStatus || '').trim();
  if (!trimmed) return 'en_attente';

  // 1. Exact or case-insensitive custom mapping configured for the delivery company
  if (customMapping && typeof customMapping === 'object') {
    if (customMapping[trimmed]) return customMapping[trimmed];
    const folded = foldText(trimmed);
    for (const [k, v] of Object.entries(customMapping)) {
      if (foldText(k) === folded && ALL_SHIPMENT_STATUSES.includes(v)) {
        return v;
      }
    }
  }

  const f = foldText(trimmed);

  // 2. Direct internal code match
  const underscore = f.replace(/\s+/g, '_') as ShipmentStatus;
  if (ALL_SHIPMENT_STATUSES.includes(underscore)) {
    return underscore;
  }

  // 3. Returned to merchant (only if explicitly labeled returned to merchant/sender)
  if (
    f.includes('retourne au marchand') ||
    f.includes('returned to merchant') ||
    f.includes('returned to sender') ||
    f.includes('retour recu') ||
    f.includes('تم ارجاعه للتاجر')
  ) {
    return 'retourne_marchand';
  }

  // 4. Delivered
  if (
    f === 'livre' ||
    f === 'livree' ||
    f === 'delivered' ||
    f.includes('livre avec succes') ||
    f.includes('colis livre') ||
    f.includes('تم التسليم') ||
    f.includes('مسلم')
  ) {
    return 'livre';
  }

  // 5. Refused / Return initiated by carrier (must enter Retours à récupérer, NOT auto-returned)
  if (
    f.includes('refus') ||
    f.includes('rejected') ||
    f.includes('retour') ||
    f.includes('return') ||
    f.includes('مرفوض')
  ) {
    return 'refuse';
  }

  // 6. Cancelled
  if (
    f.includes('annul') ||
    f.includes('cancel') ||
    f.includes('ملغ')
  ) {
    return 'annule';
  }

  // 7. Urgent
  if (f.includes('urgent') || f.includes('مستعجل')) {
    return 'urgent';
  }

  // 8. No answer / unreachable
  if (
    f.includes('pas de reponse') ||
    f.includes('injoignable') ||
    f.includes('no answer') ||
    f.includes('unreachable') ||
    f.includes('boite vocale') ||
    f.includes('لا يجيب') ||
    f.includes('مغلق')
  ) {
    return 'pas_de_reponse';
  }

  // 9. Out for delivery / In transit
  if (
    f.includes('en cours de livraison') ||
    f.includes('out for delivery') ||
    f.includes('en livraison') ||
    f.includes('en transit') ||
    f.includes('expedie') ||
    f.includes('shipped') ||
    f.includes('in transit') ||
    f.includes('distrib') ||
    f.includes('قيد التوصيل')
  ) {
    return 'en_cours_livraison';
  }

  // 10. Scheduled / Postponed
  if (
    f.includes('programm') ||
    f.includes('reporte') ||
    f.includes('scheduled') ||
    f.includes('postponed') ||
    f.includes('مبرمج') ||
    f.includes('مؤجل')
  ) {
    return 'programme';
  }

  // 11. Processing / Picked up / Received at hub
  if (
    f.includes('traitement') ||
    f.includes('ramass') ||
    f.includes('recu') ||
    f.includes('processing') ||
    f.includes('picked up') ||
    f.includes('preparation') ||
    f.includes('قيد المعالجة')
  ) {
    return 'en_cours_traitement';
  }

  return 'en_attente';
}

/**
 * Determine if a normalized status automatically places the parcel in "Retours à récupérer".
 * Business rule:
 * - Annulé -> always enters Retours à récupérer
 * - Refusé -> always enters Retours à récupérer
 * - Urgent -> enters Retours à récupérer ONLY if configured for that delivery company
 * - NEVER auto-marks physical return; merchant must scan QR upon physical receipt.
 */
export function shouldEnterReturnQueue(
  status: ShipmentStatus,
  urgentTriggersReturn: boolean = false
): boolean {
  if (status === 'annule' || status === 'refuse') return true;
  if (status === 'urgent' && urgentTriggersReturn) return true;
  return false;
}

/**
 * Dynamically calculate stagnation based on `last_status_at`.
 * Excludes shipments that have been delivered (`livre`) or physically returned (`retourne_marchand`).
 */
export function computeStagnationInfo(
  shipment: Pick<Shipment, 'current_status' | 'last_status_at' | 'return_pending'>,
  nowMs: number = Date.now()
): StagnationInfo {
  if (TERMINAL_DELIVERY_STATUSES.has(shipment.current_status)) {
    return { daysWithoutUpdate: 0, level: 'none', isStagnant: false };
  }

  const lastMs = new Date(shipment.last_status_at).getTime();
  if (!Number.isFinite(lastMs)) {
    return { daysWithoutUpdate: 0, level: 'none', isStagnant: false };
  }

  const diffMs = Math.max(0, nowMs - lastMs);
  const daysWithoutUpdate = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (daysWithoutUpdate >= 30) {
    return { daysWithoutUpdate, level: 'critical_30', isStagnant: true };
  }
  if (daysWithoutUpdate >= 15) {
    return { daysWithoutUpdate, level: 'stagnant_15', isStagnant: true };
  }

  return { daysWithoutUpdate, level: 'none', isStagnant: false };
}

/**
 * Extract tracking number and optional order reference from a scanned shipping label QR/barcode payload.
 * Supports:
 * - Raw tracking strings (e.g. "OZ-2026-994812", "MA123456789")
 * - Carrier tracking URLs (e.g. "https://carrier.ma/track?code=TRK12345" or ".../tracking/TRK12345")
 * - JSON shipping label payloads (e.g. {"tracking_number":"TRK123","order":"FAC-2026-0001"})
 * - Key-value multi-line shipping labels (e.g. "TRACKING: TRK123\nORDER: FAC-2026-0001")
 */
export function extractTrackingFromQrPayload(rawPayload: string): {
  trackingNumber: string;
  orderNumber?: string;
} {
  const trimmed = (rawPayload || '').trim();
  if (!trimmed) return { trackingNumber: '' };

  // 1. JSON payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      const tracking =
        parsed.tracking_number ||
        parsed.trackingNumber ||
        parsed.tracking ||
        parsed.code ||
        parsed.parcel_code ||
        parsed.ref ||
        parsed.barcode ||
        '';
      const order =
        parsed.order_number ||
        parsed.orderNumber ||
        parsed.invoice_number ||
        parsed.order ||
        parsed.ref_commande ||
        undefined;
      if (tracking) {
        return {
          trackingNumber: String(tracking).trim(),
          orderNumber: order ? String(order).trim() : undefined,
        };
      }
    } catch {
      // fall through
    }
  }

  // 2. URL payload
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const queryTracking =
        url.searchParams.get('tracking') ||
        url.searchParams.get('tracking_number') ||
        url.searchParams.get('code') ||
        url.searchParams.get('parcel') ||
        url.searchParams.get('ref') ||
        url.searchParams.get('id');
      const queryOrder =
        url.searchParams.get('order') ||
        url.searchParams.get('order_number') ||
        url.searchParams.get('invoice') ||
        undefined;

      if (queryTracking && queryTracking.trim().length >= 3) {
        return {
          trackingNumber: queryTracking.trim(),
          orderNumber: queryOrder ? queryOrder.trim() : undefined,
        };
      }

      // Fallback: last non-empty path segment
      const segments = url.pathname.split('/').filter(Boolean);
      const lastSeg = segments[segments.length - 1];
      if (lastSeg && lastSeg.length >= 4) {
        return {
          trackingNumber: decodeURIComponent(lastSeg).trim(),
          orderNumber: queryOrder ? queryOrder.trim() : undefined,
        };
      }
    } catch {
      // fall through
    }
  }

  // 3. Key-value / multiline label text
  if (trimmed.includes('\n') || trimmed.includes(':') || trimmed.includes('|')) {
    const trackingMatch = trimmed.match(
      /(?:tracking(?:[_\s-]*number)?|code(?:[_\s-]*suivi)?|colis|awb|ref(?:erence)?)\s*[:=]\s*([A-Za-z0-9._/-]{4,64})/i
    );
    const orderMatch = trimmed.match(
      /(?:order(?:[_\s-]*number)?|commande|facture|invoice|fac)\s*[:=]\s*([A-Za-z0-9._/-]{3,64})/i
    );
    if (trackingMatch?.[1]) {
      return {
        trackingNumber: trackingMatch[1].trim(),
        orderNumber: orderMatch?.[1]?.trim(),
      };
    }
    // Pipe-separated format like "TRK12345|FAC-2026-0001"
    if (trimmed.includes('|')) {
      const parts = trimmed.split('|').map((s) => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        return {
          trackingNumber: parts[0],
          orderNumber: parts[1],
        };
      }
    }
  }

  // 4. Plain tracking code (strip whitespace/newlines)
  const plain = trimmed.replace(/[\r\n\t]+/g, '').trim();
  return { trackingNumber: plain };
}

/**
 * Resolve a dot-separated field path inside a provider JSON response (e.g. "data.parcel.status").
 */
export function getNestedJsonValue(obj: unknown, dotPath: string | null | undefined): unknown {
  if (!obj || typeof obj !== 'object' || !dotPath) return undefined;
  const parts = dotPath.split('.').map((p) => p.trim()).filter(Boolean);
  let current: any = obj;
  for (const part of parts) {
    if (current == null || typeof current !== 'object') return undefined;
    current = current[part];
  }
  return current;
}
