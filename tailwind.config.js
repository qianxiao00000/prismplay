/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        prism: {
          bg: '#121214',
          surface: '#19191d',
          elevated: '#222228',
          border: 'rgba(255, 255, 255, 0.08)',
          accent: '#38bdf8',
          accentSoft: 'rgba(56, 189, 248, 0.16)',
          cyan: '#22d3ee',
        },
      },
      fontFamily: {
        sans: [
          '"Segoe UI Variable"',
          '"Segoe UI"',
          '"Microsoft YaHei UI"',
          'system-ui',
          'sans-serif',
        ],
      },
      boxShadow: {
        glass: '0 12px 36px rgba(0, 0, 0, 0.45)',
        glow: '0 0 28px rgba(56, 189, 248, 0.25)',
      },
      keyframes: {
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        shimmer: 'shimmer 1.8s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
