import type { FreightTextExtractionOutput } from './prompts';

export type FreightExtractedRow = FreightTextExtractionOutput['lines'][number];

export interface FreightPassCellDiff {
  rowIndex: number;
  field:
    | 'destination'
    | 'tier_basis'
    | 'min_value'
    | 'max_value'
    | 'boundary_rule'
    | 'charge_method'
    | 'volumetric_divisor'
    | 'unit_rate'
    | 'currency'
    | 'is_from_price'
    | 'row_presence';
  pass1Value: unknown;
  pass2Value: unknown;
}

export interface FreightDraftReviewRow {
  rowIndex: number;
  defaultStatus: 'draft';
  pass1Row: FreightExtractedRow | null;
  pass2Row: FreightExtractedRow | null;
  differingFields: FreightPassCellDiff['field'][];
  selectedSource: 'pass1' | 'pass2' | 'edited';
  resolved: FreightExtractedRow;
}

export interface FreightDualPassComparison {
  hasDifferences: boolean;
  carrierMismatch: boolean;
  pass1Carrier: string | null;
  pass2Carrier: string | null;
  rowCountMismatch: boolean;
  diffs: FreightPassCellDiff[];
  draftRows: FreightDraftReviewRow[];
}

const COMPARED_FIELDS: ReadonlyArray<Exclude<FreightPassCellDiff['field'], 'row_presence'>> = [
  'destination',
  'tier_basis',
  'min_value',
  'max_value',
  'boundary_rule',
  'charge_method',
  'volumetric_divisor',
  'unit_rate',
  'currency',
  'is_from_price',
];

function normCompare(val: unknown): unknown {
  if (typeof val === 'string') return val.trim().toLowerCase();
  if (val === undefined) return null;
  return val;
}

/**
 * So sánh từng ô giữa hai lượt đọc độc lập (Pass 1 và Pass 2).
 * Tuyệt đối không tự ý chọn bừa một lượt để giấu sai khác: mọi ô lệch đều được đánh dấu
 * để giao diện tô sáng cho người dùng tự chốt trước khi chuyển từ nháp sang chính thức.
 */
export function compareFreightRatePasses(
  pass1: FreightTextExtractionOutput,
  pass2: FreightTextExtractionOutput
): FreightDualPassComparison {
  const pass1Lines = pass1.lines ?? [];
  const pass2Lines = pass2.lines ?? [];
  const maxLen = Math.max(pass1Lines.length, pass2Lines.length);
  const diffs: FreightPassCellDiff[] = [];
  const draftRows: FreightDraftReviewRow[] = [];

  for (let i = 0; i < maxLen; i += 1) {
    const r1 = pass1Lines[i] ?? null;
    const r2 = pass2Lines[i] ?? null;
    const differingFields: FreightPassCellDiff['field'][] = [];

    if (!r1 || !r2) {
      differingFields.push('row_presence');
      diffs.push({
        rowIndex: i,
        field: 'row_presence',
        pass1Value: r1 ? `${r1.destination} (${r1.min_value}-${r1.max_value ?? '∞'})` : null,
        pass2Value: r2 ? `${r2.destination} (${r2.min_value}-${r2.max_value ?? '∞'})` : null,
      });
    } else {
      for (const field of COMPARED_FIELDS) {
        const v1 = normCompare(r1[field]);
        const v2 = normCompare(r2[field]);
        if (v1 !== v2) {
          differingFields.push(field);
          diffs.push({
            rowIndex: i,
            field,
            pass1Value: r1[field] ?? null,
            pass2Value: r2[field] ?? null,
          });
        }
      }
    }

    const baseRow = (r1 ?? r2)!;
    draftRows.push({
      rowIndex: i,
      defaultStatus: 'draft',
      pass1Row: r1,
      pass2Row: r2,
      differingFields,
      selectedSource: 'pass1',
      resolved: {
        ...baseRow,
      },
    });
  }

  const c1 = (pass1.carrier_name ?? '').trim().toLowerCase();
  const c2 = (pass2.carrier_name ?? '').trim().toLowerCase();
  const carrierMismatch = c1 !== c2;

  return {
    hasDifferences: diffs.length > 0 || carrierMismatch,
    carrierMismatch,
    pass1Carrier: pass1.carrier_name ?? null,
    pass2Carrier: pass2.carrier_name ?? null,
    rowCountMismatch: pass1Lines.length !== pass2Lines.length,
    diffs,
    draftRows,
  };
}

export interface FreightTierLineComparable {
  id?: string;
  carrier_name: string;
  destination: string;
  tier_basis: 'weight_kg' | 'volume_cbm' | 'goods_value';
  min_value: number;
  max_value: number | null;
  boundary_rule?:
    | 'min_inclusive_max_exclusive'
    | 'min_exclusive_max_inclusive'
    | 'both_inclusive'
    | 'unspecified';
  volumetric_divisor?: number | null;
  unit_rate: number | null;
}

