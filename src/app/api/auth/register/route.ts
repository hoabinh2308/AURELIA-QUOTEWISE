import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  checkAndRecordInMemoryRegisterAttempt,
  hashClientIdentifier,
  isMissingDbSchemaObject,
  loadRegisterRateLimitConfig,
} from '@/lib/ai-quota';

export const runtime = 'nodejs';

function extractClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'local-client';
}

export async function POST(req: Request) {
  const rateCfg = loadRegisterRateLimitConfig(process.env);
  if (!rateCfg.enabled) {
    return NextResponse.json({ error: rateCfg.userMessage }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const shopName = typeof body.shopName === 'string' ? body.shopName.trim() : '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'Địa chỉ email chưa hợp lệ.' }, { status: 400 });
  }
  if (!password || password.length < 6) {
    return NextResponse.json({ error: 'Mật khẩu cần tối thiểu 6 ký tự.' }, { status: 400 });
  }
  if (!shopName) {
    return NextResponse.json({ error: 'Vui lòng nhập tên shop hoặc tên hiển thị.' }, { status: 400 });
  }

  const supabase = createClient();
  const ipHash = hashClientIdentifier(extractClientIp(req));

  const rateRes = await supabase.rpc('check_and_record_register_attempt', {
    p_ip_hash: ipHash,
    p_max_attempts: rateCfg.maxAttemptsPerHour,
    p_window_seconds: 3600,
  });

  let rateAllowed = false;
  if (rateRes.error) {
    if (!isMissingDbSchemaObject(rateRes.error)) {
      return NextResponse.json(
        { error: 'Không kiểm tra được giới hạn tần suất đăng ký. Vui lòng thử lại sau.' },
        { status: 503 }
      );
    }
    rateAllowed = checkAndRecordInMemoryRegisterAttempt(ipHash, rateCfg.maxAttemptsPerHour, 3600);
  } else {
    rateAllowed = rateRes.data === true;
  }

  if (!rateAllowed) {
    return NextResponse.json(
      {
        error: 'Bạn đã tạo tài khoản vượt quá tần suất cho phép trong giờ qua. Vui lòng thử lại sau.',
        rateLimited: true,
      },
      { status: 429 }
    );
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        shop_name: shopName,
        display_name: shopName,
        role: 'owner',
      },
    },
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    hasSession: Boolean(data.session),
  });
}
