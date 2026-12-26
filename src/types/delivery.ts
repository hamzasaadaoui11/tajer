export type ShipmentStatus =
  | 'en_attente'
  | 'programme'
  | 'en_cours_traitement'
  | 'en_cours_livraison'
  | 'pas_de_reponse'
  | 'livre'
  | 'annule'
  | 'refuse'
  | 'urgent'
  | 'retourne_marchand';

export type ShipmentHistorySource =
  | 'qr_scan'
  | 'manual'
  | 'api_poll'
  | 'webhook'
  | 'return_scan';

export type DeliveryAuthType =
  | 'bearer'
  | 'api_key_header'
  | 'basic'
  | 'query_param'
  | 'none';

export type DeliveryIntegrationStatus =
  | 'awaiting_config'
  | 'configured'
  | 'active'
  | 'error';

export type WebhookSignatureMode = 'hmac_sha256' | 'header_token';

export interface DeliveryCompany {
  id: string;
  business_id: string;
  name: string;
  provider_code: string;
  integration_status: DeliveryIntegrationStatus;
  api_base_url?: string | null;
  tracking_endpoint_template?: string | null;
  http_method: 'GET' | 'POST';
  auth_type: DeliveryAuthType;
  auth_header_name?: string | null;
  has_api_key: boolean;
  api_key_last4?: string | null;
  has_api_secret: boolean;
  webhook_enabled: boolean;
  has_webhook_secret: boolean;
  webhook_signature_header?: string | null;
  webhook_signature_mode: WebhookSignatureMode;
  polling_enabled: boolean;
  polling_interval_minutes: number;
  rate_limit_per_minute: number;
  status_field_path?: string | null;
  tracking_field_path?: string | null;
  updated_at_field_path?: string | null;
  status_mapping: Record<string, ShipmentStatus>;
  urgent_triggers_return: boolean;
  last_sync_at?: string | null;
  last_sync_error?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DeliveryCompanyPayload {
  id?: string;
  business_id: string;
  name: string;
  provider_code: string;
  api_base_url?: string;
  tracking_endpoint_template?: string;
  http_method: 'GET' | 'POST';
  auth_type: DeliveryAuthType;
  auth_header_name?: string;
  api_key?: string; // Plaintext only on write to server; encrypted at rest and never returned
  clear_api_key?: boolean;
  api_secret?: string;
  clear_api_secret?: boolean;
  webhook_enabled: boolean;
  webhook_secret?: string;
  clear_webhook_secret?: boolean;
  webhook_signature_header?: string;
  webhook_signature_mode: WebhookSignatureMode;
  polling_enabled: boolean;
  polling_interval_minutes: number;
  rate_limit_per_minute: number;
  status_field_path?: string;
  tracking_field_path?: string;
  updated_at_field_path?: string;
  status_mapping?: Record<string, ShipmentStatus>;
  urgent_triggers_return: boolean;
  is_active: boolean;
}

export interface Shipment {
  id: string;
  business_id: string;
  branch_id?: string | null;
  sale_id?: string | null;
  order_number?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_city?: string | null;
  customer_address?: string | null;
  cod_amount: number;
  delivery_company_id?: string | null;
  delivery_company_name?: string | null;
  tracking_number: string;
  raw_qr_payload?: string | null;
  current_status: ShipmentStatus;
  provider_raw_status?: string | null;
  last_status_at: string;
  scanned_at: string;
  scanned_by?: string | null;
  return_pending: boolean;
  return_pending_since?: string | null;
  physical_return_confirmed_at?: string | null;
  physical_return_confirmed_by?: string | null;
  last_synced_at?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShipmentStatusHistoryEntry {
  id: string;
  business_id: string;
  shipment_id: string;
  status: ShipmentStatus;
  raw_status?: string | null;
  source: ShipmentHistorySource;
  details?: string | null;
  actor_name?: string | null;
  provider_event_at?: string | null;
  recorded_at: string;
}

export interface DeliveryWebhookEvent {
  id: string;
  business_id: string;
  delivery_company_id: string;
  external_event_id: string;
  payload_hash: string;
  tracking_number?: string | null;
  processing_status: 'received' | 'processed' | 'duplicate' | 'ignored' | 'error';
  error_message?: string | null;
  received_at: string;
}

export interface DeliverySyncLog {
  id: string;
  business_id: string;
  delivery_company_id?: string | null;
  trigger_type: 'scheduled_poll' | 'manual_sync' | 'single_shipment' | 'webhook';
  status: 'success' | 'partial' | 'skipped' | 'error';
  shipments_checked: number;
  shipments_updated: number;
  message?: string | null;
  error_details?: string | null;
  started_at: string;
  completed_at?: string | null;
}

export type StagnationLevel = 'none' | 'stagnant_15' | 'critical_30';

export interface StagnationInfo {
  daysWithoutUpdate: number;
  level: StagnationLevel;
  isStagnant: boolean;
}
