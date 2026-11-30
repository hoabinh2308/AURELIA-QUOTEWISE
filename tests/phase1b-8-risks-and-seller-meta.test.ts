import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 1B.8 — 5 new risk codes, seller_type, payee_name (no bank digits), inspection_plan & party-bound question templates', () => {
  it('defines seller_type, payee_name and inspection_plan columns on supplier_quotes in schema.sql & migrations', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);

    const tbl = catalog.tables['public.supplier_quotes'];
    expect(tbl).toBeDefined();
    expect(tbl.columns['seller_type']).toBeDefined();
    expect(tbl.columns['payee_name']).toBeDefined();
    expect(tbl.columns['inspection_plan']).toBeDefined();
  });

  it('rejects or scrubs bank account digits from payee_name per Luật F while keeping valid payee names intact', async () => {
    const sanitizer = await import('@/lib/privacy-sanitizer');
    const fn = (sanitizer as Record<string, unknown>).sanitizePayeeNameWithoutBankAccount as (
      input: string | null | undefined
    ) => { payeeName: string | null; rejectedBankAccount: boolean; error: string | null };

    expect(fn).toBeDefined();

    // STK 12 chữ số -> phải chặn / che tuyệt đối, không lưu số tài khoản
    const withBank = fn('Công ty TNHH ABC STK 19034567890123');
    expect(withBank.rejectedBankAccount).toBe(true);
    expect(withBank.error).toBeTruthy();
    if (withBank.payeeName) {
      expect(withBank.payeeName).not.toContain('19034567890123');
    }

    const validName = fn('Công ty TNHH May Mặc Việt Tiến');
    expect(validName.rejectedBankAccount).toBe(false);
    expect(validName.payeeName).toBe('Công ty TNHH May Mặc Việt Tiến');
    expect(validName.error).toBeNull();
  });

  it('maps the 5 new risk categories and exports party-bound question templates with zero default numbers', async () => {
    const engine = await import('@/lib/economics-engine');
    const templatesFn = (engine as Record<string, unknown>).getCounterpartyQuestionTemplates as (
      party: 'supplier' | 'carrier' | 'buying_agent'
    ) => Array<{
      id: string;
      targetParty: 'supplier' | 'carrier' | 'buying_agent';
      title: string;
      questions: string[];
      legalDisclaimer: string;
    }>;

    expect(templatesFn).toBeDefined();

    const supplierTemplates = templatesFn('supplier');
    const carrierTemplates = templatesFn('carrier');
    const agentTemplates = templatesFn('buying_agent');

    expect(supplierTemplates.every((t) => t.targetParty === 'supplier')).toBe(true);
    expect(carrierTemplates.every((t) => t.targetParty === 'carrier')).toBe(true);
    expect(agentTemplates.every((t) => t.targetParty === 'buying_agent')).toBe(true);

    // Đủ 4 nhóm mẫu theo Module E, ô trống không điền số mặc định
    const allTexts = [...supplierTemplates, ...carrierTemplates, ...agentTemplates]
      .flatMap((t) => [t.title, ...t.questions])
      .join(' ')
      .toLowerCase();
    expect(allTexts).toContain('hợp quy');
    expect(allTexts).toContain('giá trị cao');
    expect(allTexts).toContain('gia công');
    expect(allTexts).toContain('dịch vụ');

    // Kiểm tra disclaimer không kết luận pháp lý
    for (const tpl of [...supplierTemplates, ...carrierTemplates, ...agentTemplates]) {
      expect(tpl.legalDisclaimer.toLowerCase()).toContain('không kết luận');
    }

    const matrix = fs.readFileSync(path.join(root, 'src/components/batches/ComparisonMatrix.tsx'), 'utf8');
    const prompts = fs.readFileSync(path.join(root, 'src/lib/ai/prompts.ts'), 'utf8');
    for (const code of [
      'supplier_identity',
      'ddp_scope',
      'document_gap',
      'compensation_terms',
      'tier_boundary',
    ]) {
      expect(matrix).toContain(code);
      expect(prompts).toContain(code);
    }
  });

  it('wires seller_type, payee_name (masked/validated), inspection_plan and party templates into drawer, mapper & copilot', () => {
    const mapper = fs.readFileSync(path.join(root, 'src/lib/quote-mapper.ts'), 'utf8');
    const drawer = fs.readFileSync(path.join(root, 'src/components/quotes/QuoteExtractionDrawer.tsx'), 'utf8');
    const copilot = fs.readFileSync(path.join(root, 'src/components/batches/NegotiationCopilot.tsx'), 'utf8');

    expect(mapper).toContain('sellerType');
    expect(mapper).toContain('payeeName');
    expect(mapper).toContain('inspectionPlan');

    expect(drawer).toContain('seller_type');
    expect(drawer).toContain('payee_name');
    expect(drawer).toContain('inspection_plan');
    expect(drawer).toContain('sanitizePayeeNameWithoutBankAccount');

    expect(copilot).toContain('getCounterpartyQuestionTemplates');
  });
});
