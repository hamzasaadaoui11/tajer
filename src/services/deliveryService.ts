import { getSupabase } from './supabase';
import type {
  DeliveryCompany,
  DeliveryCompanyPayload,
  DeliverySyncLog,
  DeliveryWebhookEvent,
  Shipment,
  ShipmentHistorySource,
  ShipmentStatus,
  ShipmentStatusHistoryEntry,
} from '../types/delivery';
import { shouldEnterReturnQueue } from '../utils/deliveryStatus';

export interface DeliveryServerHealth {
  ok: boolean;
  hasServiceRoleKey: boolean;
  hasPersistentEncryptionKey: boolean;
  schedulerActive: boolean;
  webhookPathTemplate: string;
}

export interface DeliveryQueryResult<T> {
  data: T;
  schemaMissing?: boolean;
  error?: string;
}

export function isSchemaMissingError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

async function getAccessToken(forceRefresh = false): Promise<string | null> {
  const supabase = getSupabase();
  if (!supabase) return null;

  if (forceRefresh) {
    const { data } = await supabase.auth.refreshSession();
    return data?.session?.access_token || null;
  }

  const { data } = await supabase.auth.getSession();
  const session = data?.session;
  if (!session) return null;

  const expiresAtSec = session.expires_at ?? 0;
  const nowSec = Math.floor(Date.now() / 1000);
  if (expiresAtSec > 0 && expiresAtSec - nowSec < 60) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    return refreshed?.session?.access_token || session.access_token || null;
  }

  return session.access_token || null;
}

