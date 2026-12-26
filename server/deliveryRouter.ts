import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DeliveryCompany, Shipment, ShipmentStatus } from '../src/types/delivery.ts';
import {
  getNestedJsonValue,
  normalizeProviderStatus,
  shouldEnterReturnQueue,
  TERMINAL_DELIVERY_STATUSES,
} from '../src/utils/deliveryStatus.ts';
import {
  checkCarrierRateLimit,
  createAdminSupabase,
  createUserScopedSupabase,
  decryptSecret,
  encryptSecret,
  hasPersistentEncryptionKey,
  hasServiceRoleKey,
  validateCarrierEndpointUrl,
  verifyUserOwnsBusiness,
  verifyWebhookSignature,
} from './deliverySecurity.ts';

interface AuthenticatedContext {
  supabase: SupabaseClient;
  user: { id: string; email?: string | null; name?: string };
  businessId: string;
}

interface RawCompanyRow {
  id: string;
  business_id: string;
  name: string;
  provider_code: string;
  integration_status: 'awaiting_config' | 'configured' | 'active' | 'error';
  api_base_url: string | null;
  tracking_endpoint_template: string | null;
  http_method: 'GET' | 'POST';
  auth_type: 'bearer' | 'api_key_header' | 'basic' | 'query_param' | 'none';
  auth_header_name: string | null;
  api_key_encrypted: string | null;
  api_key_last4: string | null;
  api_secret_encrypted: string | null;
  has_api_secret: boolean;
  webhook_enabled: boolean;
  webhook_secret_encrypted: string | null;
  has_webhook_secret: boolean;
  webhook_signature_header: string | null;
  webhook_signature_mode: 'hmac_sha256' | 'header_token';
  polling_enabled: boolean;
  polling_interval_minutes: number;
  rate_limit_per_minute: number;
  status_field_path: string | null;
  tracking_field_path: string | null;
  updated_at_field_path: string | null;
  status_mapping: Record<string, ShipmentStatus> | null;
  urgent_triggers_return: boolean;
  last_sync_at: string | null;
  last_sync_error: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

function maskCompanyRow(row: RawCompanyRow): DeliveryCompany {
  return {
    id: row.id,
    business_id: row.business_id,
    name: row.name,
    provider_code: row.provider_code || 'custom',
    integration_status: row.integration_status || 'awaiting_config',
    api_base_url: row.api_base_url,
    tracking_endpoint_template: row.tracking_endpoint_template,
    http_method: row.http_method || 'GET',
    auth_type: row.auth_type || 'bearer',
    auth_header_name: row.auth_header_name || 'Authorization',
    has_api_key: Boolean(row.api_key_encrypted),
    api_key_last4: row.api_key_last4 || null,
    has_api_secret: Boolean(row.api_secret_encrypted || row.has_api_secret),
    webhook_enabled: Boolean(row.webhook_enabled),
    has_webhook_secret: Boolean(row.webhook_secret_encrypted || row.has_webhook_secret),
    webhook_signature_header: row.webhook_signature_header || 'X-Webhook-Signature',
    webhook_signature_mode: row.webhook_signature_mode || 'hmac_sha256',
    polling_enabled: Boolean(row.polling_enabled),
    polling_interval_minutes: Number(row.polling_interval_minutes || 30),
    rate_limit_per_minute: Number(row.rate_limit_per_minute || 30),
    status_field_path: row.status_field_path || 'status',
    tracking_field_path: row.tracking_field_path || 'tracking_number',
    updated_at_field_path: row.updated_at_field_path || 'updated_at',
    status_mapping: (row.status_mapping || {}) as Record<string, ShipmentStatus>,
    urgent_triggers_return: Boolean(row.urgent_triggers_return),
    last_sync_at: row.last_sync_at,
    last_sync_error: row.last_sync_error,
    is_active: row.is_active !== false,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function authenticateRequest(
  req: Request,
  res: Response,
  explicitBusinessId?: string
): Promise<AuthenticatedContext | null> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) {
    res.status(401).json({ error: 'Authentification requise (Bearer token manquant).' });
    return null;
  }

  const token = match[1].trim();
  const supabase = createUserScopedSupabase(token);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) {
    res.status(401).json({ error: 'Session expirée ou invalide.' });
    return null;
  }

  const businessId = (
    explicitBusinessId ||
    (typeof req.query.businessId === 'string' ? req.query.businessId : '') ||
    (typeof req.body?.business_id === 'string' ? req.body.business_id : '') ||
    ''
  ).trim();

  if (!businessId) {
    res.status(400).json({ error: 'business_id requis.' });
    return null;
  }

  const owns = await verifyUserOwnsBusiness(supabase, data.user, businessId);
  if (!owns) {
    res.status(403).json({ error: 'Accès refusé à cette entreprise.' });
    return null;
  }

