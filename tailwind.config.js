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
        // [RoomFortyRecorder] Surfaces follow the active colorway
        // (renderer/theme/colorways.ts): walnut = page canvas, panel =
        // surface, panel-raised = surface-2, panel-line = lines.
        walnut: 'hsl(var(--walnut) / <alpha-value>)',
        panel: {
          DEFAULT: 'hsl(var(--panel) / <alpha-value>)',
          deep: 'hsl(var(--panel-deep) / <alpha-value>)',
          raised: 'hsl(var(--panel-raised) / <alpha-value>)',
          line: 'hsl(var(--panel-line) / <alpha-value>)',
        },
        // Cooldown planner: boss mechanic kinds and spell categories,
        // dark/light WCAG-tuned in renderer/theme/colorways.ts.
        // Copies for inline styles: renderer/brand.ts.
        'row-sub': 'hsl(var(--row-sub) / <alpha-value>)',
        // Selected rows (class colours read here; add an accent bar).
        'row-selected': 'hsl(var(--row-selected) / <alpha-value>)',
        // Mode-based ink for text painted directly over WCAG class-colour fills.
        'class-ink': 'hsl(var(--class-ink) / <alpha-value>)',
        // Raw rgba() hairlines from colorways.ts (built-in alpha; Tailwind /NN
        // opacity modifiers are not supported on these two utilities).
        'border-subtle': 'var(--border-subtle)',
        'border-strong': 'var(--border-strong)',
        mech: {
          raid: 'hsl(var(--mech-raid) / <alpha-value>)',
          tank: 'hsl(var(--mech-tank) / <alpha-value>)',
          soak: 'hsl(var(--mech-soak) / <alpha-value>)',
          debuff: 'hsl(var(--mech-debuff) / <alpha-value>)',
          move: 'hsl(var(--mech-move) / <alpha-value>)',
          other: 'hsl(var(--mech-other) / <alpha-value>)',
        },
        cat: {
          healing: 'hsl(var(--cat-healing) / <alpha-value>)',
          external: 'hsl(var(--cat-external) / <alpha-value>)',
          personal: 'hsl(var(--cat-personal) / <alpha-value>)',
          movement: 'hsl(var(--cat-movement) / <alpha-value>)',
          utility: 'hsl(var(--cat-utility) / <alpha-value>)',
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
          // Hover fill (shadcn "accent"); the spec's --accent is `brand`.
          DEFAULT: 'hsl(var(--accent-hover))',
          foreground: 'hsl(var(--accent-hover-foreground))',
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
      boxShadow: {
        card: 'var(--shadow-card)',
        control: 'var(--shadow-control)',
      },
      borderRadius: {
        card: 'var(--radius-card)',
        panel: 'var(--radius-panel)',
        control: 'var(--radius-control)',
        lg: `var(--radius)`,
        md: `calc(var(--radius) - 2px)`,
        sm: 'calc(var(--radius) - 4px)',
      },
      fontFamily: {
        sans: ['var(--font-sans)', ...fontFamily.sans],
        display: ['var(--font-display)', ...fontFamily.sans],
        mono: ['var(--font-mono)', ...fontFamily.mono],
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
