'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { IMAGES } from '@/lib/images';
import { animateFloatLoop, useGSAP } from '@/lib/motion';

interface GuidePopup {
  title: string;
  message: string;
  hint: string;
}

function buildErrorGuide(msg: string, mode: 'login' | 'register'): GuidePopup {
  const m = msg.toLowerCase();
  if (m.includes('invalid login') || m.includes('invalid credentials')) {
    return {
      title: 'Email hoặc mật khẩu chưa đúng',
      message: 'Tài khoản hoặc mật khẩu bạn vừa nhập không khớp.',
      hint: 'Kiểm tra lại phím Caps Lock, email hoặc bấm đăng ký nếu chưa có tài khoản.',
    };
  }
  if (m.includes('already registered')) {
    return {
      title: 'Email này đã được đăng ký',
      message: 'Tài khoản với email này đã tồn tại trên QuoteWise.',
      hint: 'Chuyển sang trang đăng nhập để vào shop của bạn.',
    };
  }
  if (m.includes('at least') || m.includes('password')) {
    return {
      title: 'Mật khẩu chưa đạt yêu cầu',
      message: 'Mật khẩu cần có từ 6 ký tự trở lên.',
      hint: 'Bạn có thể dùng kết hợp chữ cái và số để dễ nhớ và an toàn hơn.',
    };
  }
  if (m.includes('confirm')) {
    return {
      title: 'Tài khoản cần xác nhận email',
      message: 'Hãy mở hộp thư đến (hoặc mục Spam) và nhấn vào liên kết xác nhận.',
      hint: 'Xác nhận xong thì quay lại đây đăng nhập.',
    };
  }
  return {
    title: mode === 'login' ? 'Chưa thể đăng nhập' : 'Chưa thể tạo tài khoản',
    message: msg,
    hint: 'Vui lòng kiểm tra lại thông tin đã nhập và thử lại.',
  };
}

