/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}', '../shared/**/*.{js,ts}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F6F8F7',
        card: '#FFFFFF',
        border: '#DFE6E2',
        forest: {
          DEFAULT: '#0F5132',
          hover: '#0B3D26',
          soft: '#E8F3ED',
        },
        amber: {
          DEFAULT: '#B45309',
          soft: '#FEF3C7',
        },
        danger: {
          DEFAULT: '#B91C1C',
          soft: '#FEE2E2',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
