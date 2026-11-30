import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 1A.8 — Quote language & currency detection, Chinese & English glossary, side-by-side translation (Ca 14)', () => {
  it('defines source_language and translated_text on supplier_quotes in schema.sql and migrations', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);
    const quotes = catalog.tables['public.supplier_quotes'];
    expect(quotes.columns.source_language).toBeDefined();
    expect(quotes.columns.translated_text).toBeDefined();
  });

  it('Ca nghiệm thu 14: Chinese quote with 包邮 and 含税 generates destination-warehouse question, keeps shipping_fee null (not 0), and highlights glossary', async () => {
    const glossary = await import('@/lib/glossary');
    const validators = await import('@/lib/ai/validators');

    const chineseQuote = '单价 25 USD/件，起订量 200 件，包邮含税，定金 30%，现货发出。';

    const matches = glossary.detectGlossaryTerms(chineseQuote);
    const terms = matches.map((m) => m.term);
    expect(terms).toContain('包邮');
    expect(terms).toContain('含税');
    expect(terms).toContain('起订量');
    expect(terms).toContain('定金');
    expect(terms).toContain('现货');

    const langAndCurrency = glossary.detectLanguageAndCurrencyHint(chineseQuote);
    expect(langAndCurrency.detectedLanguage).toBe('zh');
    expect(langAndCurrency.detectedCurrency).toBe('USD');

    // English quote in USD must NOT default to CNY/NDT
    const englishQuote = 'Unit price $12.50 USD, MOQ 50 pcs, EXW Austin warehouse, free local pickup.';
    const enDetected = glossary.detectLanguageAndCurrencyHint(englishQuote);
    expect(enDetected.detectedLanguage).toBe('en');
    expect(enDetected.detectedCurrency).toBe('USD');
    expect(enDetected.detectedCurrency).not.toBe('CNY');

    // Vietnamese quote without explicit currency -> does NOT force CNY
    const viNoCur = 'Đơn giá 60k, số lượng 100 cái.';
    const viDetected = glossary.detectLanguageAndCurrencyHint(viNoCur);
    expect(viDetected.detectedLanguage).toBe('vi');
    expect(viDetected.detectedCurrency).not.toBe('CNY');

    // Code validator enforces Ca 14 even if AI mistakenly output shipping_fee = 0 for 包邮
    const checked = validators.validateAndSanitizeExtractedQuote({
      rawText: chineseQuote,
      extracted: {
        supplier_name: 'Guangzhou Garment Co',
        supplier_contact: null,
        quoted_item_name: 'T-shirt',
        quoted_unit: '件',
        unit_price: 25,
        currency: 'USD',
        source_language: 'zh',
        translated_text: 'Đơn giá 25 USD/chiếc, MOQ 200 chiếc, bao ship gồm thuế, cọc 30%, hàng sẵn.',
        moq: 200,
        price_tiers: [],
        shipping_fee: 0,
        shipping_status: 'included',
        vat_percent: null,
        vat_status: 'included',
        deposit_percent: 30,
        deposit_base: 'unconfirmed',
        estimated_delivery_date: null,
        lead_time_days: null,
        delivery_status: 'unconfirmed',
        quote_valid_until: null,
        ai_ambiguities: [],
        commercial_risk_flags: [],
      },
    });

    expect(checked.sanitized.shipping_fee).toBeNull();
    expect(checked.sanitized.shipping_status).toBe('unconfirmed');
    expect(
      checked.sanitized.ai_ambiguities.some((a) =>
        /miễn phí ship đến đâu|tới kho nào/i.test(a.suggested_question)
      )
    ).toBe(true);
    expect(checked.sanitized.translated_text).toBeTruthy();
  });

  it('includes Chinese & English glossary entries and renders side-by-side original + translation in QuoteExtractionDrawer', async () => {
    const glossary = await import('@/lib/glossary');
    const hasEnglish = glossary.PROCUREMENT_GLOSSARY.some((e) => e.language === 'en');
    const hasChinese = glossary.PROCUREMENT_GLOSSARY.some((e) => e.language === 'zh');
    expect(hasEnglish).toBe(true);
    expect(hasChinese).toBe(true);

    const drawerSrc = fs.readFileSync(
      path.join(root, 'src', 'components', 'quotes', 'QuoteExtractionDrawer.tsx'),
      'utf8'
    );
    expect(drawerSrc).toContain('Bản dịch tiếng Việt');
    expect(drawerSrc).toContain('Thuật ngữ');
  });
});
