/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        cairo: ['Tajawal', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace']
      },
      backgroundImage: {
        'brand-gradient': 'linear-gradient(135deg, rgb(var(--b-300)) 0%, rgb(var(--b-400)) 45%, rgb(var(--b-accent)) 100%)',
        'brand-gradient-r': 'linear-gradient(90deg, rgb(var(--b-200)) 0%, rgb(var(--b-400)) 50%, rgb(var(--b-accent)) 100%)'
      },
      colors: {
        // نظام رمادي محايد (Codent dark)
        ink: {
          950: '#050505',
          900: '#0a0a0a',
          800: '#111111',
          700: '#161616',
          600: '#1c1c1c',
          500: '#262626'
        },
        // اللون الأساسي من متغيرات CSS في index.css، فيقدر المستخدم يغيّره من الإعدادات
        brand: {
          DEFAULT: 'rgb(var(--b-400) / <alpha-value>)',
          50: 'rgb(var(--b-50) / <alpha-value>)',
          100: 'rgb(var(--b-100) / <alpha-value>)',
          200: 'rgb(var(--b-200) / <alpha-value>)',
          300: 'rgb(var(--b-300) / <alpha-value>)',
          400: 'rgb(var(--b-400) / <alpha-value>)',
          500: 'rgb(var(--b-500) / <alpha-value>)',
          600: 'rgb(var(--b-600) / <alpha-value>)',
          700: 'rgb(var(--b-700) / <alpha-value>)',
          800: 'rgb(var(--b-800) / <alpha-value>)',
          accent: 'rgb(var(--b-accent) / <alpha-value>)',
          on: 'rgb(var(--b-on) / <alpha-value>)',
          // أسماء قديمة يستخدمها الكود
          purple: 'rgb(var(--b-400) / <alpha-value>)',
          pink: 'rgb(var(--b-600) / <alpha-value>)',
          blue: 'rgb(var(--b-300) / <alpha-value>)'
        }
      },
      boxShadow: {
        'glow': '0 0 24px rgb(var(--b-400) / 0.25)',
        'glow-strong': '0 0 40px rgb(var(--b-400) / 0.45)',
        'soft': '0 4px 24px rgba(0, 0, 0, 0.4)'
      },
      animation: {
        'float': 'float 6s ease-in-out infinite',
        'gradient-shift': 'gradient-shift 6s ease infinite',
        'fade-up': 'fade-up 0.4s ease-out'
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-8px)' }
        },
        'gradient-shift': {
          '0%, 100%': { 'background-position': '0% 50%' },
          '50%': { 'background-position': '100% 50%' }
        },
        'fade-up': {
          '0%': { opacity: 0, transform: 'translateY(8px)' },
          '100%': { opacity: 1, transform: 'translateY(0)' }
        }
      }
    }
  },
  plugins: []
};