  return {
    supabase,
    user: {
      id: data.user.id,
      email: data.user.email,
      name: (data.user.user_metadata?.name as string) || data.user.email || 'Utilisateur',
    },
    businessId,
  };
}

/**
 * Apply an external provider status update to a shipment:
 * - Never overwrites previous history (appends new event to shipment_status_history)
 * - Updates current_status and last_status_at
 * - Automatically enters "Retours à récupérer" on Annulé / Refusé / configurable Urgent
 * - NEVER clears return_pending automatically (merchant physical QR scan is required)
 */
async function applyProviderStatusUpdate(params: {
  supabase: SupabaseClient;
  shipment: Shipment;
  company: RawCompanyRow;
  rawStatus: string;
  source: 'api_poll' | 'webhook';
  providerEventAt?: string | null;
  details?: string;
}): Promise<{ updated: boolean; normalizedStatus: ShipmentStatus }> {
  const { supabase, shipment, company, rawStatus, source, providerEventAt, details } = params;
  const normalizedStatus = normalizeProviderStatus(rawStatus, company.status_mapping);

  // Business Rule: Carrier API / Webhook cannot auto-confirm physical return to merchant.
  // If carrier reports a return status, keep it as 'refuse' in the pending return queue until merchant scans QR.
  const effectiveStatus: ShipmentStatus =
    normalizedStatus === 'retourne_marchand' && !shipment.physical_return_confirmed_at
      ? 'refuse'
      : normalizedStatus;

  const nowIso = new Date().toISOString();
  const effectiveEventTime =
    providerEventAt && !Number.isNaN(new Date(providerEventAt).getTime())
      ? new Date(providerEventAt).toISOString()
      : nowIso;

  const statusChanged =
    shipment.current_status !== effectiveStatus ||
    (rawStatus.trim() !== '' && (shipment.provider_raw_status || '') !== rawStatus.trim());

  if (!statusChanged) {
    await supabase
      .from('shipments')
      .update({ last_synced_at: nowIso })
      .eq('id', shipment.id)
      .eq('business_id', shipment.business_id);
    return { updated: false, normalizedStatus: effectiveStatus };
  }

  const triggersReturn = shouldEnterReturnQueue(effectiveStatus, Boolean(company.urgent_triggers_return));
  // Preserve pending return state once triggered until merchant physically scans the return
  const nextReturnPending = shipment.physical_return_confirmed_at
    ? false
    : Boolean(shipment.return_pending || triggersReturn);
  const nextReturnPendingSince =
    nextReturnPending && !shipment.return_pending_since ? nowIso : shipment.return_pending_since;

  const { error: updErr } = await supabase
    .from('shipments')
    .update({
      current_status: effectiveStatus,
      provider_raw_status: rawStatus.trim() || null,
      last_status_at: effectiveEventTime,
      last_synced_at: nowIso,
      return_pending: nextReturnPending,
      return_pending_since: nextReturnPendingSince,
      updated_at: nowIso,
    })
    .eq('id', shipment.id)
    .eq('business_id', shipment.business_id);

  if (updErr) {
    throw new Error(`Erreur mise à jour colis: ${updErr.message}`);
  }

  const historyId = `hist-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const { error: histErr } = await supabase.from('shipment_status_history').insert({
    id: historyId,
    business_id: shipment.business_id,
    shipment_id: shipment.id,
    status: effectiveStatus,
    raw_status: rawStatus.trim() || null,
    source,
    details:
      details ||
      (source === 'webhook'
        ? `Mise à jour reçue via Webhook (${company.name})`
        : `Statut synchronisé depuis l'API ${company.name}`),
    actor_name: company.name,
    provider_event_at: effectiveEventTime,
    recorded_at: nowIso,
  });

  if (histErr) {
    throw new Error(`Erreur enregistrement historique: ${histErr.message}`);
  }

  return { updated: true, normalizedStatus: effectiveStatus };
}

/**
 * Call a delivery company's real documented API endpoint to fetch a parcel's latest status.
 * Strictly validates SSRF safety, decrypts credentials server-side, and enforces timeouts.
 */
