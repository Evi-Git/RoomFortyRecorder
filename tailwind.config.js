/** @type {import('tailwindcss').Config} */
const plugin = require('tailwindcss/plugin');
const { fontFamily } = require('tailwindcss/defaultTheme');

module.exports = {
  content: [
    './src/renderer/**/*.tsx',
    './node_modules/react-tailwindcss-datepicker/dist/index.esm.{js,ts}',
  ],
  theme: {
    container: {
      center: true,
      padding: '2rem',
      screens: {
        '2xl': '1400px',
      },
    },
    extend: {
      colors: {
        // [RoomFortyRecorder] Brand surfaces (literal, so nothing shifts):
        // walnut page, panels, and their lines. Use these, not hex values.
        walnut: '#171412',
        panel: {
          DEFAULT: '#1E1A17',
          deep: '#191512',
          raised: '#231F1C',
          line: '#2A2521',
        },
        // Cooldown planner (wave 2b, design D "Brass & Walnut additions"):
        // a spell's sunken sub-row, boss mechanic kinds, spell categories.
        // Literal copies for inline styles: renderer/brand.ts.
        'row-sub': '#1A1714',
        mech: {
          raid: '#E8875A',
          tank: '#E07A9B',
          soak: '#C9BE62',
          debuff: '#B48AE6',
          move: '#5FB7D6',
          other: '#958C83',
        },
        cat: {
          healing: '#A6D08A',
          external: '#F0A3C8',
          personal: '#9FB3C8',
          movement: '#5FB7D6',
          utility: '#958C83',
        },
        brand: {
          DEFAULT: 'hsl(var(--brand))',
          soft: 'hsl(var(--brand-soft))',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        'background-higher': 'hsl(var(--background-higher))',
        'background-dark-gradient-from':
          'hsl(var(--background-dark-gradient-from))',
        'background-dark-gradient-to':
          'hsl(var(--background-dark-gradient-to))',
        foreground: 'hsl(var(--foreground))',
        'foreground-lighter': 'hsl(var(--foreground-lighter))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
          border: 'hsl(var(--popover-border))',
          inset: 'hsl(var(--popover-inset))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        success: {
          DEFAULT: 'hsl(var(--success))',
          border: 'hsl(var(--success-border))',
        },
        error: {
          DEFAULT: 'hsl(var(--error))',
          border: 'hsl(var(--error-border))',
          text: 'hsl(var(--error-foreground))',
        },
        warning: {
          DEFAULT: 'hsl(var(--warning))',
          border: 'hsl(var(--warning-border))',
        },
        'blue-accent': {
          DEFAULT: 'hsl(var(--blue-accent))',
          border: 'hsl(var(--blue-accent-border))',
        },
        video: {
          DEFAULT: 'hsl(var(--video-item-background))',
          hover: 'hsl(var(--video-item-background-hover))',
          border: 'hsl(var(--video-item-border))',
          foreground: 'hsl(var(--video-item-foreground))',
        },
      },
      borderRadius: {
        lg: `var(--radius)`,
        md: `calc(var(--radius) - 2px)`,
        sm: 'calc(var(--radius) - 4px)',
      },
      fontFamily: {
        sans: ['var(--font-sans)', ...fontFamily.sans],
        display: ['"Source Serif 4"', 'Georgia', ...fontFamily.serif],
      },
      textShadow: {
        instance:
          '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  plugins: [
    require('tailwindcss-animate'),
    plugin(function ({ matchUtilities, theme }) {
      matchUtilities(
        {
          'text-shadow': (value) => ({
            textShadow: value,
          }),
        },
        { values: theme('textShadow') },
      );
    }),
  ],
  variants: {},
};
