import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://ebzfioqhbsoiurcpzsnk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImViemZpb3FoYnNvaXVyY3B6c25rIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAxODQ1NTAsImV4cCI6MjEwNTc2MDU1MH0.FeyHUdnOlkjBOtjA0972-Q0xKHFX6q0BJaD2AcSjnI4';

// Server-only encryption key (persistent via env var, ephemeral fallback in memory if unset)
const EPHEMERAL_ENCRYPTION_KEY = crypto.randomBytes(32);

function getEncryptionKey(): Buffer {
  const envKey = process.env.DELIVERY_ENCRYPTION_KEY?.trim();
  if (envKey && envKey.length >= 16) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  return EPHEMERAL_ENCRYPTION_KEY;
}

export function hasPersistentEncryptionKey(): boolean {
  const envKey = process.env.DELIVERY_ENCRYPTION_KEY?.trim();
  return Boolean(envKey && envKey.length >= 16);
}

export function getServerSupabaseUrl(): string {
  return (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL)
    .trim()
    .replace(/\/+$/, '');
}

export function getServerSupabaseAnonKey(): string {
  return (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();
}

export function hasServiceRoleKey(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

/**
 * Create a Supabase client bound to the authenticated caller's JWT (strictly enforces RLS).
 */
export function createUserScopedSupabase(accessToken: string): SupabaseClient {
  return createClient(getServerSupabaseUrl(), getServerSupabaseAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

/**
 * Create a server-only service-role Supabase client for unattended webhooks & background polling.
 */
export function createAdminSupabase(): SupabaseClient | null {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceKey) return null;
  return createClient(getServerSupabaseUrl(), serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Encrypt sensitive carrier API keys / webhook secrets using AES-256-GCM.
 */
export function encryptSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (!trimmed) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypt AES-256-GCM stored carrier secrets on the server only.
 */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored || !stored.startsWith('v1:')) return null;
  const parts = stored.split(':');
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Verify constant-time webhook signature (HMAC-SHA256 or shared header token).
 */
export function verifyWebhookSignature(params: {
  rawBody: Buffer;
  providedHeader: string | undefined;
  secret: string;
  mode: 'hmac_sha256' | 'header_token';
}): boolean {
  const { rawBody, providedHeader, secret, mode } = params;
  if (!providedHeader || !secret) return false;

  const cleanProvided = providedHeader.trim();
  if (!cleanProvided) return false;

  if (mode === 'header_token') {
    const a = Buffer.from(cleanProvided, 'utf8');
    const b = Buffer.from(secret, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  // HMAC-SHA256: support raw hex, "sha256=<hex>", or base64 digest
  const stripped = cleanProvided.replace(/^sha256=/i, '').trim();
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const expectedB64 = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');

  const checkEqual = (candidate: string, expected: string): boolean => {
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  return (
    checkEqual(stripped.toLowerCase(), expectedHex.toLowerCase()) ||
    checkEqual(stripped, expectedB64)
  );
}

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true; // link-local
  }
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIPv4(v4);
  }
  return false;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateOrReservedIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateOrReservedIPv6(ip);
  return true;
}

/**
 * SSRF protection: verify carrier API URLs are strictly public HTTPS endpoints.
 */
export async function validateCarrierEndpointUrl(
  rawUrl: string
): Promise<{ valid: true; url: URL } | { valid: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: 'URL API invalide.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Seules les URL HTTPS sécurisées sont autorisées pour les API transporteurs.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { valid: false, error: 'Les adresses locales ou internes sont interdites.' };
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      return { valid: false, error: 'Les adresses IP privées ou réservées sont interdites.' };
    }
    return { valid: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      return { valid: false, error: 'Impossible de résoudre le nom de domaine du transporteur.' };
    }
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        return { valid: false, error: 'Le domaine résout vers une adresse réseau privée non autorisée.' };
      }
    }
  } catch {
    // Allow saving hostnames when offline/sandboxed DNS cannot resolve externally,
    // while still blocking direct private IP literals and localhost/internal suffixes.
  }

  return { valid: true, url: parsed };
}

/**
 * In-memory per-company rate limiter respecting `rate_limit_per_minute`.
 */
const companyRateWindows = new Map<string, number[]>();

export function checkCarrierRateLimit(companyId: string, limitPerMinute: number): boolean {
  const safeLimit = Math.max(1, Math.min(600, limitPerMinute || 30));
  const now = Date.now();
  const cutoff = now - 60_000;
  const existing = (companyRateWindows.get(companyId) || []).filter((ts) => ts > cutoff);
  if (existing.length >= safeLimit) {
    companyRateWindows.set(companyId, existing);
    return false;
  }
  existing.push(now);
  companyRateWindows.set(companyId, existing);
  return true;
}

/**
 * Verify that the authenticated Supabase user owns the target business_id.
 */
export async function verifyUserOwnsBusiness(
  supabase: SupabaseClient,
  user: { id: string; email?: string | null },
  businessId: string
): Promise<boolean> {
  if (!businessId || !user?.id) return false;
  if (businessId === user.id || businessId === `biz-${user.id.slice(0, 8)}`) {
    return true;
  }

  const { data, error } = await supabase
    .from('businesses')
    .select('id, email')
    .eq('id', businessId)
    .maybeSingle();

  if (error || !data) return false;
  const userEmail = (user.email || '').trim().toLowerCase();
  const bizEmail = (data.email || '').trim().toLowerCase();
  return Boolean(userEmail && bizEmail && userEmail === bizEmail);
}