async function fetchShipmentFromCarrierApi(
  company: RawCompanyRow,
  trackingNumber: string
): Promise<{
  ok: true;
  rawStatus: string;
  updatedAt?: string | null;
} | {
  ok: false;
  skipped?: boolean;
  error: string;
}> {
  if (!company.api_base_url || !company.tracking_endpoint_template) {
    return {
      ok: false,
      skipped: true,
      error:
        'Configuration API incomplète : renseignez URL de base HTTPS et le chemin de suivi selon la documentation du transporteur.',
    };
  }

  const base = company.api_base_url.trim().replace(/\/+$/, '');
  const encodedTracking = encodeURIComponent(trackingNumber.trim());
  const rawTemplate = company.tracking_endpoint_template.trim();
  const resolvedPath = rawTemplate.includes('{tracking_number}')
    ? rawTemplate.replace(/\{tracking_number\}/g, encodedTracking)
    : `${rawTemplate.replace(/\/+$/, '')}/${encodedTracking}`;

  const fullUrlString = /^https?:\/\//i.test(resolvedPath)
    ? resolvedPath
    : `${base}${resolvedPath.startsWith('/') ? '' : '/'}${resolvedPath}`;

  const urlCheck = await validateCarrierEndpointUrl(fullUrlString);
  if (!urlCheck.valid) {
    return { ok: false, error: urlCheck.error };
  }

  if (!checkCarrierRateLimit(company.id, company.rate_limit_per_minute)) {
    return {
      ok: false,
      skipped: true,
      error: `Limite de requêtes atteinte (${company.rate_limit_per_minute}/min) pour ${company.name}.`,
    };
  }

  const apiKey = decryptSecret(company.api_key_encrypted);
  const apiSecret = decryptSecret(company.api_secret_encrypted);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'Tajer-DeliverySync/1.0',
  };

  const targetUrl = new URL(urlCheck.url.toString());

  if (company.auth_type === 'bearer' && apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  } else if (company.auth_type === 'api_key_header' && apiKey) {
    const headerName = (company.auth_header_name || 'X-API-Key').trim();
    headers[headerName] = apiKey;
  } else if (company.auth_type === 'basic' && apiKey) {
    const basicToken = Buffer.from(`${apiKey}:${apiSecret || ''}`, 'utf8').toString('base64');
    headers.Authorization = `Basic ${basicToken}`;
  } else if (company.auth_type === 'query_param' && apiKey) {
    const paramName = (company.auth_header_name || 'api_key').trim();
    targetUrl.searchParams.set(paramName, apiKey);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const init: RequestInit = {
      method: company.http_method === 'POST' ? 'POST' : 'GET',
      headers,
      signal: controller.signal,
    };

    if (company.http_method === 'POST') {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify({ tracking_number: trackingNumber.trim() });
    }

    const response = await fetch(targetUrl.toString(), init);
    if (!response.ok) {
      return {
        ok: false,
        error: `API ${company.name} a répondu avec HTTP ${response.status}`,
      };
    }

    const rawText = await response.text();
    if (rawText.length > 512_000) {
      return { ok: false, error: 'Réponse API trop volumineuse (> 512 KB).' };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return { ok: false, error: 'Réponse API non-JSON reçue du transporteur.' };
    }

    const statusPath = (company.status_field_path || 'status').trim();
    const updatedPath = (company.updated_at_field_path || 'updated_at').trim();

    const extractedStatus = getNestedJsonValue(parsed, statusPath);
    if (typeof extractedStatus !== 'string' && typeof extractedStatus !== 'number') {
      return {
        ok: false,
        error: `Champ statut introuvable au chemin JSON "${statusPath}". Vérifiez la documentation API.`,
      };
    }

    const extractedUpdatedAt = getNestedJsonValue(parsed, updatedPath);
    return {
      ok: true,
      rawStatus: String(extractedStatus),
      updatedAt: typeof extractedUpdatedAt === 'string' ? extractedUpdatedAt : null,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: `Délai d'attente dépassé (10s) lors de l'appel à ${company.name}.` };
    }
    return { ok: false, error: err?.message || 'Erreur réseau lors de la synchronisation API.' };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Sync all active shipments belonging to a single delivery company and log the result.
 */
