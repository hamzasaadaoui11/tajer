-- ====================================================================
-- TAJER - DELIVERY TRACKING & RETURNS MANAGEMENT MODULE MIGRATION
-- Tables:
--   1. public.delivery_companies
--   2. public.shipments
--   3. public.shipment_status_history (append-only)
--   4. public.delivery_webhook_events (idempotent webhook audit)
--   5. public.delivery_sync_logs
-- Security:
--   - Strict multi-tenant Row-Level Security (RLS) via business_id
--   - Foreign keys linking shipments to existing public.sales & public.customers
--   - Duplicate scan prevention via UNIQUE (business_id, tracking_number)
--   - Duplicate webhook protection via UNIQUE (delivery_company_id, external_event_id)
-- ====================================================================

-- 0. Multi-tenant ownership helper function
CREATE OR REPLACE FUNCTION public.tajer_user_owns_business(target_business_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND target_business_id IS NOT NULL
    AND (
      target_business_id = auth.uid()::text
      OR target_business_id = ('biz-' || substr(auth.uid()::text, 1, 8))
      OR EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = target_business_id
          AND (
            b.id = auth.uid()::text
            OR b.id = ('biz-' || substr(auth.uid()::text, 1, 8))
            OR (
              b.email IS NOT NULL
              AND lower(trim(b.email)) = lower(trim(COALESCE(auth.jwt() ->> 'email', '')))
            )
          )
      )
    );
$$;