export type FreightTierIssueCode =
  | 'invalid_bounds'
  | 'negative_or_invalid_rate'
  | 'overlapping_tiers'
  | 'tier_gap'
  | 'unspecified_boundary_at_adjacent_tiers';

export interface FreightTierIssue {
  code: FreightTierIssueCode;
  severity: 'error' | 'warning';
  groupKey: string;
  rowIndices: number[];
  message: string;
}

export interface FreightTierValidationResult {
  valid: boolean;
  issues: FreightTierIssue[];
}

function normKey(s: string | null | undefined): string {
  return (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Kiểm tra tính liên tục và hợp lý của bảng bậc cước theo (hãng, điểm đến, cơ sở bậc).
 * Phát hiện chồng bậc (Ca 15), khoảng trống bậc, cận nghịch đảo, đơn giá/hệ số âm mà KHÔNG tự sửa số.
 */
export function validateFreightRateTiers(
  lines: ReadonlyArray<FreightTierLineComparable>
): FreightTierValidationResult {
  const issues: FreightTierIssue[] = [];

  lines.forEach((line, idx) => {
    const groupKey = `${normKey(line.carrier_name)} | ${normKey(line.destination)} | ${line.tier_basis}`;
    if (
      !Number.isFinite(line.min_value) ||
      line.min_value < 0 ||
      (line.max_value !== null && (!Number.isFinite(line.max_value) || line.max_value < line.min_value))
    ) {
      issues.push({
        code: 'invalid_bounds',
        severity: 'error',
        groupKey,
        rowIndices: [idx],
        message: `Dòng ${idx + 1} (${line.destination}): Cận bậc [${line.min_value} – ${line.max_value ?? 'trở lên'}] bị nghịch đảo hoặc âm.`,
      });
    }

    if (
      (line.unit_rate !== null && (!Number.isFinite(line.unit_rate) || line.unit_rate < 0)) ||
      (line.volumetric_divisor !== undefined &&
        line.volumetric_divisor !== null &&
        (!Number.isFinite(line.volumetric_divisor) || line.volumetric_divisor <= 0))
    ) {
      issues.push({
        code: 'negative_or_invalid_rate',
        severity: 'error',
        groupKey,
        rowIndices: [idx],
        message: `Dòng ${idx + 1} (${line.destination}): Đơn giá cước hoặc hệ số quy đổi không hợp lệ.`,
      });
    }
  });

  const groups = new Map<string, Array<{ idx: number; line: FreightTierLineComparable }>>();
  lines.forEach((line, idx) => {
    const key = `${normKey(line.carrier_name)}|${normKey(line.destination)}|${line.tier_basis}`;
    const bucket = groups.get(key) ?? [];
    bucket.push({ idx, line });
    groups.set(key, bucket);
  });

  for (const [key, items] of groups.entries()) {
    if (items.length < 2) continue;
    const sorted = [...items].sort((a, b) => {
      if (a.line.min_value !== b.line.min_value) return a.line.min_value - b.line.min_value;
      const aMax = a.line.max_value ?? Number.POSITIVE_INFINITY;
      const bMax = b.line.max_value ?? Number.POSITIVE_INFINITY;
      return aMax - bMax;
    });

    for (let i = 0; i < sorted.length - 1; i += 1) {
      const prev = sorted[i];
      const curr = sorted[i + 1];
      const prevMax = prev.line.max_value;

      if (prevMax === null || curr.line.min_value < prevMax) {
        issues.push({
          code: 'overlapping_tiers',
          severity: 'error',
          groupKey: key,
          rowIndices: [prev.idx, curr.idx],
          message: `${prev.line.carrier_name || 'Hãng VC'} → ${prev.line.destination}: Bậc ${prev.line.min_value}–${prevMax ?? '∞'} và bậc ${curr.line.min_value}–${curr.line.max_value ?? '∞'} bị chồng bậc.`,
        });
      } else if (curr.line.min_value > prevMax) {
        issues.push({
          code: 'tier_gap',
          severity: 'error',
          groupKey: key,
          rowIndices: [prev.idx, curr.idx],
          message: `${prev.line.carrier_name || 'Hãng VC'} → ${prev.line.destination}: Thiếu bậc cước trong khoảng trống ${prevMax} – ${curr.line.min_value}.`,
        });
      } else if (
        prevMax === curr.line.min_value &&
        (prev.line.boundary_rule === 'unspecified' ||
          curr.line.boundary_rule === 'unspecified' ||
          prev.line.boundary_rule === undefined ||
          curr.line.boundary_rule === undefined)
      ) {
        issues.push({
          code: 'unspecified_boundary_at_adjacent_tiers',
          severity: 'warning',
          groupKey: key,
          rowIndices: [prev.idx, curr.idx],
          message: `${prev.line.carrier_name || 'Hãng VC'} → ${prev.line.destination}: Điểm biên ${prevMax} chưa rõ thuộc bậc trên hay bậc dưới.`,
        });
      }
    }
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}
