/** @jest-environment jsdom */

import fs from 'fs';
import path from 'path';
import { render } from '@testing-library/react';
import Spinner from '../../../renderer/components/Spinner/Spinner';
import Progress, {
  GlideBar,
  ProgressRing,
} from '../../../renderer/components/Progress/Progress';
import { LoadingState } from '../../../renderer/components/States/States';
import Dot from '../../../renderer/containers/ApplicationStatusCard/Dot';
import { deriveTokens, COLORWAYS } from '../../../renderer/theme/colorways';

const css = fs.readFileSync(
  path.join(__dirname, '../../../renderer/theme/motion.css'),
  'utf8',
);

describe('motion registry (Atmospheric Glass §6)', () => {
  it('has every spec timing and easing token', () => {
    [
      '--dur-fast: 120ms',
      '--dur-modal: 160ms',
      '--dur-segment: 200ms',
      '--dur-drawer: 220ms',
      '--dur-spin: 800ms',
      '--dur-shimmer: 1600ms',
      '--dur-glide: 1500ms',
      '--dur-sheen: 1800ms',
      '--dur-rec: 2200ms',
      '--dur-toast: 4200ms',
      '--ease-out: cubic-bezier(0.16, 1, 0.3, 1)',
      '--ease-seg: cubic-bezier(0.2, 0.8, 0.2, 1)',
    ].forEach((token) => expect(css).toContain(token));
  });

  it('names a reduced-motion still frame for every looping primitive', () => {
    // The global rule in theme.css only stops animations; these say where
    // each one rests (spec's per-component fallback column).
    expect(css).toMatch(
      /\[data-motion='reduced'\] \.ag-spinner \{\s*transform: rotate\(35deg\)/,
    );
    expect(css).toMatch(
      /\[data-motion='reduced'\] \.ag-sheen::after \{\s*display: none/,
    );
    expect(css).toMatch(
      /\[data-motion='reduced'\] \.ag-glide-bar \{[^}]*width: 100%[^}]*opacity: 0\.35/,
    );
    expect(css).toMatch(
      /\[data-motion='reduced'\] \.ag-shimmer \{\s*background-image: none/,
    );
  });

  it('glows the update arrow with opacity only, still when reduced', () => {
    const glow = css.slice(
      css.indexOf('.ag-update-glow {'),
      css.indexOf('/* ==== Overlays'),
    );
    expect(glow).toMatch(/\.ag-update-glow::after \{[^}]*hsl\(var\(--brand\)/);
    expect(glow).toMatch(/pointer-events: none/);
    const frames = glow.slice(glow.indexOf('@keyframes ag-update-glow'));
    expect(frames).not.toMatch(/box-shadow|transform|scale/);
    expect(glow).toMatch(
      /\[data-motion='reduced'\] \.ag-update-glow::after \{\s*opacity: 0\.75/,
    );
  });

  it('never blurs (motion primitives sit on opaque data surfaces)', () => {
    expect(css).not.toMatch(/backdrop-filter|blur\(/);
  });

  it('only uses colours from the theme engine', () => {
    // Allowed: the sheen highlight on the accent fill and transparent stops.
    const literals = css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? [];
    expect(literals).toEqual(['rgba(255, 255, 255, 0.52)']);
    const tokens = deriveTokens(COLORWAYS['forest-dusk']);
    ['shimmer-base', 'shimmer-peak', 'status-rec', 'status-ready'].forEach(
      (t) => {
        expect(tokens[t]).toBeTruthy();
        expect(css).toContain(`var(--${t})`);
      },
    );
  });
});

describe('motion components', () => {
  it('Spinner: a thin arc, 14px beside calm static text', () => {
    const { container, getByRole } = render(
      <Spinner size={14} label="Loading pulls…" />,
    );
    const svg = container.querySelector('svg.ag-spinner')!;
    expect(svg.getAttribute('width')).toBe('14');
    expect(getByRole('status').textContent).toBe('Loading pulls…');
    expect(container.innerHTML).not.toContain('animate-pulse');
  });

  it('Spinner: 20px standalone has its own accessible name', () => {
    const { getByRole } = render(<Spinner />);
    const s = getByRole('status');
    expect(s.getAttribute('width')).toBe('20');
    expect(s.getAttribute('aria-label')).toBe('Loading');
  });

  it('Spinner: decorative icon-slot use adds no live region or name', () => {
    const { container, queryByRole } = render(
      <button type="button">
        <Spinner size={14} decorative /> Refresh
      </button>,
    );
    expect(queryByRole('status')).toBeNull();
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(queryByRole('button')!.textContent!.trim()).toBe('Refresh');
  });

  it('Progress: sheen only when asked, value clamped', () => {
    const { container, rerender } = render(<Progress value={140} sheen />);
    const fill = () => container.querySelector('.ag-progress-fill')!;
    expect(fill().classList.contains('ag-sheen')).toBe(true);
    expect((fill() as HTMLElement).style.width).toBe('100%');
    rerender(<Progress value={40} />);
    expect(fill().classList.contains('ag-sheen')).toBe(false);
    expect((fill() as HTMLElement).style.width).toBe('40%');
  });

  it('GlideBar and ProgressRing', () => {
    const { getAllByRole } = render(
      <>
        <GlideBar label="Preparing…" />
        <ProgressRing value={25} size={40} stroke={3} />
      </>,
    );
    const [glide, ring] = getAllByRole('progressbar');
    expect(glide.getAttribute('aria-busy')).toBe('true');
    expect(ring.getAttribute('aria-valuenow')).toBe('25');
    const fill = ring.querySelector('.ag-ring-fill')!;
    const c = Number(fill.getAttribute('stroke-dasharray'));
    expect(Number(fill.getAttribute('stroke-dashoffset'))).toBeCloseTo(
      c * 0.75,
    );
  });

  it.each([
    ['table', '.grid-cols-\\[24px_1\\.2fr_74px_0\\.7fr_0\\.7fr\\]'],
    ['cards', '.aspect-video'],
    ['timeline', '.grid-cols-\\[64px_minmax\\(0\\,1fr\\)\\]'],
  ] as const)('LoadingState shape=%s draws that skeleton', (shape, sel) => {
    const { container } = render(<LoadingState label="x" shape={shape} />);
    expect(container.querySelector(sel)).not.toBeNull();
    expect(container.querySelectorAll('.ag-shimmer').length).toBeGreaterThan(2);
  });

  it('Dot: REC breathes, other busy tones show the spinner, nothing pulses', () => {
    const rec = render(<Dot tone="rec" pulse />).container;
    expect(rec.querySelector('.ag-dot-rec')).not.toBeNull();
    expect(rec.querySelector('svg')).toBeNull();
    const busy = render(<Dot tone="warn" pulse />).container;
    expect(busy.querySelector('svg.ag-spinner')).not.toBeNull();
    const ready = render(<Dot tone="good" />).container;
    expect(ready.querySelector('.ag-dot-ready')).not.toBeNull();
    [rec, busy, ready].forEach((c) =>
      expect(c.innerHTML).not.toContain('animate-pulse'),
    );
  });
});

it('Progress below 100% is not a page "loading" state (harness waits)', () => {
  const { container } = render(<Progress value={36} />);
  expect(container.querySelector('[data-state="loading"]')).toBeNull();
  expect(container.firstElementChild!.getAttribute('aria-valuenow')).toBe('36');
});