async function fetchWithAuthRetry(
  url: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> }
): Promise<{ res: Response | null; missingToken?: boolean }> {
  let token = await getAccessToken(false);
  if (!token) {
    return { res: null, missingToken: true };
  }

  let res = await fetch(url, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 401) {
    const refreshedToken = await getAccessToken(true);
    if (refreshedToken) {
      res = await fetch(url, {
        ...init,
        headers: {
          ...(init.headers || {}),
          Authorization: `Bearer ${refreshedToken}`,
        },
      });
    }
  }

  return { res };
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}-${Date.now()}-${rand}`;
}

export async function getDeliveryServerHealth(): Promise<DeliveryServerHealth | null> {
  try {
    const res = await fetch('/api/deliveries/health', { method: 'GET' });
    if (!res.ok) return null;
    return (await res.json()) as DeliveryServerHealth;
  } catch {
    return null;
  }
}

/**
 * Fetch delivery companies via authenticated backend route (returns masked secrets only).
 */
export async function fetchDeliveryCompanies(
  businessId: string
): Promise<DeliveryQueryResult<DeliveryCompany[]>> {
  try {
    const { res, missingToken } = await fetchWithAuthRetry(
      `/api/deliveries/companies?businessId=${encodeURIComponent(businessId)}`,
      { method: 'GET' }
    );
    if (missingToken || !res) {
      return { data: [], error: 'Session authentifiée requise.' };
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (isSchemaMissingError({ code: json.code, message: json.error })) {
        return { data: [], schemaMissing: true };
      }
      return { data: [], error: json.error || `Erreur HTTP ${res.status}` };
    }
    return { data: (json.companies || []) as DeliveryCompany[] };
  } catch (err: any) {
    return { data: [], error: err?.message || 'Serveur de suivi indisponible.' };
  }
}

/**
 * Save (create or update) a delivery company configuration via server route
 * so API keys and webhook secrets are encrypted server-side and never exposed.
 */
export async function saveDeliveryCompany(
  payload: DeliveryCompanyPayload
): Promise<{ company?: DeliveryCompany; error?: string; schemaMissing?: boolean }> {
  const isEdit = Boolean(payload.id);
  const url = isEdit
    ? `/api/deliveries/companies/${encodeURIComponent(payload.id!)}`
    : '/api/deliveries/companies';

  try {
    const { res, missingToken } = await fetchWithAuthRetry(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (missingToken || !res) {
      return { error: 'Session authentifiée requise.' };
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (isSchemaMissingError({ code: json.code, message: json.error })) {
        return { schemaMissing: true, error: json.error };
      }
      return { error: json.error || `Erreur HTTP ${res.status}` };
    }
    return { company: json.company as DeliveryCompany };
  } catch (err: any) {
    return { error: err?.message || 'Erreur réseau lors de la sauvegarde.' };
  }
}

export async function deleteDeliveryCompany(
  companyId: string,
  businessId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { res, missingToken } = await fetchWithAuthRetry(
      `/api/deliveries/companies/${encodeURIComponent(companyId)}?businessId=${encodeURIComponent(businessId)}`,
      { method: 'DELETE' }
    );
    if (missingToken || !res) {
      return { ok: false, error: 'Session authentifiée requise.' };
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json.error || `Erreur HTTP ${res.status}` };
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erreur suppression transporteur.' };
  }
}

export async function revealDeliveryCompanyApiKey(
  companyId: string,
  businessId: string
): Promise<{
  api_key: string | null;
  has_api_key: boolean;
  decryptable: boolean;
  api_key_last4?: string | null;
  error?: string;
}> {
  try {
    const { res, missingToken } = await fetchWithAuthRetry(
      `/api/deliveries/companies/${encodeURIComponent(companyId)}/reveal-key`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_id: businessId }),
      }
    );
    if (missingToken || !res) {
      return { api_key: null, has_api_key: false, decryptable: false, error: 'Session authentifiée requise.' };
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        api_key: null,
        has_api_key: false,
        decryptable: false,
        error: json.error || `Erreur HTTP ${res.status}`,
      };
    }
    return {
      api_key: typeof json.api_key === 'string' ? json.api_key : null,
      has_api_key: Boolean(json.has_api_key),
      decryptable: Boolean(json.decryptable),
      api_key_last4: json.api_key_last4 ?? null,
    };
  } catch (err: any) {
    return {
      api_key: null,
      has_api_key: false,
      decryptable: false,
      error: err?.message || 'Erreur réseau lors de la lecture de la clé.',
    };
  }
}

export async function triggerCarrierSync(
  businessId: string,
  companyId?: string
): Promise<{
  ok: boolean;
  results?: Array<{
    company_id: string;
    company_name: string;
    checked: number;
    updated: number;
    status: string;
    message: string;
  }>;
  message?: string;
  error?: string;
}> {
  const token = await getAccessToken();
  if (!token) return { ok: false, error: 'Session authentifiée requise.' };

  try {
    const res = await fetch('/api/deliveries/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        business_id: businessId,
        ...(companyId ? { company_id: companyId } : {}),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json.error || `Erreur HTTP ${res.status}` };
    }
    return { ok: true, results: json.results || [], message: json.message };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erreur synchronisation API.' };
  }
}

export async function syncSingleShipmentStatus(
  shipmentId: string,
  businessId: string
): Promise<{
  ok: boolean;
  updated?: boolean;
  skipped?: boolean;
  status?: ShipmentStatus;
  raw_status?: string;
  message?: string;
  error?: string;
}> {
  const token = await getAccessToken();
  if (!token) return { ok: false, error: 'Session authentifiée requise.' };

  try {
    const res = await fetch(`/api/deliveries/shipments/${encodeURIComponent(shipmentId)}/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ business_id: businessId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json.error || json.message || `Erreur HTTP ${res.status}` };
    }
    return {
      ok: true,
      updated: Boolean(json.updated),
      skipped: Boolean(json.skipped),
      status: json.status,
      raw_status: json.raw_status,
      message: json.message,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erreur réseau lors de la synchronisation.' };
  }
}

export async function fetchShipments(businessId: string): Promise<DeliveryQueryResult<Shipment[]>> {
  const supabase = getSupabase();
  if (!supabase) return { data: [], error: 'Supabase non configuré.' };

  const { data, error } = await supabase
    .from('shipments')
    .select('*')
    .eq('business_id', businessId)
    .order('scanned_at', { ascending: false });

  if (error) {
    if (isSchemaMissingError(error)) {
      return { data: [], schemaMissing: true };
    }
    return { data: [], error: error.message };
  }

  return { data: (data || []) as Shipment[] };
}

