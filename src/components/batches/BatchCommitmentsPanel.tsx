'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  MessageSquareQuote,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import type { SanitizedCommitmentProposal, VerifiedCommitmentQaResult } from '@/lib/ai/commitment-guard';
import { sanitizeTextForStorage } from '@/lib/procurement-actions';
import type { BatchCommitment, CommitmentCategory } from '@/types/database';
import { formatDbError, runWithRetry } from '@/components/layout/db-error';
import TermHelpTip from '@/components/ui/TermHelpTip';

const CATEGORY_LABELS: Record<CommitmentCategory, string> = {
  insurance: 'Bảo hiểm hàng hóa',
  declared_value: 'Giá trị khai báo',
  max_compensation: 'Mức bồi thường tối đa',
  return_policy: 'Điều kiện đổi trả / hàng lỗi',
  deposit_penalty: 'Phạt cọc / hủy hoặc trễ hạn',
};

export default function BatchCommitmentsPanel({
  batchId,
  commitments,
  onChanged,
}: {
  batchId: string;
  commitments: BatchCommitment[];
  onChanged: () => void;
}) {
  const [category, setCategory] = useState<CommitmentCategory>('insurance');
  const [title, setTitle] = useState('');
  const [commitmentText, setCommitmentText] = useState('');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [sourceRef, setSourceRef] = useState('');
  const [chatText, setChatText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [qaQuestion, setQaQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [qaResult, setQaResult] = useState<VerifiedCommitmentQaResult | null>(null);
  const [activeComposer, setActiveComposer] = useState<'none' | 'chat' | 'manual'>('none');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const confirmedCount = commitments.filter((c) => c.confirmed_by_user).length;
  const pendingCount = commitments.length - confirmedCount;

  async function addManualCommitment(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !commitmentText.trim()) {
      setErr('Hãy nhập tiêu đề và nội dung cam kết cần theo dõi.');
      return;
    }

    setSaving(true);
    setErr(null);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setSaving(false);
      setErr('Phiên đăng nhập đã hết hạn.');
      return;
    }

    const { error } = await runWithRetry(() =>
      supabase.from('commitments').insert({
        user_id: user.id,
        batch_id: batchId,
        category,
        title: sanitizeTextForStorage(title.trim()),
        commitment_text: sanitizeTextForStorage(commitmentText.trim()),
        counterparty_name: counterpartyName.trim()
          ? sanitizeTextForStorage(counterpartyName.trim())
          : null,
        source_ref: sourceRef.trim() ? sanitizeTextForStorage(sourceRef.trim()) : null,
        certainty: 'direct',
        confirmed_by_user: false,
      })
    );

    setSaving(false);
    if (error) {
      setErr(formatDbError(error));
      return;
    }

    setTitle('');
    setCommitmentText('');
    setCounterpartyName('');
    setSourceRef('');
    setActiveComposer('none');
    onChanged();
  }

  async function extractFromChat() {
    if (!chatText.trim()) {
      setErr('Vui lòng dán lịch sử chat trước khi trích cam kết.');
      return;
    }

    setExtracting(true);
    setErr(null);
    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'extract_commitments',
          chatText,
        }),
      });
      const json = (await res.json()) as {
        proposals?: SanitizedCommitmentProposal[];
        error?: string;
      };
      if (!res.ok || !json.proposals) {
        setErr(json.error ?? 'Không trích được cam kết bằng AI. Bạn có thể tự nhập bên dưới.');
        setExtracting(false);
        return;
      }

      if (json.proposals.length === 0) {
        setErr('Không phát hiện điều khoản cam kết thuộc 5 nhóm trong đoạn chat này.');
        setExtracting(false);
        return;
      }

      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setErr('Phiên đăng nhập đã hết hạn.');
        setExtracting(false);
        return;
      }

      const rows = json.proposals.map((p) => ({
        user_id: user.id,
        batch_id: batchId,
        category: p.category,
        title: p.title,
        commitment_text: p.commitment_text,
        numeric_limit: p.numeric_limit,
        currency: p.currency,
        counterparty_name: p.counterparty_name,
        source_ref: p.source_ref,
        certainty: p.certainty,
        confirmed_by_user: false,
      }));

      const { error } = await runWithRetry(() => supabase.from('commitments').insert(rows));
      if (error) {
        setErr(formatDbError(error));
        setExtracting(false);
        return;
      }

      setChatText('');
      setActiveComposer('none');
      onChanged();
    } catch {
      setErr('Không kết nối được AI lúc này. Bạn hãy thêm cam kết thủ công bên dưới.');
    }
    setExtracting(false);
  }

  async function confirmCommitment(item: BatchCommitment) {
    setErr(null);
    const { error } = await runWithRetry(() =>
      createClient()
        .from('commitments')
        .update({
          confirmed_by_user: true,
          confirmed_at: new Date().toISOString(),
        })
        .eq('id', item.id)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  async function removeCommitment(id: string) {
    setErr(null);
    const { error } = await runWithRetry(() =>
      createClient().from('commitments').delete().eq('id', id)
    );
    if (error) {
      setErr(formatDbError(error));
      return;
    }
    onChanged();
  }

  async function askCommitments() {
    if (!qaQuestion.trim()) {
      setErr('Hãy nhập câu hỏi tra cứu cam kết (ví dụ: hỏng hoặc mất hàng đền tối đa bao nhiêu?).');
      return;
    }

    setAsking(true);
    setErr(null);
    try {
      const res = await fetch('/api/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'ask_commitments',
          question: qaQuestion,
          commitments: commitments.map((c) => ({
            id: c.id,
            category: c.category,
            title: c.title,
            commitment_text: c.commitment_text,
            source_ref: c.source_ref,
            counterparty_name: c.counterparty_name,
            confirmed_by_user: c.confirmed_by_user,
            confirmed_at: c.confirmed_at,
          })),
        }),
      });
      const json = (await res.json()) as {
        qaResult?: VerifiedCommitmentQaResult;
        error?: string;
      };
      if (!res.ok || !json.qaResult) {
        setErr(json.error ?? 'Không tra cứu được sổ cam kết.');
        setAsking(false);
        return;
      }
      setQaResult(json.qaResult);
    } catch {
      setErr('Không kết nối được dịch vụ hỏi đáp cam kết.');
    }
    setAsking(false);
  }

  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE6F5] pb-3.5">
        <div className="flex items-center gap-2">
          <BookOpenCheck size={18} className="text-[#0B47CF]" />
          <h2 className="flex items-center text-base font-bold text-[#0B1321]">
            <span>Sổ cam kết ({commitments.length})</span>
            <TermHelpTip
              term="Sổ cam kết 5 nhóm điều khoản"
              meaning="Lưu các thỏa thuận bảo hiểm, bồi thường, đổi trả, phạt trễ kèm tin nhắn gốc để đối chiếu khi có sự cố."
            />
          </h2>
          {pendingCount > 0 && (
            <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-bold text-[#9A3412]">
              {pendingCount} chờ duyệt
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveComposer((v) => (v === 'chat' ? 'none' : 'chat'))}
            className={activeComposer === 'chat' ? 'btn-primary min-h-[34px] px-3 py-1.5 text-xs' : 'btn-ghost min-h-[34px] px-3 py-1.5 text-xs text-[#0B47CF]'}
          >
            <Sparkles size={13} /> Trích từ chat (AI)
          </button>
          <button
            type="button"
            onClick={() => setActiveComposer((v) => (v === 'manual' ? 'none' : 'manual'))}
            className={activeComposer === 'manual' ? 'btn-ghost min-h-[34px] px-3 py-1.5 text-xs' : 'btn-primary min-h-[34px] px-3 py-1.5 text-xs'}
          >
            {activeComposer === 'manual' ? 'Đóng' : (<><Plus size={14} /> Thêm cam kết</>)}
          </button>
        </div>
      </div>

      {/* Trích cam kết từ lịch sử chat thành đề xuất (mở khi bấm) */}
      {activeComposer === 'chat' && (
        <div className="space-y-2.5 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1321]">
            <MessageSquareQuote size={14} className="text-[#0B47CF]" /> Dán đoạn chat chứa cam kết
          </div>
          <textarea
            rows={3}
            className="input bg-white font-sans text-xs sm:text-sm"
            placeholder="Dán tin nhắn về bảo hiểm, bồi thường, đổi trả hoặc phạt trễ..."
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveComposer('none')}
              className="btn-ghost min-h-[34px] bg-white px-3 py-1.5 text-xs"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={extracting}
              onClick={extractFromChat}
              className="btn-primary min-h-[34px] px-3.5 py-1.5 text-xs"
            >
              <Sparkles size={13} />{' '}
              {extracting ? 'Đang trích...' : 'Trích cam kết chờ xác nhận'}
            </button>
          </div>
        </div>
      )}

      {/* Form thêm thủ công cam kết (mở khi bấm) */}
      {activeComposer === 'manual' && (
        <form
          onSubmit={addManualCommitment}
          className="space-y-4 rounded-[14px] border border-[#DCE6F5] bg-[#F8FAFE] p-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Nhóm điều khoản</label>
              <select
                className="input bg-white text-xs sm:text-sm"
                value={category}
                onChange={(e) => setCategory(e.target.value as CommitmentCategory)}
              >
                {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Tiêu đề cam kết *</label>
              <input
                className="input bg-white text-xs sm:text-sm"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Đối tác cam kết</label>
              <input
                className="input bg-white text-xs sm:text-sm"
                value={counterpartyName}
                onChange={(e) => setCounterpartyName(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Nguồn dẫn (tên tệp / ngày chat)</label>
              <input
                className="input bg-white text-xs sm:text-sm"
                value={sourceRef}
                onChange={(e) => setSourceRef(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="label">Nội dung cam kết *</label>
            <textarea
              rows={2}
              className="input bg-white text-xs sm:text-sm"
              value={commitmentText}
              onChange={(e) => setCommitmentText(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveComposer('none')}
              className="btn-ghost min-h-[34px] bg-white px-3 py-1.5 text-xs"
            >
              Đóng
            </button>
            <button type="submit" disabled={saving} className="btn-primary min-h-[36px] px-4 py-1.5 text-xs">
              <Plus size={14} /> Lưu cam kết
            </button>
          </div>
        </form>
      )}

      {commitments.length === 0 && activeComposer === 'none' && (
        <div className="rounded-[12px] border border-dashed border-[#DCE6F5] bg-[#F8FAFE] py-8 text-center text-xs font-medium text-[#64748B]">
          Chưa có cam kết nào
        </div>
      )}

      {/* Danh sách cam kết */}
      {commitments.length > 0 && (
        <div className="space-y-2">
          {commitments.map((c) => (
            <div
              key={c.id}
              className={`flex flex-col gap-2 rounded-[12px] border px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
                c.confirmed_by_user
                  ? 'border-[#DCE6F5] bg-[#F5F8FE]'
                  : 'border-[#D97706]/40 bg-[#FFF7ED]'
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 font-bold text-[#0B1321]">
                  <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-[#0B47CF]">
                    {CATEGORY_LABELS[c.category]}
                  </span>
                  <span>{c.title}</span>
                  {c.confirmed_by_user ? (
                    <span className="rounded-full bg-[#E6F6EC] px-2 py-0.5 text-[10px] font-bold text-[#15803D]">
                      Đã xác nhận
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#9A3412]">
                      Đề xuất AI / nháp — chờ xác nhận
                    </span>
                  )}
                </div>
                <p className="text-[#0B1321]">{c.commitment_text}</p>
                <div className="flex flex-wrap gap-3 text-[11px] text-[#475569]">
                  {c.counterparty_name && <span>Đối tác: <b>{c.counterparty_name}</b></span>}
                  {c.source_ref && <span>Nguồn: “{c.source_ref}”</span>}
                  {c.confirmed_at && <span>Xác nhận lúc: {c.confirmed_at.slice(0, 10)}</span>}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {!c.confirmed_by_user && (
                  <button
                    type="button"
                    onClick={() => confirmCommitment(c)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#15803D] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#166534]"
                  >
                    <CheckCircle2 size={13} /> Xác nhận cam kết
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Xóa cam kết"
                  onClick={() => removeCommitment(c.id)}
                  className="rounded-lg p-1.5 text-[#A4202E] hover:bg-[#FDECEE]"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Hỏi lại theo cam kết đã xác nhận (chỉ hiện khi đã có cam kết) */}
      {commitments.length > 0 && (
        <div className="space-y-2 rounded-[14px] border border-[#6BA3F5]/40 bg-[#ECF3FE]/50 p-3.5">
          <label className="block text-xs font-bold text-[#0B1321]">
            Tra cứu nhanh cam kết đã xác nhận
          </label>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
            <textarea
              rows={2}
              className="input min-h-[76px] w-full resize-y bg-white font-sans text-sm leading-relaxed sm:min-h-[46px] sm:flex-1"
              placeholder="Hỏi về đền bù, đổi trả, phạt trễ..."
              value={qaQuestion}
              onChange={(e) => setQaQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void askCommitments();
                }
              }}
            />
            <button
              type="button"
              disabled={asking}
              onClick={askCommitments}
              className="btn-primary min-h-[44px] shrink-0 px-4 py-2 text-xs sm:text-sm"
            >
              <Search size={14} /> {asking ? 'Đang tra cứu...' : 'Tra cứu'}
            </button>
          </div>

          {qaResult && (
            <div
              className={`space-y-1.5 rounded-[10px] border p-3 text-xs ${
                qaResult.found
                  ? 'border-[#15803D]/30 bg-white text-[#0B1321]'
                  : 'border-[#B45309]/30 bg-[#FFF7ED] text-[#9A3412]'
              }`}
            >
              <p className="font-medium leading-relaxed">{qaResult.answerText}</p>
              {qaResult.citations.length > 0 && (
                <div className="space-y-1 border-t border-[#DCE6F5] pt-1.5 text-[11px] text-[#475569]">
                  <div className="font-bold text-[#0B47CF]">Nguồn đối chiếu đã xác nhận:</div>
                  {qaResult.citations.map((cit) => (
                    <div key={cit.id}>
                      • <b>{cit.title}</b> ({CATEGORY_LABELS[cit.category]}): {cit.source_ref ?? 'Đã xác nhận trong sổ'}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {err && (
        <div className="flex items-start gap-2 rounded-[12px] bg-[#FDECEE] px-3 py-2 text-xs font-semibold text-[#A4202E]">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}
    </section>
  );
}
