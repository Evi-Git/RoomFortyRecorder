import { Check } from 'lucide-react';
import { cn } from './components/utils';
import {
  SettingRow,
  SettingsSection,
  useScopedIds,
} from './components/SettingsCard/SettingsCard';
import { COLORWAYS, COLORWAY_IDS } from './theme/colorways';
import {
  GLASS_MODES,
  MOTION_PREFS,
  setGlass,
  setMotion,
  setTheme,
  useAppearance,
  type GlassMode,
  type MotionPref,
} from './theme/appearance';

/**
 * [RoomFortyRecorder] Settings > Application > Appearance (Atmospheric
 * Glass v2.0): colorway, glass strength and motion, saved on this PC.
 * Native radio buttons, so arrow keys and screen readers work as usual.
 */

const GLASS_LABEL: Record<GlassMode, { label: string; help: string }> = {
  rich: { label: 'Rich', help: 'Full frosted glass and colour washes.' },
  subtle: { label: 'Subtle', help: 'Lighter blur, softer washes.' },
  solid: { label: 'Solid', help: 'No blur or washes. Lightest on the GPU.' },
};

const MOTION_LABEL: Record<MotionPref, { label: string; help: string }> = {
  system: { label: 'System', help: "Follows Windows' animation setting." },
  normal: { label: 'On', help: 'Spinners, shimmer and transitions.' },
  reduced: { label: 'Reduced', help: 'No animation; everything still works.' },
};

const radioClass = 'peer sr-only';
const focusRing =
  'peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-panel';

function Choice<T extends string>({
  name,
  options,
  value,
  labels,
  onPick,
}: {
  name: string;
  options: readonly T[];
  value: T;
  labels: Record<T, { label: string; help: string }>;
  onPick: (v: T) => void;
}) {
  return (
    <div className="flex rounded-lg border border-panel-line bg-walnut p-0.5">
      {options.map((o) => (
        <label key={o} title={labels[o].help} className="relative">
          <input
            type="radio"
            name={name}
            value={o}
            checked={value === o}
            onChange={() => onPick(o)}
            className={radioClass}
          />
          <span
            className={cn(
              'block cursor-pointer rounded-md px-3 py-1.5 text-sm transition-colors',
              focusRing,
              value === o
                ? 'bg-brand text-primary-foreground'
                : 'text-foreground hover:text-foreground-lighter',
            )}
          >
            {labels[o].label}
          </span>
        </label>
      ))}
    </div>
  );
}

export default function AppearanceSettings() {
  const sid = useScopedIds();
  const { theme, glass, motion, reducedMotion } = useAppearance();

  return (
    <SettingsSection title="Appearance">
      <SettingRow
        label="Colorway"
        labelId={sid('theme')}
        help="Colours for the whole app on this PC."
        stacked
      >
        <div
          role="radiogroup"
          aria-labelledby={sid('theme')}
          className="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          {COLORWAY_IDS.map((id) => {
            const c = COLORWAYS[id];
            const on = theme === id;
            return (
              <label key={id} className="relative">
                <input
                  type="radio"
                  name={sid('theme-radio')}
                  value={id}
                  checked={on}
                  onChange={() => setTheme(id)}
                  className={radioClass}
                />
                <span
                  data-colorway={id}
                  className={cn(
                    'flex cursor-pointer flex-col overflow-hidden rounded-lg border-2 transition-colors',
                    focusRing,
                    on
                      ? 'border-brand'
                      : 'border-panel-line hover:border-foreground',
                  )}
                >
                  {/* A small picture of the colorway in its own colours. */}
                  <span
                    aria-hidden="true"
                    className="relative flex h-14 items-end gap-1.5 p-2"
                    style={{
                      background: `radial-gradient(80% 90% at 0% 0%, ${c.washPrimary}, transparent 70%), ${c.canvas}`,
                    }}
                  >
                    <span
                      className="h-7 flex-1 rounded"
                      style={{ background: c.surface }}
                    />
                    <span
                      className="h-4 w-4 rounded-full"
                      style={{ background: c.accent }}
                    />
                    {on && (
                      <span
                        className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full"
                        style={{ background: c.accent, color: c.accentInk }}
                      >
                        <Check size={11} strokeWidth={3} />
                      </span>
                    )}
                  </span>
                  <span className="flex items-baseline justify-between gap-2 bg-panel-raised px-2.5 py-1.5">
                    <span className="truncate text-[13px] font-medium text-foreground-lighter">
                      {c.label}
                    </span>
                    <span className="text-[11px] text-foreground">
                      {c.mode === 'light' ? 'Light' : 'Dark'}
                    </span>
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </SettingRow>

      <SettingRow
        label="Glass"
        labelId={sid('glass')}
        help={GLASS_LABEL[glass].help}
      >
        <div role="radiogroup" aria-labelledby={sid('glass')}>
          <Choice
            name={sid('glass-radio')}
            options={GLASS_MODES}
            value={glass}
            labels={GLASS_LABEL}
            onPick={setGlass}
          />
        </div>
      </SettingRow>

      <SettingRow
        label="Motion"
        labelId={sid('motion')}
        help={
          motion === 'system'
            ? `${MOTION_LABEL.system.help} Now: ${reducedMotion ? 'reduced' : 'on'}.`
            : MOTION_LABEL[motion].help
        }
      >
        <div role="radiogroup" aria-labelledby={sid('motion')}>
          <Choice
            name={sid('motion-radio')}
            options={MOTION_PREFS}
            value={motion}
            labels={MOTION_LABEL}
            onPick={setMotion}
          />
        </div>
      </SettingRow>
    </SettingsSection>
  );
}
