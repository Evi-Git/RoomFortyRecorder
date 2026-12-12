/** @jest-environment jsdom */

import fs from 'fs';
import path from 'path';
import { fireEvent, render } from '@testing-library/react';
import { Segmented } from '../../../renderer/logs/Segmented';
import { ToastHairline } from '../../../renderer/components/Toast/Toast';

const read = (rel: string) =>
  fs.readFileSync(path.join(__dirname, '../../../renderer', rel), 'utf8');
const motion = read('theme/motion.css');
const theme = read('theme/theme.css');

describe('Wave 7.3 shell glass (Atmospheric Glass §2, §5, §6)', () => {
  it('sizes the shell from the spec layout tokens', () => {
    expect(theme).toContain('--topbar-height: 48px');
    expect(theme).toContain('--sidebar-width: 232px');
    expect(theme).toContain('--sidebar-width-collapsed: 64px');
    expect(read('RendererTitleBar.tsx')).toContain('glass-chrome');
    const side = read('SideMenu.tsx');
    expect(side).toContain('glass-chrome');
    expect(side).toContain('w-[var(--sidebar-width)]');
    expect(side).toContain('w-[var(--sidebar-width-collapsed)]');
  });

  it('pages pad by the top bar height, not a fixed 32px', () => {
    const dir = path.join(__dirname, '../../../renderer');
    const walk = (d: string): string[] =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(d, e.name);
        if (e.isDirectory()) return walk(p);
        return p.endsWith('.tsx') ? [p] : [];
      });
    const offenders = walk(dir).filter((f) =>
      /pt-\[32px\]|pt-\[52px\]|100svh-32px/.test(fs.readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('overlays use glass and the §6 overlay motion, no tailwind zoom/slide', () => {
    const overlays: [string, string][] = [
      ['components/Dialog/Dialog.tsx', 'ag-modal'],
      ['palette/CommandPalette.tsx', 'ag-modal'],
      ['admin/MemberDrawer.tsx', 'ag-drawer'],
      ['components/Popover/Popover.tsx', 'ag-pop'],
      ['components/HoverCard/HoverCard.tsx', 'ag-pop'],
      ['components/Select/Select.tsx', 'ag-pop'],
      ['components/Tooltip/Tooltip.tsx', 'ag-pop'],
    ];
    overlays.forEach(([file, cls]) => {
      const src = read(file);
      expect(src).toContain(cls);
      expect(src).not.toMatch(/zoom-in-95|slide-in-from|bg-black\/60/);
    });
    // Popovers and tooltips are fade-only: no transform in their keyframes.
    const fade = motion.slice(
      motion.indexOf('@keyframes ag-fade-in'),
      motion.indexOf('@keyframes ag-fade-out'),
    );
    expect(fade).not.toMatch(/scale|translate/);
    expect(motion).toMatch(/\.ag-modal\[data-state='open'\][^}]*--dur-modal/);
    expect(motion).toMatch(/\.ag-drawer\[data-state='open'\][^}]*--dur-drawer/);
    expect(motion).toMatch(/\.ag-pop:not[^}]*--dur-fast/);
  });

  it('toast hairline counts down the toast duration, none when it never closes', () => {
    const { container, rerender } = render(<ToastHairline duration={6000} />);
    const line = container.querySelector('.ag-toast-hairline') as HTMLElement;
    expect(line.style.getPropertyValue('--toast-duration')).toBe('6000ms');
    expect(line.getAttribute('aria-hidden')).toBe('true');
    rerender(<ToastHairline duration={Infinity} />);
    expect(container.querySelector('.ag-toast-hairline')).toBeNull();
    expect(motion).toMatch(
      /\[data-motion='reduced'\] \.ag-toast-hairline \{[^}]*opacity: 0\.55/,
    );
  });

  it('segmented control keeps a sliding thumb on the active part', () => {
    const onChange = jest.fn();
    const items = [
      { key: 'a' as const, label: 'Damage' },
      { key: 'b' as const, label: 'Healing' },
    ];
    const { getByText, container, rerender } = render(
      <Segmented items={items} value="a" onChange={onChange} label="Meter" />,
    );
    expect(
      getByText('Damage').closest('button')!.getAttribute('aria-pressed'),
    ).toBe('true');
    // jsdom has no layout, but the thumb still mounts for the active part.
    expect(
      container.querySelector('[aria-hidden].bg-brand\\/20'),
    ).not.toBeNull();
    fireEvent.click(getByText('Healing'));
    expect(onChange).toHaveBeenCalledWith('b');
    rerender(
      <Segmented items={items} value="b" onChange={onChange} label="Meter" />,
    );
    expect(
      getByText('Healing').closest('button')!.getAttribute('data-state'),
    ).toBe('active');
    expect(motion).toMatch(/\.ag-seg-thumb \{[^}]*--dur-segment/);
  });
});
