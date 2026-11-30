'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Calculator, Check, Lock, ShieldCheck } from 'lucide-react';
import { calculateQuickLandedCost, formatVND } from '@/lib/economics-engine';
import { IMAGES } from '@/lib/images';
import MoneyInput from '@/components/ui/MoneyInput';
import { parseLocaleNumber } from '@/lib/parse-locale-number';
import {
  animateBentoStagger,
  animateHeroLines,
  animateScrollReveal,
  refreshScrollTriggers,
  useGSAP,
} from '@/lib/motion';

const BENTO_FEATURES = [
  {
    id: 'so-sanh',
    image: IMAGES.features.soSanh,
    title: 'Giá vốn thật, tiền cọc, ngày giao, đặt cạnh nhau',
    desc: 'So giá vốn, tiền cọc, lãi dự kiến và ngày giao giữa các xưởng.',
    span: 'md:col-span-12 lg:col-span-8',
    wide: true,
  },
  {
    id: 'gom-bao-gia',
    image: IMAGES.features.gomBaoGia,
    title: 'Gom báo giá về một chỗ',
    desc: 'Dán tin nhắn Zalo, Messenger, email hoặc tải ảnh báo giá. Chưa có đợt nhập vẫn lưu tạm được.',
    span: 'md:col-span-6 lg:col-span-4',
    wide: false,
  },
  {
    id: 'ai-ra-soat',
    image: IMAGES.features.aiRaSoat,
    title: 'AI bóc tách, bạn rà soát',
    desc: 'Tách đơn giá, MOQ, ship, VAT, cọc. Mỗi con số đối chiếu được với tin nhắn gốc.',
    span: 'md:col-span-6 lg:col-span-5',
    wide: false,
  },
  {
    id: 'hoi-nha-cung-cap',
    image: IMAGES.features.hoiNhaCungCap,
    title: 'Chỗ nào xưởng chưa nói rõ, hỏi ngay',
    desc: 'Chỗ nào chưa rõ như phí ship hay cách tính cọc, app tự nhắc để bạn hỏi lại.',
    span: 'md:col-span-6 lg:col-span-7',
    wide: false,
  },
  {
    id: 'thu-phuong-an',
    image: IMAGES.features.thuPhuongAn,
    title: 'Thử điều khoản trước khi đàm phán',
    desc: 'Thử đổi tiền cọc, phí ship hay số lượng để xem giá vốn thay đổi ra sao.',
    span: 'md:col-span-6 lg:col-span-7',
    wide: false,
  },
  {
    id: 'luu-tam',
    image: IMAGES.features.luuTam,
    title: 'Lưu tạm vào hộp chờ',
    desc: 'Báo giá về lúc nào lưu ngay lúc đó, gắn vào đợt nhập sau.',
    span: 'md:col-span-12 lg:col-span-5',
    wide: false,
  },
] as const;

const REAL_SCENARIOS = [
  {
    id: 'deposit-cash-today',
    badge: 'Tình huống 1 · Trước khi cọc',
    title: 'Biết hôm nay phải chuyển bao nhiêu tiền',
    formula:
      'Phải chuyển hôm nay = tiền cọc + phí mua hộ trả trước + khoản trả trước khác',
    desc: 'Tách rõ tổng tiền hàng với tiền cần chuyển ngay hôm nay để tránh hụt tiền mặt.',
  },
  {
    id: 'unit-margin-ceiling',
    badge: 'Tình huống 2 · Tính giá nhập tối đa',
    title: 'Biết giá nhập tối đa để vẫn có lãi',
    formula:
      'Trần giá vốn = giá bán − phí sàn − chi phí khác − lãi mong muốn',
    desc: 'Điền giá bán, phí sàn và lãi mong muốn để biết ngay mức giá nhập tối đa.',
  },
  {
    id: 'evidence-traceability',
    badge: 'Tình huống 3 · Kiểm tra điều khoản',
    title: 'Kiểm lại nguồn gốc từng con số',
    formula:
      'Khoản chưa rõ sẽ ở mục chờ xác nhận · Bấm "Xem nguồn" để đọc tin nhắn gốc',
    desc: 'Các khoản chưa rõ như phí ship hay cách tính cân được đánh dấu riêng và gợi ý câu hỏi.',
  },
] as const;

