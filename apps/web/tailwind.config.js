/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        canvas: 'var(--bg)',
        surface: {
          DEFAULT: 'var(--surface)',
          muted: 'var(--surface-muted)',
        },
        line: 'var(--border)',
        ink: {
          DEFAULT: 'var(--text)',
          muted: 'var(--text-muted)',
          subtle: 'var(--text-subtle)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          soft: 'var(--accent-soft)',
          border: 'var(--accent-border)',
        },
        status: {
          successText: 'var(--success-text)',
          successBg: 'var(--success-bg)',
          successBorder: 'var(--success-border)',
          warningText: 'var(--warning-text)',
          warningBg: 'var(--warning-bg)',
          warningBorder: 'var(--warning-border)',
          errorText: 'var(--error-text)',
          errorBg: 'var(--error-bg)',
          errorBorder: 'var(--error-border)',
        },
      },
      borderRadius: {
        card: '12px',
        control: '10px',
      },
    },
  },
  plugins: [],
};
