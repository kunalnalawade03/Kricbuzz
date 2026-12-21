/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        pitch: {
          950: '#07130e',
          900: '#0b1d15',
          800: '#122f22',
          700: '#1a4330',
        },
        turf: {
          500: '#16a34a',
          400: '#22c55e',
          300: '#4ade80',
        },
      },
    },
  },
  plugins: [],
};