const SHOP_BULLETS = [
  'Phí ship và VAT báo sau, chưa biết giá vốn thật',
  'Cọc tính trên tiền hàng hay cả đơn, không ai nói rõ',
  'Hạn nhận hàng có kịp giờ live hay không',
];

const parseOptionalNumber = (raw: string): number | null => {
  if (raw.trim() === '') return null;
  const parsed = parseLocaleNumber(raw) ?? Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

export default function LandingPage({ isLoggedIn = false }: { isLoggedIn?: boolean }) {
  const primaryHref = isLoggedIn ? '/dashboard' : '/register';
  const primaryLabel = isLoggedIn ? 'Vào tổng quan' : 'Tạo tài khoản';
  const pageRef = useRef<HTMLDivElement>(null);
  const quickLookRef = useRef<HTMLElement>(null);
  const bentoRef = useRef<HTMLElement>(null);
  const shopOwnerRef = useRef<HTMLElement>(null);
  const ctaRef = useRef<HTMLElement>(null);

  const [unitPriceInput, setUnitPriceInput] = useState('');
  const [quantityInput, setQuantityInput] = useState('');
  const [shippingFeeInput, setShippingFeeInput] = useState('');
  const [vatPercentInput, setVatPercentInput] = useState('');

  const quickCalc = calculateQuickLandedCost({
    unitPrice: parseOptionalNumber(unitPriceInput),
    quantity: parseOptionalNumber(quantityInput),
    shippingFee: parseOptionalNumber(shippingFeeInput),
    vatPercent: parseOptionalNumber(vatPercentInput),
  });

  useGSAP(
    () => {
      animateHeroLines('.hero-line');
      if (quickLookRef.current) animateScrollReveal(quickLookRef.current, quickLookRef.current);
      if (bentoRef.current) animateBentoStagger('.bento-card', bentoRef.current);
      if (shopOwnerRef.current) animateScrollReveal(shopOwnerRef.current, shopOwnerRef.current);
      if (ctaRef.current) animateScrollReveal(ctaRef.current, ctaRef.current);
    },
    { scope: pageRef }
  );

  useEffect(() => {
    const onLoad = () => refreshScrollTriggers();
    window.addEventListener('load', onLoad);
    return () => window.removeEventListener('load', onLoad);
  }, []);

  return (
    <div ref={pageRef} className="min-h-screen bg-[#F5F8FE] text-[#0B1321]">
      {/* a) Sticky Solid White Header */}
      <header className="sticky top-0 z-30 border-b border-[#DCE6F5] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link href="/" className="shrink-0 rounded-lg focus-visible:outline-none">
            <Image
              src={IMAGES.brand.logoNgang.src}
              alt={IMAGES.brand.logoNgang.alt}
              width={IMAGES.brand.logoNgang.width}
              height={IMAGES.brand.logoNgang.height}
              className="h-8 w-auto sm:h-9"
              priority
              quality={80}
            />
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3">
            <a
              href="#tinh-nang"
              className="hidden rounded-[12px] px-3 py-2 text-sm font-semibold text-[#475569] transition-colors hover:bg-[#ECF3FE] hover:text-[#0B47CF] sm:inline-flex"
            >
              Tính năng
            </a>
            {!isLoggedIn && (
              <Link
                href="/login"
                className="btn-ghost min-h-[40px] px-3 py-2 text-xs sm:min-h-[44px] sm:px-4 sm:text-sm whitespace-nowrap"
              >
                Đăng nhập
              </Link>
            )}
            <Link
              href={primaryHref}
              className="btn-primary min-h-[40px] px-3 py-2 text-xs sm:min-h-[44px] sm:px-4 sm:text-sm whitespace-nowrap"
            >
              {primaryLabel}
            </Link>
          </nav>
        </div>
      </header>

      <main>
        {/* b) Hero Section */}
        <section className="mx-auto max-w-6xl px-4 pb-12 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pb-16 lg:pt-10">
          {/* Desktop Framed Hero (>= 1024px) */}
          <div className="relative hidden overflow-hidden rounded-[28px] border border-[#DCE6F5] bg-[#EFF4FB] shadow-soft lg:block lg:min-h-[600px] xl:min-h-[640px]">
            <Image
              src={IMAGES.hero.chuShop.src}
              alt={IMAGES.hero.chuShop.alt}
              fill
              priority
              quality={80}
              sizes="(min-width: 1200px) 1152px, 94vw"
              className="object-cover object-right"
            />
            <div className="relative z-10 flex min-h-[600px] w-full max-w-[46%] flex-col justify-center p-10 xl:min-h-[640px] xl:p-12">
              <h1 className="text-[clamp(32px,3vw,44px)] font-extrabold leading-[1.15] tracking-[-0.03em] text-[#0B1321]">
                <span className="hero-line block">Biết giá vốn thật</span>
                <span className="hero-line block">trước khi đặt cọc cho xưởng</span>
                <span className="hero-line block text-[#0B47CF]">và hôm nay phải chuyển bao nhiêu.</span>
              </h1>
              <p className="hero-line mt-5 text-base leading-relaxed text-[#475569]">
                Dán tin nhắn báo giá từ Zalo, Messenger hoặc tải ảnh. QuoteWise tách giá, ship, VAT, cọc và chỉ ra
                chỗ xưởng chưa nói rõ.
              </p>

              <div className="hero-line mt-7 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE6F5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1321]">
                  <ShieldCheck size={15} className="shrink-0 text-[#0B47CF]" />
                  Che SĐT và số tài khoản trước khi gửi AI
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE6F5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1321]">
                  <Check size={15} className="shrink-0 text-[#15803D]" />
                  Bạn rà soát từng con số
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE6F5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1321]">
                  <Lock size={15} className="shrink-0 text-[#0B47CF]" />
                  Dữ liệu tách riêng theo tài khoản
                </span>
              </div>
            </div>
          </div>

          {/* Mobile & Tablet Stack (< 1024px) */}
          <div className="space-y-6 lg:hidden">
            <div className="space-y-4">
              <h1 className="text-[clamp(32px,7vw,44px)] font-extrabold leading-[1.15] tracking-[-0.03em] text-[#0B1321]">
                <span className="hero-line block">Biết giá vốn thật</span>
                <span className="hero-line block">trước khi đặt cọc cho xưởng</span>
                <span className="hero-line block text-[#0B47CF]">và hôm nay phải chuyển bao nhiêu.</span>
              </h1>
              <p className="hero-line text-base leading-relaxed text-[#475569]">
                Dán tin nhắn báo giá từ Zalo, Messenger hoặc tải ảnh. QuoteWise tách giá, ship, VAT, cọc và chỉ ra
                chỗ xưởng chưa nói rõ.
              </p>
              <div className="hero-line flex flex-wrap gap-2 pt-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE6F5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1321]">
                  <ShieldCheck size={14} className="shrink-0 text-[#0B47CF]" />
                  Che SĐT và số tài khoản trước khi gửi AI
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE6F5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1321]">
                  <Check size={14} className="shrink-0 text-[#15803D]" />
                  Bạn rà soát từng con số
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE6F5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1321]">
                  <Lock size={14} className="shrink-0 text-[#0B47CF]" />
                  Dữ liệu tách riêng theo tài khoản
                </span>
              </div>
            </div>

            <div className="frame-rounded mx-auto max-w-md">
              <Image
                src={IMAGES.hero.mobile.src}
                alt={IMAGES.hero.mobile.alt}
                width={IMAGES.hero.mobile.width}
                height={IMAGES.hero.mobile.height}
                quality={80}
                sizes="(max-width: 1023px) 92vw, 1px"
                className="h-auto w-full object-cover"
              />
            </div>
          </div>
        </section>

        {/* c) Quick Look Section */}
        <section ref={quickLookRef} className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="grid items-center gap-10 md:grid-cols-12 lg:gap-14">
            <div className="space-y-6 md:col-span-6 lg:col-span-5">
              <div className="space-y-3">
                <h2 className="text-3xl font-extrabold leading-[1.18] tracking-[-0.025em] text-[#0B1321] sm:text-4xl">
                  Giá xưởng báo chỉ là một phần của giá vốn.
                </h2>
                <p className="text-base leading-relaxed text-[#475569]">
                  Cộng đủ phí ship và VAT để biết đúng giá vốn trước khi bán.
                </p>
              </div>

              {/* Empty Interactive Calculator Card (no prefilled numbers) */}
              <div className="card overflow-hidden p-6">
                <div className="mb-4 flex items-center justify-between border-b border-dashed border-[#DCE6F5] pb-3">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-[#ECF3FE] px-2.5 py-1 text-[11px] font-bold tracking-wider text-[#0B47CF]">
                    <Calculator size={13} /> Tính nhẩm giá vốn
                  </span>
                  <span className="text-xs font-semibold text-[#64748B]">Tự nhập số thật của bạn</span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="landing-unit-price">
                      Đơn giá xưởng báo (VNĐ/SP)
                    </label>
                    <MoneyInput
                      id="landing-unit-price"
                      className="input num"
                      placeholder="Nhập đơn giá"
                      value={unitPriceInput}
                      onValueChange={(val) => setUnitPriceInput(val)}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="landing-quantity">
                      Số lượng nhập
                    </label>
                    <MoneyInput
                      id="landing-quantity"
                      allowDecimal={false}
                      className="input num"
                      placeholder="Nhập số lượng"
                      value={quantityInput}
                      onValueChange={(val) => setQuantityInput(val)}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="landing-shipping">
                      Tổng phí giao về kho (VNĐ)
                    </label>
                    <MoneyInput
                      id="landing-shipping"
                      className="input num"
                      placeholder="Bỏ trống nếu chưa báo"
                      value={shippingFeeInput}
                      onValueChange={(val) => setShippingFeeInput(val)}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="landing-vat">
                      Thuế VAT (%)
                    </label>
                    <input
                      id="landing-vat"
                      type="number"
                      min={0}
                      max={100}
                      className="input num"
                      placeholder="Để trống nếu chưa rõ"
                      value={vatPercentInput}
                      onChange={(e) => setVatPercentInput(e.target.value)}
                    />
                  </div>
                </div>

                <div className="mt-5 border-t border-[#DCE6F5] pt-4">
                  {quickCalc ? (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-bold text-[#0B1321]">Giá vốn tính trên mỗi sản phẩm</span>
                        <span className="num text-2xl font-extrabold text-[#0B47CF] sm:text-3xl">
                          {formatVND(quickCalc.landedCostPerUnit)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-[#475569]">
                        <span>Tổng chi phí lô hàng</span>
                        <span className="num font-semibold text-[#0B1321]">{formatVND(quickCalc.totalLandedCost)}</span>
                      </div>
                      {quickCalc.missingComponents.length > 0 && (
                        <p className="text-xs font-medium text-[#8A5A00]">
                          Giá vốn tạm tính, chưa gồm: {quickCalc.missingComponents.join(', ')}.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-[12px] bg-[#F5F8FE] p-3 text-xs leading-relaxed text-[#475569]">
                      Điền đơn giá và số lượng ở trên để xem giá vốn mỗi sản phẩm.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-center md:col-span-6 md:justify-end lg:col-span-7">
              <div className="frame-rounded w-full max-w-[440px]">
                <Image
                  src={IMAGES.marketing.tinhNang.src}
                  alt={IMAGES.marketing.tinhNang.alt}
                  width={IMAGES.marketing.tinhNang.width}
                  height={IMAGES.marketing.tinhNang.height}
                  quality={80}
                  sizes="(max-width: 767px) 92vw, 440px"
                  className="h-auto w-full"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Three Real Scenarios Section (Word formulas only — zero fabricated savings numbers) */}
        <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
          <div className="mb-8 max-w-3xl space-y-2">
            <h2 className="text-2xl font-extrabold leading-[1.2] tracking-[-0.02em] text-[#0B1321] sm:text-3xl">
              Ba việc cần kiểm tra trước khi cọc tiền
            </h2>
            <p className="text-sm leading-relaxed text-[#475569] sm:text-base">
              Số liệu do bạn tự nhập. AI chỉ tách số, chỉ ra chỗ chưa rõ và giữ nguồn gốc.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {REAL_SCENARIOS.map((sc) => (
              <article key={sc.id} className="card flex flex-col justify-between space-y-3 bg-white p-5">
                <div className="space-y-2">
                  <span className="inline-flex rounded-full bg-[#ECF3FE] px-2.5 py-0.5 text-[11px] font-bold text-[#0B47CF]">
                    {sc.badge}
                  </span>
                  <h3 className="text-base font-bold leading-snug text-[#0B1321]">{sc.title}</h3>
                  <p className="text-xs leading-relaxed text-[#475569] sm:text-sm">{sc.desc}</p>
                </div>
                <div className="rounded-[12px] border border-[#DCE6F5] bg-[#F5F8FE] p-3 text-[11px] font-medium leading-relaxed text-[#0B1321]">
                  {sc.formula}
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* d) Features Bento Grid */}
        <section id="tinh-nang" ref={bentoRef} className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="mb-10 max-w-3xl space-y-3">
            <h2 className="text-3xl font-extrabold leading-[1.18] tracking-[-0.025em] text-[#0B1321] [text-wrap:balance] sm:text-4xl">
              Tính mọi khoản ẩn trước khi xuống tiền cọc
            </h2>
            <p className="text-base leading-relaxed text-[#475569]">
              Từ tin nhắn Zalo đến khi chọn xong xưởng đúng giá và kịp ngày giao.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
            {BENTO_FEATURES.map((f) => (
              <article
                key={f.id}
                className={`bento-card card-interactive flex flex-col overflow-hidden p-5 sm:p-6 ${f.span} ${
                  f.wide ? 'lg:flex-row lg:items-center lg:gap-7' : ''
                }`}
              >
                <div
                  className={`overflow-hidden rounded-[20px] border border-[#DCE6F5] bg-[#ECF3FE] ${
                    f.wide ? 'lg:w-[54%] shrink-0' : 'w-full'
                  }`}
                >
                  <Image
                    src={f.image.src}
                    alt={f.image.alt}
                    width={f.image.width}
                    height={f.image.height}
                    quality={80}
                    sizes={f.wide ? '(min-width: 1024px) 440px, 92vw' : '(min-width: 1024px) 380px, 92vw'}
                    className="h-auto w-full object-cover"
                  />
                </div>
                <div className={`${f.wide ? 'mt-5 lg:mt-0 lg:flex-1' : 'mt-5'} space-y-2`}>
                  <h3 className="text-lg font-bold leading-snug text-[#0B1321] sm:text-xl">{f.title}</h3>
                  <p className="text-sm leading-relaxed text-[#475569]">{f.desc}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* e) Inside QuoteWise & Banner Showcase */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="mb-8 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-3xl font-extrabold leading-[1.18] tracking-[-0.025em] text-[#0B1321] sm:text-4xl">
                Từ tin nhắn báo giá đến quyết định chốt xưởng
              </h2>
              <p className="text-base leading-relaxed text-[#475569]">
                Lưu tạm báo giá mới, tự tách số và so sánh theo đúng số tiền cọc bạn có.
              </p>
            </div>
            <Link href={primaryHref} className="btn-ghost shrink-0 self-start md:self-auto">
              {isLoggedIn ? 'Mở không gian làm việc' : 'Dùng thử không gian làm việc'} <ArrowRight size={16} />
            </Link>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <div className="frame-rounded lg:col-span-8">
              <Image
                src={IMAGES.marketing.anhBia.src}
                alt={IMAGES.marketing.anhBia.alt}
                width={IMAGES.marketing.anhBia.width}
                height={IMAGES.marketing.anhBia.height}
                quality={80}
                sizes="(min-width: 1024px) 740px, 92vw"
                className="h-auto w-full object-cover"
              />
            </div>

            <div className="flex flex-col gap-5 lg:col-span-4">
              <div className="card-interactive flex flex-1 flex-col justify-between p-4 sm:p-5">
                <div className="overflow-hidden rounded-[20px] border border-[#DCE6F5] bg-[#ECF3FE]">
                  <Image
                    src={IMAGES.hero.baoGia.src}
                    alt={IMAGES.hero.baoGia.alt}
                    width={IMAGES.hero.baoGia.width}
                    height={IMAGES.hero.baoGia.height}
                    quality={80}
                    sizes="(min-width: 1024px) 340px, 92vw"
                    className="h-auto w-full object-cover"
                  />
                </div>
                <div className="mt-3.5">
                  <h3 className="text-base font-bold text-[#0B1321]">Gom mọi loại báo giá</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                    Từ tin nhắn Zalo, Messenger đến ảnh chụp bảng giá; hỗ trợ file Excel từ xưởng (sắp có).
                  </p>
                </div>
              </div>

              <div className="card-interactive flex items-center gap-4 p-4 sm:p-5">
                <Image
                  src={IMAGES.empty.baoGia.src}
                  alt={IMAGES.empty.baoGia.alt}
                  width={IMAGES.empty.baoGia.width}
                  height={IMAGES.empty.baoGia.height}
                  quality={80}
                  className="h-[112px] w-[112px] shrink-0 object-contain"
                />
                <div>
                  <h3 className="text-base font-bold text-[#0B1321]">Hộp chờ luôn sẵn sàng</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                    Lưu tạm báo giá trước, gắn vào đợt nhập sau.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* f) For Online Shop Owners */}
        <section ref={shopOwnerRef} className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="grid items-center gap-10 md:grid-cols-12 lg:gap-14">
            <div className="md:col-span-7">
              <div className="frame-rounded">
                <Image
                  src={IMAGES.photos.chuanBiLive.src}
                  alt={IMAGES.photos.chuanBiLive.alt}
                  width={IMAGES.photos.chuanBiLive.width}
                  height={IMAGES.photos.chuanBiLive.height}
                  quality={80}
                  sizes="(min-width: 1024px) 640px, 92vw"
                  className="h-auto w-full object-cover"
                />
              </div>
            </div>

            <div className="space-y-6 md:col-span-5">
              <h2 className="text-3xl font-extrabold leading-[1.18] tracking-[-0.025em] text-[#0B1321] sm:text-4xl">
                Sắp lên live mà báo giá mỗi xưởng một kiểu?
              </h2>

              <ul className="space-y-3.5">
                {SHOP_BULLETS.map((bullet) => (
                  <li key={bullet} className="flex items-start gap-3 text-base leading-relaxed text-[#475569]">
                    <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ECF3FE] text-[#0B47CF]">
                      <Check size={14} strokeWidth={2.5} />
                    </span>
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-1">
                <Link href={primaryHref} className="btn-primary px-5">
                  {primaryLabel} <ArrowRight size={17} />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* f) Final CTA Band */}
        <section ref={ctaRef} className="mt-8 bg-[#0B47CF] text-white">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
            <div className="grid items-center gap-10 md:grid-cols-12 lg:gap-12">
              <div className="space-y-5 md:col-span-7">
                <h2 className="text-[clamp(32px,4.5vw,54px)] font-extrabold leading-[1.15] tracking-[-0.03em] text-white [text-wrap:balance]">
                  Sẵn sàng biết giá vốn thật?
                </h2>
                <p className="max-w-lg text-base leading-relaxed text-[#D6E7FA] sm:text-lg">
                  Tạo tài khoản để gom báo giá và chọn xưởng trước khi cọc tiền.
                </p>
                <div className="pt-2">
                  <Link
                    href={primaryHref}
                    className="btn bg-white px-6 text-[#0B47CF] shadow-soft hover:-translate-y-0.5 hover:bg-[#ECF3FE]"
                  >
                    {primaryLabel} <ArrowRight size={17} />
                  </Link>
                </div>
              </div>

              <div className="flex justify-center md:col-span-5 md:justify-end">
                <div className="w-full max-w-[360px] overflow-hidden rounded-[28px] border border-white/25 bg-white shadow-soft-lift transition-transform duration-300 md:rotate-3">
                  <Image
                    src={IMAGES.marketing.poster.src}
                    alt={IMAGES.marketing.poster.alt}
                    width={IMAGES.marketing.poster.width}
                    height={IMAGES.marketing.poster.height}
                    quality={80}
                    sizes="(max-width: 767px) 92vw, 360px"
                    className="h-auto w-full"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#DCE6F5] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 sm:px-6 lg:px-8">
          <Image
            src={IMAGES.brand.logoNgang.src}
            alt={IMAGES.brand.logoNgang.alt}
            width={IMAGES.brand.logoNgang.width}
            height={IMAGES.brand.logoNgang.height}
            quality={80}
            className="h-7 w-auto"
          />
          <div className="flex flex-wrap items-center gap-5 text-sm font-semibold text-[#475569]">
            <Link href="/login" className="hover:text-[#0B47CF]">
              Đăng nhập
            </Link>
            <Link href="/register" className="hover:text-[#0B47CF]">
              Đăng ký
            </Link>
            <span className="inline-flex items-center gap-2 font-normal text-[#64748B]">
              <Image
                src={IMAGES.brand.icon.src}
                alt={IMAGES.brand.icon.alt}
                width={IMAGES.brand.icon.width}
                height={IMAGES.brand.icon.height}
                quality={80}
                className="h-5 w-5 rounded-md object-contain"
              />
              © 2026 QuoteWise
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
