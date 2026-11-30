import type {
  CommercialRiskFlag,
  CostLineCalcMethod,
  CostLineStatus,
  CostLineType,
  DepositVariantInput,
  DimensionUnit,
  FieldCertainty,
  FreightBoundaryRule,
  FreightChargeMethod,
  FreightTierBasis,
  PriceTier,
  ProcurementMode,
  SellingFeeLineInput,
  WeightUnit,
} from '@/lib/economics-engine';

export interface UserProfile {
  user_id: string;
  selling_experience: string | null;
  experience_level: string | null;
  sourcing_types: string[];
  capital_range: string | null;
  primary_goal: string | null;
  ui_mode: 'basic' | 'full' | 'advanced';
  onboarding_completed: boolean;
  legacy_mode_notified: boolean;
  tour_progress: Record<string, unknown>;
  dismissed_hints: string[];
  created_at: string;
  updated_at: string;
}

export interface Batch {
  id: string; user_id: string; title: string; product_name: string; unit_label: string;
  procurement_mode: ProcurementMode; target_quantity: number; usable_inventory: number;
  expected_selling_price: number | null; platform_fee_percent: number | null; max_deposit_budget: number | null;
  required_delivery_date: string | null;
  destination_warehouse?: string | null;
  actual_weight_kg?: number | null;
  package_length_cm?: number | null;
  package_width_cm?: number | null;
  package_height_cm?: number | null;
  sourcing_scope?: 'domestic' | 'foreign';
  origin_country_code?: string;
  default_currency?: string;
  default_weight_unit?: WeightUnit;
  default_length_unit?: DimensionUnit;
  destination_country?: string;
  selling_currency?: string;
  available_capital?: number | null;
  target_profit_per_unit?: number | null;
  contingency_percent?: number | null;
  selling_fee_lines?: SellingFeeLineInput[];
  weight_cost: number; weight_deposit: number; weight_speed: number;
  selected_quote_id: string | null; selection_note: string | null;
  status: 'open' | 'negotiating' | 'selected' | 'archived'; created_at: string; updated_at: string;
}

export interface QuoteCostLine {
  id: string;
  user_id: string;
  quote_id: string;
  cost_type: CostLineType;
  label: string;
  calc_method: CostLineCalcMethod;
  amount: number | null;
  rate_percent: number | null;
  currency: string;
  fx_rate: number | null;
  status: CostLineStatus;
  payer: 'buyer' | 'seller' | 'shared' | 'unknown';
  collect_timing: 'upfront' | 'on_shipment' | 'post_delivery' | 'unknown';
  is_recurring: boolean;
  is_from_price: boolean;
  source_ref: string | null;
  certainty: FieldCertainty;
  created_at: string;
  updated_at: string;
}

export interface FreightRateLine {
  id: string;
  user_id: string;
  batch_id: string | null;
  quote_id: string | null;
  carrier_name: string;
  route_origin: string | null;
  destination: string;
  delivery_point: string | null;
  tier_basis: FreightTierBasis;
  min_value: number;
  max_value: number | null;
  boundary_rule: FreightBoundaryRule;
  charge_method: FreightChargeMethod;
  volumetric_divisor: number | null;
  unit_rate: number | null;
  currency: string;
  is_from_price: boolean;
  valid_until: string | null;
  status: 'draft' | 'confirmed' | 'unconfirmed';
  source_ref: string | null;
  created_at: string;
  updated_at: string;
}

export type DocType =
  | 'supplier_quote'
  | 'freight_rate'
  | 'invoice'
  | 'contract'
  | 'order_screenshot'
  | 'settlement'
  | 'other';

export interface FieldProvenanceEntry {
  source_ref: string | null;
  certainty: FieldCertainty;
  confirmed_by_user?: boolean;
}

export type FieldProvenanceMap = Record<string, FieldProvenanceEntry>;

export interface AiAmbiguity { field: string; source_quote: string; reason: string; suggested_question: string }

export interface Quote {
  id: string; user_id: string; batch_id: string | null;
  doc_type?: DocType;
  supplier_name: string; supplier_contact: string | null;
  seller_type?: 'self_declared' | 'verified' | 'unknown' | null;
  payee_name?: string | null;
  inspection_plan?: string | null;
  source_type: 'text' | 'file' | 'manual'; raw_source_text: string | null;
  source_language?: string | null;
  translated_text?: string | null;
  source_file_path: string | null; source_file_mime: string | null; pii_masked_before_ai: boolean;
  source_ref?: Record<string, string | null>;
  field_provenance?: FieldProvenanceMap;
  prompt_version?: string | null;
  quoted_item_name: string | null; quoted_unit: string | null;
  pricing_unit?: string | null;
  conversion_factor?: number | null;
  currency?: string;
  fx_rate?: number | null;
  fx_rate_date?: string | null;
  fx_rate_source?: string | null;
  price_basis?: 'ex_factory' | 'foreign_warehouse' | 'delivered_shop' | 'unknown';
  unit_price: number | null; moq: number | null;
  price_tiers: PriceTier[];
  shipping_fee: number | null; shipping_status: 'confirmed' | 'unconfirmed' | 'included';
  vat_percent: number | null; vat_status: 'confirmed' | 'unconfirmed' | 'included';
  deposit_percent: number | null; deposit_base: 'goods_only' | 'total_order' | 'unconfirmed';
  deposit_variants: DepositVariantInput[];
  estimated_delivery_date: string | null; lead_time_days: number | null;
  delivery_status: 'confirmed' | 'unconfirmed'; quote_valid_until: string | null;
  ai_ambiguities: AiAmbiguity[]; commercial_risk_flags: CommercialRiskFlag[];
  is_reviewed_by_user: boolean; what_if_overrides: Record<string, unknown> | null; user_notes: string | null;
  created_at: string; updated_at: string;
}

