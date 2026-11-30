export interface QuoteWiseImageAsset {
  src: string;
  width: number;
  height: number;
  alt: string;
  bgColor: string;
}

export const IMAGES = {
  brand: {
    icon: {
      src: '/images/brand/quotewise-icon.png',
      width: 512,
      height: 512,
      alt: 'Biểu tượng QuoteWise nền trong suốt',
      bgColor: '#0B47CF',
    },
    logoNgang: {
      src: '/images/brand/quotewise-logo-ngang.png',
      width: 1200,
      height: 306,
      alt: 'Logo QuoteWise',
      bgColor: '#FFFFFF',
    },
  },
  hero: {
    baoGia: {
      src: '/images/hero/hero-bao-gia.webp',
      width: 1600,
      height: 900,
      alt: 'Minh họa 3D chồng phiếu báo giá, điện thoại và thùng hàng nhập kho',
      bgColor: '#ECF3FE',
    },
    chuShop: {
      src: '/images/hero/hero-chu-shop.webp',
      width: 1600,
      height: 900,
      alt: 'Chủ shop online đối chiếu báo giá trên điện thoại cạnh thùng hàng và máy tính',
      bgColor: '#ECF3FE',
    },
    mobile: {
      src: '/images/hero/hero-mobile.webp',
      width: 900,
      height: 1125,
      alt: 'Chủ shop online xem báo giá từ xưởng trên điện thoại trước khi đặt cọc',
      bgColor: '#ECF3FE',
    },
  },
  features: {
    gomBaoGia: {
      src: '/images/features/gom-bao-gia.webp',
      width: 960,
      height: 640,
      alt: 'Minh họa 3D thư mục gom tin nhắn điện thoại và phiếu báo giá về một chỗ',
      bgColor: '#D6E7FA',
    },
    aiRaSoat: {
      src: '/images/features/ai-ra-soat.webp',
      width: 960,
      height: 640,
      alt: 'Minh họa 3D kính lúp AI bóc tách và rà soát từng điều khoản trên báo giá',
      bgColor: '#D6E7FA',
    },
    hoiNhaCungCap: {
      src: '/images/features/hoi-nha-cung-cap.webp',
      width: 960,
      height: 640,
      alt: 'Minh họa 3D phát hiện điểm còn mờ và gợi ý câu hỏi cho nhà cung cấp',
      bgColor: '#D6E7FA',
    },
    luuTam: {
      src: '/images/features/luu-tam.webp',
      width: 960,
      height: 640,
      alt: 'Minh họa 3D lưu tạm báo giá vào hộp chờ khi chưa tạo đợt nhập',
      bgColor: '#D6E7FA',
    },
    soSanh: {
      src: '/images/features/so-sanh.webp',
      width: 960,
      height: 640,
      alt: 'Minh họa 3D ba thẻ đặt cạnh nhau so sánh giá vốn, tiền cọc và hạn nhận hàng',
      bgColor: '#D6E7FA',
    },
    thuPhuongAn: {
      src: '/images/features/thu-phuong-an.webp',
      width: 960,
      height: 640,
      alt: 'Minh họa 3D thanh trượt thử phương án đàm phán cọc, ship và MOQ',
      bgColor: '#D6E7FA',
    },
  },
  photos: {
    chuanBiLive: {
      src: '/images/photos/chuan-bi-live.webp',
      width: 1440,
      height: 810,
      alt: 'Đóng gói áo sơ mi chuẩn bị trước giờ livestream cạnh vòng đèn livestream',
      bgColor: '#ECF3FE',
    },
  },
  empty: {
    baoGia: {
      src: '/images/empty/empty-bao-gia_1.webp',
      width: 512,
      height: 512,
      alt: 'Khay hộp chờ báo giá đang trống',
      bgColor: '#ECF3FE',
    },
  },
  marketing: {
    tinhNang: {
      src: '/images/marketing/quotewise-tinh-nang.png',
      width: 1122,
      height: 1402,
      alt: 'QuoteWise — Từ báo giá đến chọn xưởng: Gom báo giá (Dán tin nhắn, tải tệp hoặc nhập tay), Rà soát dữ liệu AI (Kiểm tra điều khoản còn thiếu), So sánh phương án (Xem tổng chi phí, tiền cọc và hạn nhận).',
      bgColor: '#ECF3FE',
    },
    poster: {
      src: '/images/marketing/quotewise-poster.png',
      width: 1024,
      height: 1536,
      alt: 'QuoteWise AI IN ECONOMICS 2026 — Gom báo giá. Chọn xưởng phù hợp. Trợ lý AI cho chủ shop online — Tổng chi phí, Tiền cọc, Hạn nhận.',
      bgColor: '#FFFFFF',
    },
    anhBia: {
      src: '/images/marketing/quotewise-anh-bia.png',
      width: 1672,
      height: 941,
      alt: 'QuoteWise AI IN ECONOMICS 2026 — Chọn xưởng trước giờ live. So sánh chi phí, tiền cọc và hạn nhận.',
      bgColor: '#ECF3FE',
    },
  },
} as const satisfies Record<string, Record<string, QuoteWiseImageAsset>>;
