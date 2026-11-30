'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  AlertTriangle,
  Building2,
  Inbox,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  sanitizePayeeNameWithoutBankAccount,
  sanitizePIIBeforeAI,
  validateExtractionInputConsent,
} from '@/lib/privacy-sanitizer';
import {
  deleteOwnedStorageFile,
  deleteQuoteAndSourceFile,
  saveQuoteRecord,
  unassignQuoteToInbox,
} from '@/lib/procurement-actions';
import { QUICK_PASTE_QUOTE_PRESETS } from '@/lib/starter-seed';
import {
  dispatchRedactedExtraction,
  evaluateFileRedactionGate,
  FILE_REDACTION_BLOCK_MESSAGE,
  flattenImageWithRedactions,
  type PreparedAttachment,
} from '@/lib/browser-redactor';
import { renderPdfFileToBrowserImages } from '@/lib/pdf-browser-renderer';
import {
  validateFreightRateTiers,
  type FreightDraftReviewRow,
  type FreightDualPassComparison,
  type FreightTierValidationResult,
} from '@/lib/ai/freight-validator';
import {
  recordAnonymousFieldCorrections,
  recordAnonymousUsageEvent,
} from '@/lib/usage-tracker';
import {
  convertForeignCurrencyToVnd,
  formatVND,
  type CommercialRiskFlag,
} from '@/lib/economics-engine';
import { PROCUREMENT_CONCEPT_FORMULAS } from '@/lib/ui-mode-hints';
import TermHelpTip from '@/components/ui/TermHelpTip';
import MoneyInput from '@/components/ui/MoneyInput';
import BulkSpreadsheetImportModal from '@/components/imports/BulkSpreadsheetImportModal';
import type { ExtractQuoteWithProvenance } from '@/lib/ai/validators';
import type {
  FreightTextExtractionOutput,
  InvoiceExtractionOutput,
  OrderScreenshotExtractionOutput,
} from '@/lib/ai/prompts';
import {
  detectGlossaryTerms,
  detectLanguageAndCurrencyHint,
  PROCUREMENT_GLOSSARY,
} from '@/lib/glossary';
import { SUPPORTED_CURRENCIES } from '@/lib/sourcing-presets';
import { IMAGES } from '@/lib/images';
import { animateDrawerIn, animateDrawerOut, useGSAP } from '@/lib/motion';
import type {
  AiAmbiguity,
  Batch,
  DocType,
  FieldProvenanceMap,
  Quote,
  QuoteCostLine,
} from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import QuoteCostLinesEditor, { type DraftCostLine } from '@/components/quotes/QuoteCostLinesEditor';
import SupplierQuestionsChecklist from '@/components/quotes/SupplierQuestionsChecklist';
import DocumentRedactor, {
  type DocumentRedactorStatus,
  type RedactorPageInput,
} from '@/components/redaction/DocumentRedactor';
import {
  DOC_TYPE_OPTIONS,
  buildExtractionInputSignature,
  extractDocTypeFromApiResponse,
  getDocTypeShortLabel,
  resolveDefaultBatchId,
  resolveDocTypeForExtraction,
  type DocTypeSelection,
} from '@/lib/quote-drawer-defaults';
import {
  autoAcceptDirectProvenance,
  buildPersistedProvenance,
  getBlockingCostFieldWarnings,
  partitionProvenanceQueue,
} from '@/lib/quote-review-queue';
import { checkAbnormalFxRate, parseLocaleNumber } from '@/lib/parse-locale-number';
import { normalizeUnitLabel, resolveLocalizedItemName } from '@/lib/unit-normalizer';

type Conf = 'confirmed' | 'unconfirmed' | 'included';
interface Form {
  supplier_name: string;
  supplier_contact: string;
  seller_type: 'self_declared' | 'verified' | 'unknown';
  payee_name: string;
  inspection_plan: string;
  quoted_item_name: string;
  quoted_unit: string;
  conversion_factor: string;
  currency: string;
  fx_rate: string;
  fx_rate_date: string;
  fx_rate_source: string;
  price_basis: 'ex_factory' | 'foreign_warehouse' | 'delivered_shop' | 'unknown';
  unit_price: string;
  moq: string;
  tiers: { min_qty: string; unit_price: string }[];
  shipping_status: Conf;
  shipping_fee: string;
  vat_status: Conf;
  vat_percent: string;
  deposit_percent: string;
  deposit_base: 'goods_only' | 'total_order' | 'unconfirmed';
  deposit_variants: {
    id: string;
    label: string;
    deposit_percent: string;
    deposit_base: 'goods_only' | 'total_order' | 'unconfirmed';
    agent_fee_percent: string;
    collect_upfront: boolean;
  }[];
  delivery_status: 'confirmed' | 'unconfirmed';
  estimated_delivery_date: string;
  lead_time_days: string;
  quote_valid_until: string;
  user_notes: string;
  ambiguities: AiAmbiguity[];
  flags: CommercialRiskFlag[];
}

const EMPTY: Form = {
  supplier_name: '',
  supplier_contact: '',
  seller_type: 'unknown',
  payee_name: '',
  inspection_plan: '',
  quoted_item_name: '',
  quoted_unit: '',
  conversion_factor: '',
  currency: 'VND',
  fx_rate: '',
  fx_rate_date: '',
  fx_rate_source: '',
  price_basis: 'unknown',
  unit_price: '',
  moq: '',
  tiers: [],
  shipping_status: 'unconfirmed',
  shipping_fee: '',
  vat_status: 'unconfirmed',
  vat_percent: '',
  deposit_percent: '',
  deposit_base: 'unconfirmed',
  deposit_variants: [],
  delivery_status: 'unconfirmed',
  estimated_delivery_date: '',
  lead_time_days: '',
  quote_valid_until: '',
  user_notes: '',
  ambiguities: [],
  flags: [],
};

const s = (v: number | string | null | undefined) => (v === null || v === undefined ? '' : String(v));
const num = (v: string): number | null => parseLocaleNumber(v);

function fromQuote(q: Quote): Form {
  return {
    supplier_name: q.supplier_name,
    supplier_contact: s(q.supplier_contact),
    seller_type: q.seller_type ?? 'unknown',
    payee_name: s(q.payee_name),
    inspection_plan: s(q.inspection_plan),
    quoted_item_name: s(q.quoted_item_name),
    quoted_unit: s(q.quoted_unit),
    conversion_factor:
      q.conversion_factor !== null && q.conversion_factor !== undefined && q.conversion_factor > 0
        ? s(q.conversion_factor)
        : '',
    currency: q.currency ?? 'VND',
    fx_rate: s(q.fx_rate),
    fx_rate_date: s(q.fx_rate_date),
    fx_rate_source: s(q.fx_rate_source),
    price_basis: q.price_basis ?? 'unknown',
    unit_price: s(q.unit_price),
    moq: s(q.moq),
    tiers: q.price_tiers.map((t) => ({ min_qty: s(t.min_qty), unit_price: s(t.unit_price) })),
    shipping_status: q.shipping_status,
    shipping_fee: s(q.shipping_fee),
    vat_status: q.vat_status,
    vat_percent: s(q.vat_percent),
    deposit_percent: s(q.deposit_percent),
    deposit_base: q.deposit_base,
    deposit_variants: (q.deposit_variants ?? []).map((v) => ({
      id: v.id,
      label: v.label ?? '',
      deposit_percent: s(v.depositPercent),
      deposit_base: v.depositBase,
      agent_fee_percent: s(v.buyingAgentFeePercent),
      collect_upfront: v.collectAgentFeeUpfront !== false,
    })),
    delivery_status: q.delivery_status,
    estimated_delivery_date: s(q.estimated_delivery_date),
    lead_time_days: s(q.lead_time_days),
    quote_valid_until: s(q.quote_valid_until),
    user_notes: s(q.user_notes),
    ambiguities: q.ai_ambiguities,
    flags: q.commercial_risk_flags,
  };
}

const FIELD_LABELS: Record<string, string> = {
  unit_price: 'Đơn giá',
  moq: 'MOQ (Số lượng tối thiểu)',
  shipping_fee: 'Phí giao hàng',
  shipping_status: 'Phí giao hàng',
  vat_percent: 'Thuế VAT',
  vat_status: 'Thuế VAT',
  deposit_percent: 'Tỷ lệ đặt cọc',
  deposit_base: 'Cơ sở tính cọc',
  estimated_delivery_date: 'Ngày giao dự kiến',
  delivery_status: 'Thời gian giao hàng',
  lead_time_days: 'Số ngày giao hàng',
  quoted_unit: 'Đơn vị báo giá',
  quoted_item_name: 'Mặt hàng báo giá',
  conversion_factor: 'Hệ số quy đổi đơn vị',
  price_basis: 'Điểm nhận giá',
  currency: 'Tiền tệ báo giá',
  fx_rate: 'Tỷ giá quy đổi',
  supplier_identity: 'Xác minh danh tính bên bán',
  payee_name: 'Tên người nhận tiền',
  tier_boundary: 'Mốc số lượng / bậc giá',
  price_tiers: 'Bảng giá theo số lượng',
  quote_valid_until: 'Hiệu lực báo giá',
  inspection_plan: 'Kế hoạch kiểm hàng',
  return_policy: 'Điều khoản đổi trả',
  compensation_terms: 'Điều khoản bồi thường',
};

const RISK_CATEGORY_LABELS: Record<string, string> = {
  hidden_cost: 'Chi phí ẩn',
  deposit_ambiguity: 'Mơ hồ cơ sở cọc',
  deposit_risk: 'Rủi ro tiền cọc',
  deposit_terms: 'Điều khoản đặt cọc',
  unclear_terms: 'Điều khoản chưa rõ',
  missing_info: 'Thông tin còn thiếu',
  shipping_risk: 'Rủi ro vận chuyển',
  delivery_risk: 'Rủi ro giao hàng',
  quality_risk: 'Rủi ro chất lượng',
  return_policy: 'Điều khoản đổi trả',
  validity_risk: 'Hiệu lực báo giá',
  supplier_identity: 'Xác minh danh tính bên bán',
  ddp_scope: 'Phạm vi trọn gói / DDP chưa rõ',
  document_gap: 'Thiếu chứng từ / phụ lục đối chiếu',
  compensation_terms: 'Điều khoản bồi thường / bảo hiểm',
  tier_boundary: 'Mốc số lượng / điểm biên bậc',
  vat_status: 'Thuế VAT chưa rõ',
  deposit_base: 'Cơ sở tính cọc',
  shipping_fee: 'Phí giao hàng',
};

function getAmbiguityLabel(key: string): string {
  const norm = key.trim().toLowerCase();
  return FIELD_LABELS[norm] ?? RISK_CATEGORY_LABELS[norm] ?? 'Điều khoản cần làm rõ';
}

function fromAI(prev: Form, d: ExtractQuoteWithProvenance): Form {
  return {
    ...prev,
    supplier_name: d.supplier_name ?? prev.supplier_name,
    supplier_contact: d.supplier_contact ?? prev.supplier_contact,
    quoted_item_name: s(resolveLocalizedItemName(d)),
    quoted_unit: s(normalizeUnitLabel(d.quoted_unit)),
    currency:
      d.currency && ['Đ', 'VNĐ', 'DONG', 'VND'].includes(d.currency.trim().toUpperCase())
        ? 'VND'
        : d.currency
          ? d.currency.trim().toUpperCase()
          : prev.currency,
    unit_price: s(d.unit_price),
    moq: s(d.moq),
    tiers: d.price_tiers.map((t) => ({ min_qty: s(t.min_qty), unit_price: s(t.unit_price) })),
    shipping_status: d.shipping_status === 'confirmed' || d.shipping_status === 'included' ? d.shipping_status : 'unconfirmed',
    shipping_fee: s(d.shipping_fee),
    vat_status: d.vat_status === 'confirmed' || d.vat_status === 'included' ? d.vat_status : 'unconfirmed',
    vat_percent: s(d.vat_percent),
    deposit_percent: s(d.deposit_percent),
    deposit_base: d.deposit_base === 'goods_only' || d.deposit_base === 'total_order' ? d.deposit_base : 'unconfirmed',
    delivery_status: d.delivery_status === 'confirmed' ? 'confirmed' : 'unconfirmed',
    estimated_delivery_date: s(d.estimated_delivery_date),
    lead_time_days: s(d.lead_time_days),
    quote_valid_until: s(d.quote_valid_until),
    ambiguities: d.ai_ambiguities,
    flags: d.commercial_risk_flags,
  };
}

const warn = (on: boolean) =>
  on ? 'border-[#F5A623] bg-[#FFF4DB] text-[#8A5A00] focus:border-[#8A5A00]' : '';
const SEV = {
  low: 'bg-[#FFF4DB] text-[#8A5A00] border-[#F5A623]/40',
  medium: 'bg-[#FFF4DB] text-[#8A5A00] border-[#F5A623]',
  high: 'bg-[#FDECEE] text-[#A4202E] border-[#A4202E]/30',
};