export type AiRunStatus =
  | 'succeeded'
  | 'failed'
  | 'blocked_quota'
  | 'blocked_config'
  | 'validation_failed';

export interface AiRun {
  id: string;
  user_id: string;
  task_type: string;
  doc_type: string | null;
  prompt_version: string;
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  cost_usd: number;
  latency_ms: number;
  file_hash: string | null;
  validation_result: {
    valid?: boolean;
    error_codes?: string[];
    warning_codes?: string[];
  };
  status: AiRunStatus;
  error_code: string | null;
  created_at: string;
}

export interface UsageEvent {
  id: string;
  event_name: string;
  duration_ms: number | null;
  metadata: Record<string, string | number | boolean | null>;
  created_at: string;
}

export type DocumentStatus =
  | 'not_received'
  | 'received_pending_reconcile'
  | 'reconciled'
  | 'needs_more';

export interface BatchDocument {
  id: string;
  user_id: string;
  batch_id: string | null;
  quote_id: string | null;
  doc_type: DocType;
  title: string;
  counterparty_name: string | null;
  item_or_parcel_code: string | null;
  doc_date: string | null;
  proven_clause: string | null;
  file_path: string | null;
  file_mime: string | null;
  status: DocumentStatus;
  required_before_deposit: boolean;
  reviewed_by: string | null;
  reviewed_at: string | null;
  source_ref: string | null;
  created_at: string;
  updated_at: string;
}

export type CommitmentCategory =
  | 'insurance'
  | 'declared_value'
  | 'max_compensation'
  | 'return_policy'
  | 'deposit_penalty';

