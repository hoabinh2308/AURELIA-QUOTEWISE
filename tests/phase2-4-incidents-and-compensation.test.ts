import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildIncidentCommittedTermsSnapshot,
  evaluateIncidentsSummary,
} from '../src/lib/economics-engine';

describe('Phase 2.4 — Hồ sơ sự cố và tách 3 lớp bồi thường (Ca nghiệm thu 11)', () => {
  it('Ca nghiệm thu 11: kiện khai khoảng 60 triệu, hãng đề nghị đền 10 triệu -> nằm ở cột Đề nghị; chưa có chứng cứ chi trả thì tổng Đã nhận không tăng', () => {
    const summaryOfferedOnly = evaluateIncidentsSummary([
      {
        id: 'inc-ca11',
        sourceKind: 'shipment',
        status: 'negotiating',
        missingOrDamagedQty: 120,
        actualExtraCost: 60_000_000,
        carrierOfferedAmount: 10_000_000,
        shopAcceptedAmount: null,
        receivedCompensationAmount: null,
        payoutProofRef: null,
      },
    ]);

    expect(summaryOfferedOnly.totalCarrierOfferedCompensation).toBe(10_000_000);
    expect(summaryOfferedOnly.totalShopAcceptedCompensation).toBe(0);
    expect(summaryOfferedOnly.totalReceivedCompensation).toBe(0);
    expect(summaryOfferedOnly.pendingPayoutProofIds).toEqual([]);

    // Dù có nhập số đã nhận hoặc shop chấp nhận 25 triệu nhưng CHƯA có payoutProofRef (chứng cứ chi trả),
    // tổng tiền đã nhận vẫn KHÔNG được tăng và phải phát cảnh báo thiếu chứng cứ chi trả.
    const summaryNoProof = evaluateIncidentsSummary([
      {
        id: 'inc-ca11-no-proof',
        sourceKind: 'shipment',
        status: 'resolved',
        missingOrDamagedQty: 120,
        actualExtraCost: 60_000_000,
        carrierOfferedAmount: 10_000_000,
        shopAcceptedAmount: 25_000_000,
        receivedCompensationAmount: 10_000_000,
        payoutProofRef: null,
      },
    ]);

    expect(summaryNoProof.totalCarrierOfferedCompensation).toBe(10_000_000);
    expect(summaryNoProof.totalShopAcceptedCompensation).toBe(25_000_000);
    expect(summaryNoProof.totalReceivedCompensation).toBe(0);
    expect(summaryNoProof.pendingPayoutProofIds).toContain('inc-ca11-no-proof');
    expect(summaryNoProof.warnings.join(' ').toLowerCase()).toContain('chứng cứ');

    // Chỉ khi có cả receivedCompensationAmount > 0 VÀ payoutProofRef hợp lệ mới cộng vào Đã nhận.
    const summaryWithProof = evaluateIncidentsSummary([
      {
        id: 'inc-ca11-verified',
        sourceKind: 'shipment',
        status: 'closed',
        missingOrDamagedQty: 120,
        actualExtraCost: 60_000_000,
        carrierOfferedAmount: 10_000_000,
        shopAcceptedAmount: 22_000_000,
        receivedCompensationAmount: 22_000_000,
        payoutProofRef: 'UNC-GHN-20261126-01',
      },
    ]);

    expect(summaryWithProof.totalCarrierOfferedCompensation).toBe(10_000_000);
    expect(summaryWithProof.totalShopAcceptedCompensation).toBe(22_000_000);
    expect(summaryWithProof.totalReceivedCompensation).toBe(22_000_000);
    expect(summaryWithProof.pendingPayoutProofIds).toEqual([]);
  });

  it('Tạo committed_terms_snapshot chỉ lấy phương án chốt plan_versions và cam kết ĐÃ xác nhận (không trộn cam kết nháp)', () => {
    const snapshot = buildIncidentCommittedTermsSnapshot({
      planVersion: {
        id: 'pv-1',
        versionNumber: 2,
        selectedSupplierName: 'Xưởng Thâm Quyến A',
        lockedTotalKnown: 187_482_509,
        lockedDepositAmount: 56_000_000,
        lockedUnitCostMin: 112_000,
        lockedUnitCostMax: 118_000,
        committedAt: '2026-11-20T09:00:00Z',
      },
      commitments: [
        {
          id: 'com-confirmed',
          clauseText: 'Đền 100% giá trị khai báo nếu thất lạc kiện trên tuyến',
          counterpartyType: 'carrier',
          counterpartyName: 'Vận chuyển Bắc Nam',
          status: 'confirmed',
          confirmedByUser: true,
          sourceRef: 'Phụ lục vận đơn trang 2',
        },
        {
          id: 'com-draft',
          clauseText: 'Điều khoản nháp chưa xác nhận',
          counterpartyType: 'supplier',
          counterpartyName: 'Xưởng A',
          status: 'draft',
          confirmedByUser: false,
          sourceRef: 'Tin nhắn chưa duyệt',
        },
      ],
    });

    const json = JSON.stringify(snapshot);
    expect(json).toContain('Xưởng Thâm Quyến A');
    expect(json).toContain('Đền 100% giá trị khai báo');
    expect(json).toContain('Phụ lục vận đơn trang 2');
    expect(json).not.toContain('Điều khoản nháp chưa xác nhận');
  });

  it('Giao diện BatchIncidentsPanel bắt buộc che ảnh mở kiện trên trình duyệt và không có ô nhập số tài khoản', () => {
    const panelPath = path.resolve(
      process.cwd(),
      'src/components/batches/BatchIncidentsPanel.tsx'
    );
    expect(fs.existsSync(panelPath)).toBe(true);
    const source = fs.readFileSync(panelPath, 'utf8');

    expect(source).toContain('DocumentRedactor');
    expect(source).toContain('carrier_offered_amount');
    expect(source).toContain('shop_accepted_amount');
    expect(source).toContain('received_compensation_amount');
    expect(source).toContain('payout_proof_ref');
    expect(source).toContain('evidence_video_url');
    expect(source).toContain('assignee_name');
    expect(source).toContain('committed_terms_snapshot');
    expect(source.toLowerCase()).not.toContain('bank_account');
    expect(source.toLowerCase()).not.toContain('so_tai_khoan');
  });
});