export default function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const [shopName, setShopName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [popup, setPopup] = useState<GuidePopup | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useGSAP(
    () => {
      if (floatRef.current) {
        animateFloatLoop(floatRef.current);
      }
    },
    { scope: rootRef }
  );

  async function submit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (busy) return;

    const cleanEmail = email.trim();
    const cleanShop = shopName.trim();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setPopup({
        title: 'Email chưa hợp lệ',
        message: 'Bạn chưa nhập đúng định dạng địa chỉ email.',
        hint: 'Hãy kiểm tra địa chỉ email không chứa dấu cách thừa và có đầy đủ tên miền.',
      });
      return;
    }

    if (!password) {
      setPopup({
        title: 'Chưa nhập mật khẩu',
        message: 'Vui lòng nhập mật khẩu để tiếp tục.',
        hint: 'Mật khẩu tài khoản QuoteWise có độ dài tối thiểu 6 ký tự.',
      });
      return;
    }

    if (password.length < 6) {
      setPopup({
        title: 'Mật khẩu quá ngắn',
        message: 'Mật khẩu hiện có ít hơn 6 ký tự.',
        hint: 'Hãy nhập từ 6 ký tự trở lên (chữ cái, số hoặc ký tự đặc biệt).',
      });
      return;
    }

    if (mode === 'register' && !cleanShop) {
      setPopup({
        title: 'Chưa nhập tên shop',
        message: 'Điền tên shop hoặc tên của bạn để hiển thị trong ứng dụng.',
        hint: 'Bạn có thể đổi lại tên bất cứ lúc nào trong cài đặt.',
      });
      return;
    }

    setBusy(true);
    setPopup(null);
    setInfo(null);
    const supabase = createClient();

    try {
      if (mode === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (err) {
          setPopup(buildErrorGuide(err.message, 'login'));
        } else {
          if (cleanShop) {
            await supabase.auth.updateUser({
              data: {
                shop_name: cleanShop,
                display_name: cleanShop,
              },
            });
          }
          window.location.assign('/dashboard');
        }
      } else {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            password,
            shopName: cleanShop,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (res.status === 429) {
            setPopup({
              title: 'Vượt giới hạn tần suất đăng ký',
              message: json.error ?? 'Bạn đã gửi quá nhiều yêu cầu đăng ký trong thời gian ngắn.',
              hint: 'Đợi một lát rồi thử lại, hoặc chuyển sang đăng nhập.',
            });
          } else {
            setPopup(buildErrorGuide(json.error ?? 'Chưa thể tạo tài khoản', 'register'));
          }
        } else if (json.hasSession) {
          window.location.assign('/dashboard');
        } else {
          setInfo('Đã gửi email xác nhận. Hãy mở hộp thư xác nhận rồi quay lại đăng nhập.');
        }
      }
    } catch {
      setPopup({
        title: 'Không thể kết nối máy chủ',
        message: 'Mất kết nối mạng hoặc hệ thống đang tạm gián đoạn.',
        hint: 'Kiểm tra lại kết nối Wi-Fi/4G rồi bấm thử lại.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main ref={rootRef} className="relative grid min-h-screen bg-white lg:grid-cols-[52%_48%]">
      {/* Left Desktop Visual Column (~52%, clean visuals only) */}
      <div className="hidden flex-col justify-center bg-[#ECF3FE] p-10 lg:flex xl:p-14">
        <div className="mx-auto w-full max-w-xl space-y-5">
          <div className="overflow-hidden rounded-[28px] border border-[#DCE6F5] bg-white shadow-soft">
            <Image
              src={IMAGES.marketing.anhBia.src}
              alt={IMAGES.marketing.anhBia.alt}
              width={IMAGES.marketing.anhBia.width}
              height={IMAGES.marketing.anhBia.height}
              priority
              quality={80}
              sizes="48vw"
              className="h-auto w-full object-cover"
            />
          </div>

          <div
            ref={floatRef}
            className="overflow-hidden rounded-[28px] border border-[#DCE6F5] bg-[#ECF3FE] shadow-soft"
          >
            <Image
              src={IMAGES.hero.baoGia.src}
              alt={IMAGES.hero.baoGia.alt}
              width={IMAGES.hero.baoGia.width}
              height={IMAGES.hero.baoGia.height}
              quality={80}
              sizes="48vw"
              className="aspect-video w-full object-cover object-right"
            />
          </div>
        </div>
      </div>

      {/* Right Auth Column */}
      <div className="flex flex-col justify-center bg-white px-6 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-[380px] space-y-6">
          <div>
            <Link href="/" className="inline-block rounded-lg">
              <Image
                src={IMAGES.brand.logoNgang.src}
                alt={IMAGES.brand.logoNgang.alt}
                width={IMAGES.brand.logoNgang.width}
                height={IMAGES.brand.logoNgang.height}
                priority
                quality={80}
                className="h-9 w-auto"
              />
            </Link>
            <h1 className="mt-6 text-2xl font-extrabold leading-tight tracking-[-0.02em] text-[#0B1321]">
              {mode === 'login' ? 'Đăng nhập QuoteWise' : 'Tạo tài khoản QuoteWise'}
            </h1>
          </div>

          {popup && (
            <div
              role="alert"
              className="rounded-[16px] border border-[#F5C2C7] bg-white p-3.5 shadow-soft"
            >
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FDECEE] text-[#A4202E]">
                  <AlertTriangle size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[#0B1321]">{popup.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">{popup.message}</p>
                  <div className="mt-2 rounded-[10px] bg-[#F5F8FE] px-2.5 py-2 text-[11px] font-medium leading-relaxed text-[#0B47CF]">
                    Gợi ý: {popup.hint}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Đóng thông báo"
                  onClick={() => setPopup(null)}
                  className="rounded-lg p-1 text-[#64748B] hover:bg-[#F5F8FE] hover:text-[#0B1321]"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          )}

          <form onSubmit={submit} noValidate className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="label" htmlFor="auth-shop-name">
                  Tên shop hoặc tên bạn *
                </label>
                <input
                  id="auth-shop-name"
                  className="input"
                  type="text"
                  placeholder="Nhập tên cửa hàng hoặc tên của bạn"
                  autoComplete="organization"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                />
              </div>
            )}

            <div>
              <label className="label" htmlFor="auth-email">
                Email
              </label>
              <input
                id="auth-email"
                className="input"
                type="email"
                placeholder="Nhập địa chỉ email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label className="label" htmlFor="auth-password">
                Mật khẩu
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  className="input pr-11"
                  type={showPassword ? 'text' : 'password'}
                  placeholder=""
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#475569] hover:bg-[#ECF3FE] hover:text-[#0B47CF]"
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            {info && (
              <div className="flex items-start gap-2 rounded-[12px] bg-[#E6F6EC] px-3.5 py-2.5 text-xs font-semibold text-[#15803D]">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
                <span>{info}</span>
              </div>
            )}

            <button
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#0B47CF] px-4 py-2.5 text-sm font-semibold text-white shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#2A68DE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B47CF] focus-visible:ring-offset-2"
              type="submit"
              disabled={busy}
            >
              {busy ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>{mode === 'login' ? 'Đang đăng nhập...' : 'Đang tạo tài khoản...'}</span>
                </>
              ) : (
                <span>{mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}</span>
              )}
            </button>
          </form>

          <p className="border-t border-[#DCE6F5] pt-5 text-center text-sm text-[#475569]">
            {mode === 'login' ? (
              <>
                Chưa có tài khoản?{' '}
                <Link className="font-semibold text-[#0B47CF] hover:text-[#2A68DE]" href="/register">
                  Đăng ký
                </Link>
              </>
            ) : (
              <>
                Đã có tài khoản?{' '}
                <Link className="font-semibold text-[#0B47CF] hover:text-[#2A68DE]" href="/login">
                  Đăng nhập
                </Link>
              </>
            )}
          </p>
        </div>
      </div>
    </main>
  );
}