export interface BatchCommitment {
  id: string;
  user_id: string;
  batch_id: string | null;
  quote_id: string | null;
  document_id: string | null;
  category: CommitmentCategory;
  title: string;
  commitment_text: string;
  numeric_limit: number | null;
  currency: string | null;
  counterparty_name: string | null;
  source_ref: string | null;
  certainty: 'direct' | 'inferred' | 'missing';
  confirmed_by_user: boolean;
  confirmed_by: string | null;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlanVersion {
  id: string;
  user_id: string;
  batch_id: string;
  quote_id: string | null;
  version_number: number;
  selection_note: string | null;
  snapshot_quote: Record<string, unknown>;
  snapshot_assumptions: Record<string, unknown>;
  snapshot_evaluation: Record<string, unknown>;
  snapshot_raw_message: string | null;
  created_at: string;
}

export interface PaymentRecord {
  id: string;
  user_id: string;
  batch_id: string;
  quote_id: string | null;
  document_id: string | null;
  milestone_label: string;
  payee_name: string | null;
  due_date: string | null;
  payable_amount: number;
  paid_amount: number;
  remaining_amount: number | null;
  currency: string;
  tax_and_fee_scope: 'included' | 'excluded' | 'partial' | 'unknown';
  tax_and_fee_included_amount: number | null;
  paid_at: string | null;
  status: 'pending' | 'partial' | 'paid';
  source_ref: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type ShipmentMilestone =
  | 'awaiting_dispatch'
  | 'in_transit'
  | 'arrived_hub'
  | 'carrier_delivered'
  | 'warehouse_received'
  | 'disputed';

export interface ShipmentRecord {
  id: string;
  user_id: string;
  batch_id: string;
  quote_id: string | null;
  tracking_code: string | null;
  carrier_name: string | null;
  current_milestone: ShipmentMilestone;
  reported_by: string | null;
  handover_proof_ref: string | null;
  carrier_marked_delivered: boolean;
  carrier_delivered_at: string | null;
  completed_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShipmentEventRecord {
  id: string;
  user_id: string;
  shipment_id: string;
  batch_id: string;
  event_dedup_key: string;
  event_type:
    | 'dispatch'
    | 'in_transit'
    | 'arrived_hub'
    | 'carrier_delivered'
    | 'warehouse_confirmed'
    | 'adjustment'
    | 'other';
  reported_by: string | null;
  event_time: string | null;
  source_ref: string | null;
  raw_notice: string | null;
  confirmed_by_user: boolean;
  applied_to_inventory: boolean;
  created_at: string;
}

export interface WarehouseReceiptRecord {
  id: string;
  user_id: string;
  batch_id: string;
  shipment_id: string | null;
  event_dedup_key: string | null;
  expected_qty: number;
  received_qty: number | null;
  missing_qty: number;
  damaged_qty: number;
  usable_qty: number | null;
  confirmed_by_user: boolean;
  confirmed_by: string | null;
  confirmed_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReceiptAdjustmentRecord {
  id: string;
  user_id: string;
  receipt_id: string;
  batch_id: string;
  previous_usable_qty: number;
  new_usable_qty: number;
  delta_qty: number;
  reason: string;
  adjusted_by: string | null;
  created_at: string;
}

export interface IncidentRecord {
  id: string;
  user_id: string;
  batch_id: string;
  shipment_id: string | null;
  receipt_id: string | null;
  plan_version_id: string | null;
  source_kind: 'shipment' | 'return_order' | 'warehouse_shortage';
  title: string;
  missing_or_damaged_qty: number | null;
  actual_extra_cost: number | null;
  evidence_file_path: string | null;
  evidence_video_url: string | null;
  committed_terms_snapshot: Array<Record<string, unknown>>;
  assignee_name: string | null;
  carrier_offered_amount: number | null;
  shop_accepted_amount: number | null;
  received_compensation_amount: number | null;
  payout_proof_ref: string | null;
  status: 'open' | 'negotiating' | 'resolved' | 'closed';
  created_at: string;
  updated_at: string;
}

export interface SalesSettlementRecord {
  id: string;
  user_id: string;
  batch_id: string;
  order_ref: string;
  platform_name: string | null;
  sold_qty: number | null;
  customer_paid_amount: number | null;
  platform_subsidy_amount: number | null;
  settlement_amount: number | null;
  commission_setting_percent: number | null;
  commission_displayed_percent: number | null;
  commission_actual_amount: number | null;
  ads_cost_amount: number | null;
  external_ads_cost_amount: number | null;
  refund_amount: number | null;
  packaging_cost_amount: number | null;
  other_selling_cost_amount: number | null;
  settlement_status: 'pending_settlement' | 'settled' | 'refunded';
  settled_at: string | null;
  source_ref: string | null;
  created_at: string;
  updated_at: string;
}

export type ConsolidatedAllocationMethod = 'by_weight' | 'by_value' | 'by_package';

export interface ConsolidatedShipmentRecord {
  id: string;
  user_id: string;
  title: string;
  carrier_name: string | null;
  tracking_code: string | null;
  total_shared_freight_amount: number | null;
  currency: string;
  allocation_method: ConsolidatedAllocationMethod | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConsolidatedShipmentItemRecord {
  id: string;
  user_id: string;
  consolidated_shipment_id: string;
  batch_id: string;
  quote_id: string | null;
  supplier_name: string | null;
  weight_kg: number | null;
  goods_value: number | null;
  package_count: number | null;
  allocated_freight_amount: number | null;
  created_at: string;
  updated_at: string;
}

export type ImportOptionKind = 'single' | 'multi_factory' | 'split_batch';

export interface ImportOptionAllocationItem {
  quote_id: string | null;
  supplier_name: string;
  allocated_qty: number | null;
  unit_cost_vnd: number | null;
  freight_amount_vnd: number | null;
  cash_required_today_vnd: number | null;
}

export interface LeadTimeStageItem {
  stage_key: string;
  stage_label: string;
  min_days: number | null;
  max_days: number | null;
  confirmed_by: string | null;
}

export interface ImportOptionRecord {
  id: string;
  user_id: string;
  batch_id: string;
  name: string;
  option_kind: ImportOptionKind;
  quote_allocations: ImportOptionAllocationItem[];
  lead_time_stages: LeadTimeStageItem[];
  start_date: string | null;
  total_quantity: number | null;
  total_known_cost_vnd: number | null;
  total_cash_required_today_vnd: number | null;
  blended_unit_cost_vnd: number | null;
  ready_to_sell_min_days: number | null;
  ready_to_sell_max_days: number | null;
  ready_to_sell_earliest_date: string | null;
  ready_to_sell_latest_date: string | null;
  selection_notes: string | null;
  created_at: string;
  updated_at: string;
}

export type CashEntryDirection = 'outflow' | 'inflow';
export type CashEntrySourceKind = 'payment' | 'settlement' | 'incident' | 'manual';

export interface BatchCashEntryRecord {
  id: string;
  user_id: string;
  batch_id: string;
  entry_date: string;
  direction: CashEntryDirection;
  category: string;
  amount: number;
  source_kind: CashEntrySourceKind;
  source_ref: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type ShopMemoryKind =
  | 'freight_template'
  | 'glossary_term'
  | 'supplier_question_template'
  | 'market_checklist_note';

export interface ShopMemoryRecord {
  id: string;
  user_id: string;
  memory_kind: ShopMemoryKind;
  supplier_name: string | null;
  origin_country_code: string | null;
  title: string;
  payload: Record<string, unknown>;
  confirmed_by_user: boolean;
  source_ref: string | null;
  created_at: string;
  updated_at: string;
}