async function syncCompanyShipments(params: {
  supabase: SupabaseClient;
  company: RawCompanyRow;
  triggerType: 'scheduled_poll' | 'manual_sync';
}): Promise<{ checked: number; updated: number; status: 'success' | 'partial' | 'skipped' | 'error'; message: string }> {
  const { supabase, company, triggerType } = params;
  const startedAt = new Date().toISOString();

  if (!company.api_base_url || !company.tracking_endpoint_template) {
    const msg =
      `API non configurée pour ${company.name} : veuillez renseigner l'URL HTTPS et le chemin de suivi selon la documentation du transporteur.`;
    await supabase.from('delivery_sync_logs').insert({
      id: `sync-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      business_id: company.business_id,
      delivery_company_id: company.id,
      trigger_type: triggerType,
      status: 'skipped',
      shipments_checked: 0,
      shipments_updated: 0,
      message: msg,
      started_at: startedAt,
      completed_at: new Date().toISOString(),
    });
    return { checked: 0, updated: 0, status: 'skipped', message: msg };
  }

  const { data: shipments, error: shipErr } = await supabase
    .from('shipments')
    .select('*')
    .eq('business_id', company.business_id)
    .eq('delivery_company_id', company.id)
    .not('current_status', 'in', '(livre,retourne_marchand)')
    .order('last_status_at', { ascending: true })
    .limit(Math.min(100, company.rate_limit_per_minute || 30));

  if (shipErr) {
    return { checked: 0, updated: 0, status: 'error', message: shipErr.message };
  }

  const activeList = (shipments || []) as Shipment[];
  let checked = 0;
  let updated = 0;
  const errors: string[] = [];

  for (const shipment of activeList) {
    if (TERMINAL_DELIVERY_STATUSES.has(shipment.current_status)) continue;
    checked += 1;
    const apiRes = await fetchShipmentFromCarrierApi(company, shipment.tracking_number);
    if (!apiRes.ok) {
      errors.push(`${shipment.tracking_number}: ${apiRes.error}`);
      if (apiRes.skipped) break;
      continue;
    }

    try {
      const applied = await applyProviderStatusUpdate({
        supabase,
        shipment,
        company,
        rawStatus: apiRes.rawStatus,
        source: 'api_poll',
        providerEventAt: apiRes.updatedAt,
      });
      if (applied.updated) updated += 1;
    } catch (e: any) {
      errors.push(`${shipment.tracking_number}: ${e?.message || 'Erreur DB'}`);
    }
  }

  const completedAt = new Date().toISOString();
  const syncStatus: 'success' | 'partial' | 'error' =
    errors.length === 0 ? 'success' : updated > 0 || checked > errors.length ? 'partial' : 'error';
  const summaryMessage =
    checked === 0
      ? `Aucun colis actif à synchroniser pour ${company.name}.`
      : `${checked} colis vérifié(s), ${updated} mis à jour pour ${company.name}.`;

  await supabase
    .from('delivery_companies')
    .update({
      last_sync_at: completedAt,
      last_sync_error: errors.length > 0 ? errors.slice(0, 3).join(' | ') : null,
      integration_status: errors.length === 0 ? 'active' : company.integration_status,
      updated_at: completedAt,
    })
    .eq('id', company.id)
    .eq('business_id', company.business_id);

  await supabase.from('delivery_sync_logs').insert({
    id: `sync-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    business_id: company.business_id,
    delivery_company_id: company.id,
    trigger_type: triggerType,
    status: syncStatus,
    shipments_checked: checked,
    shipments_updated: updated,
    message: summaryMessage,
    error_details: errors.length > 0 ? errors.slice(0, 5).join('\n') : null,
    started_at: startedAt,
    completed_at: completedAt,
  });

  return { checked, updated, status: syncStatus, message: summaryMessage };
}

export function createDeliveryRouter(): express.Router {
  const router = express.Router();

  // 1. Server delivery capability status (non-sensitive)
  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasServiceRoleKey: hasServiceRoleKey(),
      hasPersistentEncryptionKey: hasPersistentEncryptionKey(),
      schedulerActive: hasServiceRoleKey(),
      webhookPathTemplate: '/api/deliveries/webhooks/{companyId}',
    });
  });

  // 2. List delivery companies (masked secrets only)
  router.get('/companies', async (req: Request, res: Response) => {
    const ctx = await authenticateRequest(req, res);
    if (!ctx) return;

    const { data, error } = await ctx.supabase
      .from('delivery_companies')
      .select('*')
      .eq('business_id', ctx.businessId)
      .order('created_at', { ascending: false });

    if (error) {
      res.status(400).json({ error: error.message, code: error.code });
      return;
    }

    res.json({
      companies: ((data || []) as RawCompanyRow[]).map(maskCompanyRow),
    });
  });

  // 3. Create or update delivery company configuration (encrypts API credentials server-side)
  const upsertCompanyHandler = async (req: Request, res: Response) => {
    const ctx = await authenticateRequest(req, res, req.body?.business_id);
    if (!ctx) return;

    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 120) {
      res.status(400).json({ error: 'Le nom de la société de livraison est requis (max 120 caractères).' });
      return;
    }

    let apiBaseUrl = typeof body.api_base_url === 'string' ? body.api_base_url.trim() : '';
    const trackingEndpointTemplate =
      typeof body.tracking_endpoint_template === 'string' ? body.tracking_endpoint_template.trim() : '';

    if (apiBaseUrl) {
      if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(apiBaseUrl)) {
        apiBaseUrl = `https://${apiBaseUrl}`;
      }
      const check = await validateCarrierEndpointUrl(apiBaseUrl);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
    }

    const explicitId =
      (typeof req.params.id === 'string' && req.params.id.trim()) ||
      (typeof body.id === 'string' && body.id.trim()) ||
      '';
    const isExplicitEdit = Boolean(explicitId);
    const companyId = explicitId || `dlvco-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    // Preserve existing encrypted secrets when editing without re-entering keys
    let existingRow: RawCompanyRow | null = null;
    if (isExplicitEdit) {
      const { data: found, error: findErr } = await ctx.supabase
        .from('delivery_companies')
        .select('*')
        .eq('id', companyId)
        .eq('business_id', ctx.businessId)
        .maybeSingle();
      if (findErr) {
        res.status(400).json({ error: findErr.message, code: findErr.code });
        return;
      }
      existingRow = (found as RawCompanyRow) || null;
      if (!existingRow) {
        res.status(404).json({ error: 'Société de livraison introuvable ou accès refusé.' });
        return;
      }
    }

    const plainApiKey = typeof body.api_key === 'string' ? body.api_key.trim() : '';
    const plainApiSecret = typeof body.api_secret === 'string' ? body.api_secret.trim() : '';
    const plainWebhookSecret = typeof body.webhook_secret === 'string' ? body.webhook_secret.trim() : '';

    const clearApiKey = body.clear_api_key === true && !plainApiKey;
    const clearApiSecret = body.clear_api_secret === true && !plainApiSecret;
    const clearWebhookSecret = body.clear_webhook_secret === true && !plainWebhookSecret;

    const apiKeyEncrypted = plainApiKey
      ? encryptSecret(plainApiKey)
      : clearApiKey
      ? null
      : existingRow?.api_key_encrypted || null;
    const apiKeyLast4 = plainApiKey
      ? plainApiKey.slice(-4)
      : clearApiKey
      ? null
      : existingRow?.api_key_last4 || null;
    const apiSecretEncrypted = plainApiSecret
      ? encryptSecret(plainApiSecret)
      : clearApiSecret
      ? null
      : existingRow?.api_secret_encrypted || null;
    const webhookSecretEncrypted = plainWebhookSecret
      ? encryptSecret(plainWebhookSecret)
      : clearWebhookSecret
      ? null
      : existingRow?.webhook_secret_encrypted || null;

    const isConfigured = Boolean(apiBaseUrl && trackingEndpointTemplate);
    const integrationStatus = isConfigured ? 'configured' : 'awaiting_config';

    const allowedAuthTypes = new Set(['bearer', 'api_key_header', 'basic', 'query_param', 'none']);
    const authType = allowedAuthTypes.has(body.auth_type) ? body.auth_type : 'bearer';

    const pollingInterval = Math.max(5, Math.min(1440, Number(body.polling_interval_minutes) || 30));
    const rateLimit = Math.max(1, Math.min(600, Number(body.rate_limit_per_minute) || 30));

    const nowIso = new Date().toISOString();
    const mutableFields = {
      name,
      provider_code:
        typeof body.provider_code === 'string' && body.provider_code.trim()
          ? body.provider_code.trim().slice(0, 48)
          : 'custom',
      integration_status: integrationStatus,
      api_base_url: apiBaseUrl || null,
      tracking_endpoint_template: trackingEndpointTemplate || null,
      http_method: body.http_method === 'POST' ? 'POST' : 'GET',
      auth_type: authType,
      auth_header_name:
        typeof body.auth_header_name === 'string' && body.auth_header_name.trim()
          ? body.auth_header_name.trim().slice(0, 64)
          : 'Authorization',
      api_key_encrypted: apiKeyEncrypted,
      api_key_last4: apiKeyLast4,
      api_secret_encrypted: apiSecretEncrypted,
      has_api_secret: Boolean(apiSecretEncrypted),
      webhook_enabled: Boolean(body.webhook_enabled),
      webhook_secret_encrypted: webhookSecretEncrypted,
      has_webhook_secret: Boolean(webhookSecretEncrypted),
      webhook_signature_header:
        typeof body.webhook_signature_header === 'string' && body.webhook_signature_header.trim()
          ? body.webhook_signature_header.trim().slice(0, 64)
          : 'X-Webhook-Signature',
      webhook_signature_mode: body.webhook_signature_mode === 'header_token' ? 'header_token' : 'hmac_sha256',
      polling_enabled: Boolean(body.polling_enabled),
      polling_interval_minutes: pollingInterval,
      rate_limit_per_minute: rateLimit,
      status_field_path:
        typeof body.status_field_path === 'string' && body.status_field_path.trim()
          ? body.status_field_path.trim().slice(0, 80)
          : 'status',
      tracking_field_path:
        typeof body.tracking_field_path === 'string' && body.tracking_field_path.trim()
          ? body.tracking_field_path.trim().slice(0, 80)
          : 'tracking_number',
      updated_at_field_path:
        typeof body.updated_at_field_path === 'string' && body.updated_at_field_path.trim()
          ? body.updated_at_field_path.trim().slice(0, 80)
          : 'updated_at',
      status_mapping:
        body.status_mapping && typeof body.status_mapping === 'object' && !Array.isArray(body.status_mapping)
          ? body.status_mapping
          : {},
      urgent_triggers_return: Boolean(body.urgent_triggers_return),
      is_active: body.is_active !== false,
      updated_at: nowIso,
    };

    const query = existingRow
      ? ctx.supabase
          .from('delivery_companies')
          .update(mutableFields)
          .eq('id', companyId)
          .eq('business_id', ctx.businessId)
          .select('*')
          .single()
      : ctx.supabase
          .from('delivery_companies')
          .insert({
            id: companyId,
            business_id: ctx.businessId,
            ...mutableFields,
            created_at: nowIso,
          })
          .select('*')
          .single();

    const { data, error } = await query;

    if (error) {
      res.status(400).json({ error: error.message, code: error.code });
      return;
    }

    res.json({ company: maskCompanyRow(data as RawCompanyRow) });
  };

  router.post('/companies', upsertCompanyHandler);
  router.post('/companies/:id', upsertCompanyHandler);
  router.put('/companies/:id', upsertCompanyHandler);
  router.patch('/companies/:id', upsertCompanyHandler);

  // 3b. Reveal decrypted API key on demand for the authenticated business owner (never cached)
  router.post('/companies/:id/reveal-key', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    const ctx = await authenticateRequest(req, res, req.body?.business_id);
    if (!ctx) return;

    const companyId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!companyId) {
      res.status(400).json({ error: 'Identifiant société requis.' });
      return;
    }

    const { data, error } = await ctx.supabase
      .from('delivery_companies')
      .select('id, business_id, api_key_encrypted, api_key_last4')
      .eq('id', companyId)
      .eq('business_id', ctx.businessId)
      .maybeSingle();

    if (error) {
      res.status(400).json({ error: error.message, code: error.code });
      return;
    }
    if (!data) {
      res.status(404).json({ error: 'Société de livraison introuvable ou accès refusé.' });
      return;
    }

    const encrypted = (data as { api_key_encrypted: string | null }).api_key_encrypted;
    const last4 = (data as { api_key_last4: string | null }).api_key_last4;

    if (!encrypted) {
      res.json({ api_key: '', has_api_key: false, decryptable: true, api_key_last4: null });
      return;
    }

    const decrypted = decryptSecret(encrypted);
    if (!decrypted) {
      res.json({
        api_key: null,
        has_api_key: true,
        decryptable: false,
        api_key_last4: last4 || null,
      });
      return;
    }

    res.json({
      api_key: decrypted,
      has_api_key: true,
      decryptable: true,
      api_key_last4: last4 || decrypted.slice(-4),
    });
  });

  // 4. Delete delivery company
  router.delete('/companies/:id', async (req: Request, res: Response) => {
    const ctx = await authenticateRequest(req, res);
    if (!ctx) return;

    const { error } = await ctx.supabase
      .from('delivery_companies')
      .delete()
      .eq('id', req.params.id)
      .eq('business_id', ctx.businessId);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ deleted: true });
  });

  // 5. Trigger manual sync for all (or one) configured delivery company
  router.post('/sync', async (req: Request, res: Response) => {
    const ctx = await authenticateRequest(req, res, req.body?.business_id);
    if (!ctx) return;

    const targetCompanyId = typeof req.body?.company_id === 'string' ? req.body.company_id.trim() : '';

    let query = ctx.supabase
      .from('delivery_companies')
      .select('*')
      .eq('business_id', ctx.businessId)
      .eq('is_active', true);

    if (targetCompanyId) {
      query = query.eq('id', targetCompanyId);
    }

    const { data, error } = await query;
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    const companies = (data || []) as RawCompanyRow[];
    if (companies.length === 0) {
      res.json({
        results: [],
        message: 'Aucune société de livraison active configurée pour la synchronisation.',
      });
      return;
    }

    const results = [];
    for (const company of companies) {
      const result = await syncCompanyShipments({
        supabase: ctx.supabase,
        company,
        triggerType: 'manual_sync',
      });
      results.push({ company_id: company.id, company_name: company.name, ...result });
    }

    res.json({ results });
  });

  // 6. Sync a single shipment on demand
  router.post('/shipments/:id/sync', async (req: Request, res: Response) => {
    const ctx = await authenticateRequest(req, res, req.body?.business_id);
    if (!ctx) return;

    const { data: shipmentData, error: shipErr } = await ctx.supabase
      .from('shipments')
      .select('*')
      .eq('id', req.params.id)
      .eq('business_id', ctx.businessId)
      .maybeSingle();

    if (shipErr || !shipmentData) {
      res.status(404).json({ error: 'Colis introuvable.' });
      return;
    }

    const shipment = shipmentData as Shipment;
    if (!shipment.delivery_company_id) {
      res.status(400).json({ error: 'Aucune société de livraison associée à ce colis.' });
      return;
    }

    const { data: compData } = await ctx.supabase
      .from('delivery_companies')
      .select('*')
      .eq('id', shipment.delivery_company_id)
      .eq('business_id', ctx.businessId)
      .maybeSingle();

    if (!compData) {
      res.status(404).json({ error: 'Société de livraison introuvable.' });
      return;
    }

    const company = compData as RawCompanyRow;
    const startedAt = new Date().toISOString();
    const apiRes = await fetchShipmentFromCarrierApi(company, shipment.tracking_number);

    if (!apiRes.ok) {
      await ctx.supabase.from('delivery_sync_logs').insert({
        id: `sync-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        business_id: ctx.businessId,
        delivery_company_id: company.id,
        trigger_type: 'single_shipment',
        status: apiRes.skipped ? 'skipped' : 'error',
        shipments_checked: 1,
        shipments_updated: 0,
        message: apiRes.error,
        error_details: apiRes.error,
        started_at: startedAt,
        completed_at: new Date().toISOString(),
      });
      res.status(apiRes.skipped ? 200 : 502).json({
        updated: false,
        skipped: Boolean(apiRes.skipped),
        message: apiRes.error,
      });
      return;
    }

    try {
      const applied = await applyProviderStatusUpdate({
        supabase: ctx.supabase,
        shipment,
        company,
        rawStatus: apiRes.rawStatus,
        source: 'api_poll',
        providerEventAt: apiRes.updatedAt,
      });

      await ctx.supabase.from('delivery_sync_logs').insert({
        id: `sync-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        business_id: ctx.businessId,
        delivery_company_id: company.id,
        trigger_type: 'single_shipment',
        status: 'success',
        shipments_checked: 1,
        shipments_updated: applied.updated ? 1 : 0,
        message: applied.updated
          ? `Colis ${shipment.tracking_number} mis à jour vers ${applied.normalizedStatus}.`
          : `Aucun changement détecté pour ${shipment.tracking_number}.`,
        started_at: startedAt,
        completed_at: new Date().toISOString(),
      });

      res.json({
        updated: applied.updated,
        status: applied.normalizedStatus,
        raw_status: apiRes.rawStatus,
      });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || 'Erreur mise à jour statut.' });
    }
  });

  // 7. Secure Carrier Webhook Receiver (with signature validation + idempotency)
  router.post('/webhooks/:companyId', async (req: Request, res: Response) => {
    const admin = createAdminSupabase();
    if (!admin) {
      res.status(503).json({
        error:
          'SUPABASE_SERVICE_ROLE_KEY non configurée sur le serveur. Configurez cette variable pour activer la réception des webhooks.',
      });
      return;
    }

    const companyId = (req.params.companyId || '').trim();
    if (!companyId) {
      res.status(400).json({ error: 'Identifiant transporteur manquant.' });
      return;
    }

    const { data: compData, error: compErr } = await admin
      .from('delivery_companies')
      .select('*')
      .eq('id', companyId)
      .maybeSingle();

    if (compErr || !compData) {
      res.status(404).json({ error: 'Transporteur introuvable.' });
      return;
    }

    const company = compData as RawCompanyRow;
    if (!company.webhook_enabled) {
      res.status(403).json({ error: 'Webhooks désactivés pour ce transporteur.' });
      return;
    }

    const decryptedSecret = decryptSecret(company.webhook_secret_encrypted);
    if (!decryptedSecret) {
      res.status(500).json({ error: 'Secret webhook non configuré pour ce transporteur.' });
      return;
    }

    const rawBody: Buffer = Buffer.isBuffer((req as any).rawBody)
      ? (req as any).rawBody
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');

    const sigHeaderName = (company.webhook_signature_header || 'X-Webhook-Signature').toLowerCase();
    const providedSig = req.headers[sigHeaderName];
    const sigString = Array.isArray(providedSig) ? providedSig[0] : providedSig;

    const validSig = verifyWebhookSignature({
      rawBody,
      providedHeader: sigString,
      secret: decryptedSecret,
      mode: company.webhook_signature_mode === 'header_token' ? 'header_token' : 'hmac_sha256',
    });

    if (!validSig) {
      res.status(401).json({ error: 'Signature webhook invalide.' });
      return;
    }

    let payload: Record<string, unknown>;
    try {
      payload =
        req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)
          ? (req.body as Record<string, unknown>)
          : JSON.parse(rawBody.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Corps JSON webhook invalide.' });
      return;
    }

    const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    const trackingPath = (company.tracking_field_path || 'tracking_number').trim();
    const statusPath = (company.status_field_path || 'status').trim();
    const updatedPath = (company.updated_at_field_path || 'updated_at').trim();

    const rawTracking = getNestedJsonValue(payload, trackingPath);
    const rawStatus = getNestedJsonValue(payload, statusPath);
    const rawUpdatedAt = getNestedJsonValue(payload, updatedPath);

    const trackingNumber = typeof rawTracking === 'string' || typeof rawTracking === 'number'
      ? String(rawTracking).trim()
      : '';
    const statusText = typeof rawStatus === 'string' || typeof rawStatus === 'number'
      ? String(rawStatus).trim()
      : '';

    const externalEventId = String(
      payload.event_id ||
        payload.id ||
        req.headers['x-webhook-id'] ||
        req.headers['x-event-id'] ||
        payloadHash
    ).slice(0, 128);

    // Insert idempotency event record first
    const eventRowId = `whk-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const { error: dupErr } = await admin.from('delivery_webhook_events').insert({
      id: eventRowId,
      business_id: company.business_id,
      delivery_company_id: company.id,
      external_event_id: externalEventId,
      payload_hash: payloadHash,
      tracking_number: trackingNumber || null,
      processing_status: 'received',
      raw_payload: payload,
      received_at: new Date().toISOString(),
    });

    if (dupErr) {
      if (dupErr.code === '23505') {
        // Safe idempotent handling of duplicate webhook deliveries
        res.status(200).json({ received: true, duplicate: true });
        return;
      }
      res.status(500).json({ error: dupErr.message });
      return;
    }

    if (!trackingNumber || !statusText) {
      await admin
        .from('delivery_webhook_events')
        .update({
          processing_status: 'error',
          error_message: `Champs manquants (${trackingPath} / ${statusPath}).`,
        })
        .eq('id', eventRowId);
      res.status(400).json({ error: 'tracking_number ou status introuvable dans le payload webhook.' });
      return;
    }

    const { data: shipData } = await admin
      .from('shipments')
      .select('*')
      .eq('business_id', company.business_id)
      .eq('tracking_number', trackingNumber)
      .maybeSingle();

    if (!shipData) {
      await admin
        .from('delivery_webhook_events')
        .update({
          processing_status: 'ignored',
          error_message: `Aucun colis enregistré avec le numéro ${trackingNumber}.`,
        })
        .eq('id', eventRowId);
      res.status(200).json({ received: true, ignored: true, reason: 'shipment_not_found' });
      return;
    }

    try {
      const applied = await applyProviderStatusUpdate({
        supabase: admin,
        shipment: shipData as Shipment,
        company,
        rawStatus: statusText,
        source: 'webhook',
        providerEventAt: typeof rawUpdatedAt === 'string' ? rawUpdatedAt : null,
      });

      await admin
        .from('delivery_webhook_events')
        .update({ processing_status: 'processed' })
        .eq('id', eventRowId);

      res.status(200).json({
        received: true,
        updated: applied.updated,
        status: applied.normalizedStatus,
      });
    } catch (err: any) {
      await admin
        .from('delivery_webhook_events')
        .update({
          processing_status: 'error',
          error_message: err?.message || 'Erreur traitement webhook',
        })
        .eq('id', eventRowId);
      res.status(500).json({ error: 'Erreur lors du traitement du webhook.' });
    }
  });

  return router;
}

