'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileSpreadsheet,
  Inbox,
  MessageSquare,
  Pencil,
  Printer,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  buildIncidentCommittedTermsSnapshot,
  calculateMaxAllowableLandedCost,
  calculateRequiredQuantity,
  detectCarrierDeliveredWarehouseZeroDiscrepancies,
  evaluateBatchQuotes,
  evaluateFinalizeReadiness,
  formatVND,
  sortEvaluatedQuotes,
  type BatchConstraints,
} from '@/lib/economics-engine';
import { formatCompactVND } from '@/lib/dashboard-view-model';
import {
  buildComparisonWorkbook,
  buildFinalizedOrderWorkbook,
  triggerXlsxDownload,
} from '@/lib/exports/xlsx-writer';
import {
  buildPrintableComparisonHtml,
  buildPrintableFinalizedPoHtml,
  openPrintWindowWithHtml,
} from '@/lib/exports/print-report';
import {
  buildPlanVersionSnapshot,
  diffPlanVersions,
  resolveFrozenView,
} from '@/lib/plan-versions';
import {
  deleteBatchRecord,
  deleteQuoteAndSourceFile,
  unassignQuoteToInbox,
} from '@/lib/procurement-actions';
import { toInput } from '@/lib/quote-mapper';
import { buildBatchVerdict, getNextActions } from '@/lib/batch-verdict';
import { animateWorkspaceEnter, useGSAP } from '@/lib/motion';
import type {
  Batch,
  BatchCashEntryRecord,
  BatchCommitment,
  BatchDocument,
  FreightRateLine,
  ImportOptionRecord,
  IncidentRecord,
  PaymentRecord,
  PlanVersion,
  Quote,
  QuoteCostLine,
  ReceiptAdjustmentRecord,
  SalesSettlementRecord,
  ShipmentEventRecord,
  ShipmentRecord,
  ShopMemoryRecord,
  WarehouseReceiptRecord,
} from '@/types/database';
import { useDrawer } from '@/components/layout/DrawerContext';
import BatchFormModal from '@/components/batches/BatchFormModal';
import BatchCashFlowPanel from '@/components/batches/BatchCashFlowPanel';
import BatchCommitmentsPanel from '@/components/batches/BatchCommitmentsPanel';
import BatchDocumentsPanel from '@/components/batches/BatchDocumentsPanel';
import BatchFreightRatesPanel from '@/components/batches/BatchFreightRatesPanel';
import BatchImportOptionsPanel from '@/components/batches/BatchImportOptionsPanel';
import BatchIncidentsPanel from '@/components/batches/BatchIncidentsPanel';
import BatchPostFinalizeTimelinesPanel from '@/components/batches/BatchPostFinalizeTimelinesPanel';
import BatchSettlementsPanel from '@/components/batches/BatchSettlementsPanel';
import FrozenPlanVersionsPanel from '@/components/batches/FrozenPlanVersionsPanel';
import EconomicsControlBar from '@/components/batches/EconomicsControlBar';
import BatchVerdictCard from '@/components/batches/BatchVerdictCard';
import ComparisonMatrix from '@/components/batches/ComparisonMatrix';
import NegotiationCopilot from '@/components/batches/NegotiationCopilot';
import ShopMemoryAndRfqPanel from '@/components/batches/ShopMemoryAndRfqPanel';
import { formatDbError, mutateWithSchemaFallback, runWithRetry } from '@/components/layout/db-error';
import {
  SHOW_ADVANCED_TOOLS,
  SHOW_UI_MODE_SWITCHER,
  getEffectiveUiMode,
} from '@/lib/feature-flags';
import { shouldShowIncidentsPanel } from '@/lib/batch-event-visibility';

const STATUS_BADGE = {
  open: { label: 'Đang thu thập', cls: 'badge-brand', icon: Clock },
  negotiating: { label: 'Đang đàm phán', cls: 'badge-gold', icon: MessageSquare },
  selected: { label: 'Đã chốt xưởng', cls: 'badge-ok', icon: CheckCircle2 },
  archived: { label: 'Đã lưu trữ', cls: 'badge bg-[#F5F8FE] text-[#475569]', icon: Archive },
} as const;

