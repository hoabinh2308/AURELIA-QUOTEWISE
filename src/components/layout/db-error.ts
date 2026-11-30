export interface DbErrorLike {
  code?: string | null;
  message?: string | null;
}

export function isMissingSchemaObjectError(err: DbErrorLike | null | undefined): boolean {
  if (!err) return false;
  const code = (err.code ?? '').toUpperCase();
  const msg = (err.message ?? '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42703' ||
    code === '42883' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the column') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

export function extractMissingColumnName(err: DbErrorLike | null | undefined): string | null {
  if (!err?.message) return null;
  const m =
    err.message.match(/could not find the '([^']+)' column/i) ??
    err.message.match(/column ["']?([a-zA-Z0-9_]+)["']? of relation/i);
  return m?.[1] ?? null;
}

export function isSchemaCacheError(err: DbErrorLike | null | undefined): boolean {
  if (!err) return false;
  if (isMissingSchemaObjectError(err)) return false;
  const code = (err.code ?? '').toUpperCase();
  const msg = (err.message ?? '').toLowerCase();
  return code === 'PGRST002' || msg.includes('schema cache');
}

export function formatDbError(err: DbErrorLike | null | undefined): string {
  if (!err) return 'Đã xảy ra lỗi không xác định.';
  const code = (err.code ?? '').toUpperCase();
  const msg = (err.message ?? '').toLowerCase();

  if (isMissingSchemaObjectError(err)) {
    return 'Cơ sở dữ liệu Supabase chưa có đủ bảng hoặc cột dữ liệu mới. Vui lòng cập nhật các file migration trong supabase/migrations.';
  }
  if (isSchemaCacheError(err)) {
    return 'Cơ sở dữ liệu Supabase đang gặp lỗi nạp schema cache (PGRST002). Hãy vào Supabase Dashboard → Project Settings → Restart project (hoặc thử tải lại sau ít giây).';
  }
  if (msg.includes('jwt') || msg.includes('not authenticated') || msg.includes('session')) {
    return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  }
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('fetch')) {
    return 'Không kết nối được tới máy chủ cơ sở dữ liệu. Vui lòng kiểm tra kết nối mạng.';
  }
  if (code === '23514' || msg.includes('violates check constraint')) {
    if (msg.includes('conversion_factor')) {
      return 'Hệ số quy đổi về đơn vị đợt phải lớn hơn 0 (hoặc để trống nếu cùng đơn vị).';
    }
    if (msg.includes('fx_rate')) {
      return 'Tỷ giá quy đổi ngoại tệ phải lớn hơn 0.';
    }
    if (msg.includes('moq')) {
      return 'Số lượng tối thiểu (MOQ) phải lớn hơn hoặc bằng 1.';
    }
    if (msg.includes('vat_percent') || msg.includes('deposit_percent') || msg.includes('percent')) {
      return 'Giá trị phần trăm phải nằm trong khoảng từ 0 đến 100.';
    }
    return 'Một số giá trị nhập chưa hợp lệ (số âm hoặc vượt giới hạn cho phép). Vui lòng kiểm tra lại.';
  }
  if (code === '23505' || msg.includes('duplicate key')) {
    return 'Bản ghi bị trùng thông tin duy nhất. Vui lòng kiểm tra mã hoặc chứng từ đã tồn tại.';
  }
  if (code === '23502' || msg.includes('violates not-null constraint')) {
    return 'Thiếu thông tin bắt buộc trước khi lưu. Vui lòng kiểm tra lại các trường có dấu *.';
  }
  if (code === '23503' || msg.includes('violates foreign key constraint')) {
    return 'Dữ liệu liên kết (đợt nhập hoặc báo giá) không còn tồn tại. Vui lòng tải lại trang.';
  }
  if (msg.includes('plan_versions is immutable')) {
    return 'Dữ liệu đang gắn với phiên bản chốt đã khóa nên không thể xóa trực tiếp theo cách này.';
  }
  return 'Không thể lưu dữ liệu. Vui lòng kiểm tra lại thông tin và thử lại.';
}

export async function runWithRetry<T extends { error: DbErrorLike | null }>(
  fn: () => PromiseLike<T>,
  waitMs = 700
): Promise<T> {
  const first = await fn();
  if (!isSchemaCacheError(first.error)) return first;
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  return await fn();
}

const knownMissingColsByTable = new Map<string, Set<string>>();

/**
 * Thử ghi/cập nhật payload; nếu PostgREST báo PGRST204 (thiếu cột mới do chưa chạy migration),
 * tự bỏ đúng cột chưa có trên DB, ghi nhớ trong phiên và thử lại để không chặn luồng lưu dữ liệu cốt lõi.
 */
export async function mutateWithSchemaFallback<T extends { error: DbErrorLike | null }>(
  payload: Record<string, unknown>,
  execute: (currentPayload: Record<string, unknown>) => PromiseLike<T>,
  maxStrips = 20,
  tableKey?: string
): Promise<T> {
  const current: Record<string, unknown> = { ...payload };
  if (tableKey) {
    const cached = knownMissingColsByTable.get(tableKey);
    if (cached) {
      cached.forEach((col) => {
        delete current[col];
      });
    }
  }
  let lastResult = await runWithRetry(() => execute(current));

  for (let i = 0; i < maxStrips; i += 1) {
    if (!lastResult.error) return lastResult;
    const missingCol = extractMissingColumnName(lastResult.error);
    if (!missingCol || !(missingCol in current)) return lastResult;
    if (tableKey) {
      let set = knownMissingColsByTable.get(tableKey);
      if (!set) {
        set = new Set<string>();
        knownMissingColsByTable.set(tableKey, set);
      }
      set.add(missingCol);
    }
    delete current[missingCol];
    lastResult = await execute(current);
  }
  return lastResult;
}