export default function QuoteExtractionDrawer({
  open,
  quote,
  defaultBatchId,
  focusField,
  focusReviewQueue = false,
  onClose,
  onSaved,
}: {
  open: boolean;
  quote?: Quote;
  defaultBatchId: string | null;
  focusField?: string | null;
  focusReviewQueue?: boolean;
  onClose: () => void;
  onSaved: (message?: string) => void;
}) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [drawerStep, setDrawerStep] = useState<1 | 2>(1);
  const [showAdvancedBlock, setShowAdvancedBlock] = useState(false);
  const [showAllAmbiguities, setShowAllAmbiguities] = useState(false);
  const [showSourceRefPanel, setShowSourceRefPanel] = useState(false);
  const [openAdvSection, setOpenAdvSection] = useState<'pricing' | 'seller' | 'notes' | null>(null);
  const [docType, setDocType] = useState<DocType>('supplier_quote');
  const [docTypeSelection, setDocTypeSelection] = useState<DocTypeSelection>('auto');
  const [detectedDocType, setDetectedDocType] = useState<DocType | null>(null);
  const [classifyFallback, setClassifyFallback] = useState(false);
  const [classifiedSignature, setClassifiedSignature] = useState<string | null>(null);
  const [showDocTypePicker, setShowDocTypePicker] = useState(false);
  const [showBatchPicker, setShowBatchPicker] = useState(false);
  const [showDirectFields, setShowDirectFields] = useState(false);
  const [confirmedAbnormalFxKey, setConfirmedAbnormalFxKey] = useState<string | null>(null);
  const [inlineFxFocused, setInlineFxFocused] = useState(false);
  const [highlightedField, setHighlightedField] = useState<string | null>(null);
  const [fieldProvenance, setFieldProvenance] = useState<FieldProvenanceMap>({});
  const [promptVersion, setPromptVersion] = useState<string | null>(null);
  const [aiBaseline, setAiBaseline] = useState<Record<string, string | null> | null>(null);
  const [activeSourceRef, setActiveSourceRef] = useState<{ field: string; snippet: string } | null>(null);
  const [rawText, setRawText] = useState('');
  const [sourceLanguage, setSourceLanguage] = useState<string>('');
  const [translatedText, setTranslatedText] = useState('');
  const [showGlossaryTable, setShowGlossaryTable] = useState(false);
  const [batchId, setBatchId] = useState<string>('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [costLines, setCostLines] = useState<DraftCostLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [classifying, setClassifying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [redactorPages, setRedactorPages] = useState<RedactorPageInput[]>([]);
  const [redactedAttachments, setRedactedAttachments] = useState<PreparedAttachment[]>([]);
  const [convertingPdf, setConvertingPdf] = useState(false);
  const [filePiiRedactedConfirmed, setFilePiiRedactedConfirmed] = useState(false);
  const [fileDeclaredNoPii, setFileDeclaredNoPii] = useState(false);
  const [redactorStatus, setRedactorStatus] = useState<DocumentRedactorStatus>({
    boxCount: 0,
    hasFlattenedImage: false,
    isFlattenedStale: false,
  });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string | null>(null);
  const [storedFilePath, setStoredFilePath] = useState<string | null>(null);
  const [freightDualPass, setFreightDualPass] = useState<FreightDualPassComparison | null>(null);
  const [freightDraftRows, setFreightDraftRows] = useState<FreightDraftReviewRow[]>([]);
  const [freightTierValidation, setFreightTierValidation] =
    useState<FreightTierValidationResult | null>(null);
  const [freightCarrierName, setFreightCarrierName] = useState('');
  const [docVerificationSummary, setDocVerificationSummary] = useState<{
    kind: 'invoice' | 'order_screenshot';
    invoiceStatusLabel: string | null;
    invoiceNumber: string | null;
    arithmeticMatched: boolean | null;
    subtotalBeforeTax: number | null;
    taxAmount: number | null;
    statedTotal: number | null;
    missingAppendix: boolean;
    pageIndicator: string | null;
    diffCount: number;
  } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const supplierInputRef = useRef<HTMLInputElement>(null);
  const rawTextareaRef = useRef<HTMLTextAreaElement>(null);
  const reviewQueueRef = useRef<HTMLDivElement>(null);
  const reviewRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const latestFormRef = useRef(form);
  latestFormRef.current = form;
  const latestProvRef = useRef(fieldProvenance);
  latestProvRef.current = fieldProvenance;
  const openedAtRef = useRef<number>(Date.now());
  const batchManuallySelectedRef = useRef<boolean>(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    openedAtRef.current = Date.now();
    batchManuallySelectedRef.current = false;
    setMsg(null);
    setSaveError(null);
    setConfirmDelete(false);
    setDrawerStep(quote || focusReviewQueue || Boolean(focusField) ? 2 : 1);
    setHighlightedField(null);
    setShowAdvancedBlock(false);
    setShowAllAmbiguities(false);
    setShowDocTypePicker(false);
    setShowBatchPicker(false);
    setShowDirectFields(false);
    setConfirmedAbnormalFxKey(null);
    setInlineFxFocused(false);
    setShowSourceRefPanel(false);
    setOpenAdvSection(null);
    setForm(quote ? fromQuote(quote) : EMPTY);
    setDocType(quote?.doc_type ?? 'supplier_quote');
    setDocTypeSelection(quote ? (quote.doc_type ?? 'supplier_quote') : 'auto');
    setDetectedDocType(null);
    setClassifyFallback(false);
    setClassifiedSignature(null);
    setFieldProvenance(autoAcceptDirectProvenance(quote?.field_provenance));
    setPromptVersion(quote?.prompt_version ?? null);
    setAiBaseline(null);
    setActiveSourceRef(null);
    setRawText(quote?.raw_source_text ?? '');
    setSourceLanguage(quote?.source_language ?? '');
    setTranslatedText(quote?.translated_text ?? '');
    setBatchId(quote ? quote.batch_id ?? '' : defaultBatchId ?? '');
    setCostLines([]);
    setFile(null);
    setRedactorPages([]);
    setRedactedAttachments([]);
    setConvertingPdf(false);
    setFilePiiRedactedConfirmed(false);
    setFileDeclaredNoPii(false);
    setRedactorStatus({ boxCount: 0, hasFlattenedImage: false, isFlattenedStale: false });
    setPreviewUrl(null);
    setPreviewMime(null);
    setStoredFilePath(quote?.source_file_path ?? null);
    setFreightDualPass(null);
    setFreightDraftRows([]);
    setFreightTierValidation(null);
    setFreightCarrierName('');
    setDocVerificationSummary(null);
    if (quote?.id) {
      runWithRetry(() =>
        createClient().from('quote_cost_lines').select('*').eq('quote_id', quote.id)
      ).then(({ data }) => {
        if (cancelled || !data) return;
        const loaded = (data as QuoteCostLine[]).map((cl) => ({
          id: cl.id,
          cost_type: cl.cost_type,
          label: cl.label,
          calc_method: cl.calc_method,
          amount: s(cl.amount),
          rate_percent: s(cl.rate_percent),
          currency: cl.currency || 'VND',
          fx_rate: s(cl.fx_rate),
          status: cl.status,
          collect_timing: cl.collect_timing,
          is_from_price: cl.is_from_price,
        }));
        setCostLines(loaded);
      });
    }
    if (quote?.source_file_path) {
      createClient()
        .storage.from('quote-sources')
        .createSignedUrl(quote.source_file_path, 3600)
        .then(({ data }) => {
          if (!cancelled && data) {
            setPreviewUrl(data.signedUrl);
            setPreviewMime(quote.source_file_mime);
          }
        });
    }
    runWithRetry(() =>
      createClient()
        .from('procurement_batches')
        .select('*')
        .order('updated_at', { ascending: false })
    ).then(({ data, error }) => {
      if (cancelled) return;
      if (data) {
        const loadedBatches = data as Batch[];
        setBatches(loadedBatches);
        if (!quote && !batchManuallySelectedRef.current) {
          setBatchId(
            resolveDefaultBatchId({
              isEditingQuote: false,
              defaultBatchId,
              batches: loadedBatches,
            })
          );
        }
      }
      if (error) setSaveError(formatDbError(error));
    });
    return () => {
      cancelled = true;
    };
  }, [open, quote, defaultBatchId, focusField, focusReviewQueue]);

  const { contextSafe } = useGSAP(
    () => {
      if (open) {
        animateDrawerIn(backdropRef.current, panelRef.current);
      }
    },
    { scope: rootRef, dependencies: [open] }
  );

  useEffect(() => {
    if (!open || drawerStep !== 2) return;
    const urlFocus =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('focus')
        : null;
    const explicitFocus = (focusField ?? urlFocus ?? '').trim() || null;
    const shouldFocusQueue = Boolean(focusReviewQueue || explicitFocus || quote);
    if (!shouldFocusQueue) return;

    let clearTimer: ReturnType<typeof setTimeout> | null = null;
    const scrollTimer = setTimeout(() => {
      const { actionItems } = partitionProvenanceQueue(
        latestProvRef.current,
        latestFormRef.current
      );
      const firstUnconfirmed =
        actionItems.find(
          (item) => item.entry.certainty === 'inferred' && item.entry.confirmed_by_user !== true
        )?.field ??
        actionItems[0]?.field ??
        null;
      const targetField = explicitFocus ?? firstUnconfirmed;

      if (targetField && reviewRowRefs.current[targetField]) {
        reviewRowRefs.current[targetField]?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
        setHighlightedField(targetField);
      } else if (targetField && panelRef.current) {
        const directEl = panelRef.current.querySelector<HTMLElement>(
          `[data-field-focus="${CSS.escape(targetField)}"]`
        );
        if (directEl) {
          directEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setHighlightedField(targetField);
        } else if (reviewQueueRef.current) {
          reviewQueueRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else if (reviewQueueRef.current) {
        reviewQueueRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }

      if (targetField) {
        clearTimer = setTimeout(() => setHighlightedField(null), 2000);
      }
    }, 140);

    return () => {
      clearTimeout(scrollTimer);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [open, quote, drawerStep, focusField, focusReviewQueue]);

  const handleClose = contextSafe(() => {
    const hadUnsavedWork =
      !quote && (Boolean(rawText.trim()) || Boolean(file) || Boolean(form.supplier_name.trim()));
    if (hadUnsavedWork) {
      const supabase = createClient();
      supabase.auth.getUser().then(({ data: { user } }) => {
        if (!user) return;
        void recordAnonymousUsageEvent(
          supabase as never,
          {
            eventName: 'quote_drawer_abandoned',
            durationMs: Date.now() - openedAtRef.current,
            metadata: {
              has_file: Boolean(file),
              has_text: Boolean(rawText.trim()),
            },
          },
          (user.user_metadata ?? null) as Record<string, unknown> | null
        );
      });
    }
    animateDrawerOut(backdropRef.current, panelRef.current, onClose);
  });

  if (!open) return null;

  async function pickFile(f: File | null) {
    if (!f) return;
    if (!(f.type.startsWith('image/') || f.type === 'application/pdf')) {
      setMsg({ kind: 'error', text: 'Chỉ nhận ảnh (PNG, JPG, WEBP) hoặc PDF.' });
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      setMsg({ kind: 'error', text: 'Tệp quá lớn (tối đa 10 MB). Hãy tách nhỏ hoặc nén tệp trước.' });
      return;
    }
    setMsg(null);
    setFile(f);
    setRedactorPages([]);
    setRedactedAttachments([]);
    setFilePiiRedactedConfirmed(false);
    setFileDeclaredNoPii(false);
    setRedactorStatus({ boxCount: 0, hasFlattenedImage: false, isFlattenedStale: false });
    setDetectedDocType(null);
    setClassifyFallback(false);
    setClassifiedSignature(null);

    if (f.type === 'application/pdf') {
      setConvertingPdf(true);
      const rendered = await renderPdfFileToBrowserImages(f);
      setConvertingPdf(false);
      if (!rendered.ok) {
        setMsg({ kind: 'error', text: rendered.error });
        setFile(null);
        return;
      }
      setRedactorPages(
        rendered.pages.map((p) => ({ pageIndex: p.pageIndex, dataUrl: p.dataUrl }))
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (dataUrl) {
        setRedactorPages([{ pageIndex: 0, dataUrl }]);
      }
    };
    reader.readAsDataURL(f);
  }

  function clearSelectedFile() {
    setFile(null);
    setRedactorPages([]);
    setRedactedAttachments([]);
    setFilePiiRedactedConfirmed(false);
    setFileDeclaredNoPii(false);
    setRedactorStatus({ boxCount: 0, hasFlattenedImage: false, isFlattenedStale: false });
    setDetectedDocType(null);
    setClassifyFallback(false);
    setClassifiedSignature(null);
    if (!storedFilePath) {
      setPreviewUrl(null);
      setPreviewMime(null);
    }
  }

  async function deleteStoredFileOnRequest() {
    if (!quote?.id || !storedFilePath || busy) return;
    setBusy(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setBusy(false);
      setMsg({ kind: 'error', text: 'Phiên đăng nhập đã hết hạn.' });
      return;
    }
    const res = await deleteOwnedStorageFile(
      supabase as never,
      user.id,
      storedFilePath,
      quote.id
    );
    setBusy(false);
    if (res.error) {
      setMsg({ kind: 'error', text: formatDbError(res.error) });
      return;
    }
    setStoredFilePath(null);
    setPreviewUrl(null);
    setPreviewMime(null);
    setMsg({ kind: 'info', text: 'Đã xóa tệp đã lưu khỏi kho lưu trữ theo yêu cầu.' });
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const detectedGlossary = detectGlossaryTerms(rawText);
  const langHint = detectLanguageAndCurrencyHint(rawText);

  const preview = sanitizePIIBeforeAI(rawText);
  const sanitizedTranslatedText = sanitizePIIBeforeAI(translatedText).sanitizedText;
  const fileRedactionGate = evaluateFileRedactionGate({
    hasFile: Boolean(file),
    hasText: Boolean(rawText.trim()),
    boxCount: redactorStatus.boxCount,
    hasFlattenedImage: redactorStatus.hasFlattenedImage && redactedAttachments.length > 0,
    isFlattenedStale: redactorStatus.isFlattenedStale,
    declaredNoPii: fileDeclaredNoPii,
  });
  const effectiveFileConfirmed =
    !file ||
    (fileRedactionGate.hasFreshRedactedImage && filePiiRedactedConfirmed) ||
    fileRedactionGate.hasValidNoPiiDeclaration;
  const canAnalyzeInput = fileRedactionGate.canAnalyze && effectiveFileConfirmed;
  const consentCheck = validateExtractionInputConsent({
    rawText,
    hasFile: Boolean(file),
    filePiiRedactedConfirmed: effectiveFileConfirmed,
  });

  async function resolveSafeAttachmentForSend(): Promise<PreparedAttachment | null> {
    if (!file) return null;
    if (fileRedactionGate.hasFreshRedactedImage && redactedAttachments.length > 0) {
      return redactedAttachments[0];
    }
    if (fileRedactionGate.hasValidNoPiiDeclaration && redactorPages.length > 0) {
      const flat = await flattenImageWithRedactions({
        sourceDataUrl: redactorPages[0].dataUrl,
        boxes: [],
      });
      return {
        mimeType: flat.mimeType,
        base64: flat.base64,
        redactedInBrowser: true,
        redactionBoxCount: 0,
      };
    }
    return null;
  }

  function viewSourceRef(field: string, snippet: string | null | undefined) {
    if (!snippet) return;
    setActiveSourceRef({ field, snippet });
    const ta = rawTextareaRef.current;
    if (!ta) return;
    const idx = rawText.toLowerCase().indexOf(snippet.toLowerCase());
    ta.focus();
    if (idx >= 0) {
      ta.setSelectionRange(idx, idx + snippet.length);
    }
    ta.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function confirmSingleField(field: string) {
    setFieldProvenance((prev) => {
      const existing = prev[field];
      if (!existing) return prev;
      return {
        ...prev,
        [field]: { ...existing, confirmed_by_user: true },
      };
    });
  }

  async function runAutoClassify(attachmentToSend: PreparedAttachment | null): Promise<DocType | null> {
    const dispatchRes = await dispatchRedactedExtraction({
      rawText,
      docType: 'supplier_quote',
      attachment: attachmentToSend,
      hasFile: Boolean(file),
      isFlattenedStale: redactorStatus.isFlattenedStale,
      declaredNoPii: fileRedactionGate.hasValidNoPiiDeclaration,
      filePiiRedactedConfirmed: effectiveFileConfirmed,
      sendRequest: async (payload) => {
        const res = await fetch('/api/extract-quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, classifyOnly: true }),
        });
        return res.json();
      },
    });
    if (!dispatchRes.ok) return null;
    const json = dispatchRes.response as {
      classification?: { doc_type?: unknown };
      docType?: unknown;
    };
    return extractDocTypeFromApiResponse(json);
  }

  async function analyze(overrideDocType?: DocType) {
    if (!canAnalyzeInput) {
      setMsg({
        kind: 'error',
        text: fileRedactionGate.errorMessage ?? FILE_REDACTION_BLOCK_MESSAGE,
      });
      return;
    }

    const check = validateExtractionInputConsent({
      rawText,
      hasFile: Boolean(file),
      filePiiRedactedConfirmed: effectiveFileConfirmed,
    });
    if (!check.allowed) {
      setMsg({ kind: 'error', text: check.error ?? FILE_REDACTION_BLOCK_MESSAGE });
      return;
    }

    setBusy(true);
    setAnalyzing(true);
    setMsg(null);
    try {
      const selectedBatch = batches.find((b) => b.id === batchId);
      const attachmentToSend = await resolveSafeAttachmentForSend();
      if (file && !attachmentToSend) {
        setMsg({
          kind: 'error',
          text: FILE_REDACTION_BLOCK_MESSAGE,
        });
        setClassifying(false);
        setAnalyzing(false);
        setBusy(false);
        return;
      }
      const currentSig = buildExtractionInputSignature(rawText, attachmentToSend?.base64 ?? null);
      const willClassify =
        !overrideDocType &&
        docTypeSelection === 'auto' &&
        !(detectedDocType && classifiedSignature === currentSig);

      if (willClassify) setClassifying(true);
      const detectRes = await resolveDocTypeForExtraction({
        selection: docTypeSelection,
        overrideDocType,
        cachedSignature: classifiedSignature,
        currentSignature: currentSig,
        cachedDetectedDocType: detectedDocType,
        runClassifyOnly: () => runAutoClassify(attachmentToSend),
      });
      if (willClassify) setClassifying(false);

      const effectiveDocType = detectRes.docType;
      setDocType(effectiveDocType);
      if (!overrideDocType && docTypeSelection === 'auto') {
        setDetectedDocType(effectiveDocType);
        setClassifyFallback(detectRes.fellBackToDefault);
        setClassifiedSignature(currentSig);
      }

      const dispatchRes = await dispatchRedactedExtraction({
        rawText,
        docType: effectiveDocType,
        batchUnitLabel: selectedBatch?.unit_label ?? null,
        attachment: attachmentToSend,
        hasFile: Boolean(file),
        isFlattenedStale: redactorStatus.isFlattenedStale,
        declaredNoPii: fileRedactionGate.hasValidNoPiiDeclaration,
        filePiiRedactedConfirmed: effectiveFileConfirmed,
        sendRequest: async (payload) => {
          const res = await fetch('/api/extract-quote', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...payload,
              uploadedPageCount: file
                ? Math.max(1, redactedAttachments.length || redactorPages.length)
                : 1,
            }),
          });
          return res.json();
        },
      });
      if (!dispatchRes.ok) {
        setMsg({ kind: 'error', text: dispatchRes.error });
        setClassifying(false);
        setAnalyzing(false);
        setBusy(false);
        return;
      }
      const json = dispatchRes.response as {
        error?: string;
        docType?: unknown;
        classification?: { doc_type?: unknown };
        promptVersion?: string | null;
        pass2Error?: string | null;
        passDiffs?: { diffs?: unknown[] } | null;
        masked?: { phone: number; email: number; bank: number };
        freightData?: FreightTextExtractionOutput;
        freightDualPass?: FreightDualPassComparison | null;
        tierValidation?: FreightTierValidationResult | null;
        invoiceData?: InvoiceExtractionOutput;
        orderData?: OrderScreenshotExtractionOutput;
        validation?: {
          invoiceStatusLabel?: string | null;
          arithmeticMatched?: boolean | null;
          missingAppendix?: boolean;
        };
        normalizedCostLines?: Array<{
          cost_type: DraftCostLine['cost_type'];
          label: string;
          amount: number | null;
          status: DraftCostLine['status'];
        }>;
        data?: ExtractQuoteWithProvenance;
      };
      const returnedDocType = extractDocTypeFromApiResponse(json);
      if (returnedDocType && !overrideDocType && docTypeSelection === 'auto') {
        setDocType(returnedDocType);
        setDetectedDocType(returnedDocType);
        setClassifiedSignature(currentSig);
      }
      if (json.freightData) {
        setPromptVersion(json.promptVersion ?? null);
        const carrier = json.freightData.carrier_name ?? '';
        setFreightCarrierName(carrier);
        const comparison = (json.freightDualPass as FreightDualPassComparison | null) ?? null;
        setFreightDualPass(comparison);
        const initialDraftRows: FreightDraftReviewRow[] = comparison
          ? comparison.draftRows
          : (json.freightData.lines ?? []).map((line: FreightDraftReviewRow['resolved'], idx: number) => ({
              rowIndex: idx,
              defaultStatus: 'draft' as const,
              pass1Row: line,
              pass2Row: null,
              differingFields: [],
              selectedSource: 'pass1' as const,
              resolved: line,
            }));
        setFreightDraftRows(initialDraftRows);
        setFreightTierValidation(
          (json.tierValidation as FreightTierValidationResult | null) ??
            validateFreightRateTiers(
              initialDraftRows.map((r) => ({
                carrier_name: carrier || 'Chưa rõ hãng VC',
                destination: r.resolved.destination,
                tier_basis: r.resolved.tier_basis,
                min_value: r.resolved.min_value,
                max_value: r.resolved.max_value,
                boundary_rule: r.resolved.boundary_rule,
                volumetric_divisor: r.resolved.volumetric_divisor,
                unit_rate: r.resolved.unit_rate,
              }))
            )
        );
        const freight = json.freightData;
        if (freight.source_language) setSourceLanguage(freight.source_language);
        if (freight.translated_text) setTranslatedText(sanitizePIIBeforeAI(freight.translated_text).sanitizedText);
        setForm((f) => ({
          ...f,
          supplier_name: freight.carrier_name ?? f.supplier_name,
          ambiguities: freight.ai_ambiguities ?? [],
          flags: freight.commercial_risk_flags ?? [],
        }));
        const diffCount = comparison?.diffs.length ?? 0;
        setMsg({
          kind: diffCount > 0 || json.pass2Error ? 'error' : 'info',
          text: json.pass2Error
            ? `Đã đọc ${initialDraftRows.length} dòng cước (chưa kiểm tra lại được lần 2). Bảng lưu ở dạng nháp.`
            : diffCount > 0
            ? `Đã đọc 2 lần (${initialDraftRows.length} dòng), có ${diffCount} ô khác nhau được tô màu để bạn chọn lại.`
            : `Đã đọc 2 lần (${initialDraftRows.length} dòng khớp nhau). Kiểm tra lại rồi lưu nháp.`,
        });
        setDrawerStep(2);
      } else if (json.invoiceData) {
        const inv = json.invoiceData;
        const val = json.validation ?? {};
        setPromptVersion(json.promptVersion ?? null);
        if (inv.source_language) setSourceLanguage(inv.source_language);
        if (inv.translated_text) setTranslatedText(sanitizePIIBeforeAI(inv.translated_text).sanitizedText);
        const provMap: FieldProvenanceMap = {};
        for (const entry of inv.field_entries ?? []) {
          provMap[entry.field] = {
            source_ref: entry.source_ref ?? null,
            certainty: entry.certainty,
            confirmed_by_user: entry.certainty === 'direct',
          };
        }
        setFieldProvenance(autoAcceptDirectProvenance(provMap));
        setDocVerificationSummary({
          kind: 'invoice',
          invoiceStatusLabel: val.invoiceStatusLabel ?? inv.invoice_status_label ?? null,
          invoiceNumber: inv.invoice_number ?? null,
          arithmeticMatched: typeof val.arithmeticMatched === 'boolean' ? val.arithmeticMatched : null,
          subtotalBeforeTax: inv.subtotal_before_tax ?? null,
          taxAmount: inv.tax_amount ?? null,
          statedTotal: inv.stated_total ?? null,
          missingAppendix: val.missingAppendix === true,
          pageIndicator: inv.page_indicator ?? null,
          diffCount: json.passDiffs?.diffs?.length ?? 0,
        });
        if (Array.isArray(json.normalizedCostLines)) {
          setCostLines(
            json.normalizedCostLines.map(
              (
                line: {
                  cost_type: DraftCostLine['cost_type'];
                  label: string;
                  amount: number | null;
                  status: DraftCostLine['status'];
                },
                idx: number
              ) => ({
                id: `inv-line-${idx}-${Date.now()}`,
                cost_type: line.cost_type,
                label: line.label,
                calc_method: 'fixed_total',
                amount: line.amount !== null ? String(line.amount) : '',
                rate_percent: '',
                currency: inv.currency || 'VND',
                fx_rate: '',
                status: line.status,
                collect_timing: 'upfront',
                is_from_price: false,
              })
            )
          );
        }
        setForm((f) => ({
          ...f,
          supplier_name: inv.supplier_name ?? f.supplier_name,
          currency: inv.currency || f.currency,
          vat_percent: inv.vat_percent !== null && inv.vat_percent !== undefined ? String(inv.vat_percent) : f.vat_percent,
          vat_status: inv.vat_percent !== null && inv.vat_percent !== undefined ? 'confirmed' : f.vat_status,
          ambiguities: inv.ai_ambiguities ?? [],
          flags: inv.commercial_risk_flags ?? [],
        }));
        setMsg({
          kind: val.arithmeticMatched === false || val.missingAppendix ? 'error' : 'info',
          text:
            val.arithmeticMatched === false
              ? 'Tổng tiền hàng + thuế không khớp tổng trên hóa đơn. Hãy đối chiếu trực tiếp ảnh hóa đơn.'
              : val.missingAppendix
              ? 'Phát hiện hóa đơn nhiều trang (thiếu phụ lục). Vui lòng tải thêm các trang còn lại.'
              : 'Đã bóc tách hóa đơn qua 2 lượt và giữ nguyên các dòng đã nằm trong tổng để không cộng đúp.',
        });
        setDrawerStep(2);
      } else if (json.orderData) {
        const ord = json.orderData;
        const val = json.validation ?? {};
        setPromptVersion(json.promptVersion ?? null);
        if (ord.source_language) setSourceLanguage(ord.source_language);
        if (ord.translated_text) setTranslatedText(sanitizePIIBeforeAI(ord.translated_text).sanitizedText);
        const provMap: FieldProvenanceMap = {};
        for (const entry of ord.field_entries ?? []) {
          provMap[entry.field] = {
            source_ref: entry.source_ref ?? null,
            certainty: entry.certainty,
            confirmed_by_user: entry.certainty === 'direct',
          };
        }
        setFieldProvenance(autoAcceptDirectProvenance(provMap));
        setDocVerificationSummary({
          kind: 'order_screenshot',
          invoiceStatusLabel: ord.order_status ?? null,
          invoiceNumber: null,
          arithmeticMatched: null,
          subtotalBeforeTax: ord.subtotal_before_tax ?? null,
          taxAmount: ord.tax_amount ?? null,
          statedTotal: ord.stated_total ?? null,
          missingAppendix: val.missingAppendix === true,
          pageIndicator: ord.page_indicator ?? null,
          diffCount: json.passDiffs?.diffs?.length ?? 0,
        });
        if (Array.isArray(json.normalizedCostLines)) {
          setCostLines(
            json.normalizedCostLines.map(
              (
                line: {
                  cost_type: DraftCostLine['cost_type'];
                  label: string;
                  amount: number | null;
                  status: DraftCostLine['status'];
                },
                idx: number
              ) => ({
                id: `ord-line-${idx}-${Date.now()}`,
                cost_type: line.cost_type,
                label: line.label,
                calc_method: 'fixed_total',
                amount: line.amount !== null ? String(line.amount) : '',
                rate_percent: '',
                currency: ord.currency || 'VND',
                fx_rate: '',
                status: line.status,
                collect_timing: 'upfront',
                is_from_price: false,
              })
            )
          );
        }
        setForm((f) => ({
          ...f,
          supplier_name: ord.platform_or_supplier ?? f.supplier_name,
          quoted_item_name: ord.item_summary ?? f.quoted_item_name,
          currency: ord.currency || f.currency,
          unit_price: ord.unit_price !== null && ord.unit_price !== undefined ? String(ord.unit_price) : f.unit_price,
          shipping_fee: ord.shipping_fee !== null && ord.shipping_fee !== undefined ? String(ord.shipping_fee) : f.shipping_fee,
          shipping_status: ord.shipping_fee !== null && ord.shipping_fee !== undefined ? 'confirmed' : f.shipping_status,
          ambiguities: ord.ai_ambiguities ?? [],
          flags: ord.commercial_risk_flags ?? [],
        }));
        setMsg({
          kind: val.missingAppendix ? 'error' : 'info',
          text: val.missingAppendix
            ? 'Ảnh đơn hàng có thể còn trang khác (thiếu phụ lục). Vùng đã che được để trống.'
            : 'Đã đọc ảnh chụp đơn hàng sau bước che PII. Mọi vùng đã che được giữ null để không đoán.',
        });
        setDrawerStep(2);
      } else if (json.data) {
        const extracted = json.data as ExtractQuoteWithProvenance;
        setForm((f) => fromAI(f, extracted));
        setFieldProvenance(autoAcceptDirectProvenance(extracted.field_provenance));
        setShowDirectFields(false);
        setShowAdvancedBlock(false);
        setPromptVersion(json.promptVersion ?? null);
        if (extracted.source_language) setSourceLanguage(extracted.source_language);
        if (extracted.translated_text) setTranslatedText(sanitizePIIBeforeAI(extracted.translated_text).sanitizedText);
        setAiBaseline({
          unit_price: s(extracted.unit_price),
          moq: s(extracted.moq),
          shipping_fee: s(extracted.shipping_fee),
          vat_percent: s(extracted.vat_percent),
          deposit_percent: s(extracted.deposit_percent),
          estimated_delivery_date: s(extracted.estimated_delivery_date),
          quoted_unit: s(extracted.quoted_unit),
          currency: extracted.currency ?? 'VND',
        });
        const fallbackSuffix = detectRes.fellBackToDefault
          ? ' (Chưa tự nhận diện được loại tài liệu nên mặc định Báo giá hàng hóa — bạn có thể bấm Đổi loại.)'
          : '';
        setMsg({
          kind: 'info',
          text: `AI đã tách xong. Kiểm tra các mục cần duyệt bên dưới. Đã che ${json.masked?.phone ?? 0} SĐT, ${json.masked?.email ?? 0} email, ${json.masked?.bank ?? 0} số tài khoản.${fallbackSuffix}`,
        });
        setDrawerStep(2);
      } else {
        setMsg({ kind: 'error', text: json.error ?? 'Không phân tích được. Hãy nhập thủ công bên phải.' });
      }
    } catch {
      setMsg({ kind: 'error', text: 'Không kết nối được AI. Hãy nhập thủ công bên phải.' });
    }
    setClassifying(false);
    setAnalyzing(false);
    setBusy(false);
  }

  async function save(reviewed: boolean) {
    if (saving || busy) return;
    setSaveError(null);
    if (!form.supplier_name.trim()) {
      const errText = 'Hãy nhập tên nhà cung cấp ở mục "Nhà cung cấp *" trước khi lưu.';
      setMsg({ kind: 'error', text: errText });
      setSaveError(errText);
      setDrawerStep(2);
      setTimeout(() => {
        supplierInputRef.current?.focus();
        supplierInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
      return;
    }
    if (file && !canAnalyzeInput) {
      const errText = FILE_REDACTION_BLOCK_MESSAGE;
      setMsg({ kind: 'error', text: errText });
      setSaveError(errText);
      setDrawerStep(1);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const errText = 'Mất kết nối mạng. Kiểm tra mạng rồi thử lưu lại.';
      setMsg({ kind: 'error', text: errText });
      setSaveError(errText);
      return;
    }
    setBusy(true);
    setSaving(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
        error: userErr,
      } = await supabase.auth.getUser();
      if (userErr && /fetch|network|offline|failed/i.test(userErr.message)) {
        const errText = 'Không thể kết nối máy chủ để lưu báo giá. Hãy kiểm tra mạng và thử lại.';
        setMsg({ kind: 'error', text: errText });
        setSaveError(errText);
        return;
      }
      if (!user) {
        const errText = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
        setMsg({ kind: 'error', text: errText });
        setSaveError(errText);
        return;
      }
      let filePath = storedFilePath;
      let fileMime = quote?.source_file_mime ?? null;
      if (file) {
        const firstRedacted = await resolveSafeAttachmentForSend();
        if (!firstRedacted) {
          const errText = FILE_REDACTION_BLOCK_MESSAGE;
          setMsg({ kind: 'error', text: errText });
          setSaveError(errText);
          setDrawerStep(1);
          return;
        }
        const bin = atob(firstRedacted.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: firstRedacted.mimeType });

        const path = `${user.id}/${crypto.randomUUID()}-redacted.png`;
        const up = await supabase.storage
          .from('quote-sources')
          .upload(path, blob, { contentType: firstRedacted.mimeType });
        if (up.error) {
          const errText = `Không tải được tệp đã che: ${up.error.message}`;
          setMsg({ kind: 'error', text: errText });
          setSaveError(errText);
          return;
        }
        if (storedFilePath) {
          await supabase.storage.from('quote-sources').remove([storedFilePath]);
        }
        filePath = path;
        fileMime = firstRedacted.mimeType;
      }
      const clampPct = (v: number | null) => (v === null ? null : Math.min(100, Math.max(0, v)));
      const nonNeg = (v: number | null) => (v === null ? null : Math.max(0, v));
      const rawConversionFactor = num(form.conversion_factor);
      if (rawConversionFactor !== null && (rawConversionFactor < 0 || (reviewed && rawConversionFactor === 0))) {
        const errText = 'Hệ số quy đổi về ĐVT đợt phải lớn hơn 0 (hoặc để trống nếu cùng đơn vị).';
        setMsg({ kind: 'error', text: errText });
        setSaveError(errText);
        setDrawerStep(2);
        setShowAdvancedBlock(true);
        setOpenAdvSection('pricing');
        return;
      }
      const conversionFactor =
        rawConversionFactor !== null && rawConversionFactor > 0 ? rawConversionFactor : null;

      const rawFxRate = form.currency !== 'VND' ? num(form.fx_rate) : null;
      if (rawFxRate !== null && (rawFxRate < 0 || (reviewed && rawFxRate === 0))) {
        const errText = `Tỷ giá quy đổi ${form.currency} → VND phải lớn hơn 0.`;
        setMsg({ kind: 'error', text: errText });
        setSaveError(errText);
        setDrawerStep(2);
        return;
      }
      const saveAbnormalCheck = checkAbnormalFxRate(form.currency, rawFxRate);
      const saveAbnormalKey =
        saveAbnormalCheck.isAbnormal && rawFxRate !== null
          ? `${form.currency.trim().toUpperCase()}:${rawFxRate}`
          : null;
      const isSaveAbnormalUnconfirmed =
        saveAbnormalCheck.isAbnormal &&
        saveAbnormalKey !== null &&
        confirmedAbnormalFxKey !== saveAbnormalKey;
      if (isSaveAbnormalUnconfirmed && reviewed) {
        const errText =
          saveAbnormalCheck.message ??
          'Tỷ giá có vẻ bất thường. Vui lòng kiểm tra lại hoặc xác nhận trước khi lưu.';
        setMsg({ kind: 'error', text: errText });
        setSaveError(errText);
        setDrawerStep(2);
        return;
      }
      const safeFxRate =
        !isSaveAbnormalUnconfirmed && rawFxRate !== null && rawFxRate > 0 ? rawFxRate : null;

      const moq = num(form.moq);
      const lead = num(form.lead_time_days);
      const shippingStatus: Conf =
        form.shipping_status === 'confirmed' || form.shipping_status === 'included' ? form.shipping_status : 'unconfirmed';
      const vatStatus: Conf =
        form.vat_status === 'confirmed' || form.vat_status === 'included' ? form.vat_status : 'unconfirmed';
      const depositBase: 'goods_only' | 'total_order' | 'unconfirmed' =
        form.deposit_base === 'goods_only' || form.deposit_base === 'total_order' ? form.deposit_base : 'unconfirmed';
      const deliveryStatus: 'confirmed' | 'unconfirmed' =
        form.delivery_status === 'confirmed' ? 'confirmed' : 'unconfirmed';

      const { sourceRefRecord, persistedProvenance, hasUnconfirmedInferred } =
        buildPersistedProvenance(fieldProvenance);

      const payeeCheck = sanitizePayeeNameWithoutBankAccount(form.payee_name);
      if (payeeCheck.rejectedBankAccount) {
        const errText = payeeCheck.error ?? 'Không nhập số tài khoản vào tên bên nhận tiền.';
        setMsg({ kind: 'error', text: errText });
        setSaveError(errText);
        setSaving(false);
        setBusy(false);
        return;
      }

      const savedSupplierName = form.supplier_name.trim();
      const savedSourceType: 'text' | 'file' | 'manual' = filePath
        ? 'file'
        : rawText.trim()
          ? 'text'
          : 'manual';

      const saveRes = await saveQuoteRecord(
        supabase as never,
        user.id,
        {
          batch_id: batchId || null,
          doc_type: docType,
          supplier_name: savedSupplierName,
          supplier_contact: form.supplier_contact || null,
          seller_type: form.seller_type,
          payee_name: payeeCheck.payeeName,
          inspection_plan: form.inspection_plan || null,
          source_type: savedSourceType,
          raw_source_text: rawText || null,
          source_language:
            sourceLanguage || (langHint.detectedLanguage !== 'unknown' ? langHint.detectedLanguage : null),
          translated_text: translatedText || null,
          pii_masked_before_ai: true,
          source_file_path: filePath,
          source_file_mime: fileMime,
          source_ref: sourceRefRecord,
          field_provenance: persistedProvenance,
          prompt_version: promptVersion,
          quoted_item_name: form.quoted_item_name || null,
          quoted_unit: normalizeUnitLabel(form.quoted_unit),
          conversion_factor: conversionFactor,
          currency: form.currency || 'VND',
          fx_rate: safeFxRate,
          fx_rate_date: form.currency !== 'VND' ? form.fx_rate_date || null : null,
          fx_rate_source: form.currency !== 'VND' ? form.fx_rate_source.trim() || null : null,
          price_basis: form.price_basis,
          unit_price: nonNeg(num(form.unit_price)),
          moq: moq !== null && moq >= 1 ? Math.floor(moq) : null,
          price_tiers: form.tiers
            .map((t) => ({ min_qty: num(t.min_qty), unit_price: num(t.unit_price) }))
            .filter(
              (t): t is { min_qty: number; unit_price: number } =>
                t.min_qty !== null && t.min_qty >= 1 && t.unit_price !== null && t.unit_price >= 0
            )
            .map((t) => ({ min_qty: Math.floor(t.min_qty), unit_price: t.unit_price })),
          shipping_status: shippingStatus,
          shipping_fee: shippingStatus === 'confirmed' ? nonNeg(num(form.shipping_fee)) : null,
          vat_status: vatStatus,
          vat_percent: vatStatus === 'confirmed' ? clampPct(num(form.vat_percent)) : null,
          deposit_percent: clampPct(num(form.deposit_percent)),
          deposit_base: depositBase,
          deposit_variants: form.deposit_variants
            .filter((v) => v.deposit_percent.trim() !== '')
            .map((v, idx) => ({
              id: v.id || `var-${idx + 1}`,
              label: v.label.trim() || undefined,
              depositPercent: clampPct(num(v.deposit_percent)),
              depositBase: v.deposit_base,
              buyingAgentFeePercent: clampPct(num(v.agent_fee_percent)),
              collectAgentFeeUpfront: v.collect_upfront,
            })),
          delivery_status: deliveryStatus,
          estimated_delivery_date: form.estimated_delivery_date || null,
          lead_time_days: lead !== null ? Math.max(0, Math.round(lead)) : null,
          quote_valid_until: form.quote_valid_until || null,
          ai_ambiguities: form.ambiguities,
          commercial_risk_flags: form.flags,
          user_notes: form.user_notes || null,
          is_reviewed_by_user: reviewed && !hasUnconfirmedInferred,
        },
        quote?.id
      );
      const { error } = saveRes;
      if (error) {
        const errText = formatDbError(error);
        setMsg({ kind: 'error', text: errText });
        setSaveError(errText);
      } else {
        const savedQuoteId = (saveRes.data as { id?: string } | null)?.id ?? quote?.id;
        if (savedQuoteId) {
          await supabase.from('quote_cost_lines').delete().eq('quote_id', savedQuoteId);
          const validCostRows = costLines
            .filter((cl) => cl.label.trim() !== '')
            .map((cl) => ({
              user_id: user.id,
              quote_id: savedQuoteId,
              cost_type: cl.cost_type,
              label: cl.label.trim(),
              calc_method: cl.calc_method,
              amount: nonNeg(num(cl.amount)),
              rate_percent: clampPct(num(cl.rate_percent)),
              currency: cl.currency || 'VND',
              fx_rate: num(cl.fx_rate),
              status: cl.status,
              collect_timing: cl.collect_timing,
              is_from_price: cl.is_from_price,
              certainty: 'direct' as const,
            }));
          if (validCostRows.length > 0) {
            await supabase.from('quote_cost_lines').insert(validCostRows);
          }
        }
        if (aiBaseline) {
          const currentVals: Record<string, string> = {
            unit_price: form.unit_price,
            moq: form.moq,
            shipping_fee: form.shipping_fee,
            vat_percent: form.vat_percent,
            deposit_percent: form.deposit_percent,
            estimated_delivery_date: form.estimated_delivery_date,
            quoted_unit: form.quoted_unit,
            currency: form.currency,
          };
          const corrections = Object.keys(currentVals).map((fKey) => ({
            docType,
            promptVersion,
            fieldName: fKey,
            aiValue: aiBaseline[fKey] ?? null,
            aiCertainty: fieldProvenance[fKey]?.certainty ?? 'missing',
            userValue: currentVals[fKey] || null,
          }));
          void recordAnonymousFieldCorrections(
            supabase as never,
            corrections,
            (user.user_metadata ?? null) as Record<string, unknown> | null
          );
        }
        void recordAnonymousUsageEvent(
          supabase as never,
          {
            eventName: quote ? 'quote_updated' : 'quote_saved',
            durationMs: Date.now() - openedAtRef.current,
            metadata: {
              source_type: savedSourceType,
              reviewed,
              assigned_to_batch: Boolean(batchId),
            },
          },
          (user.user_metadata ?? null) as Record<string, unknown> | null
        );
        const targetLabel = batchId ? 'vào đợt nhập' : 'vào hộp chờ';
        onSaved(quote ? `Đã cập nhật báo giá của ${savedSupplierName}.` : `Đã lưu báo giá của ${savedSupplierName} ${targetLabel}.`);
      }
    } catch {
      const errText = 'Mất kết nối hoặc lỗi xử lý khi lưu báo giá. Hãy thử lại.';
      setMsg({ kind: 'error', text: errText });
      setSaveError(errText);
    } finally {
      setSaving(false);
      setBusy(false);
    }
  }

  async function handleUnassignExisting() {
    if (!quote || busy) return;
    setBusy(true);
    setSaveError(null);
    const parentBatch = batches.find((b) => b.id === quote.batch_id) ?? null;
    const { error } = await runWithRetry(() =>
      unassignQuoteToInbox(createClient() as never, quote, parentBatch)
    );
    setBusy(false);
    if (error) {
      setSaveError(formatDbError(error));
      return;
    }
    onSaved(`Đã gỡ báo giá của ${quote.supplier_name} về hộp chờ.`);
  }

  async function handleDeleteExisting() {
    if (!quote || busy) return;
    setBusy(true);
    setSaveError(null);
    const parentBatch = batches.find((b) => b.id === quote.batch_id) ?? null;
    const { error } = await runWithRetry(() =>
      deleteQuoteAndSourceFile(createClient() as never, quote, parentBatch)
    );
    setBusy(false);
    if (error) {
      setSaveError(formatDbError(error));
      return;
    }
    onSaved(`Đã xóa báo giá của ${quote.supplier_name}.`);
  }


  const step1Done = Boolean(rawText.trim() || file || storedFilePath || quote);
  const selectedBatchObj = batches.find((b) => b.id === batchId) ?? null;
  const destinationLabel = !batchId
    ? 'Hộp chờ'
    : selectedBatchObj
      ? selectedBatchObj.title
      : 'Đợt đang mở';

  function triggerBackgroundAutoClassify(
    attachment: PreparedAttachment,
    piiConfirmed: boolean
  ) {
    if (
      docTypeSelection !== 'auto' ||
      busy ||
      !piiConfirmed ||
      !attachment.redactedInBrowser ||
      (attachment.redactionBoxCount ?? 0) <= 0
    ) {
      return;
    }
    const sig = buildExtractionInputSignature(rawText, attachment.base64);
    if (classifiedSignature === sig && detectedDocType) return;
    setBusy(true);
    setClassifying(true);
    void resolveDocTypeForExtraction({
      selection: 'auto',
      cachedSignature: classifiedSignature,
      currentSignature: sig,
      cachedDetectedDocType: detectedDocType,
      runClassifyOnly: async () => {
        const dispatchRes = await dispatchRedactedExtraction({
          rawText,
          docType: 'supplier_quote',
          attachment,
          hasFile: true,
          isFlattenedStale: false,
          declaredNoPii: false,
          filePiiRedactedConfirmed: piiConfirmed,
          sendRequest: async (payload) => {
            const res = await fetch('/api/extract-quote', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...payload, classifyOnly: true }),
            });
            return res.json();
          },
        });
        if (!dispatchRes.ok) return null;
        return extractDocTypeFromApiResponse(
          dispatchRes.response as { classification?: { doc_type?: unknown }; docType?: unknown }
        );
      },
    })
      .then((res) => {
        setDocType(res.docType);
        setDetectedDocType(res.docType);
        setClassifyFallback(res.fellBackToDefault);
        setClassifiedSignature(sig);
      })
      .finally(() => {
        setClassifying(false);
        setBusy(false);
      });
  }

  function handleDocTypeSelectChange(nextVal: DocTypeSelection) {
    setDocTypeSelection(nextVal);
    if (nextVal === 'auto') {
      setDetectedDocType(null);
      setClassifyFallback(false);
      setClassifiedSignature(null);
    } else {
      setDocType(nextVal);
      setDetectedDocType(null);
      setClassifyFallback(false);
    }
  }

  function renderMetaBar(showReanalyzeAction: boolean) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#E7EEF9] bg-[#F8FAFE] px-3 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-1.5 text-[#475569]">
            <span className="truncate">
              Sẽ lưu vào: <b className="text-[#0B1321]">{destinationLabel}</b>
            </span>
            <button
              type="button"
              onClick={() => setShowBatchPicker((v) => !v)}
              className="shrink-0 font-semibold text-[#0B47CF] hover:underline"
            >
              · {showBatchPicker ? 'Ẩn' : 'Đổi'}
            </button>
          </div>

          <button
            type="button"
            data-tour="quote-doctype-chip"
            onClick={() => setShowDocTypePicker((v) => !v)}
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#DCE6F5] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#475569] transition-colors hover:border-[#6BA3F5] hover:text-[#0B47CF]"
          >
            {classifying ? (
              <>
                <Loader2 size={12} className="animate-spin text-[#0B47CF]" />
                <span>Đang nhận diện...</span>
              </>
            ) : docTypeSelection === 'auto' && detectedDocType ? (
              <>
                <span className="truncate">
                  Đã nhận diện:{' '}
                  <b className="text-[#0B1321]">{getDocTypeShortLabel(detectedDocType)}</b>
                </span>
                <span className="shrink-0 text-[#0B47CF]">
                  · {showDocTypePicker ? 'Ẩn' : 'Đổi loại'}
                </span>
              </>
            ) : docTypeSelection === 'auto' ? (
              <>
                <span>
                  Loại: <b className="text-[#0B1321]">Tự nhận diện</b>
                </span>
                <span className="shrink-0 text-[#0B47CF]">
                  · {showDocTypePicker ? 'Ẩn' : 'Đổi loại'}
                </span>
              </>
            ) : (
              <>
                <span className="truncate">
                  Loại: <b className="text-[#0B1321]">{getDocTypeShortLabel(docTypeSelection)}</b>
                </span>
                <span className="shrink-0 text-[#0B47CF]">
                  · {showDocTypePicker ? 'Ẩn' : 'Đổi loại'}
                </span>
              </>
            )}
          </button>
        </div>

        {showBatchPicker && (
          <div className="rounded-[12px] border border-[#E7EEF9] bg-[#F8FAFE] p-3">
            <label className="label">Chọn đợt nhập để lưu báo giá</label>
            <select
              className="input bg-white text-xs sm:text-sm"
              value={batchId}
              onChange={(e) => {
                batchManuallySelectedRef.current = true;
                setBatchId(e.target.value);
              }}
            >
              <option value="">Hộp chờ (lưu tạm)</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {showDocTypePicker && (
          <div className="rounded-[12px] border border-[#E7EEF9] bg-[#F8FAFE] p-3">
            <label className="label flex items-center">
              <span>Loại tài liệu để AI đọc đúng mẫu</span>
              <TermHelpTip
                term="Loại tài liệu"
                meaning="Mặc định AI tự nhận diện loại tài liệu khi bóc tách. Bạn có thể chọn tay khi cần đọc theo mẫu riêng."
              />
            </label>
            <div className="flex gap-1.5">
              <select
                className="input bg-white text-xs sm:text-sm"
                value={docTypeSelection}
                onChange={(e) => handleDocTypeSelectChange(e.target.value as DocTypeSelection)}
              >
                <option value="auto">Tự nhận diện</option>
                {DOC_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {showReanalyzeAction && docTypeSelection !== 'auto' && consentCheck.allowed && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => analyze(docTypeSelection)}
                  className="btn-ghost shrink-0 bg-white px-3 text-xs font-semibold text-[#0B47CF]"
                >
                  Bóc tách lại
                </button>
              )}
            </div>
            {classifyFallback && docTypeSelection === 'auto' && (
              <p className="mt-1.5 text-[11px] text-[#8A5A00]">
                Tự nhận diện gặp sự cố nên đang tạm dùng Báo giá hàng hóa. Bạn có thể chọn lại loại ở trên.
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  const parsedFxRate = form.currency !== 'VND' ? num(form.fx_rate) : null;
  const abnormalFxCheck = checkAbnormalFxRate(form.currency, parsedFxRate);
  const abnormalFxKey =
    abnormalFxCheck.isAbnormal && parsedFxRate !== null
      ? `${form.currency.trim().toUpperCase()}:${parsedFxRate}`
      : null;
  const isAbnormalFxUnconfirmed =
    abnormalFxCheck.isAbnormal &&
    abnormalFxKey !== null &&
    confirmedAbnormalFxKey !== abnormalFxKey;
  const effectiveFxRate = isAbnormalFxUnconfirmed ? null : parsedFxRate;

  const { actionItems: reviewActionItems, directItems: reviewDirectItems } =
    partitionProvenanceQueue(fieldProvenance, form, {
      keepSyntheticFxRate: inlineFxFocused || isAbnormalFxUnconfirmed,
      abnormalFxConfirmed: abnormalFxCheck.isAbnormal && !isAbnormalFxUnconfirmed,
    });
  const blockingCostWarnings = getBlockingCostFieldWarnings(form, fieldProvenance, {
    abnormalFxUnconfirmed: isAbnormalFxUnconfirmed,
  });

  function renderAbnormalFxWarning(compact = false) {
    if (!abnormalFxCheck.isAbnormal || !abnormalFxCheck.message) return null;
    return (
      <div
        role="alert"
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F5D487] bg-[#FFFBEB] text-[#8A5A00] ${
          compact ? 'mt-1 px-2 py-1.5 text-[11px]' : 'px-2.5 py-2 text-xs'
        }`}
      >
        <span>{abnormalFxCheck.message}</span>
        {isAbnormalFxUnconfirmed ? (
          <button
            type="button"
            onClick={() => setConfirmedAbnormalFxKey(abnormalFxKey)}
            className="shrink-0 rounded-md border border-[#E5B85C] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#8A5A00] hover:bg-[#FEF3C7]"
          >
            Xác nhận đúng tỷ giá này
          </button>
        ) : (
          <span className="shrink-0 text-[11px] font-semibold text-[#15803D]">
            Đã xác nhận
          </span>
        )}
      </div>
    );
  }

  function renderInlineQueueEditor(fieldKey: string) {
    const compactCls = 'input min-h-[32px] bg-white px-2 py-1 text-xs';
    switch (fieldKey) {
      case 'unit_price':
        return (
          <div className="flex items-center gap-1">
            <MoneyInput
              aria-label="Đơn giá"
              className={`${compactCls} num w-28 sm:w-32`}
              placeholder="Nhập đơn giá"
              value={form.unit_price}
              onValueChange={(val) => set('unit_price', val)}
            />
            <span className="text-[11px] font-semibold text-[#475569]">{form.currency}</span>
          </div>
        );
      case 'moq':
        return (
          <input
            aria-label="MOQ"
            type="number"
            min={1}
            placeholder="SL tối thiểu"
            className={`${compactCls} num w-24 sm:w-28`}
            value={form.moq}
            onChange={(e) => set('moq', e.target.value)}
          />
        );
      case 'currency':
        return (
          <select
            aria-label="Tiền tệ báo giá"
            className={`${compactCls} w-28`}
            value={form.currency}
            onChange={(e) => set('currency', e.target.value)}
          >
            {SUPPORTED_CURRENCIES.map((cur) => (
              <option key={cur.code} value={cur.code}>
                {cur.code}
              </option>
            ))}
          </select>
        );
      case 'fx_rate':
        return (
          <div className="flex flex-col items-end">
            <div className="flex items-center gap-1">
              <MoneyInput
                aria-label="Tỷ giá quy đổi"
                className={`${compactCls} num w-28 sm:w-32 ${
                  isAbnormalFxUnconfirmed ? 'border-[#E5B85C] bg-[#FFFBEB]' : ''
                }`}
                placeholder={`VND / 1 ${form.currency}`}
                value={form.fx_rate}
                onFocus={() => setInlineFxFocused(true)}
                onBlur={() => setInlineFxFocused(false)}
                onValueChange={(val) => set('fx_rate', val)}
              />
              <span className="text-[11px] font-semibold text-[#475569]">VND</span>
            </div>
            {renderAbnormalFxWarning(true)}
          </div>
        );
      case 'shipping_fee':
      case 'shipping_status':
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Trạng thái phí giao hàng"
              className={`${compactCls} w-32`}
              value={form.shipping_status}
              onChange={(e) => set('shipping_status', e.target.value as Conf)}
            >
              <option value="unconfirmed">Chưa rõ</option>
              <option value="confirmed">Có phí</option>
              <option value="included">Đã gồm giá</option>
            </select>
            {form.shipping_status === 'confirmed' && (
              <MoneyInput
                aria-label="Số tiền phí giao"
                className={`${compactCls} num w-28`}
                placeholder="VNĐ"
                value={form.shipping_fee}
                onValueChange={(val) => set('shipping_fee', val)}
              />
            )}
          </div>
        );
      case 'vat_percent':
      case 'vat_status':
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Trạng thái thuế VAT"
              className={`${compactCls} w-28`}
              value={form.vat_status}
              onChange={(e) => set('vat_status', e.target.value as Conf)}
            >
              <option value="unconfirmed">Chưa rõ</option>
              <option value="confirmed">Có % VAT</option>
              <option value="included">Đã gồm VAT</option>
            </select>
            {form.vat_status === 'confirmed' && (
              <input
                aria-label="Phần trăm VAT"
                type="number"
                min={0}
                max={100}
                placeholder="%"
                className={`${compactCls} num w-20`}
                value={form.vat_percent}
                onChange={(e) => set('vat_percent', e.target.value)}
              />
            )}
          </div>
        );
      case 'deposit_percent':
        return (
          <div className="flex items-center gap-1">
            <input
              aria-label="Tỷ lệ đặt cọc"
              type="number"
              min={0}
              max={100}
              placeholder="%"
              className={`${compactCls} num w-20`}
              value={form.deposit_percent}
              onChange={(e) => set('deposit_percent', e.target.value)}
            />
            <span className="text-[11px] font-semibold text-[#475569]">%</span>
          </div>
        );
      case 'deposit_base':
        return (
          <select
            aria-label="Cơ sở tính cọc"
            className={`${compactCls} w-36`}
            value={form.deposit_base}
            onChange={(e) => set('deposit_base', e.target.value as Form['deposit_base'])}
          >
            <option value="unconfirmed">Chưa rõ</option>
            <option value="goods_only">Trên tiền hàng</option>
            <option value="total_order">Trên tổng đơn</option>
          </select>
        );
      case 'estimated_delivery_date':
        return (
          <input
            aria-label="Ngày giao dự kiến"
            type="date"
            className={`${compactCls} w-36`}
            value={form.estimated_delivery_date}
            onChange={(e) => set('estimated_delivery_date', e.target.value)}
          />
        );
      case 'lead_time_days':
        return (
          <div className="flex items-center gap-1">
            <input
              aria-label="Số ngày giao hàng"
              type="number"
              min={0}
              placeholder="Ngày"
              className={`${compactCls} num w-20`}
              value={form.lead_time_days}
              onChange={(e) => set('lead_time_days', e.target.value)}
            />
            <span className="text-[11px] font-semibold text-[#475569]">ngày</span>
          </div>
        );
      case 'quoted_unit':
        return (
          <input
            aria-label="Đơn vị báo giá"
            type="text"
            placeholder="cái, hộp..."
            className={`${compactCls} w-28`}
            value={form.quoted_unit}
            onChange={(e) => set('quoted_unit', e.target.value)}
          />
        );
      case 'quoted_item_name':
        return (
          <input
            aria-label="Mặt hàng báo giá"
            type="text"
            placeholder="Tên mặt hàng"
            className={`${compactCls} w-36`}
            value={form.quoted_item_name}
            onChange={(e) => set('quoted_item_name', e.target.value)}
          />
        );
      case 'quote_valid_until':
        return (
          <input
            aria-label="Hiệu lực báo giá"
            type="date"
            className={`${compactCls} w-36`}
            value={form.quote_valid_until}
            onChange={(e) => set('quote_valid_until', e.target.value)}
          />
        );
      default:
        return null;
    }
  }

  return (
    <div ref={rootRef} className="fixed inset-0 z-50 flex justify-end">
      <div
        ref={backdropRef}
        onClick={handleClose}
        className="fixed inset-0 bg-[#0B1321]/45"
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={quote ? 'Rà soát báo giá' : 'Lưu báo giá mới'}
        className={`relative z-10 flex h-full w-full flex-col bg-[#F5F8FE] shadow-drawer pb-[env(safe-area-inset-bottom)] ${
          drawerStep === 2 && showSourceRefPanel ? 'max-w-5xl' : 'max-w-4xl'
        }`}
      >
        {/* Top Accent */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full shrink-0 bg-gradient-to-r from-[#0B47CF] via-[#C9A96E] to-transparent"
        />

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E7EEF9] bg-white px-4 py-3.5 sm:px-6">
          <h2 className="min-w-0 truncate text-base font-bold text-[#0B1321]">
            {quote ? `Rà soát báo giá · ${quote.supplier_name}` : 'Thêm báo giá mới'}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Đóng"
            className="rounded-lg p-1.5 text-[#475569] transition-colors hover:bg-[#ECF3FE] hover:text-[#0B47CF]"
          >
            <X size={20} />
          </button>
        </div>

        {/* Clickable 2-Step Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] bg-[#F8FAFE] px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {(
              [
                { num: 1 as const, label: '1. Dán báo giá (AI)', done: step1Done && drawerStep > 1 },
                { num: 2 as const, label: '2. Nhập & kiểm tra số liệu', done: false },
              ]
            ).map((st) => {
              const active = drawerStep === st.num;
              return (
                <button
                  key={st.num}
                  type="button"
                  onClick={() => setDrawerStep(st.num)}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#0B47CF] text-white shadow-sm'
                      : st.done
                        ? 'bg-[#E6F6EC] text-[#126B33] hover:opacity-90'
                        : 'border border-[#DCE6F5] bg-white text-[#475569] hover:border-[#6BA3F5] hover:text-[#0B1321]'
                  }`}
                >
                  {st.done && <Check size={12} strokeWidth={3} />}
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>

          {drawerStep === 2 && (rawText.trim() || previewUrl) && (
            <button
              type="button"
              onClick={() => setShowSourceRefPanel((v) => !v)}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F5] bg-white px-2.5 text-xs font-semibold text-[#0B47CF] hover:bg-[#ECF3FE]"
            >
              <Eye size={13} />
              <span>{showSourceRefPanel ? 'Ẩn bản gốc' : 'Xem bản gốc'}</span>
            </button>
          )}
        </div>

        {/* Focused Step Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {/* STEP 1: Source Input & AI Extraction */}
          {drawerStep === 1 && (
            <div className="mx-auto max-w-2xl space-y-4">
              <div className="qw-dash-card space-y-4 p-4 sm:p-5">
                {renderMetaBar(false)}

                {/* Raw message paste */}
                <div>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="label mb-0 flex items-center">
                      <span>Dán tin nhắn báo giá</span>
                      <TermHelpTip
                        term="Bảo mật tự động"
                        meaning="Hệ thống tự động che SĐT, email và số tài khoản trước khi gửi AI phân tích. Ảnh/PDF có khung che trực tiếp trên máy bạn."
                      />
                    </label>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      {(sourceLanguage || langHint.detectedLanguage !== 'unknown') && (
                        <span className="rounded-full bg-[#ECF3FE] px-2 py-0.5 text-[#0B47CF]">
                          {(sourceLanguage || langHint.detectedLanguage).toUpperCase()}
                        </span>
                      )}
                      {langHint.detectedCurrency && (
                        <span className="rounded-full bg-[#E6F6EC] px-2 py-0.5 text-[#126B33]">
                          {langHint.detectedCurrency}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    {([QUICK_PASTE_QUOTE_PRESETS.vi, QUICK_PASTE_QUOTE_PRESETS.zh] as const).map((preset) => (
                      <button
                        key={preset.language}
                        type="button"
                        onClick={() => {
                          setRawText(preset.text);
                          setTranslatedText('');
                          setSourceLanguage(preset.language);
                          setDetectedDocType(null);
                          setClassifyFallback(false);
                          setClassifiedSignature(null);
                          setMsg(null);
                          rawTextareaRef.current?.focus();
                        }}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-[#BFD4F5] bg-[#F5F8FE] px-2.5 py-1 text-[11px] font-semibold text-[#0B47CF] transition-colors hover:border-[#0B47CF] hover:bg-[#ECF3FE]"
                      >
                        <Sparkles size={12} aria-hidden="true" />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                  </div>
                  <div
                    className={`grid gap-2.5 ${
                      translatedText || langHint.detectedLanguage === 'zh' || langHint.detectedLanguage === 'en'
                        ? 'sm:grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    <textarea
                      ref={rawTextareaRef}
                      className="input h-40 font-sans text-xs leading-relaxed sm:text-sm"
                      placeholder="Dán nội dung xưởng gửi (đơn giá, số lượng, phí giao, VAT, mức cọc...)"
                      value={rawText}
                      onChange={(e) => setRawText(e.target.value)}
                    />
                    {(translatedText || langHint.detectedLanguage === 'zh' || langHint.detectedLanguage === 'en') && (
                      <div className="flex flex-col">
                        <span className="mb-1 text-[11px] font-bold text-[#0B47CF]">Bản dịch tiếng Việt</span>
                        <textarea
                          className="input h-full min-h-[136px] bg-[#F5F8FE] font-sans text-xs leading-relaxed"
                          placeholder="Bản dịch tiếng Việt sẽ hiện ở đây sau khi AI đọc..."
                          value={translatedText}
                          onChange={(e) => setTranslatedText(e.target.value)}
                        />
                      </div>
                    )}
                  </div>

                  {/* Glossary only when terms detected or toggled */}
                  {(detectedGlossary.length > 0 || showGlossaryTable) && (
                    <div className="mt-2.5 rounded-[12px] border border-[#E7EEF9] bg-[#F8FAFE] p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0B1321]">Thuật ngữ phát hiện</span>
                        <button
                          type="button"
                          onClick={() => setShowGlossaryTable((v) => !v)}
                          className="text-[11px] font-semibold text-[#0B47CF] hover:underline"
                        >
                          {showGlossaryTable ? 'Thu gọn' : 'Xem đủ bảng'}
                        </button>
                      </div>
                      {detectedGlossary.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {detectedGlossary.map((g) => (
                            <span key={g.term} className="rounded-lg bg-white px-2 py-1 text-[11px] text-[#334155]">
                              <b className="text-[#0B47CF]">{g.term}</b> = {g.meaningVi}
                            </span>
                          ))}
                        </div>
                      )}
                      {showGlossaryTable && (
                        <div className="mt-2 max-h-36 space-y-1 overflow-y-auto border-t border-[#DCE6F5] pt-2">
                          {PROCUREMENT_GLOSSARY.map((g) => (
                            <div key={`${g.language}-${g.term}`} className="text-[11px] text-[#475569]">
                              <b className="text-[#0B1321]">[{g.language.toUpperCase()}] {g.term}</b> = {g.meaningVi}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Optional File / Image Upload + Redactor + Bulk Excel/CSV */}
                <div className="rounded-[14px] border border-dashed border-[#BFD4F5] bg-[#F8FAFE] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="btn-ghost min-h-[38px] cursor-pointer bg-white px-3 py-1.5 text-xs">
                        <Upload size={15} /> Tải ảnh hoặc PDF báo giá
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
                        />
                      </label>
                      {!quote && (
                        <BulkSpreadsheetImportModal
                          mode="bulk_quotes"
                          batchId={batchId || null}
                          defaultCurrency={form.currency || 'VND'}
                          onImported={() => onSaved('Đã nhập hàng loạt báo giá từ Excel/CSV.')}
                        />
                      )}
                    </div>
                    {file && (
                      <div className="flex items-center gap-2">
                        <span className="max-w-[200px] truncate text-xs font-semibold text-[#0B1321]">
                          {file.name}
                        </span>
                        <button
                          type="button"
                          onClick={clearSelectedFile}
                          className="rounded-md px-2 py-0.5 text-xs font-semibold text-[#A4202E] hover:bg-[#FDECEE]"
                        >
                          Bỏ tệp
                        </button>
                      </div>
                    )}
                  </div>

                  {file && (
                    <div className="mt-3 space-y-2">
                      <label
                        className={`flex items-center gap-2 rounded-[10px] border px-3 py-2 text-xs font-bold ${
                          fileRedactionGate.canConfirmRedactedCheckbox
                            ? 'cursor-pointer border-[#F5A623]/45 bg-[#FFF4DB] text-[#0B1321]'
                            : 'cursor-not-allowed border-[#DCE6F5] bg-[#F1F5F9] text-[#64748B]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[#0B47CF]"
                          disabled={!fileRedactionGate.canConfirmRedactedCheckbox}
                          checked={
                            fileRedactionGate.canConfirmRedactedCheckbox &&
                            filePiiRedactedConfirmed
                          }
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setFilePiiRedactedConfirmed(checked);
                            if (
                              checked &&
                              fileRedactionGate.hasFreshRedactedImage &&
                              redactedAttachments.length > 0
                            ) {
                              triggerBackgroundAutoClassify(redactedAttachments[0], true);
                            }
                          }}
                        />
                        <span>Tôi đã che thông tin cá nhân</span>
                        {!fileRedactionGate.canConfirmRedactedCheckbox && (
                          <span className="ml-auto text-[11px] font-normal text-[#64748B]">
                            (Cần kéo vùng che &amp; tạo ảnh phẳng trước)
                          </span>
                        )}
                      </label>

                      <label
                        className={`flex items-center gap-2 rounded-[10px] border px-3 py-2 text-xs font-semibold ${
                          fileRedactionGate.canToggleNoPiiCheckbox
                            ? 'cursor-pointer border-[#DCE6F5] bg-white text-[#0B1321]'
                            : 'cursor-not-allowed border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[#0B47CF]"
                          disabled={!fileRedactionGate.canToggleNoPiiCheckbox}
                          checked={fileRedactionGate.canToggleNoPiiCheckbox && fileDeclaredNoPii}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setFileDeclaredNoPii(checked);
                            if (checked) {
                              setFilePiiRedactedConfirmed(false);
                            }
                          }}
                        />
                        <span>Tài liệu này không có thông tin cá nhân</span>
                      </label>
                    </div>
                  )}

                  {convertingPdf && (
                    <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-white p-3 text-xs font-semibold text-[#0B47CF]">
                      <Loader2 size={14} className="animate-spin" /> Đang chuyển trang PDF sang ảnh...
                    </div>
                  )}

                  {redactorPages.length > 0 && (
                    <div className="mt-3">
                      <DocumentRedactor
                        pages={redactorPages}
                        onStatusChange={(nextStatus) => {
                          setRedactorStatus(nextStatus);
                          if (nextStatus.boxCount > 0) {
                            setFileDeclaredNoPii(false);
                          }
                          if (
                            nextStatus.boxCount === 0 ||
                            !nextStatus.hasFlattenedImage ||
                            nextStatus.isFlattenedStale
                          ) {
                            setFilePiiRedactedConfirmed(false);
                            setDetectedDocType(null);
                            setClassifyFallback(false);
                            setClassifiedSignature(null);
                          }
                        }}
                        onRedactedReady={(prepared) => {
                          setRedactedAttachments(prepared);
                          setDetectedDocType(null);
                          setClassifyFallback(false);
                          setClassifiedSignature(null);
                          const totalBoxes = prepared.reduce(
                            (sum, p) => sum + (p.redactionBoxCount ?? 0),
                            0
                          );
                          if (prepared.length > 0 && totalBoxes > 0) {
                            setFileDeclaredNoPii(false);
                            setFilePiiRedactedConfirmed(true);
                            setRedactorStatus({
                              boxCount: totalBoxes,
                              hasFlattenedImage: true,
                              isFlattenedStale: false,
                            });
                            triggerBackgroundAutoClassify(prepared[0], true);
                          }
                        }}
                        onClear={clearSelectedFile}
                      />
                    </div>
                  )}

                  {storedFilePath && previewUrl && redactorPages.length === 0 && (
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#475569]">Chứng từ đã lưu (đã che)</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={deleteStoredFileOnRequest}
                          className="text-xs font-semibold text-[#A4202E] hover:underline"
                        >
                          Xóa tệp
                        </button>
                      </div>
                      {previewMime === 'application/pdf' ? (
                        <iframe
                          src={previewUrl}
                          title="Xem trước báo giá"
                          className="h-52 w-full rounded-[12px] border border-[#DCE6F5] bg-white"
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={previewUrl}
                          alt="Xem trước báo giá"
                          className="max-h-52 w-full rounded-[12px] border border-[#DCE6F5] bg-white object-contain"
                        />
                      )}
                    </div>
                  )}
                </div>

                {/* Show PII auto-mask summary ONLY when sensitive data is detected */}
                {(preview.maskedPhoneCount > 0 ||
                  preview.maskedEmailCount > 0 ||
                  preview.maskedBankAccountCount > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#86EFAC] bg-[#E6F6EC]/70 px-3.5 py-2 text-xs text-[#126B33]">
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <ShieldCheck size={15} className="shrink-0" />
                      Đã tự động che thông tin nhạy cảm
                    </span>
                    <span className="num rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold">
                      {preview.maskedPhoneCount} SĐT · {preview.maskedEmailCount} email ·{' '}
                      {preview.maskedBankAccountCount} STK
                    </span>
                  </div>
                )}

                {(classifying || analyzing) && (
                  <div className="flex items-center gap-3 rounded-[14px] border border-[#6BA3F5] bg-[#ECF3FE]/60 p-3.5">
                    <div className="w-16 shrink-0 overflow-hidden rounded-[10px] border border-[#DCE6F5] bg-white">
                      <Image
                        src={IMAGES.features.aiRaSoat.src}
                        alt={IMAGES.features.aiRaSoat.alt}
                        width={IMAGES.features.aiRaSoat.width}
                        height={IMAGES.features.aiRaSoat.height}
                        quality={80}
                        sizes="64px"
                        className="h-auto w-full object-cover"
                      />
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#0B47CF]">
                        <Loader2 size={14} className="animate-spin" />{' '}
                        {classifying
                          ? 'AI đang tự nhận diện loại tài liệu...'
                          : 'AI đang tách giá và kiểm tra điều khoản mờ...'}
                      </div>
                      <p className="text-[11px] text-[#475569]">
                        Xong sẽ tự chuyển sang bước kiểm tra để bạn xác nhận từng số.
                      </p>
                    </div>
                  </div>
                )}

                {msg && (
                  <div
                    className={`flex items-start gap-2 rounded-[12px] p-3 text-xs font-medium ${
                      msg.kind === 'error' ? 'bg-[#FDECEE] text-[#A4202E]' : 'bg-[#ECF3FE] text-[#0B47CF]'
                    }`}
                  >
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                    <span>{msg.text}</span>
                  </div>
                )}

                <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
                  <button
                    type="button"
                    className="btn-primary flex-1"
                    disabled={busy || !canAnalyzeInput || !consentCheck.allowed}
                    onClick={() => analyze()}
                  >
                    {classifying ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> Đang nhận diện loại...
                      </>
                    ) : analyzing ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> Đang phân tích...
                      </>
                    ) : (
                      <>
                        <Sparkles size={16} /> Phân tích bằng AI
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost shrink-0"
                    onClick={() => setDrawerStep(2)}
                  >
                    Bỏ qua AI, tự nhập tay <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Core Price & Terms Verification */}
          {drawerStep === 2 && (
            <div className={`grid gap-4 ${showSourceRefPanel ? 'lg:grid-cols-12' : 'mx-auto max-w-3xl'}`}>
              {showSourceRefPanel && (
                <div className="qw-dash-card space-y-3 p-4 lg:col-span-5">
                  <div className="flex items-center justify-between border-b border-[#E7EEF9] pb-2">
                    <span className="text-xs font-bold text-[#0B1321]">Bản gốc đối chiếu</span>
                    <button
                      type="button"
                      onClick={() => setDrawerStep(1)}
                      className="text-xs font-semibold text-[#0B47CF] hover:underline"
                    >
                      Sửa nguồn
                    </button>
                  </div>
                  {activeSourceRef && (
                    <div className="rounded-[10px] border border-[#0B47CF] bg-[#ECF3FE] p-2.5 text-xs">
                      <div className="font-bold text-[#0B47CF]">
                        Trích cho “{FIELD_LABELS[activeSourceRef.field] ?? activeSourceRef.field}”:
                      </div>
                      <p className="mt-1 italic text-[#0B1321]">
                        “{sanitizePIIBeforeAI(activeSourceRef.snippet).sanitizedText}”
                      </p>
                    </div>
                  )}
                  {rawText.trim() && (
                    <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-[10px] bg-[#F8FAFE] p-3 font-sans text-xs leading-relaxed text-[#334155]">
                      {preview.sanitizedText}
                    </pre>
                  )}
                  {translatedText.trim() && (
                    <div>
                      <div className="mb-1 text-[11px] font-bold text-[#0B47CF]">Bản dịch tiếng Việt</div>
                      <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-[10px] bg-[#F8FAFE] p-3 font-sans text-xs leading-relaxed text-[#334155]">
                        {sanitizedTranslatedText}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              <div className={`space-y-4 ${showSourceRefPanel ? 'lg:col-span-7' : ''}`}>
                {renderMetaBar(true)}

                {msg && (
                  <div
                    className={`flex items-start gap-2 rounded-[12px] p-3 text-xs font-medium ${
                      msg.kind === 'error' ? 'bg-[#FDECEE] text-[#A4202E]' : 'bg-[#ECF3FE] text-[#0B47CF]'
                    }`}
                  >
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                    <span>{msg.text}</span>
                  </div>
                )}

                {activeSourceRef && !showSourceRefPanel && (
                  <div className="rounded-[12px] border border-[#0B47CF] bg-[#ECF3FE] p-3 text-xs text-[#0B1321]">
                    <div className="flex items-center justify-between font-bold text-[#0B47CF]">
                      <span>Nguồn trích cho “{FIELD_LABELS[activeSourceRef.field] ?? activeSourceRef.field}”:</span>
                      <button type="button" onClick={() => setActiveSourceRef(null)} className="hover:underline">
                        Đóng
                      </button>
                    </div>
                    <p className="mt-1 italic">“{sanitizePIIBeforeAI(activeSourceRef.snippet).sanitizedText}”</p>
                  </div>
                )}

                {/* Invoice / Order Verification Banner */}
                {docVerificationSummary && (
                  <div className="qw-dash-card space-y-2 bg-[#F8FAFE] p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#0B1321]">
                        {docVerificationSummary.kind === 'invoice'
                          ? 'Kiểm tra hóa đơn'
                          : 'Kiểm tra ảnh đơn hàng'}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {(docVerificationSummary.kind === 'invoice' || docVerificationSummary.invoiceStatusLabel) && (
                          <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-bold text-[#9A3412]">
                            {docVerificationSummary.kind === 'invoice'
                              ? `Số HĐ: ${docVerificationSummary.invoiceNumber ?? docVerificationSummary.invoiceStatusLabel ?? 'Chưa cấp số'}`
                              : docVerificationSummary.invoiceStatusLabel}
                          </span>
                        )}
                        {docVerificationSummary.missingAppendix && (
                          <span className="rounded-full bg-[#FDECEE] px-2.5 py-0.5 text-[11px] font-bold text-[#A4202E]">
                            thiếu phụ lục ({docVerificationSummary.pageIndicator ?? 'chưa đủ trang'})
                          </span>
                        )}
                        {docVerificationSummary.arithmeticMatched === true && (
                          <span className="rounded-full bg-[#E6F6EC] px-2.5 py-0.5 text-[11px] font-bold text-[#126B33]">
                            Khớp tổng tiền
                          </span>
                        )}
                        {docVerificationSummary.arithmeticMatched === false && (
                          <span className="rounded-full bg-[#FDECEE] px-2.5 py-0.5 text-[11px] font-bold text-[#A4202E]">
                            Lệch cộng tiền hàng + thuế
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Freight Dual-Pass Review */}
                {freightDraftRows.length > 0 && (
                  <div className="qw-dash-card space-y-3 border-[#E8D9B8] bg-[#FBF7EE] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8D9B8] pb-2.5">
                      <div>
                        <h3 className="text-xs font-bold text-[#856224]">
                          Bảng cước AI đọc ({freightDraftRows.length} dòng · nháp)
                        </h3>
                        <p className="text-[11px] text-[#78350F]">
                          {freightDualPass?.hasDifferences
                            ? 'Ô màu cam có 2 kết quả khác nhau. Chọn giá trị đúng rồi lưu nháp.'
                            : 'Lưu vào đợt rồi xác nhận từng dòng cước để áp dụng.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={saving || !batchId}
                        onClick={async () => {
                          if (!batchId) {
                            setMsg({ kind: 'error', text: 'Chọn đợt nhập ở Bước 1 trước khi lưu bảng cước.' });
                            return;
                          }
                          setSaving(true);
                          const supabase = createClient();
                          const { data: { user } } = await supabase.auth.getUser();
                          if (!user) {
                            setSaving(false);
                            setMsg({ kind: 'error', text: 'Phiên đăng nhập đã hết hạn.' });
                            return;
                          }
                          const rowsToInsert = freightDraftRows.map((row) => ({
                            user_id: user.id,
                            batch_id: batchId,
                            carrier_name: freightCarrierName.trim() || form.supplier_name.trim() || 'Hãng vận chuyển',
                            destination: row.resolved.destination,
                            tier_basis: row.resolved.tier_basis,
                            min_value: row.resolved.min_value,
                            max_value: row.resolved.max_value,
                            boundary_rule: row.resolved.boundary_rule,
                            charge_method: row.resolved.charge_method,
                            volumetric_divisor: row.resolved.volumetric_divisor,
                            unit_rate: row.resolved.unit_rate,
                            currency: row.resolved.currency || 'VND',
                            is_from_price: row.resolved.is_from_price,
                            status: 'draft',
                            source_ref: JSON.stringify({
                              source_ref: row.resolved.source_ref,
                              differingFields: row.differingFields,
                            }),
                          }));
                          const { error } = await runWithRetry(() =>
                            supabase.from('freight_rate_lines').insert(rowsToInsert)
                          );
                          setSaving(false);
                          if (error) {
                            setMsg({ kind: 'error', text: formatDbError(error) });
                            return;
                          }
                          onSaved('Đã lưu bảng cước nháp. Xác nhận từng dòng trong mục cước vận chuyển.');
                          onClose();
                        }}
                        className="btn-primary min-h-[34px] px-3 py-1 text-xs"
                      >
                        <Truck size={14} /> Lưu nháp vào đợt
                      </button>
                    </div>
                    {freightTierValidation && freightTierValidation.issues.length > 0 && (
                      <ul className="list-disc space-y-0.5 rounded-[10px] bg-[#FDECEE] px-6 py-2 text-xs text-[#A4202E]">
                        {freightTierValidation.issues.map((iss, idx) => (
                          <li key={`${iss.code}-${idx}`}>{iss.message}</li>
                        ))}
                      </ul>
                    )}
                    <div className="space-y-2">
                      {freightDraftRows.map((row) => (
                        <div
                          key={row.rowIndex}
                          className={`rounded-[10px] border px-3 py-2 text-xs ${
                            row.differingFields.length > 0
                              ? 'border-[#D97706] bg-[#FEF3C7]/60'
                              : 'border-[#DCE6F5] bg-white'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-[#0B1321]">
                            <span>
                              #{row.rowIndex + 1} · {row.resolved.destination} ({row.resolved.min_value} – {row.resolved.max_value ?? 'trở lên'})
                            </span>
                            <span className="num text-[#0B47CF]">
                              {row.resolved.unit_rate !== null ? `${row.resolved.unit_rate} ${row.resolved.currency}` : 'Chưa rõ'}
                            </span>
                          </div>
                          {row.differingFields.length > 0 && row.pass1Row && row.pass2Row && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#9A3412]">
                              <span>Khác giữa 2 lượt: {row.differingFields.join(', ')}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = freightDraftRows.map((r) =>
                                    r.rowIndex === row.rowIndex && r.pass1Row
                                      ? { ...r, selectedSource: 'pass1' as const, resolved: r.pass1Row }
                                      : r
                                  );
                                  setFreightDraftRows(updated);
                                  setFreightTierValidation(
                                    validateFreightRateTiers(
                                      updated.map((u) => ({
                                        carrier_name: freightCarrierName || 'Chưa rõ',
                                        destination: u.resolved.destination,
                                        tier_basis: u.resolved.tier_basis,
                                        min_value: u.resolved.min_value,
                                        max_value: u.resolved.max_value,
                                        boundary_rule: u.resolved.boundary_rule,
                                        volumetric_divisor: u.resolved.volumetric_divisor,
                                        unit_rate: u.resolved.unit_rate,
                                      }))
                                    )
                                  );
                                }}
                                className={`rounded px-2 py-0.5 font-semibold ${row.selectedSource === 'pass1' ? 'bg-[#0B47CF] text-white' : 'bg-white text-[#0B1321]'}`}
                              >
                                Chọn lần 1 ({row.pass1Row.unit_rate ?? 'trống'})
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = freightDraftRows.map((r) =>
                                    r.rowIndex === row.rowIndex && r.pass2Row
                                      ? { ...r, selectedSource: 'pass2' as const, resolved: r.pass2Row }
                                      : r
                                  );
                                  setFreightDraftRows(updated);
                                  setFreightTierValidation(
                                    validateFreightRateTiers(
                                      updated.map((u) => ({
                                        carrier_name: freightCarrierName || 'Chưa rõ',
                                        destination: u.resolved.destination,
                                        tier_basis: u.resolved.tier_basis,
                                        min_value: u.resolved.min_value,
                                        max_value: u.resolved.max_value,
                                        boundary_rule: u.resolved.boundary_rule,
                                        volumetric_divisor: u.resolved.volumetric_divisor,
                                        unit_rate: u.resolved.unit_rate,
                                      }))
                                    )
                                  );
                                }}
                                className={`rounded px-2 py-0.5 font-semibold ${row.selectedSource === 'pass2' ? 'bg-[#0B47CF] text-white' : 'bg-white text-[#0B1321]'}`}
                              >
                                Chọn lần 2 ({row.pass2Row.unit_rate ?? 'trống'})
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI Provenance Review Queue (P8: chỉ hỏi mục cần xử lý, gom mục đã rõ thành 1 dòng) */}
                {(reviewActionItems.length > 0 || reviewDirectItems.length > 0) && (
                  <div ref={reviewQueueRef} className="qw-dash-card space-y-2.5 border-[#6BA3F5] p-4">
                    {reviewActionItems.length > 0 && (
                      <>
                        <p className="rounded-[10px] border border-[#BFD4F5] bg-[#ECF3FE]/80 px-3 py-2 text-xs font-semibold text-[#0B47CF]">
                          Bấm Xác nhận ở từng dòng AI ước lượng, rồi bấm Lưu để đưa vào phép tính.
                        </p>
                        <div className="border-b border-[#E7EEF9] pb-2">
                          <h3 className="text-xs font-bold text-[#0B1321]">
                            Mục cần kiểm tra ({reviewActionItems.length})
                          </h3>
                          <p className="text-[11px] text-[#475569]">
                            Sửa trực tiếp ngay bên dưới. Mục “AI ước lượng” chỉ vào phép tính giá vốn sau khi bạn bấm Xác nhận từng mục.
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          {reviewActionItems.map((item) => {
                            const { field: fKey, entry, isBlockingCost } = item;
                            const label = FIELD_LABELS[fKey] ?? 'Thông tin cần kiểm tra';
                            const isInferred = entry.certainty === 'inferred';
                            const isConfirmed = entry.confirmed_by_user === true;
                            const isHighlighted = highlightedField === fKey;
                            const certBadge =
                              isInferred && isConfirmed
                                ? { text: 'Đã xác nhận', cls: 'bg-[#ECF3FE] text-[#0B47CF]' }
                                : isInferred
                                  ? { text: 'AI ước lượng', cls: 'bg-[#FFF4DB] text-[#8A5A00]' }
                                  : { text: 'Chưa có', cls: 'bg-[#FDECEE] text-[#A4202E]' };
                            return (
                              <div
                                key={fKey}
                                ref={(el) => {
                                  reviewRowRefs.current[fKey] = el;
                                }}
                                data-review-field={fKey}
                                className={`flex flex-wrap items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-xs transition-all duration-300 ${
                                  isHighlighted
                                    ? 'border-2 border-[#0B47CF] bg-[#ECF3FE] ring-2 ring-[#6BA3F5]/60'
                                    : 'border border-[#E7EEF9] bg-[#F8FAFE]'
                                }`}
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-[#0B1321]">{label}</span>
                                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${certBadge.cls}`}>
                                    {certBadge.text}
                                  </span>
                                  {isBlockingCost && !(isInferred && isConfirmed) && (
                                    <span className="rounded-full border border-[#F5A623]/50 bg-[#FFF4DB] px-2 py-0.5 text-[10px] font-bold text-[#8A5A00]">
                                      Cần để tính giá vốn
                                    </span>
                                  )}
                                  {entry.source_ref && (
                                    <button
                                      type="button"
                                      onClick={() => viewSourceRef(fKey, entry.source_ref)}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B47CF] hover:underline"
                                    >
                                      <Eye size={12} /> Xem nguồn
                                    </button>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  {renderInlineQueueEditor(fKey)}
                                  {isInferred && !isConfirmed && (
                                    <button
                                      type="button"
                                      onClick={() => confirmSingleField(fKey)}
                                      className="min-h-[32px] rounded-md bg-[#0B47CF] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0939A8]"
                                    >
                                      Xác nhận
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {reviewDirectItems.length > 0 && (
                      <div className="rounded-[10px] border border-[#E7EEF9] bg-[#F8FAFE] px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#126B33]">
                            <CheckCircle2 size={14} className="shrink-0" />
                            <span>Đã đọc rõ {reviewDirectItems.length} mục</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowDirectFields((v) => !v)}
                            className="shrink-0 font-semibold text-[#0B47CF] hover:underline"
                          >
                            · {showDirectFields ? 'Ẩn' : 'Xem'}
                          </button>
                        </div>

                        {showDirectFields && (
                          <div className="mt-2 space-y-1.5 border-t border-[#E7EEF9] pt-2">
                            {reviewDirectItems.map(({ field: fKey, entry }) => {
                              const label = FIELD_LABELS[fKey] ?? 'Thông tin đã đọc';
                              return (
                                <div
                                  key={fKey}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs"
                                >
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-[#0B1321]">{label}</span>
                                    <span className="rounded-full bg-[#E6F6EC] px-2 py-0.5 text-[10px] font-bold text-[#126B33]">
                                      Có ghi rõ
                                    </span>
                                  </div>
                                  {entry.source_ref && (
                                    <button
                                      type="button"
                                      onClick={() => viewSourceRef(fKey, entry.source_ref)}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B47CF] hover:underline"
                                    >
                                      <Eye size={12} /> Xem nguồn
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Phần 1: Core Fields */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B47CF]">
                    Phần 1 · Thông tin cốt lõi
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    Trường có dấu <b className="text-[#A4202E]">*</b> bắt buộc để lưu
                  </span>
                </div>

                {/* Core Card 1: Supplier & Price */}
                <div className="qw-dash-card space-y-5 p-5 sm:p-6">
                  <div className="flex items-center gap-2 border-b border-[#E7EEF9] pb-3">
                    <Building2 size={16} className="text-[#0B47CF]" />
                    <h3 className="text-sm font-bold text-[#0B1321]">Xưởng và đơn giá</h3>
                  </div>

                  <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                    <div>
                      <label className="label mb-1.5" htmlFor="qw-supplier-name">
                        Nhà cung cấp *
                      </label>
                      <input
                        id="qw-supplier-name"
                        ref={supplierInputRef}
                        className={`input ${saveError && !form.supplier_name.trim() ? 'border-[#A4202E] bg-[#FDECEE]/40' : ''}`}
                        value={form.supplier_name}
                        onChange={(e) => {
                          set('supplier_name', e.target.value);
                          if (saveError) setSaveError(null);
                        }}
                      />
                    </div>
                    <div>
                      <label className="label mb-1.5">Mặt hàng báo giá</label>
                      <input
                        className="input"
                        value={form.quoted_item_name}
                        onChange={(e) => set('quoted_item_name', e.target.value)}
                      />
                    </div>
                    <div data-field-focus="unit_price">
                      <label className="label mb-1.5">Đơn giá ({form.currency})</label>
                      <MoneyInput
                        className="input num"
                        value={form.unit_price}
                        onValueChange={(val) => set('unit_price', val)}
                      />
                    </div>
                    <div>
                      <label className="label mb-1.5">Tiền tệ báo giá</label>
                      <select
                        className="input"
                        value={form.currency}
                        onChange={(e) => set('currency', e.target.value)}
                      >
                        {SUPPORTED_CURRENCIES.map((cur) => (
                          <option key={cur.code} value={cur.code}>
                            {cur.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label mb-1.5">Đơn vị tính</label>
                      <input
                        className="input"
                        value={form.quoted_unit}
                        onChange={(e) => set('quoted_unit', e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label mb-1.5 flex items-center">
                        <span>MOQ (Số lượng tối thiểu)</span>
                        <TermHelpTip
                          term={PROCUREMENT_CONCEPT_FORMULAS[0].term}
                          formula={PROCUREMENT_CONCEPT_FORMULAS[0].formula}
                          meaning={PROCUREMENT_CONCEPT_FORMULAS[0].meaning}
                        />
                      </label>
                      <input
                        className="input num"
                        type="number"
                        min={1}
                        value={form.moq}
                        onChange={(e) => set('moq', e.target.value)}
                      />
                    </div>
                  </div>

                  {/* FX Box ONLY when foreign currency is selected */}
                  {form.currency !== 'VND' && (
                    <div className="space-y-2.5 rounded-[12px] border border-[#BFD4F5] bg-[#ECF3FE]/50 p-3">
                      <div className="text-xs font-bold text-[#0B47CF]">
                        Tỷ giá quy đổi {form.currency} → VND (biên độ ±3%)
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div data-field-focus="fx_rate">
                          <label className="label">Tỷ giá (VND / 1 {form.currency})</label>
                          <MoneyInput
                            className={`input num ${
                              isAbnormalFxUnconfirmed ? 'border-[#E5B85C] bg-[#FFFBEB]' : 'bg-white'
                            }`}
                            placeholder="Nhập tỷ giá"
                            value={form.fx_rate}
                            onValueChange={(val) => set('fx_rate', val)}
                          />
                        </div>
                        <div>
                          <label className="label">Ngày tỷ giá</label>
                          <input
                            className="input bg-white"
                            type="date"
                            value={form.fx_rate_date}
                            onChange={(e) => set('fx_rate_date', e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="label">Nguồn tỷ giá</label>
                          <input
                            className="input bg-white"
                            placeholder="Ngân hàng / đơn vị chuyển tiền"
                            value={form.fx_rate_source}
                            onChange={(e) => set('fx_rate_source', e.target.value)}
                          />
                        </div>
                      </div>
                      {renderAbnormalFxWarning(false)}
                      {(() => {
                        if (isAbnormalFxUnconfirmed) {
                          return (
                            <p className="text-xs text-[#8A5A00]">
                              Chưa đưa tỷ giá vào phép tính — vui lòng kiểm tra lại hoặc xác nhận tỷ giá ở trên.
                            </p>
                          );
                        }
                        const fxPreview = convertForeignCurrencyToVnd({
                          amount: num(form.unit_price),
                          currency: form.currency,
                          fxRate: effectiveFxRate,
                          fxRateDate: form.fx_rate_date || null,
                          fxRateSource: form.fx_rate_source || null,
                        });
                        if (
                          fxPreview.baseVnd !== null &&
                          fxPreview.lowMinus3PctVnd !== null &&
                          fxPreview.highPlus3PctVnd !== null
                        ) {
                          return (
                            <div className="rounded-lg bg-white px-2.5 py-2 text-xs text-[#0B1321]">
                              Quy đổi: <b className="num text-[#0B47CF]">{formatVND(fxPreview.baseVnd)}</b> · Biên độ ±3%:{' '}
                              <span className="num">{formatVND(fxPreview.lowMinus3PctVnd)}</span> –{' '}
                              <span className="num">{formatVND(fxPreview.highPlus3PctVnd)}</span>
                            </div>
                          );
                        }
                        return (
                          <p className="text-xs text-[#8A5A00]">
                            Nhập tỷ giá để tự động quy đổi sang VND và tính biên độ ±3%.
                          </p>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* Core Card 2: Shipping, VAT, Deposit & Delivery (Progressive conditional inputs!) */}
                <div className="qw-dash-card space-y-5 p-5 sm:p-6">
                  <div className="flex items-center gap-2 border-b border-[#E7EEF9] pb-3">
                    <Truck size={16} className="text-[#0B47CF]" />
                    <h3 className="text-sm font-bold text-[#0B1321]">Phí giao, VAT, cọc &amp; ngày giao</h3>
                  </div>

                  <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                    <div>
                      <label className="label mb-1.5">Phí giao hàng</label>
                      <select
                        className={`input ${warn(form.shipping_status === 'unconfirmed')}`}
                        value={form.shipping_status}
                        onChange={(e) => set('shipping_status', e.target.value as Conf)}
                      >
                        <option value="unconfirmed">Chưa rõ hoặc báo sau</option>
                        <option value="confirmed">Đã xác nhận số tiền</option>
                        <option value="included">Đã bao gồm trong giá</option>
                      </select>
                    </div>
                    {form.shipping_status === 'confirmed' && (
                      <div>
                        <label className="label mb-1.5">Số tiền phí giao (VNĐ)</label>
                        <MoneyInput
                          className="input num"
                          value={form.shipping_fee}
                          onValueChange={(val) => set('shipping_fee', val)}
                        />
                      </div>
                    )}

                    <div>
                      <label className="label mb-1.5">Thuế VAT</label>
                      <select
                        className={`input ${warn(form.vat_status === 'unconfirmed')}`}
                        value={form.vat_status}
                        onChange={(e) => set('vat_status', e.target.value as Conf)}
                      >
                        <option value="unconfirmed">Chưa xác nhận</option>
                        <option value="confirmed">Đã xác nhận %</option>
                        <option value="included">Đã bao gồm</option>
                      </select>
                    </div>
                    {form.vat_status === 'confirmed' && (
                      <div>
                        <label className="label mb-1.5">Thuế VAT (%)</label>
                        <input
                          className="input num"
                          type="number"
                          min={0}
                          max={100}
                          value={form.vat_percent}
                          onChange={(e) => set('vat_percent', e.target.value)}
                        />
                      </div>
                    )}

                    <div>
                      <label className="label mb-1.5 flex items-center">
                        <span>Tỷ lệ cọc (%)</span>
                        <TermHelpTip
                          term={PROCUREMENT_CONCEPT_FORMULAS[1].term}
                          formula={PROCUREMENT_CONCEPT_FORMULAS[1].formula}
                          meaning={PROCUREMENT_CONCEPT_FORMULAS[1].meaning}
                        />
                      </label>
                      <input
                        className={`input num ${warn(form.deposit_percent.trim() === '')}`}
                        type="number"
                        min={0}
                        max={100}
                        value={form.deposit_percent}
                        onChange={(e) => set('deposit_percent', e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label mb-1.5">Cơ sở tính cọc</label>
                      <select
                        className={`input ${warn(form.deposit_base === 'unconfirmed')}`}
                        value={form.deposit_base}
                        onChange={(e) => set('deposit_base', e.target.value as Form['deposit_base'])}
                      >
                        <option value="unconfirmed">Chưa rõ tính trên tiền hàng hay tổng đơn</option>
                        <option value="goods_only">Tính trên tiền hàng</option>
                        <option value="total_order">Tính trên tổng thanh toán</option>
                      </select>
                    </div>

                    <div>
                      <label className="label mb-1.5">Trạng thái ngày giao</label>
                      <select
                        className={`input ${warn(form.delivery_status === 'unconfirmed')}`}
                        value={form.delivery_status}
                        onChange={(e) => set('delivery_status', e.target.value as Form['delivery_status'])}
                      >
                        <option value="unconfirmed">Chưa xác nhận</option>
                        <option value="confirmed">Đã cam kết</option>
                      </select>
                    </div>
                    <div>
                      <label className="label mb-1.5">Ngày nhận dự kiến</label>
                      <input
                        className={`input ${warn(form.delivery_status === 'unconfirmed' && !form.estimated_delivery_date)}`}
                        type="date"
                        value={form.estimated_delivery_date}
                        onChange={(e) => set('estimated_delivery_date', e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* Ambiguities & Risk Flags Checklist + Draft 1 Message (Only when present) */}
                {(form.ambiguities.length > 0 || form.flags.length > 0) && (() => {
                  const activeBatch = batches.find((b) => b.id === batchId);
                  return (
                    <SupplierQuestionsChecklist
                      key={quote?.id ?? 'new-quote-questions'}
                      supplierName={form.supplier_name}
                      defaultLanguage={
                        sourceLanguage ||
                        (langHint.detectedLanguage !== 'unknown' ? langHint.detectedLanguage : 'vi')
                      }
                      quantity={activeBatch?.target_quantity ?? null}
                      unitLabel={activeBatch?.unit_label || form.quoted_unit || 'cái'}
                      ambiguities={form.ambiguities}
                      riskFlags={form.flags}
                    />
                  );
                })()}

                {/* Phần 2: Optional Advanced Details — clearly separated from core fields */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#475569]">
                    Phần 2 · Tùy chọn nâng cao (không bắt buộc)
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    Chỉ mở khi có bậc giá, nhiều mức cọc hoặc hồ sơ bên bán
                  </span>
                </div>
                <div className="qw-dash-card overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={showAdvancedBlock}
                    onClick={() => setShowAdvancedBlock((v) => !v)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-bold text-[#0B47CF] transition-colors hover:bg-[#F8FAFE] sm:text-sm"
                  >
                    <span>Tùy chọn nâng cao (bậc giá, chi phí bổ sung, ghi chú)</span>
                    {showAdvancedBlock ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>

                  {showAdvancedBlock && (
                    <div className="space-y-3 border-t border-[#E7EEF9] bg-[#F8FAFE]/50 p-4">
                      {/* Sub-section 1: Pricing Tiers, Deposit Variants & Cost Lines */}
                      <div className="overflow-hidden rounded-[12px] border border-[#DCE6F5] bg-white">
                        <button
                          type="button"
                          onClick={() => setOpenAdvSection(openAdvSection === 'pricing' ? null : 'pricing')}
                          className="flex min-h-[46px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[#F8FAFE]"
                        >
                          <span className="text-xs font-bold text-[#0B1321] sm:text-sm">
                            Bậc giá, biến thể cọc &amp; chi phí phát sinh
                          </span>
                          {openAdvSection === 'pricing' ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        </button>

                        {openAdvSection === 'pricing' && (
                          <div className="space-y-5 border-t border-[#E7EEF9] p-5">
                            <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                              <div>
                                <label className="label mb-1.5 flex items-center">
                                  <span>Hệ số quy đổi về ĐVT đợt</span>
                                  <TermHelpTip
                                    term="Hệ số quy đổi ĐVT"
                                    meaning="Chỉ nhập khi xưởng báo theo thùng/tá/lốc khác với đơn vị của đợt (ví dụ 1 thùng = 12 cái thì nhập 12). Cùng đơn vị thì bỏ trống."
                                  />
                                </label>
                                <MoneyInput
                                  className="input num"
                                  placeholder="Để trống nếu cùng ĐVT"
                                  value={form.conversion_factor}
                                  onValueChange={(val) => set('conversion_factor', val)}
                                />
                              </div>
                              <div>
                                <label className="label flex items-center">
                                  <span>Điểm nhận giá</span>
                                  <TermHelpTip
                                    term="Điểm nhận giá"
                                    meaning="Xác định đơn giá xưởng báo đang tính tại xưởng (EXW), tại kho gom nước ngoài hay đã giao về tận kho shop."
                                  />
                                </label>
                                <select
                                  className="input"
                                  value={form.price_basis}
                                  onChange={(e) => set('price_basis', e.target.value as Form['price_basis'])}
                                >
                                  <option value="unknown">Chưa rõ điểm nhận giá</option>
                                  <option value="ex_factory">Tại xưởng (EXW)</option>
                                  <option value="foreign_warehouse">Tại kho gom nước ngoài</option>
                                  <option value="delivered_shop">Giao về tận kho shop</option>
                                </select>
                              </div>
                            </div>

                            {/* Price Tiers */}
                            <div className="rounded-[12px] bg-[#F8FAFE] p-3">
                              <div className="mb-2 flex items-center justify-between">
                                <span className="flex items-center text-xs font-bold text-[#0B1321]">
                                  <span>Bảng giá theo số lượng</span>
                                  <TermHelpTip
                                    term="Bảng giá theo số lượng"
                                    meaning="Dùng khi xưởng giảm đơn giá nếu bạn đặt từ mốc số lượng lớn hơn."
                                  />
                                </span>
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B47CF] hover:underline"
                                  onClick={() => set('tiers', [...form.tiers, { min_qty: '', unit_price: '' }])}
                                >
                                  <Plus size={14} /> Thêm bậc
                                </button>
                              </div>
                              {form.tiers.length > 0 && (
                                <div className="space-y-2">
                                  {form.tiers.map((t, i) => (
                                    <div key={i} className="flex items-center gap-2">
                                      <input
                                        className="input num bg-white"
                                        type="number"
                                        placeholder="Từ số lượng"
                                        value={t.min_qty}
                                        onChange={(e) =>
                                          set('tiers', form.tiers.map((x, j) => (j === i ? { ...x, min_qty: e.target.value } : x)))
                                        }
                                      />
                                      <MoneyInput
                                        className="input num bg-white"
                                        placeholder="Đơn giá"
                                        value={t.unit_price}
                                        onValueChange={(val) =>
                                          set('tiers', form.tiers.map((x, j) => (j === i ? { ...x, unit_price: val } : x)))
                                        }
                                      />
                                      <button
                                        type="button"
                                        aria-label="Xóa bậc"
                                        className="rounded-lg p-2 text-[#475569] hover:bg-[#FDECEE] hover:text-[#A4202E]"
                                        onClick={() => set('tiers', form.tiers.filter((_, j) => j !== i))}
                                      >
                                        <Trash2 size={15} />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Deposit Variants */}
                            <div className="rounded-[12px] bg-[#F8FAFE] p-3">
                              <div className="mb-2 flex items-center justify-between gap-2">
                                <span className="flex items-center text-xs font-bold text-[#0B1321]">
                                  <span>Các mức cọc &amp; phí mua hộ</span>
                                  <TermHelpTip
                                    term="Biến thể đặt cọc"
                                    meaning="Chỉ cần thêm khi cùng một xưởng cho chọn nhiều phương án cọc khác nhau (kèm % phí dịch vụ mua hộ nếu có)."
                                  />
                                </span>
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B47CF] hover:underline"
                                  onClick={() =>
                                    set('deposit_variants', [
                                      ...form.deposit_variants,
                                      {
                                        id: `dv-${Date.now()}`,
                                        label: '',
                                        deposit_percent: '',
                                        deposit_base: 'goods_only',
                                        agent_fee_percent: '',
                                        collect_upfront: true,
                                      },
                                    ])
                                  }
                                >
                                  <Plus size={14} /> Thêm mức cọc
                                </button>
                              </div>
                              {form.deposit_variants.length > 0 && (
                                <div className="space-y-2">
                                  {form.deposit_variants.map((dv, idx) => (
                                    <div key={dv.id} className="grid grid-cols-1 gap-2 rounded-lg border border-[#DCE6F5] bg-white p-2.5 sm:grid-cols-12">
                                      <input
                                        className="input num sm:col-span-3"
                                        type="number"
                                        min={0}
                                        max={100}
                                        placeholder="Mức cọc (%)"
                                        value={dv.deposit_percent}
                                        onChange={(e) =>
                                          set('deposit_variants', form.deposit_variants.map((x, j) => (j === idx ? { ...x, deposit_percent: e.target.value } : x)))
                                        }
                                      />
                                      <input
                                        className="input num sm:col-span-3"
                                        type="number"
                                        min={0}
                                        max={100}
                                        step="0.01"
                                        placeholder="Phí mua hộ (%)"
                                        value={dv.agent_fee_percent}
                                        onChange={(e) =>
                                          set('deposit_variants', form.deposit_variants.map((x, j) => (j === idx ? { ...x, agent_fee_percent: e.target.value } : x)))
                                        }
                                      />
                                      <select
                                        className="input text-xs sm:col-span-5"
                                        value={dv.deposit_base}
                                        onChange={(e) =>
                                          set('deposit_variants', form.deposit_variants.map((x, j) => (j === idx ? { ...x, deposit_base: e.target.value as typeof dv.deposit_base } : x)))
                                        }
                                      >
                                        <option value="goods_only">Cọc trên tiền hàng</option>
                                        <option value="total_order">Cọc trên tổng đơn</option>
                                        <option value="unconfirmed">Chưa rõ cơ sở cọc</option>
                                      </select>
                                      <button
                                        type="button"
                                        aria-label="Xóa mức cọc"
                                        className="inline-flex items-center justify-center rounded-lg p-2 text-[#475569] hover:bg-[#FDECEE] hover:text-[#A4202E] sm:col-span-1"
                                        onClick={() => set('deposit_variants', form.deposit_variants.filter((_, j) => j !== idx))}
                                      >
                                        <Trash2 size={15} />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            <QuoteCostLinesEditor lines={costLines} onChange={setCostLines} />
                          </div>
                        )}
                      </div>

                      {/* Sub-section 2: Seller Verification & Inspection */}
                      <div className="overflow-hidden rounded-[12px] border border-[#DCE6F5] bg-white">
                        <button
                          type="button"
                          onClick={() => setOpenAdvSection(openAdvSection === 'seller' ? null : 'seller')}
                          className="flex min-h-[46px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[#F8FAFE]"
                        >
                          <span className="text-xs font-bold text-[#0B1321] sm:text-sm">
                            Xác minh bên bán, kiểm hàng &amp; hạn báo giá
                          </span>
                          {openAdvSection === 'seller' ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        </button>

                        {openAdvSection === 'seller' && (
                          <div className="space-y-4 border-t border-[#E7EEF9] p-5">
                            <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                              <div>
                                <label className="label mb-1.5">Liên hệ xưởng</label>
                                <input
                                  className="input"
                                  value={form.supplier_contact}
                                  onChange={(e) => set('supplier_contact', e.target.value)}
                                />
                              </div>
                              <div>
                                <label className="label mb-1.5">Loại bên bán</label>
                                <select
                                  className="input"
                                  value={form.seller_type}
                                  onChange={(e) =>
                                    set('seller_type', e.target.value as 'self_declared' | 'verified' | 'unknown')
                                  }
                                >
                                  <option value="unknown">Chưa rõ</option>
                                  <option value="self_declared">Tự khai qua chat</option>
                                  <option value="verified">Đã xác minh hồ sơ</option>
                                </select>
                              </div>
                              <div>
                                <label className="label mb-1.5">Số ngày giao (Lead time)
                                  <TermHelpTip
                                    term="Lead time"
                                    meaning="Tổng số ngày từ lúc cọc đến khi xưởng xuất hàng hoặc giao về kho."
                                  />
                                </label>
                                <input
                                  className="input num"
                                  type="number"
                                  min={0}
                                  value={form.lead_time_days}
                                  onChange={(e) => set('lead_time_days', e.target.value)}
                                />
                              </div>
                              <div>
                                <label className="label mb-1.5">Báo giá có hiệu lực đến</label>
                                <input
                                  className="input"
                                  type="date"
                                  value={form.quote_valid_until}
                                  onChange={(e) => set('quote_valid_until', e.target.value)}
                                />
                              </div>
                            </div>

                            <div>
                              <label className="label mb-1.5">Tên người nhận tiền (không ghi STK)</label>
                              <input
                                className="input"
                                value={form.payee_name}
                                onChange={(e) => set('payee_name', e.target.value)}
                              />
                            </div>

                            <div>
                              <label className="label mb-1.5">Kế hoạch kiểm hàng trước khi xuất</label>
                              <input
                                className="input"
                                value={form.inspection_plan}
                                onChange={(e) => set('inspection_plan', e.target.value)}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Sub-section 3: Shop Notes */}
                      <div className="overflow-hidden rounded-[12px] border border-[#DCE6F5] bg-white">
                        <button
                          type="button"
                          onClick={() => setOpenAdvSection(openAdvSection === 'notes' ? null : 'notes')}
                          className="flex min-h-[46px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[#F8FAFE]"
                        >
                          <span className="text-xs font-bold text-[#0B1321] sm:text-sm">
                            Ghi chú riêng của shop
                          </span>
                          {openAdvSection === 'notes' ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        </button>

                        {openAdvSection === 'notes' && (
                          <div className="border-t border-[#E7EEF9] p-4">
                            <textarea
                              id="qw-user-notes"
                              rows={3}
                              className="input font-sans text-sm leading-relaxed"
                              value={form.user_notes}
                              onChange={(e) => set('user_notes', e.target.value)}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Clean Contextual Footer — shown on Step 2 or when editing existing quote */}
        {(drawerStep === 2 || Boolean(quote) || Boolean(saveError)) && (
          <div className="space-y-2 border-t border-[#E7EEF9] bg-white px-4 py-3 sm:px-6">
            {saveError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[12px] bg-[#FDECEE] px-3.5 py-2.5 text-xs font-semibold text-[#A4202E]"
              >
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {drawerStep === 2 && blockingCostWarnings.length > 0 && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-[10px] border border-[#F5A623]/50 bg-[#FFF4DB] px-3 py-2 text-xs text-[#8A5A00]"
              >
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>
                  Còn <b>{blockingCostWarnings.length} mục cần để tính giá vốn</b>:{' '}
                  {blockingCostWarnings.map((w) => w.label).join(', ')}. Bạn vẫn có thể Lưu hoặc Lưu tạm; các mục thiếu hoặc AI ước lượng chưa xác nhận sẽ chưa vào phép tính.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Left controls: Back / Existing Quote Actions */}
              <div className="flex flex-wrap items-center gap-2">
                {drawerStep > 1 && (
                  <button
                    type="button"
                    onClick={() => setDrawerStep(1)}
                    className="btn-ghost min-h-[38px] px-3 py-1.5 text-xs"
                  >
                    <ArrowLeft size={14} /> Quay lại
                  </button>
                )}

                {quote && quote.batch_id && (
                  <button
                    type="button"
                    className="btn-ghost min-h-[38px] px-3 py-1.5 text-xs"
                    disabled={busy}
                    onClick={handleUnassignExisting}
                  >
                    <Inbox size={14} /> Gỡ về hộp chờ
                  </button>
                )}

                {quote && (
                  confirmDelete ? (
                    <div className="flex items-center gap-1.5 rounded-[10px] border border-[#F5C2C7] bg-[#FDECEE] px-2.5 py-1">
                      <span className="text-xs font-semibold text-[#A4202E]">Xóa?</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleDeleteExisting}
                        className="rounded-lg bg-[#A4202E] px-2.5 py-1 text-xs font-bold text-white"
                      >
                        Xác nhận
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-lg bg-white px-2 py-1 text-xs font-semibold text-[#475569]"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDelete(true)}
                      className="btn-ghost min-h-[38px] px-2.5 py-1.5 text-xs text-[#64748B] hover:border-[#F5C2C7] hover:bg-[#FDECEE] hover:text-[#A4202E]"
                    >
                      <Trash2 size={14} /> Xóa
                    </button>
                  )
                )}
              </div>

              {/* Right controls: Save */}
              {drawerStep === 2 && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    className="btn-ghost text-xs sm:text-sm"
                    disabled={busy}
                    onClick={() => save(false)}
                  >
                    {saving && <Loader2 size={15} className="animate-spin" />}
                    Lưu tạm
                  </button>
                  <button
                    type="button"
                    className="btn-primary text-xs sm:text-sm"
                    disabled={busy}
                    onClick={() => save(true)}
                  >
                    {saving && <Loader2 size={15} className="animate-spin" />}
                    Lưu
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