export async function fetchShipmentHistory(
  shipmentId: string,
  businessId: string
): Promise<DeliveryQueryResult<ShipmentStatusHistoryEntry[]>> {
  const supabase = getSupabase();
  if (!supabase) return { data: [], error: 'Supabase non configuré.' };

  const { data, error } = await supabase
    .from('shipment_status_history')
    .select('*')
    .eq('shipment_id', shipmentId)
    .eq('business_id', businessId)
    .order('recorded_at', { ascending: false });

  if (error) {
    if (isSchemaMissingError(error)) {
      return { data: [], schemaMissing: true };
    }
    return { data: [], error: error.message };
  }

  return { data: (data || []) as ShipmentStatusHistoryEntry[] };
}

export async function fetchDeliverySyncLogs(
  businessId: string
): Promise<DeliveryQueryResult<DeliverySyncLog[]>> {
  const supabase = getSupabase();
  if (!supabase) return { data: [], error: 'Supabase non configuré.' };

  const { data, error } = await supabase
    .from('delivery_sync_logs')
    .select('*')
    .eq('business_id', businessId)
    .order('started_at', { ascending: false })
    .limit(50);

  if (error) {
    if (isSchemaMissingError(error)) return { data: [], schemaMissing: true };
    return { data: [], error: error.message };
  }
  return { data: (data || []) as DeliverySyncLog[] };
}

export async function fetchDeliveryWebhookEvents(
  businessId: string
): Promise<DeliveryQueryResult<DeliveryWebhookEvent[]>> {
  const supabase = getSupabase();
  if (!supabase) return { data: [], error: 'Supabase non configuré.' };

  const { data, error } = await supabase
    .from('delivery_webhook_events')
    .select('*')
    .eq('business_id', businessId)
    .order('received_at', { ascending: false })
    .limit(50);

  if (error) {
    if (isSchemaMissingError(error)) return { data: [], schemaMissing: true };
    return { data: [], error: error.message };
  }
  return { data: (data || []) as DeliveryWebhookEvent[] };
}

export interface RegisterShipmentInput {
  business_id: string;
  branch_id?: string | null;
  tracking_number: string;
  raw_qr_payload?: string | null;
  delivery_company_id?: string | null;
  delivery_company_name?: string | null;
  sale_id?: string | null;
  order_number?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_city?: string | null;
  customer_address?: string | null;
  cod_amount?: number;
  initial_status?: ShipmentStatus;
  source: 'qr_scan' | 'manual';
  scanned_by: string;
  notes?: string | null;
  urgent_triggers_return?: boolean;
}

/**
 * Register a scanned or manually entered shipment in Supabase.
 * Strictly prevents duplicate tracking numbers within the same business.
 */
