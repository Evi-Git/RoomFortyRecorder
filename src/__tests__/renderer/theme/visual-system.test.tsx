/** @jest-environment jsdom */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { act, fireEvent, render } from '@testing-library/react';
import { Segmented } from '../../../renderer/components/Segmented/Segmented';
import {
  StatusPill,
  type StatusPillTone,
} from '../../../renderer/components/StatusPill/StatusPill';
import {
  ToastProvider,
  ToastViewport,
} from '../../../renderer/components/Toast/Toast';

const rendererDir = path.join(__dirname, '../../../renderer');
const read = (rel: string) =>
  fs.readFileSync(path.join(rendererDir, rel), 'utf8');

const walk = (d: string, exts: string[]): string[] =>
  fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return walk(p, exts);
    return exts.some((ext) => p.endsWith(ext)) ? [p] : [];
  });

describe('Wave 7.4 visual system, primitives, glass pickers & Brass/Walnut purge', () => {
  it('ToastViewport (#274 C6) only unpauses via Radix toast.viewportResume, not bare window focus', () => {
    const { container } = render(
      <ToastProvider>
        <ToastViewport />
      </ToastProvider>,
    );
    const viewport = container.querySelector(
      '.ag-toast-viewport',
    ) as HTMLElement;
    expect(viewport).not.toBeNull();
    expect(viewport.hasAttribute('data-paused')).toBe(false);

    // Simulate Radix pausing the viewport (e.g. hovered toast before unmount).
    act(() => {
      viewport.dispatchEvent(new CustomEvent('toast.viewportPause'));
    });
    expect(viewport.hasAttribute('data-paused')).toBe(true);

    // Bare window focus with no open toast / no Radix resume must NOT clear pause.
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(viewport.hasAttribute('data-paused')).toBe(true);

    // Radix resume clears it.
    act(() => {
      viewport.dispatchEvent(new CustomEvent('toast.viewportResume'));
    });
    expect(viewport.hasAttribute('data-paused')).toBe(false);
  });

  it('StatusPill renders rounded-full pills for every semantic tone with optional dot', () => {
    const tones: StatusPillTone[] = [
      'neutral',
      'surface',
      'brand',
      'success',
      'warning',
      'error',
      'info',
    ];
    tones.forEach((tone) => {
      const { container, unmount } = render(
        <StatusPill tone={tone} dot>
          {tone}
        </StatusPill>,
      );
      const pill = container.firstElementChild as HTMLElement;
      expect(pill.className).toContain('rounded-full');
      expect(pill.textContent).toBe(tone);
      expect(pill.querySelector('[aria-hidden="true"]')).not.toBeNull();
      unmount();
    });
  });

  it('unified Segmented supports radiogroup arrow keys, nullable value, ariaLabelledBy, and tones', () => {
    const onChange = jest.fn();
    const { getByRole, getAllByRole, rerender } = render(
      <>
        <span id="seg-lbl">Permission</span>
        <Segmented
          role="radiogroup"
          size="xs"
          ariaLabelledBy="seg-lbl"
          value="default"
          onChange={onChange}
          items={[
            { key: 'default', label: 'Rank default' },
            { key: 'allow', label: 'Allow', tone: 'success' },
            { key: 'deny', label: 'Deny', tone: 'error' },
          ]}
        />
      </>,
    );
    const group = getByRole('radiogroup');
    expect(group.getAttribute('aria-labelledby')).toBe('seg-lbl');
    const radios = getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    expect(radios[0].tabIndex).toBe(0);
    expect(radios[1].tabIndex).toBe(-1);

    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('allow');

    // #275 C1: radiogroup keeps a tab stop on first enabled item if value is
    // missing or points to an individually disabled option.
    rerender(
      <Segmented
        role="radiogroup"
        label="Region"
        value="oce"
        onChange={onChange}
        items={[
          { key: 'us', label: 'US', disabled: true },
          { key: 'eu', label: 'EU' },
          { key: 'kr', label: 'KR' },
        ]}
      />,
    );
    const missingRadios = getAllByRole('radio');
    expect(missingRadios[0].tabIndex).toBe(-1);
    expect(missingRadios[1].tabIndex).toBe(0);
    expect(missingRadios[2].tabIndex).toBe(-1);

    rerender(
      <Segmented
        role="radiogroup"
        label="Region"
        value="us"
        onChange={onChange}
        items={[
          { key: 'us', label: 'US', disabled: true },
          { key: 'eu', label: 'EU' },
          { key: 'kr', label: 'KR' },
        ]}
      />,
    );
    const disabledActiveRadios = getAllByRole('radio');
    expect(disabledActiveRadios[0].tabIndex).toBe(-1);
    expect(disabledActiveRadios[1].tabIndex).toBe(0);
    expect(disabledActiveRadios[2].tabIndex).toBe(-1);

    // Nullable value leaves every option inactive (used by custom timeline zoom).
    rerender(
      <Segmented
        label="Zoom"
        value={null}
        onChange={onChange}
        items={[
          { key: 'full', label: 'Full' },
          { key: 'p1', label: 'P1' },
        ]}
      />,
    );
    expect(
      getByRole('group').querySelector('[data-state="active"]'),
    ).toBeNull();
  });

  it('Layer 3 .surface-card in theme.css enforces the Blur Banlist (zero backdrop-filter)', () => {
    const css = read('theme/theme.css');
    expect(css).toContain('--radius-card:');
    expect(css).toContain('--radius-panel:');
    expect(css).toContain('--radius-control:');
    const match = css.match(/\.surface-card\s*\{[^}]*\}/);
    expect(match).not.toBeNull();
    expect(match![0]).not.toMatch(/backdrop-filter|blur\(/);
  });

  it('floating pickers, tooltips, and HUD overlays use glass + ag-pop/ag-float-in and keep React Compiler guards', () => {
    const glassOverlays: [string, string][] = [
      ['logs/NightPicker.tsx', 'glass-overlay ag-pop'],
      ['logs/Pickers.tsx', 'glass-overlay ag-pop'],
      ['logs/SpellIcon.tsx', 'glass-overlay ag-pop'],
      ['logs/TalentWidget.tsx', 'glass-overlay ag-pop'],
      ['logs/MeterView.tsx', 'glass-overlay ag-pop'],
      ['logs/ExpressionInput.tsx', 'glass-overlay ag-pop'],
      ['logs/TimeChart.tsx', 'glass-overlay ag-pop'],
      ['LogsTrends.tsx', 'glass-overlay ag-pop'],
      ['Meters.tsx', 'glass-overlay ag-pop'],
      ['pulldesk/summary/ProgressionChart.tsx', 'glass-overlay ag-pop'],
      ['AbilityCard.tsx', 'glass-overlay ag-pop'],
      ['plans/grid/Floating.tsx', 'glass-overlay ag-pop'],
      ['toplogs/TopLogsPage.tsx', 'glass-overlay ag-pop'],
      ['toplogs/TrialTimeline.tsx', 'glass-overlay ag-pop'],
      ['SearchBar.tsx', 'glass-overlay ag-pop'],
      ['toplogs/GhostOverlay.tsx', 'glass-hud glass-hud-float ag-float-in'],
    ];
    glassOverlays.forEach(([file, cls]) => {
      expect(read(file)).toContain(cls);
    });

    // React Compiler 'use no memo' guards remain intact on module-cache readers.
    ['logs/SpellIcon.tsx', 'logs/TalentWidget.tsx', 'AbilityCard.tsx'].forEach(
      (file) => {
        expect(read(file)).toContain("'use no memo'");
      },
    );
  });

  it('retires Source Serif 4 and purges legacy Brass & Walnut hexes, text-walnut/background, and bg-panel-line rows', () => {
    const fontsDir = path.join(__dirname, '../../../../assets/fonts');
    const serifFonts = fs
      .readdirSync(fontsDir)
      .filter((f) => /source-serif/i.test(f));
    expect(serifFonts).toEqual([]);

    const files = walk(rendererDir, ['.ts', '.tsx', '.css', '.js']);
    const serifOffenders = files
      .filter((f) =>
        /Source Serif|source-serif|font-serif/.test(fs.readFileSync(f, 'utf8')),
      )
      .map((f) => path.relative(rendererDir, f));
    expect(serifOffenders).toEqual([]);

    const legacyHex =
      /#(?:CCA85C|171412|E6DED1|E5C46F|A88A4C|2E2723|231F1C|1E1A17|39322D)\b/i;
    const hexOffenders = files
      .filter((f) => !f.endsWith('colorways.ts'))
      .filter((f) => legacyHex.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(rendererDir, f));
    expect(hexOffenders).toEqual([]);

    // #274 C5: zero text-walnut / text-background anywhere in renderer TSX.
    const c5Offenders = walk(rendererDir, ['.tsx'])
      .filter((f) =>
        /(?<![\w:-])text-(?:walnut|background)(?![\w/-])/.test(
          fs.readFileSync(f, 'utf8'),
        ),
      )
      .map((f) => path.relative(rendererDir, f));
    expect(c5Offenders).toEqual([]);

    // UpdatingOverlay uses GlideBar and colorway tokens (no hardcoded style blocks).
    const updating = read('components/Brand/UpdatingOverlay.tsx');
    expect(updating).toContain('GlideBar');
    expect(updating).not.toContain('<style>');

    // bg-panel-line only appears on 1px dividers, thin progress tracks, or neutral dots.
    const badPanelLine = walk(rendererDir, ['.ts', '.tsx']).flatMap((f) =>
      fs
        .readFileSync(f, 'utf8')
        .split('\n')
        .filter(
          (line) =>
            /bg-panel-line/.test(line) &&
            !/w-px|h-1(?:\.5)?\b|pending:/.test(line),
        )
        .map((line) => `${path.relative(rendererDir, f)}: ${line.trim()}`),
    );
    expect(badPanelLine).toEqual([]);
  });

  it('Wave 7.5A raid-loop pages use Layer 3 .surface-card/.surface-panel, VOD glass HUD classes, and semantic colors', () => {
    const css = read('theme/theme.css');
    const panelMatch = css.match(/\.surface-panel\s*\{[^}]*\}/);
    expect(panelMatch).not.toBeNull();
    expect(panelMatch![0]).not.toMatch(/backdrop-filter|blur\(/);

    // VOD player wires spec §3 .vod-hud-bottom & .vod-hud-chip and drops hardcoded white icons.
    const player = read('VideoPlayer.tsx');
    expect(player).toContain('vod-hud-bottom');
    expect(player).toContain('vod-hud-chip');
    expect(player).not.toMatch(/color="white"|color:\s*'white'/);
    expect(read('CategoryPage.tsx')).toContain('vod-hud-chip');

    // Mode-based class ink (#275 C4) decouples KillVideoSourceTimeline from accentInk.
    expect(read('KillVideoSourceTimeline.tsx')).toContain('text-class-ink');

    // Raid-loop pages use semantic tokens (no raw Tailwind green/yellow) and opaque Layer 3 cards.
    const raidLoopFiles = [
      ...walk(path.join(rendererDir, 'home'), ['.tsx']),
      ...walk(path.join(rendererDir, 'dashboard'), ['.tsx']),
      ...walk(path.join(rendererDir, 'pulldesk'), ['.tsx', '.ts']),
      ...walk(path.join(rendererDir, 'logs'), ['.tsx']),
      ...walk(path.join(rendererDir, 'toplogs'), ['.tsx']),
      path.join(rendererDir, 'CategoryPage.tsx'),
      path.join(rendererDir, 'VideoPlayer.tsx'),
      path.join(rendererDir, 'VideoChat.tsx'),
    ];
    const rawPaletteOffenders = raidLoopFiles
      .filter((f) =>
        /(?:text|bg|border)-(?:yellow|green|orange|purple|sky)-[0-9]+/.test(
          fs.readFileSync(f, 'utf8'),
        ),
      )
      .map((f) => path.relative(rendererDir, f));
    expect(rawPaletteOffenders).toEqual([]);

    const translucentCardOffenders = raidLoopFiles
      .filter((f) =>
        /bg-background\/(?:40|60)/.test(fs.readFileSync(f, 'utf8')),
      )
      .map((f) => path.relative(rendererDir, f));
    expect(translucentCardOffenders).toEqual([]);

    // Unlayered theme.css classes set box-shadow after @tailwind utilities,
    // so pairing them with ring-* or shadow-* utilities silently loses (#276 C1/C2).
    const boxShadowClass =
      /\b(?:surface-card|surface-panel|glass-chrome|glass-hud|vod-hud-chip|vod-hud-bottom|glass-overlay)\b/;
    const shadowOrRingUtil =
      /(?:^|[\s"'`(])(?:[a-z-]+:)*(?:ring|shadow)(?:-[\w/[\]-]+)?\b/;
    const classNameAttr =
      /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\}|\{cn\(([\s\S]*?)\)\})/g;
    const shadowCollisionOffenders = walk(rendererDir, ['.ts', '.tsx']).flatMap(
      (f) => {
        const src = fs.readFileSync(f, 'utf8');
        const hits: string[] = [];
        let m: RegExpExecArray | null;
        classNameAttr.lastIndex = 0;
        while ((m = classNameAttr.exec(src)) !== null) {
          const val = m[1] || m[2] || m[3] || m[4] || '';
          if (boxShadowClass.test(val) && shadowOrRingUtil.test(val)) {
            const line = src.slice(0, m.index).split('\n').length;
            hits.push(`${path.relative(rendererDir, f)}:${line}`);
          }
        }
        return hits;
      },
    );
    expect(shadowCollisionOffenders).toEqual([]);
  });

  it('Wave 7.5B ops pages enforce opaque Layer 3 surfaces, glass popovers, and semantic colors, and Wave 7.6 ships v2 PNG icons', () => {
    const opsFiles = [
      ...walk(path.join(rendererDir, 'plans'), ['.tsx']),
      ...walk(path.join(rendererDir, 'roster'), ['.tsx']),
      ...walk(path.join(rendererDir, 'calendar'), ['.tsx']),
      ...walk(path.join(rendererDir, 'loot'), ['.tsx']),
      ...walk(path.join(rendererDir, 'admin'), ['.tsx']),
      path.join(rendererDir, 'LivePage.tsx'),
      path.join(rendererDir, 'SceneEditor.tsx'),
      path.join(rendererDir, 'CloudSettings.tsx'),
    ];

    // No translucent data-surface washes in ops tables/grids/cards.
    const translucentOpsOffenders = opsFiles
      .filter((f) =>
        /bg-(?:panel-deep|panel-raised|walnut|background)\/\d{1,2}\b/.test(
          fs.readFileSync(f, 'utf8'),
        ),
      )
      .map((f) => path.relative(rendererDir, f));
    expect(translucentOpsOffenders).toEqual([]);

    // No raw red/white/black literals on UI chrome/icons (video bg-black excluded).
    expect(read('CloudSettings.tsx')).not.toMatch(/text-red-500|border-black/);
    expect(read('LivePage.tsx')).not.toMatch(/bg-black\/60|text-white/);
    expect(read('roster/team/OverviewCard.tsx')).not.toMatch(/border-black/);

    // PopoverContent callers must not clobber .glass-overlay with opaque bg-panel*.
    expect(read('plans/PlanActions.tsx')).not.toMatch(
      /PopoverContent[\s\S]{0,120}bg-panel/,
    );
    expect(read('calendar/attendance/AttendanceTable.tsx')).not.toMatch(
      /PopoverContent[\s\S]{0,120}bg-panel/,
    );

    // #277 C1: GridView inside .surface-card must not paint canvas bg-walnut.
    expect(read('plans/grid/GridView.tsx')).not.toMatch(/\bbg-walnut\b/);

    // #277 C2: SetupGrid mine-row sticky <th> matches the row's bg-row-selected surface.
    expect(read('roster/setups/SetupGrid.tsx')).toMatch(
      /mine\s*\?\s*'border-l-2 border-l-brand bg-row-selected'/,
    );

    // Every ops module uses Layer 3 .surface-card / .surface-panel.
    [
      'plans/MyAssignments.tsx',
      'plans/grid/GridView.tsx',
      'roster/team/OverviewCard.tsx',
      'roster/setups/SetupGrid.tsx',
      'roster/report/ReportTable.tsx',
      'calendar/month/MonthGrid.tsx',
      'calendar/month/NightDetail.tsx',
      'calendar/attendance/AttendanceTable.tsx',
      'loot/mine/MyWishlistTab.tsx',
      'loot/team/TeamTab.tsx',
      'loot/ledger/LedgerTab.tsx',
      'LivePage.tsx',
      'SceneEditor.tsx',
      'admin/parts.tsx',
    ].forEach((file) => {
      expect(read(file)).toMatch(/\bsurface-(?:card|panel)\b/);
    });

    // Wave 7.6 (#277 C3): verify v2 PNG icons exist with expected IHDR dimensions,
    // RGBA color type, transparent (0,0) corner, and v2 content hashes.
    const assetsDir = path.join(__dirname, '../../../../assets');
    const expectedIcons: [string, number, number, string][] = [
      [
        'icon.png',
        1024,
        1024,
        '78b094a45bf58201313450c710e14899035cbc1ed826d9986e6571ae505728df',
      ],
      [
        'icon/large-icon.png',
        750,
        750,
        'a06f19ca4b62ad0d16e8868c901e8a5285df847caa6db06fe43fe86e40f92f05',
      ],
      [
        'icon/small-icon.png',
        48,
        48,
        'db7c58fdf42da3a96d88380fa7d68eecfb5963ac5a85ea75d10be51d8c674e93',
      ],
    ];
    expectedIcons.forEach(([rel, w, h, sha256]) => {
      const buf = fs.readFileSync(path.join(assetsDir, rel));
      expect(
        buf
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      ).toBe(true);
      expect(buf.readUInt32BE(16)).toBe(w);
      expect(buf.readUInt32BE(20)).toBe(h);
      expect(buf[25]).toBe(6); // RGBA
      const idats: Buffer[] = [];
      let pos = 8;
      while (pos < buf.length) {
        const len = buf.readUInt32BE(pos);
        const type = buf.toString('ascii', pos + 4, pos + 8);
        if (type === 'IDAT') idats.push(buf.subarray(pos + 8, pos + 8 + len));
        pos += 12 + len;
      }
      const raw = zlib.inflateSync(Buffer.concat(idats));
      expect(raw[4]).toBe(0); // transparent (0,0) corner alpha
      expect(crypto.createHash('sha256').update(buf).digest('hex')).toBe(
        sha256,
      );
    });
  });
});