-- 1. Delivery Companies Configuration Table
CREATE TABLE IF NOT EXISTS public.delivery_companies (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    provider_code TEXT NOT NULL DEFAULT 'custom',
    integration_status TEXT NOT NULL DEFAULT 'awaiting_config'
        CHECK (integration_status IN ('awaiting_config', 'configured', 'active', 'error')),
    api_base_url TEXT,
    tracking_endpoint_template TEXT,
    http_method TEXT NOT NULL DEFAULT 'GET' CHECK (http_method IN ('GET', 'POST')),
    auth_type TEXT NOT NULL DEFAULT 'bearer'
        CHECK (auth_type IN ('bearer', 'api_key_header', 'basic', 'query_param', 'none')),
    auth_header_name TEXT DEFAULT 'Authorization',
    api_key_encrypted TEXT,
    api_key_last4 TEXT,
    api_secret_encrypted TEXT,
    has_api_secret BOOLEAN NOT NULL DEFAULT false,
    webhook_enabled BOOLEAN NOT NULL DEFAULT false,
    webhook_secret_encrypted TEXT,
    has_webhook_secret BOOLEAN NOT NULL DEFAULT false,
    webhook_signature_header TEXT DEFAULT 'X-Webhook-Signature',
    webhook_signature_mode TEXT NOT NULL DEFAULT 'hmac_sha256'
        CHECK (webhook_signature_mode IN ('hmac_sha256', 'header_token')),
    polling_enabled BOOLEAN NOT NULL DEFAULT false,
    polling_interval_minutes INTEGER NOT NULL DEFAULT 30 CHECK (polling_interval_minutes >= 5 AND polling_interval_minutes <= 1440),
    rate_limit_per_minute INTEGER NOT NULL DEFAULT 30 CHECK (rate_limit_per_minute >= 1 AND rate_limit_per_minute <= 600),
    status_field_path TEXT DEFAULT 'status',
    tracking_field_path TEXT DEFAULT 'tracking_number',
    updated_at_field_path TEXT DEFAULT 'updated_at',
    status_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
    urgent_triggers_return BOOLEAN NOT NULL DEFAULT false,
    last_sync_at TIMESTAMPTZ,
    last_sync_error TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Shipments Table (Linked to existing public.sales orders & public.customers)
CREATE TABLE IF NOT EXISTS public.shipments (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    branch_id TEXT,
    sale_id TEXT REFERENCES public.sales(id) ON DELETE SET NULL,
    order_number TEXT,
    customer_id TEXT REFERENCES public.customers(id) ON DELETE SET NULL,
    customer_name TEXT,
    customer_phone TEXT,
    customer_city TEXT,
    customer_address TEXT,
    cod_amount NUMERIC(15,2) NOT NULL DEFAULT 0.00,
    delivery_company_id TEXT REFERENCES public.delivery_companies(id) ON DELETE SET NULL,
    delivery_company_name TEXT,
    tracking_number TEXT NOT NULL,
    raw_qr_payload TEXT,
    current_status TEXT NOT NULL DEFAULT 'en_attente'
        CHECK (current_status IN (
            'en_attente',
            'programme',
            'en_cours_traitement',
            'en_cours_livraison',
            'pas_de_reponse',
            'livre',
            'annule',
            'refuse',
            'urgent',
            'retourne_marchand'
        )),
    provider_raw_status TEXT,
    last_status_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    scanned_by TEXT,
    return_pending BOOLEAN NOT NULL DEFAULT false,
    return_pending_since TIMESTAMPTZ,
    physical_return_confirmed_at TIMESTAMPTZ,
    physical_return_confirmed_by TEXT,
    last_synced_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_shipments_business_tracking UNIQUE (business_id, tracking_number)
);

-- 3. Permanent Append-Only Shipment Status History
CREATE TABLE IF NOT EXISTS public.shipment_status_history (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    shipment_id TEXT NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
    status TEXT NOT NULL
        CHECK (status IN (
            'en_attente',
            'programme',
            'en_cours_traitement',
            'en_cours_livraison',
            'pas_de_reponse',
            'livre',
            'annule',
            'refuse',
            'urgent',
            'retourne_marchand'
        )),
    raw_status TEXT,
    source TEXT NOT NULL DEFAULT 'manual'
        CHECK (source IN ('qr_scan', 'manual', 'api_poll', 'webhook', 'return_scan')),
    details TEXT,
    actor_name TEXT,
    provider_event_at TIMESTAMPTZ,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent overwriting historical status records
CREATE OR REPLACE FUNCTION public.prevent_shipment_history_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'shipment_status_history is immutable and cannot be updated';
END;
$$;

DROP TRIGGER IF EXISTS trg_shipment_history_immutable ON public.shipment_status_history;
CREATE TRIGGER trg_shipment_history_immutable
    BEFORE UPDATE ON public.shipment_status_history
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_shipment_history_update();

-- 4. Delivery Webhook Events Table (Idempotency & Audit Log)
CREATE TABLE IF NOT EXISTS public.delivery_webhook_events (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    delivery_company_id TEXT NOT NULL REFERENCES public.delivery_companies(id) ON DELETE CASCADE,
    external_event_id TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    tracking_number TEXT,
    processing_status TEXT NOT NULL DEFAULT 'received'
        CHECK (processing_status IN ('received', 'processed', 'duplicate', 'ignored', 'error')),
    error_message TEXT,
    raw_payload JSONB,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_webhook_company_event UNIQUE (delivery_company_id, external_event_id)
);

-- 5. Delivery Sync Logs Table
CREATE TABLE IF NOT EXISTS public.delivery_sync_logs (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    delivery_company_id TEXT REFERENCES public.delivery_companies(id) ON DELETE SET NULL,
    trigger_type TEXT NOT NULL DEFAULT 'manual_sync'
        CHECK (trigger_type IN ('scheduled_poll', 'manual_sync', 'single_shipment', 'webhook')),
    status TEXT NOT NULL DEFAULT 'success'
        CHECK (status IN ('success', 'partial', 'skipped', 'error')),
    shipments_checked INTEGER NOT NULL DEFAULT 0,
    shipments_updated INTEGER NOT NULL DEFAULT 0,
    message TEXT,
    error_details TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

-- ====================================================================
-- INDEXES FOR FAST FILTERING, STAGNATION & RETURNS QUERIES
-- ====================================================================
CREATE INDEX IF NOT EXISTS idx_delivery_companies_biz ON public.delivery_companies (business_id);
CREATE INDEX IF NOT EXISTS idx_delivery_companies_poll ON public.delivery_companies (polling_enabled, is_active);

CREATE INDEX IF NOT EXISTS idx_shipments_biz ON public.shipments (business_id);
CREATE INDEX IF NOT EXISTS idx_shipments_biz_status ON public.shipments (business_id, current_status);
CREATE INDEX IF NOT EXISTS idx_shipments_biz_last_status ON public.shipments (business_id, last_status_at);
CREATE INDEX IF NOT EXISTS idx_shipments_biz_return_pending ON public.shipments (business_id, return_pending) WHERE return_pending = true;
CREATE INDEX IF NOT EXISTS idx_shipments_biz_company ON public.shipments (business_id, delivery_company_id);
CREATE INDEX IF NOT EXISTS idx_shipments_sale_id ON public.shipments (sale_id);
CREATE INDEX IF NOT EXISTS idx_shipments_order_num ON public.shipments (business_id, order_number);

CREATE INDEX IF NOT EXISTS idx_shipment_history_shipment ON public.shipment_status_history (shipment_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_shipment_history_biz ON public.shipment_status_history (business_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_webhook_events_biz ON public.delivery_webhook_events (business_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_logs_biz ON public.delivery_sync_logs (business_id, started_at DESC);

-- ====================================================================
-- STRICT MULTI-TENANT ROW-LEVEL SECURITY (RLS)
-- Guarantees User A can NEVER access User B's shipments or credentials
-- ====================================================================
ALTER TABLE public.delivery_companies ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Tenant isolation for delivery_companies" ON public.delivery_companies;
CREATE POLICY "Tenant isolation for delivery_companies"
    ON public.delivery_companies
    FOR ALL
    TO authenticated
    USING (public.tajer_user_owns_business(business_id))
    WITH CHECK (public.tajer_user_owns_business(business_id));

ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Tenant isolation for shipments" ON public.shipments;
CREATE POLICY "Tenant isolation for shipments"
    ON public.shipments
    FOR ALL
    TO authenticated
    USING (public.tajer_user_owns_business(business_id))
    WITH CHECK (public.tajer_user_owns_business(business_id));

ALTER TABLE public.shipment_status_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Tenant select shipment_status_history" ON public.shipment_status_history;
CREATE POLICY "Tenant select shipment_status_history"
    ON public.shipment_status_history
    FOR SELECT
    TO authenticated
    USING (public.tajer_user_owns_business(business_id));

DROP POLICY IF EXISTS "Tenant insert shipment_status_history" ON public.shipment_status_history;
CREATE POLICY "Tenant insert shipment_status_history"
    ON public.shipment_status_history
    FOR INSERT
    TO authenticated
    WITH CHECK (public.tajer_user_owns_business(business_id));

-- Notice: NO UPDATE or DELETE policy on shipment_status_history to keep history strictly permanent!

ALTER TABLE public.delivery_webhook_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Tenant select delivery_webhook_events" ON public.delivery_webhook_events;
CREATE POLICY "Tenant select delivery_webhook_events"
    ON public.delivery_webhook_events
    FOR SELECT
    TO authenticated
    USING (public.tajer_user_owns_business(business_id));

DROP POLICY IF EXISTS "Tenant insert delivery_webhook_events" ON public.delivery_webhook_events;
CREATE POLICY "Tenant insert delivery_webhook_events"
    ON public.delivery_webhook_events
    FOR INSERT
    TO authenticated
    WITH CHECK (public.tajer_user_owns_business(business_id));

ALTER TABLE public.delivery_sync_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Tenant isolation for delivery_sync_logs" ON public.delivery_sync_logs;
CREATE POLICY "Tenant isolation for delivery_sync_logs"
    ON public.delivery_sync_logs
    FOR ALL
    TO authenticated
    USING (public.tajer_user_owns_business(business_id))
    WITH CHECK (public.tajer_user_owns_business(business_id));

-- ====================================================================
-- REALTIME PUBLICATION
-- ====================================================================
ALTER TABLE IF EXISTS public.delivery_companies REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.shipments REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.shipment_status_history REPLICA IDENTITY FULL;

DO $$
BEGIN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.delivery_companies; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.shipments; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.shipment_status_history; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;