export async function registerScannedShipment(
  input: RegisterShipmentInput
): Promise<{
  ok: boolean;
  duplicate?: boolean;
  shipment?: Shipment;
  error?: string;
  schemaMissing?: boolean;
}> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: 'Supabase non configuré.' };

  const cleanTracking = input.tracking_number.trim();
  if (!cleanTracking) {
    return { ok: false, error: 'Numéro de suivi requis.' };
  }

  // 1. Check for duplicate tracking number in this business
  const { data: existing, error: lookupErr } = await supabase
    .from('shipments')
    .select('*')
    .eq('business_id', input.business_id)
    .eq('tracking_number', cleanTracking)
    .maybeSingle();

  if (lookupErr) {
    if (isSchemaMissingError(lookupErr)) {
      return { ok: false, schemaMissing: true, error: lookupErr.message };
    }
    return { ok: false, error: lookupErr.message };
  }

  if (existing) {
    return { ok: false, duplicate: true, shipment: existing as Shipment };
  }

  const nowIso = new Date().toISOString();
  const initialStatus: ShipmentStatus = input.initial_status || 'en_attente';
  const entersReturnQueue = shouldEnterReturnQueue(
    initialStatus,
    Boolean(input.urgent_triggers_return)
  );
  const shipmentId = generateId('shp');

  const newRecord = {
    id: shipmentId,
    business_id: input.business_id,
    branch_id: input.branch_id || null,
    sale_id: input.sale_id || null,
    order_number: input.order_number?.trim() || null,
    customer_id: input.customer_id || null,
    customer_name: input.customer_name?.trim() || null,
    customer_phone: input.customer_phone?.trim() || null,
    customer_city: input.customer_city?.trim() || null,
    customer_address: input.customer_address?.trim() || null,
    cod_amount: Number(input.cod_amount || 0),
    delivery_company_id: input.delivery_company_id || null,
    delivery_company_name: input.delivery_company_name?.trim() || null,
    tracking_number: cleanTracking,
    raw_qr_payload: input.raw_qr_payload || null,
    current_status: initialStatus,
    provider_raw_status: null,
    last_status_at: nowIso,
    scanned_at: nowIso,
    scanned_by: input.scanned_by,
    return_pending: entersReturnQueue,
    return_pending_since: entersReturnQueue ? nowIso : null,
    notes: input.notes?.trim() || null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { data: inserted, error: insertErr } = await supabase
    .from('shipments')
    .insert(newRecord)
    .select('*')
    .single();

  if (insertErr) {
    // Handle race condition unique violation gracefully
    if (insertErr.code === '23505') {
      const { data: dupRow } = await supabase
        .from('shipments')
        .select('*')
        .eq('business_id', input.business_id)
        .eq('tracking_number', cleanTracking)
        .maybeSingle();
      return { ok: false, duplicate: true, shipment: (dupRow as Shipment) || undefined };
    }
    if (isSchemaMissingError(insertErr)) {
      return { ok: false, schemaMissing: true, error: insertErr.message };
    }
    return { ok: false, error: insertErr.message };
  }

  // 2. Append initial permanent history entry
  await supabase.from('shipment_status_history').insert({
    id: generateId('hist'),
    business_id: input.business_id,
    shipment_id: shipmentId,
    status: initialStatus,
    raw_status: null,
    source: input.source as ShipmentHistorySource,
    details:
      input.source === 'qr_scan'
        ? `Colis enregistré par scan QR${input.order_number ? ` (Commande ${input.order_number})` : ''}`
        : `Colis enregistré manuellement${input.order_number ? ` (Commande ${input.order_number})` : ''}`,
    actor_name: input.scanned_by,
    provider_event_at: nowIso,
    recorded_at: nowIso,
  });

  return { ok: true, shipment: inserted as Shipment };
}

/**
 * Manually record a status update on a shipment.
 * Appends to permanent history without overwriting previous entries.
 * Never auto-clears `return_pending`; physical return confirmation must go through `confirmPhysicalReturnScan`.
 */
export async function updateShipmentStatusManual(params: {
  shipment: Shipment;
  newStatus: ShipmentStatus;
  details?: string;
  actorName: string;
  urgentTriggersReturn?: boolean;
}): Promise<{ ok: boolean; shipment?: Shipment; error?: string }> {
  const { shipment, newStatus, details, actorName, urgentTriggersReturn } = params;
  if (newStatus === 'retourne_marchand') {
    return {
      ok: false,
      error:
        'Utilisez la confirmation de retour physique (scan QR retour) pour marquer un colis comme "Retourné au marchand".',
    };
  }

  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: 'Supabase non configuré.' };

  const nowIso = new Date().toISOString();
  const triggersReturn = shouldEnterReturnQueue(newStatus, Boolean(urgentTriggersReturn));
  // Preserve pending return flag if already triggered until physically scanned back
  const nextReturnPending = shipment.physical_return_confirmed_at
    ? false
    : Boolean(shipment.return_pending || triggersReturn);
  const nextReturnPendingSince =
    nextReturnPending && !shipment.return_pending_since ? nowIso : shipment.return_pending_since;

  const { data: updated, error: updErr } = await supabase
    .from('shipments')
    .update({
      current_status: newStatus,
      last_status_at: nowIso,
      return_pending: nextReturnPending,
      return_pending_since: nextReturnPendingSince,
      updated_at: nowIso,
    })
    .eq('id', shipment.id)
    .eq('business_id', shipment.business_id)
    .select('*')
    .single();

  if (updErr) {
    return { ok: false, error: updErr.message };
  }

  const { error: histErr } = await supabase.from('shipment_status_history').insert({
    id: generateId('hist'),
    business_id: shipment.business_id,
    shipment_id: shipment.id,
    status: newStatus,
    raw_status: null,
    source: 'manual',
    details: details?.trim() || 'Mise à jour manuelle du statut',
    actor_name: actorName,
    provider_event_at: nowIso,
    recorded_at: nowIso,
  });

  if (histErr) {
    return { ok: false, error: histErr.message };
  }

  return { ok: true, shipment: updated as Shipment };
}

