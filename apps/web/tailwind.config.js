/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        gfe: {
          navy: '#0B1F3A',
          slate: '#132D52',
          gold: '#C8A24D',
          emerald: '#0F766E',
          surface: '#F4F6F9',
        },
      },
    },
  },
  plugins: [],
};
