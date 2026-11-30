import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-jakarta)', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#ECF3FE',
          100: '#D6E7FA',
          300: '#6BA3F5',
          400: '#3D7DE7',
          500: '#2A68DE',
          600: '#0B47CF',
        },
        ink: {
          DEFAULT: '#0B1321',
          secondary: '#475569',
          muted: '#64748B',
        },
        surface: {
          canvas: '#F5F8FE',
          card: '#FFFFFF',
          border: '#DCE6F5',
        },
        status: {
          warnBg: '#FFF4DB',
          warnText: '#8A5A00',
          warnAccent: '#F5A623',
          dangerBg: '#FDECEE',
          dangerText: '#A4202E',
          okBg: '#E6F6EC',
          okText: '#15803D',
        },
      },
      borderRadius: {
        control: '12px',
        card: '20px',
        frame: '28px',
      },
      boxShadow: {
        soft: '0 1px 2px rgba(11,19,33,.04), 0 12px 32px -16px rgba(11,71,207,.28)',
        'soft-lift': '0 4px 10px rgba(11,19,33,.06), 0 20px 40px -16px rgba(11,71,207,.36)',
        drawer: '-12px 0 40px -12px rgba(11,19,33,.18)',
      },
      fontSize: {
        hero: ['clamp(40px, 6vw, 76px)', { lineHeight: '1.15', letterSpacing: '-0.03em', fontWeight: '800' }],
        page: ['32px', { lineHeight: '1.18', letterSpacing: '-0.025em', fontWeight: '800' }],
      },
    },
  },
  plugins: [],
};

export default config;