export default function BatchPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { openDrawer, version, uiMode: rawUiMode } = useDrawer();
  const uiMode = getEffectiveUiMode(rawUiMode);
  const [showAdvancedTools, setShowAdvancedTools] = useState(false);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [costLines, setCostLines] = useState<QuoteCostLine[]>([]);
  const [freightLines, setFreightLines] = useState<FreightRateLine[]>([]);
  const [documents, setDocuments] = useState<BatchDocument[]>([]);
  const [commitments, setCommitments] = useState<BatchCommitment[]>([]);
  const [planVersions, setPlanVersions] = useState<PlanVersion[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [shipmentEvents, setShipmentEvents] = useState<ShipmentEventRecord[]>([]);
  const [receipts, setReceipts] = useState<WarehouseReceiptRecord[]>([]);
  const [receiptAdjustments, setReceiptAdjustments] = useState<ReceiptAdjustmentRecord[]>([]);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [settlements, setSettlements] = useState<SalesSettlementRecord[]>([]);
  const [importOptions, setImportOptions] = useState<ImportOptionRecord[]>([]);
  const [cashEntries, setCashEntries] = useState<BatchCashEntryRecord[]>([]);
  const [shopMemories, setShopMemories] = useState<ShopMemoryRecord[]>([]);
  const [allocatedFreightTotal, setAllocatedFreightTotal] = useState(0);

  const [activeTab, setActiveTab] = useState<'compare' | 'prep' | 'post_finalize' | 'settlement'>('compare');
  const [prepSubTab, setPrepSubTab] = useState<'freight' | 'dossier' | 'negotiate' | 'advanced'>('freight');
  const [showIncidentsManual, setShowIncidentsManual] = useState(false);
  const [settlementSubTab, setSettlementSubTab] = useState<'ledger' | 'cashflow'>('ledger');
  const [showAssumptionsEditor, setShowAssumptionsEditor] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [creatingVersion, setCreatingVersion] = useState(false);
  const [inbox, setInbox] = useState<Quote[]>([]);
  const [showInbox, setShowInbox] = useState(false);
  const [showEditBatch, setShowEditBatch] = useState(false);
  const [confirmDeleteBatch, setConfirmDeleteBatch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const enteredRef = useRef(false);
  const pendingScrollUnconfirmedRef = useRef(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const b = await runWithRetry(() =>
      supabase.from('procurement_batches').select('*').eq('id', id).maybeSingle()
    );
    if (b.error) {
      setDbError(formatDbError(b.error));
      return;
    }
    if (!b.data) {
      setMissing(true);
      return;
    }
    setDbError(null);
    setBatch(b.data as Batch);
    const [q, ib, fl, docRes, comRes, pvRes, payRes, shipRes, shipEvRes, recRes, adjRes, incRes, setRes, csItemRes, impOptRes, cashRes, memRes] =
      await Promise.all([
        runWithRetry(() => supabase.from('supplier_quotes').select('*').eq('batch_id', id)),
        runWithRetry(() => supabase.from('supplier_quotes').select('*').is('batch_id', null)),
        runWithRetry(() => supabase.from('freight_rate_lines').select('*').eq('batch_id', id)),
        runWithRetry(() =>
          supabase.from('documents').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('commitments').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('plan_versions').select('*').eq('batch_id', id).order('version_number', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('payments').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('shipments').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('shipment_events').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('receipts').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('receipt_adjustments').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('incidents').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('sales_settlements').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase
            .from('consolidated_shipment_items')
            .select('allocated_freight_amount')
            .eq('batch_id', id)
        ),
        runWithRetry(() =>
          supabase.from('import_options').select('*').eq('batch_id', id).order('created_at', { ascending: false })
        ),
        runWithRetry(() =>
          supabase.from('batch_cash_entries').select('*').eq('batch_id', id).order('entry_date', { ascending: true })
        ),
        runWithRetry(() =>
          supabase.from('shop_memories').select('*').order('updated_at', { ascending: false })
        ),
      ]);
    if (q.error || ib.error) {
      setDbError(formatDbError(q.error ?? ib.error));
    }
    const loadedQuotes = (q.data ?? []) as Quote[];
    setQuotes(loadedQuotes);
    setInbox((ib.data ?? []) as Quote[]);
    setFreightLines((fl.data ?? []) as FreightRateLine[]);
    setDocuments((docRes.data ?? []) as BatchDocument[]);
    setCommitments((comRes.data ?? []) as BatchCommitment[]);
    setPlanVersions((pvRes.data ?? []) as PlanVersion[]);
    setPayments((payRes.data ?? []) as PaymentRecord[]);
    setShipments((shipRes.data ?? []) as ShipmentRecord[]);
    setShipmentEvents((shipEvRes.data ?? []) as ShipmentEventRecord[]);
    setReceipts((recRes.data ?? []) as WarehouseReceiptRecord[]);
    setReceiptAdjustments((adjRes.data ?? []) as ReceiptAdjustmentRecord[]);
    setIncidents((incRes.data ?? []) as IncidentRecord[]);
    setSettlements((setRes.data ?? []) as SalesSettlementRecord[]);
    setImportOptions((impOptRes.data ?? []) as ImportOptionRecord[]);
    setCashEntries((cashRes.data ?? []) as BatchCashEntryRecord[]);
    setShopMemories((memRes.data ?? []) as ShopMemoryRecord[]);
    const freightAllocSum = ((csItemRes.data ?? []) as Array<{ allocated_freight_amount: number | null }>).reduce(
      (sum, row) => sum + (row.allocated_freight_amount !== null ? Number(row.allocated_freight_amount) : 0),
      0
    );
    setAllocatedFreightTotal(freightAllocSum);

    if (loadedQuotes.length > 0) {
      const quoteIds = loadedQuotes.map((item) => item.id);
      const cl = await runWithRetry(() =>
        supabase.from('quote_cost_lines').select('*').in('quote_id', quoteIds)
      );
      setCostLines((cl.data ?? []) as QuoteCostLine[]);
    } else {
      setCostLines([]);
    }
  }, [id]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('tab');
    const sub = params.get('sub');
    const section = params.get('section');
    if (section === 'unconfirmed' || window.location.hash === '#cho-xac-nhan') {
      setActiveTab('compare');
      pendingScrollUnconfirmedRef.current = true;
    }
    if (t === 'post_finalize' || t === 'post') {
      setActiveTab('post_finalize');
    } else if (t === 'documents' || t === 'commitments' || t === 'dossier') {
      setActiveTab('prep');
      setPrepSubTab('dossier');
    } else if (t === 'freight' || t === 'negotiate') {
      setActiveTab('prep');
      setPrepSubTab(t);
    } else if (t === 'settlement' || t === 'compare' || t === 'prep') {
      setActiveTab(t);
      if (t === 'prep') {
        if (sub === 'documents' || sub === 'commitments' || sub === 'dossier') {
          setPrepSubTab('dossier');
        } else if (sub === 'freight' || sub === 'negotiate') {
          setPrepSubTab(sub);
        } else if (sub === 'advanced' && SHOW_ADVANCED_TOOLS) {
          setPrepSubTab('advanced');
        }
      }
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, version]);

  useEffect(() => {
    if (!pendingScrollUnconfirmedRef.current || activeTab !== 'compare' || quotes.length === 0) {
      return;
    }
    const targetEl = document.getElementById('cho-xac-nhan');
    if (!targetEl) return;
    pendingScrollUnconfirmedRef.current = false;
    window.requestAnimationFrame(() => {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [activeTab, quotes.length]);

  useGSAP(
    () => {
      if (!batch || enteredRef.current) return;
      enteredRef.current = true;
      const items = rootRef.current?.querySelectorAll('.qw-batch-enter');
      if (items && items.length > 0) {
        animateWorkspaceEnter(items);
      }
    },
    { scope: rootRef, dependencies: [!!batch] }
  );

  const constraints = useMemo<BatchConstraints | null>(() => {
    if (!batch) return null;
    const hasDims =
      batch.package_length_cm &&
      batch.package_width_cm &&
      batch.package_height_cm &&
      batch.package_length_cm > 0 &&
      batch.package_width_cm > 0 &&
      batch.package_height_cm > 0;

    return {
      procurementMode: batch.procurement_mode,
      targetQuantity: batch.target_quantity,
      usableInventory: batch.usable_inventory,
      unitLabel: batch.unit_label,
      expectedSellingPrice: batch.expected_selling_price,
      platformFeePercent: batch.platform_fee_percent,
      maxDepositBudget: batch.max_deposit_budget,
      contingencyPercent: batch.contingency_percent ?? null,
      requiredDeliveryDate: batch.required_delivery_date,
      destinationWarehouse: batch.destination_warehouse ?? null,
      actualWeightKg: batch.actual_weight_kg ?? null,
      dimensionsCm: hasDims
        ? {
            lengthCm: batch.package_length_cm!,
            widthCm: batch.package_width_cm!,
            heightCm: batch.package_height_cm!,
          }
        : null,
      freightRateLines: freightLines.map((l) => ({
        id: l.id,
        carrierName: l.carrier_name,
        destination: l.destination,
        tierBasis: l.tier_basis,
        minValue: Number(l.min_value),
        maxValue: l.max_value !== null ? Number(l.max_value) : null,
        boundaryRule: l.boundary_rule,
        chargeMethod: l.charge_method,
        volumetricDivisor: l.volumetric_divisor !== null ? Number(l.volumetric_divisor) : null,
        unitRate: l.unit_rate !== null ? Number(l.unit_rate) : null,
        currency: l.currency,
        isFromPrice: l.is_from_price,
        status: l.status,
      })),
      documents: documents.map((d) => ({
        id: d.id,
        title: d.title,
        status: d.status,
        requiredBeforeDeposit: d.required_before_deposit,
        quoteId: d.quote_id,
      })),
      weights: { cost: batch.weight_cost, deposit: batch.weight_deposit, speed: batch.weight_speed },
    };
  }, [batch, freightLines, documents]);

  const results = useMemo(
    () =>
      constraints
        ? sortEvaluatedQuotes(
            evaluateBatchQuotes(
              constraints,
              quotes.map((qItem) => ({
                ...toInput(qItem),
                costLines: costLines
                  .filter((cl) => cl.quote_id === qItem.id)
                  .map((cl) => ({
                    id: cl.id,
                    costType: cl.cost_type,
                    label: cl.label,
                    calcMethod: cl.calc_method,
                    amount: cl.amount !== null ? Number(cl.amount) : null,
                    ratePercent: cl.rate_percent !== null ? Number(cl.rate_percent) : null,
                    currency: cl.currency,
                    fxRate: cl.fx_rate !== null ? Number(cl.fx_rate) : null,
                    status: cl.status,
                    payer: cl.payer,
                    collectTiming: cl.collect_timing,
                    isFromPrice: cl.is_from_price,
                    certainty: cl.certainty,
                    confirmedByUser: qItem.is_reviewed_by_user,
                  })),
              }))
            ),
            'unit_cost_asc'
          )
        : [],
    [constraints, quotes, costLines]
  );

  async function saveBatch(extra?: Partial<Batch>) {
    if (!batch) return;
    const next = { ...batch, ...extra };
    if (next.status === 'selected') {
      const readiness = evaluateFinalizeReadiness({
        documents: documents.map((d) => ({
          id: d.id,
          title: d.title,
          status: d.status,
          requiredBeforeDeposit: d.required_before_deposit,
          quoteId: d.quote_id,
        })),
        quoteId: next.selected_quote_id,
      });
      if (!readiness.canFinalize) {
        setDbError(readiness.blockReason);
        return;
      }
    }
    setSaving(true);
    const { error } = await mutateWithSchemaFallback(
      {
        procurement_mode: next.procurement_mode,
        target_quantity: next.target_quantity,
        usable_inventory: next.usable_inventory,
        expected_selling_price: next.expected_selling_price,
        platform_fee_percent: next.platform_fee_percent,
        target_profit_per_unit: next.target_profit_per_unit ?? null,
        contingency_percent: next.contingency_percent ?? null,
        selling_fee_lines: next.selling_fee_lines ?? [],
        max_deposit_budget: next.max_deposit_budget,
        required_delivery_date: next.required_delivery_date,
        sourcing_scope: next.sourcing_scope ?? 'domestic',
        origin_country_code: next.origin_country_code ?? 'VN',
        default_currency: next.default_currency ?? 'VND',
        default_weight_unit: next.default_weight_unit ?? 'kg',
        default_length_unit: next.default_length_unit ?? 'cm',
        destination_warehouse: next.destination_warehouse ?? null,
        actual_weight_kg: next.actual_weight_kg ?? null,
        package_length_cm: next.package_length_cm ?? null,
        package_width_cm: next.package_width_cm ?? null,
        package_height_cm: next.package_height_cm ?? null,
        weight_cost: next.weight_cost,
        weight_deposit: next.weight_deposit,
        weight_speed: next.weight_speed,
        selected_quote_id: next.selected_quote_id,
        selection_note: next.selection_note ? next.selection_note.trim() || null : null,
        status: next.status,
      },
      (safePayload) =>
        createClient().from('procurement_batches').update(safePayload).eq('id', batch.id),
      20,
      'procurement_batches'
    );
    setSaving(false);
    if (error) setDbError(formatDbError(error));
    else {
      setDbError(null);
      setBatch(next);
      if (extra?.status === 'selected' && extra.selected_quote_id) {
        await createFrozenSnapshot(next, extra.selected_quote_id);
      }
      setNote('Đã lưu cấu hình đợt nhập.');
      setTimeout(() => setNote(null), 2200);
    }
  }

  async function createFrozenSnapshot(targetBatch: Batch, quoteId: string) {
    const selectedQuote = quotes.find((item) => item.id === quoteId);
    if (!selectedQuote) return;
    setCreatingVersion(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setCreatingVersion(false);
      return;
    }
    const evalItem = results.find((r) => r.quoteId === quoteId) ?? null;
    const snapPayload = buildPlanVersionSnapshot({
      userId: user.id,
      batch: targetBatch,
      quote: selectedQuote,
      evaluation: evalItem
        ? {
            quoteId: evalItem.quoteId,
            cashRequiredToday: evalItem.cashRequiredToday,
            totalKnownCost: evalItem.totalKnownCost,
            landedCostPerUnit: evalItem.landedCostPerUnit,
            remainingPayableLater: evalItem.remainingPayableLater,
          }
        : null,
      existingVersions: planVersions,
      selectionNote: targetBatch.selection_note,
    });
    const { error } = await runWithRetry(() =>
      supabase.from('plan_versions').insert(snapPayload)
    );
    setCreatingVersion(false);
    if (error) {
      setDbError(formatDbError(error));
      return;
    }
    load();
  }

  async function attach(quoteId: string) {
    const { error } = await runWithRetry(() =>
      createClient().from('supplier_quotes').update({ batch_id: id }).eq('id', quoteId)
    );
    if (error) {
      setDbError(formatDbError(error));
      return;
    }
    setShowInbox(false);
    load();
  }

  async function handleUnassignQuote(q: Quote) {
    const { error } = await runWithRetry(() =>
      unassignQuoteToInbox(createClient() as never, q, batch)
    );
    if (error) {
      setDbError(formatDbError(error));
      return;
    }
    setNote(`Đã gỡ báo giá của ${q.supplier_name} về hộp chờ.`);
    setTimeout(() => setNote(null), 2500);
    load();
  }

  async function handleDeleteQuote(q: Quote) {
    const { error } = await runWithRetry(() =>
      deleteQuoteAndSourceFile(createClient() as never, q, batch)
    );
    if (error) {
      setDbError(formatDbError(error));
      return;
    }
    setNote(`Đã xóa báo giá của ${q.supplier_name}.`);
    setTimeout(() => setNote(null), 2500);
    load();
  }

  async function handleDeleteBatch() {
    if (!batch) return;
    const { error } = await runWithRetry(() => deleteBatchRecord(createClient() as never, batch.id));
    if (error) {
      setDbError(formatDbError(error));
      return;
    }
    router.replace('/cong-viec');
  }

  async function handleOpenDisputeForShipment(ship: ShipmentRecord) {
    if (!batch) return;
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const latestPv = planVersions[0] ?? null;
    const snapQuote = latestPv ? (latestPv.snapshot_quote as Record<string, unknown>) : null;
    const snapEval = latestPv ? (latestPv.snapshot_evaluation as Record<string, unknown>) : null;
    const numOrNull = (val: unknown): number | null =>
      typeof val === 'number' && Number.isFinite(val) ? val : null;
    const confirmedCommitmentsSnap = buildIncidentCommittedTermsSnapshot({
      planVersion: latestPv
        ? {
            id: latestPv.id,
            versionNumber: latestPv.version_number,
            selectedSupplierName:
              typeof snapQuote?.supplier_name === 'string' ? snapQuote.supplier_name : null,
            lockedTotalKnown: numOrNull(snapEval?.totalKnownCost),
            lockedDepositAmount: numOrNull(snapEval?.cashRequiredToday),
            lockedUnitCostMin:
              numOrNull(snapEval?.landedCostPerUnitMin) ?? numOrNull(snapEval?.landedCostPerUnit),
            lockedUnitCostMax:
              numOrNull(snapEval?.landedCostPerUnitMax) ?? numOrNull(snapEval?.landedCostPerUnit),
            committedAt: latestPv.created_at,
          }
        : null,
      commitments: commitments.map((c) => ({
        id: c.id,
        clauseText: c.commitment_text,
        counterpartyType: c.category,
        counterpartyName: c.counterparty_name,
        status: c.confirmed_by_user ? 'confirmed' : 'draft',
        confirmedByUser: c.confirmed_by_user,
        sourceRef: c.source_ref,
      })),
    });

    await runWithRetry(() =>
      supabase
        .from('shipments')
        .update({ current_milestone: 'disputed' })
        .eq('id', ship.id)
    );

    await runWithRetry(() =>
      supabase.from('incidents').insert({
        user_id: user.id,
        batch_id: batch.id,
        shipment_id: ship.id,
        plan_version_id: latestPv?.id ?? null,
        source_kind: 'shipment',
        title: `Đối chiếu vận đơn ${ship.tracking_code ?? ship.id}: hãng báo giao nhưng kho nhận 0`,
        committed_terms_snapshot: confirmedCommitmentsSnap,
        status: 'open',
      })
    );

    setActiveTab('post_finalize');
    setShowIncidentsManual(true);
    setNote(`Đã mở hồ sơ đối chiếu cho vận đơn ${ship.tracking_code ?? ship.id}.`);
    load();
  }

  const discrepancies = useMemo(
    () =>
      detectCarrierDeliveredWarehouseZeroDiscrepancies({
        shipments: shipments.map((s) => ({
          id: s.id,
          trackingCode: s.tracking_code,
          carrierName: s.carrier_name,
          currentMilestone: s.current_milestone,
          carrierMarkedDelivered: s.carrier_marked_delivered,
          completedAt: s.completed_at,
        })),
        shipmentEvents: shipmentEvents.map((e) => ({
          id: e.id,
          shipmentId: e.shipment_id,
          eventDedupKey: e.event_dedup_key,
          eventType: e.event_type,
        })),
        receipts: receipts.map((r) => ({
          id: r.id,
          shipmentId: r.shipment_id,
          eventDedupKey: r.event_dedup_key,
          expectedQty: r.expected_qty,
          receivedQty: r.received_qty,
          missingQty: r.missing_qty,
          damagedQty: r.damaged_qty,
          usableQty: r.usable_qty,
          confirmedByUser: r.confirmed_by_user,
          confirmedAt: r.confirmed_at,
        })),
      }),
    [shipments, shipmentEvents, receipts]
  );

  if (dbError && !batch) {
    return (
      <div className="qw-dash-card flex flex-wrap items-center justify-between gap-3 border-[#F5C2C7] bg-[#FDECEE] p-5 text-sm font-semibold text-[#A4202E]">
        <div className="flex items-start gap-2.5">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <span>{dbError}</span>
        </div>
        <button type="button" className="btn-ghost bg-white text-xs" onClick={load}>
          <RefreshCw size={14} /> Thử tải lại
        </button>
      </div>
    );
  }

  if (missing) {
    return (
      <div className="qw-dash-card p-6 text-sm text-[#475569]">
        Không tìm thấy đợt nhập.{' '}
        <Link className="font-semibold text-[#0B47CF] hover:underline" href="/cong-viec">
          Quay lại đợt nhập
        </Link>
      </div>
    );
  }

  if (!batch) {
    return (
      <div className="space-y-4">
        <div className="qw-dash-card h-24 animate-pulse bg-[#EEF4FC]" />
        <div className="qw-dash-card h-64 animate-pulse bg-[#EEF4FC]" />
      </div>
    );
  }

  const st = STATUS_BADGE[batch.status];
  const StatusIcon = st.icon;
  const requiredQty = calculateRequiredQuantity(batch.target_quantity, batch.usable_inventory);
  const ceilingCalc = calculateMaxAllowableLandedCost({
    sellingPrice: batch.expected_selling_price,
    platformFeePercent: batch.platform_fee_percent,
    sellingFeeLines:
      batch.selling_fee_lines && batch.selling_fee_lines.length > 0
        ? batch.selling_fee_lines
        : undefined,
    targetProfitPerUnit: batch.target_profit_per_unit ?? null,
  });
  const verdict = buildBatchVerdict({ batch, results, ceilingCalc });
  const nextActions = getNextActions({
    batch,
    results,
    quotes,
    ceilingCalc,
    documents,
    payments,
    shipments,
    receipts,
    settlements,
    verdict,
  });
  const openIncidentsCount = incidents.filter((i) => i.status === 'open' || i.status === 'negotiating').length;
  const unverifiedDocsCount = documents.filter((d) => d.status !== 'reconciled').length;
  const unconfirmedCommitmentsCount = commitments.filter((c) => !c.confirmed_by_user).length;
  const prepAttentionCount = unverifiedDocsCount + unconfirmedCommitmentsCount;

  return (
    <div ref={rootRef} className="space-y-6">
      {/* Compact Modern Batch Header */}
      <header className="qw-batch-enter qw-dash-card relative p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] rounded-t-[18px] bg-gradient-to-r from-[#0B47CF] via-[#C9A96E] to-transparent opacity-80"
        />

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <Link
              href="/cong-viec"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] hover:text-[#0B47CF]"
            >
              <ArrowLeft size={14} /> Danh sách đợt nhập
            </Link>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[24px] font-extrabold leading-[1.2] tracking-[-0.025em] text-[#0B1321] sm:text-[28px]">
                {batch.title}
              </h1>
              <span className={st.cls}>
                <StatusIcon size={13} />
                {st.label}
              </span>
              {SHOW_UI_MODE_SWITCHER && uiMode && (
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                    uiMode === 'advanced'
                      ? 'border-[#E8D9B8] bg-[#FBF7EE] text-[#856224]'
                      : uiMode === 'basic'
                        ? 'border-[#CBD5E1] bg-[#F8FAFE] text-[#475569]'
                        : 'border-[#93B8F4] bg-[#ECF3FE] text-[#0B47CF]'
                  }`}
                >
                  {uiMode === 'advanced'
                    ? 'Chế độ: Chuyên sâu'
                    : uiMode === 'basic'
                      ? 'Chế độ: Cơ bản'
                      : 'Chế độ: Đầy đủ'}
                </span>
              )}
            </div>
            <p className="text-xs text-[#475569] sm:text-sm">
              Mặt hàng: <span className="font-semibold text-[#0B1321]">{batch.product_name}</span> · ĐVT:{' '}
              <span className="font-semibold text-[#0B1321]">{batch.unit_label}</span> ·{' '}
              <span className="num font-semibold text-[#0B47CF]">{quotes.length}</span> báo giá
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {note && (
              <div className="badge-ok px-3 py-1.5 text-xs">
                <CheckCircle2 size={14} /> {note}
              </div>
            )}

            {/* Single Grouped Export Dropdown */}
            <div className="relative">
              <button
                type="button"
                data-tour="bd-export-menu"
                aria-expanded={exportMenuOpen}
                onClick={() => setExportMenuOpen((v) => !v)}
                className="btn-ghost min-h-[38px] px-3 py-1.5 text-xs"
              >
                <Download size={14} /> Xuất file <ChevronDown size={13} />
              </button>

              {exportMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setExportMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    role="menu"
                    data-tour-overlay="true"
                    className="absolute right-0 top-11 z-30 w-56 rounded-[14px] border border-[#DCE6F5] bg-white p-1.5 shadow-drawer"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        const bytes = buildComparisonWorkbook({ batch, quotes, results });
                        triggerXlsxDownload(bytes, `so-sanh-${batch.id.slice(0, 8)}.xlsx`);
                      }}
                      className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-xs font-semibold text-[#0B1321] hover:bg-[#ECF3FE] hover:text-[#0B47CF]"
                    >
                      <FileSpreadsheet size={14} className="text-[#0B47CF]" /> Excel so sánh
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        const html = buildPrintableComparisonHtml({ batch, results });
                        if (!openPrintWindowWithHtml(html)) {
                          setDbError('Trình duyệt đang chặn cửa sổ in PDF. Hãy cho phép mở cửa sổ mới rồi thử lại.');
                        }
                      }}
                      className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-xs font-semibold text-[#0B1321] hover:bg-[#ECF3FE] hover:text-[#0B47CF]"
                    >
                      <Printer size={14} className="text-[#0B47CF]" /> PDF so sánh
                    </button>
                    <div className="my-1 border-t border-[#EDF2FA]" />
                    <button
                      type="button"
                      disabled={batch.status !== 'selected' || planVersions.length === 0}
                      title={
                        batch.status !== 'selected' || planVersions.length === 0
                          ? 'Chỉ xuất được sau khi chốt chọn xưởng và có bản đóng băng'
                          : 'Xuất đơn đã chốt (.xlsx)'
                      }
                      onClick={() => {
                        setExportMenuOpen(false);
                        const res = buildFinalizedOrderWorkbook({
                          batch,
                          frozenVersion: planVersions[0] ?? null,
                          commitments,
                          documents,
                        });
                        if (!res.ok) {
                          setDbError(res.error);
                          return;
                        }
                        triggerXlsxDownload(res.bytes, `don-dat-hang-v${planVersions[0]?.version_number ?? 1}.xlsx`);
                      }}
                      className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-xs font-semibold text-[#0B1321] hover:bg-[#ECF3FE] hover:text-[#0B47CF] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <FileSpreadsheet size={14} className="text-[#126B33]" /> Excel Đơn chốt
                    </button>
                    <button
                      type="button"
                      disabled={batch.status !== 'selected' || planVersions.length === 0}
                      title={
                        batch.status !== 'selected' || planVersions.length === 0
                          ? 'Chỉ in PDF đơn chốt sau khi đã chốt xưởng'
                          : 'In hoặc lưu PDF đơn đã chốt'
                      }
                      onClick={() => {
                        setExportMenuOpen(false);
                        const res = buildPrintableFinalizedPoHtml({
                          batch,
                          frozenVersion: planVersions[0] ?? null,
                          commitments,
                          documents,
                        });
                        if (!res.ok) {
                          setDbError(res.error);
                          return;
                        }
                        if (!openPrintWindowWithHtml(res.html)) {
                          setDbError('Trình duyệt đang chặn cửa sổ in PDF. Hãy cho phép mở cửa sổ mới rồi thử lại.');
                        }
                      }}
                      className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-xs font-semibold text-[#0B1321] hover:bg-[#ECF3FE] hover:text-[#0B47CF] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Printer size={14} className="text-[#126B33]" /> PDF Đơn chốt
                    </button>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowEditBatch(true)}
              className="btn-ghost min-h-[38px] px-3 py-1.5 text-xs"
            >
              <Pencil size={14} /> Sửa
            </button>

            {confirmDeleteBatch ? (
              <div className="flex items-center gap-1.5 rounded-[12px] border border-[#F5C2C7] bg-[#FDECEE] px-2.5 py-1.5">
                <span className="text-xs font-semibold text-[#A4202E]">Xóa đợt?</span>
                <button
                  type="button"
                  onClick={handleDeleteBatch}
                  className="rounded-lg bg-[#A4202E] px-2.5 py-1 text-xs font-bold text-white hover:opacity-90"
                >
                  Xóa
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteBatch(false)}
                  className="rounded-lg bg-white px-2 py-1 text-xs font-semibold text-[#475569]"
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label="Xóa đợt nhập"
                onClick={() => setConfirmDeleteBatch(true)}
                className="btn-ghost min-h-[38px] px-2.5 py-1.5 text-xs text-[#64748B] hover:border-[#F5C2C7] hover:bg-[#FDECEE] hover:text-[#A4202E]"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Guided 4-Step Workflow Bar */}
        <nav
          aria-label="Các bước xử lý đợt nhập"
          className="mt-4 grid grid-cols-2 gap-2 border-t border-[#EDF2FA] pt-4 lg:grid-cols-4"
        >
          {(
            [
              {
                key: 'compare' as const,
                step: '1',
                label: 'So sánh & chọn xưởng',
                badge: quotes.length > 0 ? `${quotes.length} báo giá` : null,
                warn: false,
              },
              {
                key: 'prep' as const,
                step: '2',
                label: 'Chuẩn bị trước cọc',
                badge: prepAttentionCount > 0 ? `${prepAttentionCount} cần rà` : null,
                warn: prepAttentionCount > 0,
              },
              {
                key: 'post_finalize' as const,
                step: '3',
                label: 'Theo dõi sau chốt',
                badge: openIncidentsCount > 0 ? `${openIncidentsCount} sự cố` : null,
                warn: openIncidentsCount > 0,
              },
              {
                key: 'settlement' as const,
                step: '4',
                label: 'Quyết toán & lãi thực',
                badge: settlements.length > 0 ? `${settlements.length} đơn` : null,
                warn: false,
              },
            ]
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                data-tour={
                  tab.key === 'prep'
                    ? 'bd-prep-tab'
                    : tab.key === 'post_finalize'
                      ? 'bd-post-tab'
                      : tab.key === 'settlement'
                        ? 'bd-settlement-tab'
                        : undefined
                }
                onClick={() => setActiveTab(tab.key)}
                className={`flex min-h-[46px] items-center justify-between gap-2 rounded-[12px] border px-3 py-2 text-left transition-all ${
                  active
                    ? 'border-[#0B47CF] bg-[#ECF3FE] text-[#0B47CF] shadow-sm'
                    : 'border-[#E7EEF9] bg-[#F8FAFE] text-[#475569] hover:border-[#BFD4F5] hover:bg-white hover:text-[#0B1321]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`num flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      active ? 'bg-[#0B47CF] text-white' : 'bg-[#DCE6F5] text-[#475569]'
                    }`}
                  >
                    {tab.step}
                  </span>
                  <span className="truncate text-xs font-bold">{tab.label}</span>
                </span>
                {tab.badge && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      tab.warn
                        ? 'bg-[#FFF4DB] text-[#8A5A00]'
                        : active
                          ? 'bg-white text-[#0B47CF]'
                          : 'bg-white text-[#475569]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {dbError && (
        <div
          role="alert"
          className="qw-dash-card flex flex-wrap items-center justify-between gap-3 border-[#F5C2C7] bg-[#FDECEE] p-4 text-xs font-semibold text-[#A4202E] sm:text-sm"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <span>{dbError}</span>
          </div>
          <button type="button" className="btn-ghost min-h-[36px] bg-white px-3 py-1.5 text-xs" onClick={load}>
            <RefreshCw size={14} /> Thử tải lại
          </button>
        </div>
      )}

      {/* Global Discrepancy Alert: Carrier Delivered vs Warehouse Zero */}
      {discrepancies.length > 0 && (
        <div className="qw-dash-card space-y-2 border-[#A4202E]/40 bg-[#FDECEE] p-4 text-xs text-[#A4202E]">
          <div className="font-bold">Cảnh báo: hãng báo đã giao nhưng kho nhận 0 ({discrepancies.length} kiện)</div>
          {discrepancies.map((disc) => {
            const shipObj = shipments.find((item) => item.id === disc.shipmentId);
            return (
              <div
                key={disc.shipmentId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-white px-3 py-2"
              >
                <span className="font-semibold">
                  {disc.message}
                  {!disc.trackingCode ? ' (Kiện chưa gắn mã vận đơn)' : ''}
                </span>
                {shipObj && (
                  <button
                    type="button"
                    onClick={() => handleOpenDisputeForShipment(shipObj)}
                    className="rounded-lg bg-[#A4202E] px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Mở đối chiếu ({disc.trackingCode ?? 'Kiện'})
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* STEP 1: Compare & Select Supplier (ComparisonMatrix FIRST above the fold!) */}
      {activeTab === 'compare' && (
        <div className="qw-batch-enter space-y-5">
          {/* Compact Assumptions Summary Strip + Toggleable Editor */}
          <div data-tour="bd-assumptions" className="qw-dash-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <div>
                  <span className="text-[#64748B]">Cần nhập: </span>
                  <strong className="num text-[#0B1321]">
                    {requiredQty.toLocaleString('vi-VN')} {batch.unit_label}
                  </strong>
                </div>
                <div>
                  <span className="text-[#64748B]">Giá bán dự kiến: </span>
                  <strong
                    className="num text-[#0B1321]"
                    title={
                      batch.expected_selling_price !== null
                        ? formatVND(batch.expected_selling_price)
                        : undefined
                    }
                  >
                    {batch.expected_selling_price !== null
                      ? formatCompactVND(batch.expected_selling_price)
                      : 'Chưa nhập'}
                  </strong>
                </div>
                {ceilingCalc.maxAllowableLandedCost !== null && (
                  <div>
                    <span className="text-[#64748B]">Trần giá vốn tối đa: </span>
                    <strong
                      className="num text-[#856224]"
                      title={formatVND(ceilingCalc.maxAllowableLandedCost)}
                    >
                      {formatCompactVND(ceilingCalc.maxAllowableLandedCost)}/{batch.unit_label}
                    </strong>
                  </div>
                )}
                <div>
                  <span className="text-[#64748B]">Trần chuyển hôm nay: </span>
                  <strong
                    className="num text-[#0B47CF]"
                    title={
                      batch.max_deposit_budget !== null
                        ? formatVND(batch.max_deposit_budget)
                        : undefined
                    }
                  >
                    {batch.max_deposit_budget !== null
                      ? formatCompactVND(batch.max_deposit_budget)
                      : 'Chưa đặt'}
                  </strong>
                </div>
                {batch.contingency_percent !== null &&
                  batch.contingency_percent !== undefined &&
                  batch.contingency_percent > 0 && (
                    <div>
                      <span className="text-[#64748B]">Dự phòng phát sinh: </span>
                      <strong className="num text-[#8A5A00]">+{batch.contingency_percent}%</strong>
                    </div>
                  )}
              </div>

              <button
                type="button"
                aria-expanded={showAssumptionsEditor}
                onClick={() => setShowAssumptionsEditor((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F5] bg-[#F8FAFE] px-3 py-1.5 text-xs font-semibold text-[#0B47CF] transition-colors hover:border-[#6BA3F5] hover:bg-[#ECF3FE]"
              >
                <SlidersHorizontal size={14} />
                <span>{showAssumptionsEditor ? 'Thu gọn giả định' : 'Chỉnh mục tiêu & giả định'}</span>
                {showAssumptionsEditor ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            </div>

            {showAssumptionsEditor && (
              <div className="mt-4 border-t border-[#E7EEF9] pt-4">
                <EconomicsControlBar
                  batch={batch}
                  saving={saving}
                  onChange={(p) => setBatch({ ...batch, ...p })}
                  onSave={() => saveBatch()}
                />
              </div>
            )}
          </div>

          {/* Verdict & Next Actions Card above ComparisonMatrix */}
          <BatchVerdictCard
            batch={batch}
            verdict={verdict}
            nextActions={nextActions}
            saving={saving}
            onAddQuote={() => openDrawer({ batchId: id })}
            onReviewQuote={(qid, focusField) => {
              const target = quotes.find((item) => item.id === qid);
              const urlFocus =
                typeof window !== 'undefined'
                  ? new URLSearchParams(window.location.search).get('focus')
                  : null;
              if (target) {
                openDrawer({
                  quote: target,
                  focusReviewQueue: true,
                  focusField: focusField ?? urlFocus,
                });
              }
            }}
            onOpenNegotiate={() => {
              setActiveTab('prep');
              setPrepSubTab('negotiate');
            }}
            onOpenDossier={() => {
              setActiveTab('prep');
              setPrepSubTab('dossier');
            }}
            onFinalizeQuote={(qid) => saveBatch({ selected_quote_id: qid, status: 'selected' })}
            onOpenPostTimelines={() => {
              setActiveTab('post_finalize');
            }}
            onOpenSettlement={() => {
              setActiveTab('settlement');
              setSettlementSubTab('ledger');
            }}
          />

          {/* Core Matrix right above the fold */}
          <div data-tour="bd-compare-matrix">
          <ComparisonMatrix
            results={results}
            quotes={quotes}
            batch={batch}
            documents={documents}
            onReview={(q) => {
              const urlFocus =
                typeof window !== 'undefined'
                  ? new URLSearchParams(window.location.search).get('focus')
                  : null;
              openDrawer({ quote: q, focusReviewQueue: true, focusField: urlFocus });
            }}
            onAddQuote={() => openDrawer({ batchId: id })}
            onAttach={() => setShowInbox(true)}
            onSelect={(qid) => saveBatch({ selected_quote_id: qid, status: 'selected' })}
            onUnassign={handleUnassignQuote}
            onDelete={handleDeleteQuote}
          />
          </div>

          {/* Frozen Plan Versions (only shown after finalized) */}
          {(() => {
            const liveSelected = quotes.find((qItem) => qItem.id === batch.selected_quote_id) ?? null;
            const frozenView = resolveFrozenView(planVersions, selectedVersionId, liveSelected);
            if (!frozenView.activeVersion) return null;
            const idx = planVersions.findIndex((v) => v.id === frozenView.activeVersion!.id);
            const prevVersion = idx >= 0 && idx + 1 < planVersions.length ? planVersions[idx + 1] : null;
            const diffsFromPrevious = prevVersion
              ? diffPlanVersions(prevVersion, frozenView.activeVersion)
              : [];
            return (
              <FrozenPlanVersionsPanel
                versions={planVersions}
                activeVersion={frozenView.activeVersion}
                liveQuoteModifiedSinceFreeze={frozenView.liveQuoteModifiedSinceFreeze}
                diffsFromPrevious={diffsFromPrevious}
                previousVersionNumber={prevVersion?.version_number ?? null}
                creating={creatingVersion}
                onSelectVersion={(vid) => setSelectedVersionId(vid)}
                onCreateNewVersion={() =>
                  batch.selected_quote_id && createFrozenSnapshot(batch, batch.selected_quote_id)
                }
              />
            );
          })()}

          {(batch.selected_quote_id !== null || Boolean(batch.selection_note)) && (
            <div className="qw-dash-card space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EEF9] pb-2.5">
                <h3 className="text-sm font-bold text-[#0B1321]">Ghi chú quyết định chọn xưởng</h3>
                <button
                  type="button"
                  className="btn-primary min-h-[38px] px-3.5 py-1.5 text-xs"
                  disabled={saving}
                  onClick={() => saveBatch()}
                >
                  {saving ? 'Đang lưu...' : 'Lưu ghi chú'}
                </button>
              </div>
              <textarea
                rows={2}
                aria-label="Ghi chú quyết định chọn xưởng"
                className="input font-sans text-sm leading-relaxed"
                value={batch.selection_note ?? ''}
                onChange={(e) => setBatch({ ...batch, selection_note: e.target.value })}
              />
            </div>
          )}
        </div>
      )}

      {/* STEP 2: Freight, Documents, Commitments & AI Negotiation (1 clean sub-panel at a time!) */}
      {activeTab === 'prep' && (
        <div className="qw-batch-enter space-y-5">
          <div
            role="tablist"
            aria-label="Công cụ chuẩn bị trước khi cọc"
            className="flex flex-wrap gap-1.5 rounded-[14px] border border-[#DCE6F5] bg-white p-1.5"
          >
            {(
              [
                { id: 'freight' as const, label: `Cước vận chuyển (${freightLines.length})` },
                {
                  id: 'dossier' as const,
                  label: `Hồ sơ trước cọc (${documents.length + commitments.length})`,
                },
                { id: 'negotiate' as const, label: 'Hỏi xưởng (AI)' },
                ...(SHOW_ADVANCED_TOOLS
                  ? [{ id: 'advanced' as const, label: 'Chuyên sâu' }]
                  : []),
              ]
            ).map((sub) => (
              <button
                key={sub.id}
                type="button"
                role="tab"
                aria-selected={prepSubTab === sub.id}
                onClick={() => setPrepSubTab(sub.id)}
                className={`min-h-[36px] rounded-[10px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  prepSubTab === sub.id
                    ? 'bg-[#0B47CF] text-white'
                    : 'text-[#475569] hover:bg-[#F5F8FE] hover:text-[#0B1321]'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>

          {prepSubTab === 'freight' && (
            <BatchFreightRatesPanel batchId={batch.id} lines={freightLines} onChanged={load} />
          )}

          {prepSubTab === 'dossier' && (
            <div className="space-y-6">
              <section className="space-y-2.5">
                <div>
                  <h3 className="text-sm font-bold text-[#0B1321]">
                    Chứng từ ({documents.length})
                  </h3>
                  <p className="text-xs text-[#475569]">
                    Chứng từ cần đối chiếu trước khi cọc
                  </p>
                </div>
                <BatchDocumentsPanel
                  batchId={batch.id}
                  quotes={quotes}
                  documents={documents}
                  onChanged={load}
                />
              </section>

              <section className="space-y-2.5">
                <div>
                  <h3 className="text-sm font-bold text-[#0B1321]">
                    Cam kết ({commitments.length})
                  </h3>
                  <p className="text-xs text-[#475569]">
                    Điều khoản xưởng đã cam kết trong chat
                  </p>
                </div>
                <BatchCommitmentsPanel
                  batchId={batch.id}
                  commitments={commitments}
                  onChanged={load}
                />
              </section>
            </div>
          )}

          {prepSubTab === 'negotiate' && constraints && (
            <NegotiationCopilot results={results} quotes={quotes} constraints={constraints} onSaved={load} />
          )}

          {SHOW_ADVANCED_TOOLS && prepSubTab === 'advanced' && (
            (SHOW_ADVANCED_TOOLS || uiMode === 'advanced' || showAdvancedTools) ? (
              <div className="space-y-5">
                <BatchImportOptionsPanel
                  batch={batch}
                  quotes={quotes}
                  importOptions={importOptions}
                  onChanged={load}
                />
                <ShopMemoryAndRfqPanel
                  batch={batch}
                  quotes={quotes}
                  freightLines={freightLines}
                  memories={shopMemories}
                  onChanged={load}
                />
              </div>
            ) : (
              <div className="qw-dash-card flex flex-col items-center justify-center p-8 text-center">
                <h3 className="text-sm font-bold text-[#0B1321]">Công cụ chuyên sâu cho đơn phức tạp</h3>
                <p className="mt-1 max-w-md text-xs text-[#475569]">
                  Mở để chia đơn ghép nhiều xưởng, tạo mẫu hỏi giá RFQ và dùng lại bộ nhớ shop.
                </p>
                <button
                  type="button"
                  onClick={() => setShowAdvancedTools(true)}
                  className="btn-primary mt-4 text-xs"
                >
                  Mở công cụ chuyên sâu
                </button>
              </div>
            )
          )}
        </div>
      )}

      {/* STEP 3: Post-Finalize — hiện khối sự cố theo sự kiện (P12) */}
      {activeTab === 'post_finalize' && (() => {
        const showIncidentsSection = shouldShowIncidentsPanel({
          incidentCount: incidents.length,
          discrepancyCount: discrepancies.length,
          manualOpen: showIncidentsManual,
        });
        return (
          <div className="qw-batch-enter space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#475569]">
                Theo dõi thanh toán, vận chuyển và kiểm kho thực nhận
              </span>
              {!showIncidentsSection ? (
                <button
                  type="button"
                  onClick={() => setShowIncidentsManual(true)}
                  className="btn-ghost min-h-[36px] border-[#F5C2C7] bg-white px-3 py-1.5 text-xs font-semibold text-[#A4202E] hover:bg-[#FDECEE]"
                >
                  <AlertTriangle size={14} /> Báo sự cố
                </button>
              ) : (
                incidents.length === 0 &&
                discrepancies.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setShowIncidentsManual(false)}
                    className="btn-ghost min-h-[34px] px-3 py-1 text-xs"
                  >
                    Thu gọn khối sự cố
                  </button>
                )
              )}
            </div>

            <BatchPostFinalizeTimelinesPanel
              batchId={batch.id}
              payments={payments}
              shipments={shipments}
              shipmentEvents={shipmentEvents}
              receipts={receipts}
              receiptAdjustments={receiptAdjustments}
              onChanged={load}
              onOpenDisputeForShipment={handleOpenDisputeForShipment}
              hideDiscrepancyBanner
            />

            {showIncidentsSection && (
              <BatchIncidentsPanel
                batchId={batch.id}
                incidents={incidents}
                shipments={shipments}
                receipts={receipts}
                planVersions={planVersions}
                commitments={commitments}
                onChanged={load}
              />
            )}
          </div>
        );
      })()}

      {/* STEP 4: Settlement & Cashflow (Clean 2 sub-tabs when SHOW_ADVANCED_TOOLS enabled) */}
      {activeTab === 'settlement' && (
        <div className="qw-batch-enter space-y-5">
          {SHOW_ADVANCED_TOOLS && (
            <div
              role="tablist"
              aria-label="Quyết toán và dòng tiền"
              className="inline-flex flex-wrap gap-1.5 rounded-[14px] border border-[#DCE6F5] bg-white p-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={settlementSubTab === 'ledger'}
                onClick={() => setSettlementSubTab('ledger')}
                className={`min-h-[36px] rounded-[10px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  settlementSubTab === 'ledger'
                    ? 'bg-[#0B47CF] text-white'
                    : 'text-[#475569] hover:bg-[#F5F8FE] hover:text-[#0B1321]'
                }`}
              >
                Sao kê &amp; lãi đóng góp ({settlements.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={settlementSubTab === 'cashflow'}
                onClick={() => setSettlementSubTab('cashflow')}
                className={`min-h-[36px] rounded-[10px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  settlementSubTab === 'cashflow'
                    ? 'bg-[#0B47CF] text-white'
                    : 'text-[#475569] hover:bg-[#F5F8FE] hover:text-[#0B1321]'
                }`}
              >
                Dòng tiền theo lô
              </button>
            </div>
          )}

          {(!SHOW_ADVANCED_TOOLS || settlementSubTab === 'ledger') ? (
            <BatchSettlementsPanel
              batch={batch}
              settlements={settlements}
              payments={payments}
              receipts={receipts}
              incidents={incidents}
              planVersions={planVersions}
              allocatedFreightTotal={allocatedFreightTotal}
              onChanged={load}
            />
          ) : (SHOW_ADVANCED_TOOLS || uiMode === 'advanced' || showAdvancedTools) ? (
            <BatchCashFlowPanel
              batchId={batch.id}
              cashEntries={cashEntries}
              payments={payments}
              settlements={settlements}
              onChanged={load}
            />
          ) : (
            <div className="qw-dash-card flex flex-col items-center justify-center p-8 text-center">
              <h3 className="text-sm font-bold text-[#0B1321]">Sổ dòng tiền theo lô</h3>
              <p className="mt-1 max-w-md text-xs text-[#475569]">
                Theo dõi từng khoản tiền ra (cọc, cước) và tiền vào (sao kê sàn, bồi hoàn) theo ngày.
              </p>
              <button
                type="button"
                onClick={() => setShowAdvancedTools(true)}
                className="btn-primary mt-4 text-xs"
              >
                Mở công cụ chuyên sâu (dòng tiền theo lô)
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {showEditBatch && (
        <BatchFormModal
          batch={batch}
          onClose={() => setShowEditBatch(false)}
          onCreated={() => {
            setShowEditBatch(false);
            setNote('Đã cập nhật thông tin đợt nhập.');
            setTimeout(() => setNote(null), 2500);
            load();
          }}
        />
      )}

      {showInbox && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#0B1321]/45 p-4">
          <div className="qw-dash-card w-full max-w-lg space-y-4 p-5">
            <div className="flex items-center justify-between border-b border-[#E7EEF9] pb-3">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[#0B1321]">
                <Inbox size={16} className="text-[#0B47CF]" /> Gắn báo giá từ hộp chờ ({inbox.length})
              </h3>
              <button
                type="button"
                aria-label="Đóng"
                className="rounded-lg p-1.5 text-[#475569] hover:bg-[#ECF3FE] hover:text-[#0B47CF]"
                onClick={() => setShowInbox(false)}
              >
                <X size={16} />
              </button>
            </div>

            {inbox.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#475569]">
                Hộp chờ hiện đang trống. Bạn có thể bấm “Thêm báo giá” để dán báo giá mới ngay.
              </p>
            ) : (
              <div className="max-h-72 divide-y divide-[#EDF2FA] overflow-y-auto">
                {inbox.map((q) => (
                  <div key={q.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <div className="truncate font-bold text-[#0B1321]">{q.supplier_name}</div>
                      <div className="truncate text-[#64748B]">
                        {q.quoted_item_name ?? 'Chưa rõ mặt hàng'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-primary min-h-[34px] shrink-0 px-3 py-1 text-xs"
                      onClick={() => attach(q.id)}
                    >
                      Gắn vào đợt
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