let pollingIntervalHandle: ReturnType<typeof setInterval> | null = null;
let isPollCycleRunning = false;

/**
 * Start background automatic API polling fallback scheduler.
 * Runs only when SUPABASE_SERVICE_ROLE_KEY is configured and respects each company's
 * polling_interval_minutes and rate_limit_per_minute.
 */
export function startDeliveryPollingScheduler(): void {
  if (pollingIntervalHandle) return;
  if (!hasServiceRoleKey()) {
    return;
  }

  const runCycle = async () => {
    if (isPollCycleRunning) return;
    const admin = createAdminSupabase();
    if (!admin) return;

    isPollCycleRunning = true;
    try {
      const { data, error } = await admin
        .from('delivery_companies')
        .select('*')
        .eq('polling_enabled', true)
        .eq('is_active', true);

      if (error || !data) return;

      const nowMs = Date.now();
      for (const company of data as RawCompanyRow[]) {
        if (!company.api_base_url || !company.tracking_endpoint_template) continue;
        const intervalMs = Math.max(5, company.polling_interval_minutes || 30) * 60_000;
        const lastSyncMs = company.last_sync_at ? new Date(company.last_sync_at).getTime() : 0;
        if (nowMs - lastSyncMs < intervalMs) continue;

        await syncCompanyShipments({
          supabase: admin,
          company,
          triggerType: 'scheduled_poll',
        });
      }
    } catch (err) {
      console.warn('Scheduled delivery polling cycle notice:', err);
    } finally {
      isPollCycleRunning = false;
    }
  };

  pollingIntervalHandle = setInterval(() => {
    runCycle().catch(() => {});
  }, 5 * 60_000);
}