/**
 * CRITICAL BUSINESS RULE:
 * Confirm physical receipt of a returned parcel by scanning its QR code again.
 * Removes it from "Retours à récupérer" (`return_pending = false`),
 * marks status as `retourne_marchand`, records timestamp & actor,
 * and appends a permanent entry to `shipment_status_history`.
 */
export async function confirmPhysicalReturnScan(params: {
  businessId: string;
  trackingNumber: string;
  actorName: string;
  note?: string;
}): Promise<{
  ok: boolean;
  notFound?: boolean;
  alreadyReturned?: boolean;
  shipment?: Shipment;
  error?: string;
}> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: 'Supabase non configuré.' };

  const cleanTracking = params.trackingNumber.trim();
  if (!cleanTracking) {
    return { ok: false, error: 'Numéro de suivi requis.' };
  }

  const { data: found, error: findErr } = await supabase
    .from('shipments')
    .select('*')
    .eq('business_id', params.businessId)
    .eq('tracking_number', cleanTracking)
    .maybeSingle();

  if (findErr) {
    return { ok: false, error: findErr.message };
  }

  if (!found) {
    return {
      ok: false,
      notFound: true,
      error: `Aucun colis trouvé avec le numéro "${cleanTracking}".`,
    };
  }

  const shipment = found as Shipment;
  if (shipment.current_status === 'retourne_marchand' && !shipment.return_pending) {
    return { ok: true, alreadyReturned: true, shipment };
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error: updErr } = await supabase
    .from('shipments')
    .update({
      current_status: 'retourne_marchand',
      return_pending: false,
      physical_return_confirmed_at: nowIso,
      physical_return_confirmed_by: params.actorName,
      last_status_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', shipment.id)
    .eq('business_id', params.businessId)
    .select('*')
    .single();

  if (updErr) {
    return { ok: false, error: updErr.message };
  }

  const { error: histErr } = await supabase.from('shipment_status_history').insert({
    id: generateId('hist'),
    business_id: params.businessId,
    shipment_id: shipment.id,
    status: 'retourne_marchand',
    raw_status: null,
    source: 'return_scan',
    details:
      params.note?.trim() ||
      'Retour physique confirmé par scan QR — colis récupéré par le marchand',
    actor_name: params.actorName,
    provider_event_at: nowIso,
    recorded_at: nowIso,
  });

  if (histErr) {
    return { ok: false, error: histErr.message };
  }

  return { ok: true, shipment: updated as Shipment };
}

/**
 * Subscribe to Supabase Realtime updates on delivery tables for the active business.
 */
export function subscribeToDeliveryRealtime(
  businessId: string,
  onChange: () => void
): () => void {
  const supabase = getSupabase();
  if (!supabase || !businessId) return () => {};

  let timer: ReturnType<typeof setTimeout> | null = null;
  const trigger = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(onChange, 250);
  };

  const channel = supabase
    .channel(`tajer_delivery_${businessId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'shipments',
        filter: `business_id=eq.${businessId}`,
      },
      trigger
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'shipment_status_history',
        filter: `business_id=eq.${businessId}`,
      },
      trigger
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'delivery_companies',
        filter: `business_id=eq.${businessId}`,
      },
      trigger
    )
    .subscribe();

  return () => {
    if (timer) clearTimeout(timer);
    try {
      supabase.removeChannel(channel);
    } catch {
      // ignore cleanup error
    }
  };
}
