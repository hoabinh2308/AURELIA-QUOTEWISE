import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateSqlScripts } from './helpers/sql-catalog-simulator';

const root = path.resolve(__dirname, '..');

describe('Phase 1B.5 — Commitments ledger, AI extraction from chat as pending proposals & source-cited Q&A ([AI 8])', () => {
  it('defines public.commitments in schema.sql and migrations with all 5 categories, confirmed_by_user, source_ref & RLS', () => {
    const schemaSql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');
    const catalog = simulateSqlScripts([schemaSql]);

    const tbl = catalog.tables['public.commitments'];
    expect(tbl).toBeDefined();
    expect(tbl.rlsEnabled).toBe(true);
    expect(tbl.columns['batch_id']).toBeDefined();
    expect(tbl.columns['category']).toBeDefined();
    expect(tbl.columns['commitment_text']).toBeDefined();
    expect(tbl.columns['source_ref']).toBeDefined();
    expect(tbl.columns['confirmed_by_user']).toBeDefined();
    expect(tbl.columns['confirmed_by']).toBeDefined();
    expect(tbl.columns['confirmed_at']).toBeDefined();

    for (const cat of [
      "'insurance'",
      "'declared_value'",
      "'max_compensation'",
      "'return_policy'",
      "'deposit_penalty'",
    ]) {
      expect(schemaSql).toContain(cat);
    }
  });

  it('defines COMMITMENT_EXTRACTION_PROMPT and COMMITMENT_QA_PROMPT in prompts.ts', async () => {
    const prompts = await import('@/lib/ai/prompts');
    const mod = prompts as Record<string, { version?: string; systemInstruction?: string }>;

    expect(mod.COMMITMENT_EXTRACTION_PROMPT).toBeDefined();
    expect(mod.COMMITMENT_QA_PROMPT).toBeDefined();
    expect(mod.COMMITMENT_EXTRACTION_PROMPT.version).toBeTruthy();
    expect(mod.COMMITMENT_QA_PROMPT.version).toBeTruthy();
  });

  it('marks every AI-extracted commitment as unconfirmed proposal (confirmed_by_user = false) and excludes unconfirmed commitments from Q&A', async () => {
    const guard = await import('@/lib/ai/commitment-guard');

    const extracted = guard.sanitizeExtractedCommitments([
      {
        category: 'max_compensation',
        title: 'Bồi thường tối đa khi thất lạc',
        commitment_text: 'Bồi thường tối đa 3 lần tiền cước vận chuyển nếu mất hàng không mua bảo hiểm',
        numeric_limit: null,
        currency: 'VND',
        counterparty_name: 'Hãng VC Alpha',
        source_ref: 'Tin nhắn Zalo ngày 20/11: "bồi thường tối đa 3 lần cước"',
        certainty: 'direct',
      },
      {
        category: 'deposit_penalty',
        title: 'Phạt trễ giao',
        commitment_text: 'Hủy cọc hoàn 100% nếu trễ quá 7 ngày — gửi về STK 012345678901',
        numeric_limit: 7,
        currency: null,
        counterparty_name: 'Xưởng B',
        source_ref: 'Chat WeChat dòng 12',
        certainty: 'inferred',
      },
    ]);

    expect(extracted).toHaveLength(2);
    // Luật D/E: AI không bao giờ tự xác nhận thay người dùng
    expect(extracted.every((c) => c.confirmed_by_user === false)).toBe(true);
    // Luật F: che STK nếu lộ trong text đề xuất
    expect(extracted[1].commitment_text).not.toContain('012345678901');

    // Khi chỉ có cam kết nháp (chưa xác nhận) -> Q&A KHÔNG được trả lời dựa vào cam kết chưa xác nhận
    const unconfirmedOnly = guard.filterConfirmedCommitmentsForQa([
      {
        id: 'c-draft',
        category: 'max_compensation',
        title: 'Bồi thường tối đa',
        commitment_text: 'Đền 3 lần cước',
        source_ref: 'Tin nhắn Zalo',
        counterparty_name: 'Hãng VC',
        confirmed_by_user: false,
        confirmed_at: null,
      },
    ]);
    expect(unconfirmedOnly.confirmed).toHaveLength(0);
    expect(unconfirmedOnly.emptyAnswer).toContain('Chưa có cam kết');

    // Khi có 1 cam kết ĐÃ XÁC NHẬN -> chỉ giữ cam kết đã xác nhận và xác minh trích nguồn Q&A
    const confirmedList = [
      {
        id: 'c-conf-1',
        category: 'max_compensation' as const,
        title: 'Bồi thường tối đa khi thất lạc',
        commitment_text: 'Đền tối đa 3 lần cước khi không mua bảo hiểm',
        source_ref: 'Hợp đồng VC mục 4.2 + Zalo 20/11',
        counterparty_name: 'Hãng VC Alpha',
        confirmed_by_user: true,
        confirmed_at: '2026-11-25T10:00:00Z',
      },
      {
        id: 'c-unconf-2',
        category: 'insurance' as const,
        title: 'Bảo hiểm nháp',
        commitment_text: 'Bảo hiểm 100%',
        source_ref: 'Chat nháp',
        counterparty_name: 'Hãng VC Alpha',
        confirmed_by_user: false,
        confirmed_at: null,
      },
    ];

    const filtered = guard.filterConfirmedCommitmentsForQa(confirmedList);
    expect(filtered.confirmed).toHaveLength(1);
    expect(filtered.confirmed[0].id).toBe('c-conf-1');

    // Nếu AI bịa trích ID của cam kết chưa xác nhận ('c-unconf-2') -> phải bị chặn
    const blockedFabricated = guard.verifyCommitmentQaAnswer({
      aiAnswer: {
        found: true,
        answer_text: 'Có bảo hiểm 100%',
        cited_commitment_ids: ['c-unconf-2'],
      },
      confirmedCommitments: filtered.confirmed,
    });
    expect(blockedFabricated.found).toBe(false);
    expect(blockedFabricated.citations).toHaveLength(0);

    // Trích đúng cam kết đã xác nhận -> trả kèm source_ref đầy đủ
    const validAnswer = guard.verifyCommitmentQaAnswer({
      aiAnswer: {
        found: true,
        answer_text: 'Mức bồi thường tối đa là 3 lần cước khi không mua bảo hiểm.',
        cited_commitment_ids: ['c-conf-1'],
      },
      confirmedCommitments: filtered.confirmed,
    });
    expect(validAnswer.found).toBe(true);
    expect(validAnswer.citations).toHaveLength(1);
    expect(validAnswer.citations[0].source_ref).toBe('Hợp đồng VC mục 4.2 + Zalo 20/11');
  });

  it('wires extract_commitments and ask_commitments in /api/ai-assist and BatchCommitmentsPanel into batch page', () => {
    const api = fs.readFileSync(path.join(root, 'src/app/api/ai-assist/route.ts'), 'utf8');
    const panel = fs.readFileSync(path.join(root, 'src/components/batches/BatchCommitmentsPanel.tsx'), 'utf8');
    const page = fs.readFileSync(path.join(root, 'src/app/(workspace)/batches/[id]/page.tsx'), 'utf8');

    expect(api).toContain('extract_commitments');
    expect(api).toContain('ask_commitments');
    expect(api).toContain('verifyCommitmentQaAnswer');
    expect(panel).toContain('confirmed_by_user');
    expect(panel).toContain('ask_commitments');
    expect(page).toContain('BatchCommitmentsPanel');
    expect(page).toContain("from('commitments')");
  });
});
