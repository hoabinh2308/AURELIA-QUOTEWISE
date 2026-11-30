import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  countNumericTokensBeforeCaret,
  findCaretAfterNumericTokens,
  formatNumberWithCommas,
  sanitizeRawNumericString,
} from '@/lib/number-format';
import { formatDbError } from '@/components/layout/db-error';
import { evaluateBatchQuotes, evaluateFreightRateLines, normalizeLocation } from '@/lib/economics-engine';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Feedback fixes regression suite (#1, #4-#19)', () => {
  it('#1 formats numbers with comma thousand separators and preserves caret tokens', () => {
    expect(formatNumberWithCommas(90000)).toBe('90,000');
    expect(formatNumberWithCommas('360000')).toBe('360,000');
    expect(formatNumberWithCommas('5,000,000')).toBe('5,000,000');
    expect(formatNumberWithCommas('1234.56')).toBe('1,234.56');
    expect(formatNumberWithCommas('0004500')).toBe('4,500');
    expect(formatNumberWithCommas('', { allowDecimal: false })).toBe('');
    expect(formatNumberWithCommas('-150000', { allowNegative: true })).toBe('-150,000');

    expect(sanitizeRawNumericString('1,234.5.6abc')).toBe('1234.56');
    expect(sanitizeRawNumericString('.5')).toBe('0.5');
    expect(sanitizeRawNumericString('90,000', { allowDecimal: false })).toBe('90000');

    const before = countNumericTokensBeforeCaret('1,234', 4);
    expect(before).toBe(3);
    expect(findCaretAfterNumericTokens('12,345', 3)).toBe(4);
  });

  it('#4 maps SQL check and constraint errors to friendly Vietnamese messages', () => {
    const convErr = formatDbError({
      code: '23514',
      message: 'new row for relation "supplier_quotes" violates check constraint "supplier_quotes_conversion_factor_check"',
    });
    expect(convErr).toContain('Hệ số quy đổi');
    expect(convErr).not.toContain('supplier_quotes_conversion_factor_check');
    expect(convErr).not.toContain('violates check constraint');

    const fxErr = formatDbError({ code: '23514', message: 'violates check constraint "fx_rate_positive"' });
    expect(fxErr).toContain('Tỷ giá');

    const dupErr = formatDbError({ code: '23505', message: 'duplicate key value violates unique constraint' });
    expect(dupErr).toContain('trùng');
    expect(dupErr).not.toContain('duplicate key');
  });

  it('#11 normalizes city names regardless of dots or extra whitespace and preserves included domestic shipping', () => {
    expect(normalizeLocation('TP.HCM')).toBe('tp hcm');
    expect(normalizeLocation('TP HCM ')).toBe('tp hcm');
    expect(normalizeLocation('  Hà   Nội ')).toBe('hà nội');

    const freightMatch = evaluateFreightRateLines({
      destination: 'TP HCM ',
      actualWeightKg: 40,
      lines: [
        {
          id: 'hcm-1',
          carrierName: 'Nhà xe Nam Bắc',
          destination: 'TP.HCM',
          tierBasis: 'weight_kg',
          minValue: 10,
          maxValue: 50,
          boundaryRule: 'both_inclusive',
          chargeMethod: 'actual_weight',
          volumetricDivisor: null,
          unitRate: 10000,
          currency: 'VND',
          isFromPrice: false,
          status: 'confirmed',
        },
      ],
    });
    expect(freightMatch.status).toBe('matched');
    expect(freightMatch.freightCost).toBe(400000);

    const [anLac] = evaluateBatchQuotes(
      {
        procurementMode: 'regular_restock',
        targetQuantity: 120,
        usableInventory: 0,
        unitLabel: 'cái',
        expectedSellingPrice: 180000,
        platformFeePercent: 10,
        maxDepositBudget: 5000000,
        requiredDeliveryDate: null,
        actualWeightKg: 60,
        dimensionsCm: null,
        destinationWarehouse: 'TP HCM ',
        weights: { cost: 60, deposit: 20, speed: 20 },
        freightRateLines: [
          {
            id: 'hcm-1',
            carrierName: 'Nhà xe Nam Bắc',
            destination: 'TP.HCM',
            tierBasis: 'weight_kg',
            minValue: 10,
            maxValue: 50,
            boundaryRule: 'both_inclusive',
            chargeMethod: 'actual_weight',
            volumetricDivisor: null,
            unitRate: 10000,
            currency: 'VND',
            isFromPrice: false,
            status: 'confirmed',
          },
        ],
      },
      [
        {
          id: 'an-lac',
          supplierName: 'Xưởng Gốm Sứ An Lạc',
          unitPrice: 100000,
          currency: 'VND',
          quotedUnit: 'cái',
          moq: 100,
          priceTiers: [],
          depositPercent: 30,
          depositBase: 'goods_only',
          estimatedDeliveryDate: '2026-12-05',
          leadTimeDays: 5,
          deliveryStatus: 'confirmed',
          shippingFee: null,
          shippingStatus: 'included',
          vatPercent: null,
          vatStatus: 'included',
          commercialRiskFlags: [],
          isReviewedByUser: true,
        },
      ]
    );
    expect(anLac.confirmationState).toBe('confirmed');
    expect(anLac.missingItems).toEqual([]);
    expect(anLac.shippingCost).toBe(0);

    const engineSrc = readSrc('src/lib/economics-engine.ts');
    expect(engineSrc).toContain('quoteIncludesWarehouseDelivery');
    expect(engineSrc).toContain("q.shippingStatus === 'included'");
    expect(engineSrc).toContain('primaryVariant = evaluatedVariants[0]');
  });

  it('#5/#6/#7/#8/#9/#10/#12/#13/#15/#16/#17/#18/#19 structural guarantees are present', () => {
    // #5 & #19: QuoteExtractionDrawer core/advanced clarity, risk labels, BulkSpreadsheetImportModal
    const drawerSrc = readSrc('src/components/quotes/QuoteExtractionDrawer.tsx');
    expect(drawerSrc).toContain('RISK_CATEGORY_LABELS');
    expect(drawerSrc).toContain('Phần 1 · Thông tin cốt lõi');
    expect(drawerSrc).toContain('Phần 2 · Tùy chọn nâng cao');
    expect(drawerSrc).toContain('BulkSpreadsheetImportModal');

    // #19: BulkSpreadsheetImportModal renders via createPortal above drawer
    const bulkSrc = readSrc('src/components/imports/BulkSpreadsheetImportModal.tsx');
    expect(bulkSrc).toContain('createPortal');
    expect(bulkSrc).toContain('z-[70]');

    // #6 & #7: ComparisonMatrix displays contingency range and interactive deposit variant switcher
    const matrixSrc = readSrc('src/components/batches/ComparisonMatrix.tsx');
    expect(matrixSrc).toContain('selectedVariantByQuote');
    expect(matrixSrc).toContain('displayRange');
    expect(matrixSrc).toContain('Dự phòng phát sinh');

    // #6 & #13: Batch detail page uses schema fallback and suppresses duplicate banner / UUID
    const batchPageSrc = readSrc('src/app/(workspace)/batches/[id]/page.tsx');
    expect(batchPageSrc).toContain("mutateWithSchemaFallback");
    expect(batchPageSrc).toContain("procurement_batches");
    expect(batchPageSrc).toContain('hideDiscrepancyBanner');
    expect(batchPageSrc).not.toContain('disc.shipmentId.slice');

    // #8: BatchFreightRatesPanel inline edit & boundary 1-click quick fix
    const freightSrc = readSrc('src/components/batches/BatchFreightRatesPanel.tsx');
    expect(freightSrc).toContain('Áp dụng quy tắc chuẩn');
    expect(freightSrc).toContain('editingId');

    // #9: QA textarea + source_ref sanitization
    const commitSrc = readSrc('src/components/batches/BatchCommitmentsPanel.tsx');
    expect(commitSrc).toContain('<textarea');
    const guardSrc = readSrc('src/lib/ai/commitment-guard.ts');
    expect(guardSrc).toContain('nguồn đã xác nhận');

    // #10: print via hidden iframe without window.open blank tab bug
    const printSrc = readSrc('src/lib/exports/print-report.ts');
    expect(printSrc).toContain("createElement('iframe')");
    expect(printSrc).not.toContain("window.open('', '_blank'");

    // #12: FrozenPlanVersionsPanel explains freeze diff flow and translates enum labels
    const frozenSrc = readSrc('src/components/batches/FrozenPlanVersionsPanel.tsx');
    expect(frozenSrc).toContain('DEPOSIT_BASE_LABELS');
    expect(frozenSrc).toContain('PRICE_BASIS_LABELS');
    expect(frozenSrc).toContain('v{activeVersion.version_number + 1}');

    // #14: GuideRoadmap uses Image and all 6 step PNGs exist in public/images/guide
    const guideSrc = readSrc('src/components/settings/GuideRoadmap.tsx');
    expect(guideSrc).toContain('screenshotSrc');
    for (let i = 1; i <= 6; i += 1) {
      const pngPath = path.join(ROOT, 'public', 'images', 'guide', `step-${i}.png`);
      expect(fs.existsSync(pngPath)).toBe(true);
      expect(fs.statSync(pngPath).size).toBeGreaterThan(10000);
    }

    // #15: Persistent UI mode indicator and switcher in AppShell
    const shellSrc = readSrc('src/components/layout/AppShell.tsx');
    expect(shellSrc).toContain('UI_MODE_META');

    // #16: TermHelpTip renders through React Portal with fixed viewport positioning
    const tipSrc = readSrc('src/components/ui/TermHelpTip.tsx');
    expect(tipSrc).toContain('createPortal');
    expect(tipSrc).toContain('fixed');

    // #17 & #18: Redactor removes overflowing "ĐÃ CHE" text and aligns against tight img rect
    const browserRedactorSrc = readSrc('src/lib/browser-redactor.ts');
    expect(browserRedactorSrc).not.toContain('ĐÃ CHE');
    const docRedactorSrc = readSrc('src/components/redaction/DocumentRedactor.tsx');
    expect(docRedactorSrc).not.toContain('ĐÃ CHE (');
    expect(docRedactorSrc).toContain('imgRef');
    expect(docRedactorSrc).toContain('w-fit');
  });
});
