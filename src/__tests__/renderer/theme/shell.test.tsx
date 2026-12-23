/** @jest-environment jsdom */

import fs from 'fs';
import path from 'path';
import { act, fireEvent, render } from '@testing-library/react';
import { TooltipProvider } from '../../../renderer/components/Tooltip/Tooltip';
import { Segmented } from '../../../renderer/logs/Segmented';
import {
  Toast,
  ToastHairline,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from '../../../renderer/components/Toast/Toast';
import SidebarUploadWidget, {
  useCloudTransfers,
} from '../../../renderer/containers/ApplicationStatusCard/SidebarUploadWidget';

const read = (rel: string) =>
  fs.readFileSync(path.join(__dirname, '../../../renderer', rel), 'utf8');
const motion = read('theme/motion.css');
const theme = read('theme/theme.css');

const walkTsx = (d: string): string[] =>
  fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return walkTsx(p);
    return p.endsWith('.tsx') ? [p] : [];
  });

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

  it('shell is a true 2-column flex layout: in-flow top bar, zero page topbar-padding hacks', () => {
    const bar = read('RendererTitleBar.tsx');
    const strip = read('tabs/TabStrip.tsx');
    const app = read('App.tsx');
    const side = read('SideMenu.tsx');
    const dir = path.join(__dirname, '../../../renderer');

    // No magic offsets around the window buttons / view-as pill.
    expect(bar + strip).not.toMatch(/right-\[\d+px\]/);
    // Top bar sits in-flow above the isolated flex-1 tab panes (not absolute).
    expect(bar).toMatch(/id="title-bar"[\s\S]*relative z-20[\s\S]*shrink-0/);
    expect(bar).not.toMatch(/id="title-bar"[\s\S]*absolute/);
    // Window buttons match the inner height so hover never overflows border-b.
    expect(bar).toContain('id="title-bar-btns" className="flex h-full"');
    expect(bar).not.toMatch(/w-\[46px\] h-\[var\(--topbar-height\)\]/);

    expect(app).toContain('flex flex-1 flex-col min-w-0 h-full');
    expect(app).toMatch(/<RendererTitleBar>\s*<TabStrip/);
    expect(app).toContain('relative flex-1 min-h-0 isolate z-0');

    // Pages never need topbar-height padding or 100svh-topbar calc hacks.
    const offenders = walkTsx(dir).filter((f) =>
      /pt-\[32px\]|pt-\[52px\]|pt-\[var\(--topbar-height\)\]|pt-\[calc\(var\(--topbar-height\)|100svh-32px|100svh_-_var\(--topbar-height\)/.test(
        fs.readFileSync(f, 'utf8'),
      ),
    );
    expect(offenders).toEqual([]);

    // Sidebar starts at the top with a visible rail expand button and no dead dataset.rail.
    expect(side).toContain('KeyholeMark');
    expect(side).not.toContain('dataset.rail');
    expect(side).not.toMatch(/PanelLeftOpen[\s\S]{0,120}hidden/);

    // The old opaque timeline mask under the transparent strip is gone.
    expect(read('plans/timeline/TimelineView.tsx')).not.toContain('maskRef');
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

  it('toast hairline counts down the toast duration, pauses with Radix viewport pause, unmounts on close, and keeps destructive actions legible', () => {
    const { container, rerender } = render(<ToastHairline duration={6000} />);
    const line = container.querySelector('.ag-toast-hairline') as HTMLElement;
    expect(line.style.getPropertyValue('--toast-duration')).toBe('6000ms');
    expect(line.getAttribute('aria-hidden')).toBe('true');
    rerender(<ToastHairline duration={Infinity} />);
    expect(container.querySelector('.ag-toast-hairline')).toBeNull();
    expect(motion).toMatch(
      /\[data-motion='reduced'\] \.ag-toast-hairline \{[^}]*opacity: 0\.55/,
    );
    expect(motion).toMatch(
      /\.ag-toast-viewport\[data-paused\] \.ag-toast-hairline \{[^}]*animation-play-state: paused/,
    );

    // ToastViewport toggles data-paused in sync with Radix window blur/focus pause.
    const mounted = render(
      <ToastProvider>
        <Toast open>
          <ToastTitle>Saved</ToastTitle>
          <ToastHairline duration={4200} />
        </Toast>
        <ToastViewport />
      </ToastProvider>,
    );
    const viewport = mounted.container.querySelector(
      '.ag-toast-viewport',
    ) as HTMLElement;
    expect(viewport).not.toBeNull();
    expect(viewport.hasAttribute('data-paused')).toBe(false);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(viewport.hasAttribute('data-paused')).toBe(true);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(viewport.hasAttribute('data-paused')).toBe(false);
    mounted.unmount();

    // Toaster unmounts ToastHairline while closing (no 100%-width flash on fade-out).
    const toaster = read('components/Toast/Toaster.tsx');
    expect(toaster).toMatch(/open !== false && \(\s*<ToastHairline/);
    // Destructive ToastAction sets high-contrast foreground/background tokens.
    const toastSrc = read('components/Toast/Toast.tsx');
    expect(toastSrc).toContain(
      'group-[.destructive]:bg-destructive-foreground',
    );
    expect(toastSrc).toContain('group-[.destructive]:text-destructive');
  });

  it('sidebar upload widget morphs between expanded progress bar with sheen and collapsed SVG ring and clamps values', () => {
    const idle = {
      uploadProgress: 0,
      downloadProgress: 0,
      queuedUploads: 0,
      queuedDownloads: 0,
    };
    const active = {
      uploadProgress: 64,
      downloadProgress: 0,
      queuedUploads: 3,
      queuedDownloads: 0,
    };
    const { container, rerender } = render(
      <TooltipProvider>
        <SidebarUploadWidget transfers={idle} />
      </TooltipProvider>,
    );
    expect(
      container.querySelector('[data-status="sidebar-upload"]'),
    ).toBeNull();

    rerender(
      <TooltipProvider>
        <SidebarUploadWidget transfers={active} />
      </TooltipProvider>,
    );
    const barRoot = container.querySelector(
      '[data-status="sidebar-upload"][data-mode="bar"]',
    );
    expect(barRoot).not.toBeNull();
    expect(barRoot!.textContent).toContain('64%');
    expect(barRoot!.textContent).toContain('+2');
    expect(barRoot!.querySelector('.ag-progress-fill.ag-sheen')).not.toBeNull();

    // Out-of-range and NaN values clamp consistently between visible text and aria-label.
    rerender(
      <TooltipProvider>
        <SidebarUploadWidget
          transfers={{
            uploadProgress: 142,
            downloadProgress: Number.NaN,
            queuedUploads: 1,
            queuedDownloads: 1,
          }}
        />
      </TooltipProvider>,
    );
    const clampedBar = container.querySelector(
      '[data-status="sidebar-upload"][data-mode="bar"]',
    )!;
    expect(clampedBar.textContent).toContain('100%');
    expect(clampedBar.textContent).toContain('0%');
    expect(clampedBar.textContent).not.toContain('142%');
    expect(clampedBar.textContent).not.toContain('NaN');
    const bars = clampedBar.querySelectorAll('[role="progressbar"]');
    expect(bars[0]?.getAttribute('aria-label')).toBe('Uploading 100%');
    expect(bars[1]?.getAttribute('aria-label')).toBe('Downloading 0%');

    rerender(
      <TooltipProvider>
        <SidebarUploadWidget transfers={active} compact />
      </TooltipProvider>,
    );
    const ringRoot = container.querySelector(
      '[data-status="sidebar-upload"][data-mode="ring"]',
    );
    expect(ringRoot).not.toBeNull();
    const ring = ringRoot!.querySelector('[role="progressbar"]');
    expect(ring?.getAttribute('aria-valuenow')).toBe('64');
    expect(ringRoot!.querySelector('svg.ag-ring')).not.toBeNull();
  });

  it('useCloudTransfers subscribes to transfer IPC channels, updates state, and unsubscribes on unmount', () => {
    const handlers = new Map<string, (...args: unknown[]) => void>();
    const unsubs: jest.Mock[] = [];
    const on = jest.fn((channel: string, cb: (...args: unknown[]) => void) => {
      handlers.set(channel, cb);
      const off = jest.fn();
      unsubs.push(off);
      return off;
    });
    const prevElectron = window.electron;
    (window as unknown as { electron?: unknown }).electron = {
      ipcRenderer: { on },
    };

    const Probe = () => {
      const state = useCloudTransfers();
      return <div data-testid="probe">{JSON.stringify(state)}</div>;
    };

    try {
      const { getByTestId, unmount } = render(<Probe />);
      expect(on).toHaveBeenCalledTimes(4);
      expect(Array.from(handlers.keys()).sort()).toEqual([
        'updateDownloadProgress',
        'updateDownloadQueueLength',
        'updateUploadProgress',
        'updateUploadQueueLength',
      ]);

      act(() => {
        handlers.get('updateUploadQueueLength')?.(2);
        handlers.get('updateUploadProgress')?.(64);
        handlers.get('updateDownloadQueueLength')?.(1);
        handlers.get('updateDownloadProgress')?.(38);
      });
      expect(JSON.parse(getByTestId('probe').textContent || '{}')).toEqual({
        uploadProgress: 64,
        downloadProgress: 38,
        queuedUploads: 2,
        queuedDownloads: 1,
      });

      unmount();
      expect(unsubs).toHaveLength(4);
      unsubs.forEach((off) => expect(off).toHaveBeenCalledTimes(1));
    } finally {
      (window as unknown as { electron?: unknown }).electron = prevElectron;
    }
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
    // jsdom has no layout: a zero-width part (as in a hidden tab) leaves the
    // thumb unmeasured instead of placing it at 0.
    expect(container.querySelector('[aria-hidden].bg-brand\\/20')).toBeNull();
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

  it('measures the thumb once the active part has a width', () => {
    const width = jest
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockReturnValue(60);
    const left = jest
      .spyOn(HTMLElement.prototype, 'offsetLeft', 'get')
      .mockReturnValue(3);
    try {
      const items = [
        { key: 'a' as const, label: 'Damage' },
        { key: 'b' as const, label: 'Healing' },
      ];
      const { container, rerender } = render(
        <Segmented items={items} value="a" onChange={() => {}} label="M" />,
      );
      const thumb = () =>
        container.querySelector('[aria-hidden].bg-brand\\/20') as HTMLElement;
      expect(thumb().style.width).toBe('60px');
      expect(thumb().style.transform).toBe('translateX(3px)');
      // A relabel with the same count re-measures (no stale deps).
      left.mockReturnValue(63);
      rerender(
        <Segmented
          items={[items[1], items[0]]}
          value="a"
          onChange={() => {}}
          label="M"
        />,
      );
      expect(thumb().style.transform).toBe('translateX(63px)');
      // Inset pill: track padding, rounded thumb, no doubled edge borders.
      expect(thumb().className).toMatch(/inset-y-\[3px\]/);
      expect(thumb().className).not.toMatch(/border-x/);
    } finally {
      width.mockRestore();
      left.mockRestore();
    }
  });

  it('accent fills carry accent ink, never canvas/foreground text, and glass hover cards avoid opacity fades', () => {
    expect(read('components/Select/Select.tsx')).toContain(
      'focus:bg-primary focus:text-primary-foreground',
    );
    const dir = path.join(__dirname, '../../../renderer');
    const offenders = walkTsx(dir).flatMap((f) =>
      fs
        .readFileSync(f, 'utf8')
        .split('\n')
        .filter(
          (l) =>
            /bg-brand(?![\w/-])/.test(l) &&
            /(?<![\w:-])text-(walnut|background)(?![\w/-])/.test(l),
        )
        .map((l) => `${path.relative(dir, f)}: ${l.trim()}`),
    );
    expect(offenders).toEqual([]);

    [
      'containers/ApplicationStatusCard/StatusStrip.tsx',
      'containers/ApplicationStatusCard/StatusDetails.tsx',
      'containers/ApplicationStatusCard/CloudStatus.tsx',
      'recorder/RecorderDetails.tsx',
      'containers/ApplicationStatusCard/ErrorReporter.tsx',
      'TestButton.tsx',
    ].forEach((file) => {
      expect(read(file)).not.toMatch(/text-popover-foreground\/\d+/);
    });
  });

  it('closing overlays hold their last frame until unmount', () => {
    const closing = motion.match(
      /\[data-state='closed'\] \{\n {2}animation: [^;]*;/g,
    );
    expect(closing?.length).toBeGreaterThanOrEqual(5);
    closing!.forEach((rule) => expect(rule).toContain('forwards'));
  });

  it('remaining floating layers use glass and the motion registry', () => {
    expect(read('plans/timeline/NotesLane.tsx')).toContain(
      'glass-overlay ag-pop',
    );
    expect(read('ServerVersionNotice.tsx')).toContain('glass-overlay');
    expect(read('InstantReplay.tsx')).toContain('glass-overlay ag-float-in');
    expect(read('admin/MemberDrawer.tsx')).not.toMatch(/opacity-70/);
    const kill = read('KillVideoProgress.tsx');
    expect(kill).toContain('ag-float-in');
    expect(kill).not.toMatch(/animate-in|slide-in-from/);
  });
});
