/**
 * [RoomFortyRecorder] Logs → Analyze (1.9.108): widgets after WoWAnalyzer
 * for one raider in one pull. Each spec has its own layout on this PC
 * (guild presets per spec come later); "+ Add widget" opens the builder.
 */
import { isPlainObject, local, PREF } from '../prefs';
import { FOCUS_RING_INSET, activateOnKey } from '../a11y';
import React from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from 'lucide-react';
import SpellIcon from './SpellIcon';
import { classColor } from './format';
import { compact, formatDuration, ratioPercent } from '../format';
import { Ctx, raiders } from './query';
import { POWER_NAMES, PullStore } from './store';
import {
  KIND_INFO,
  withKind,
  newWidgetId,
  MOST_WASTED,
  notReadyReason,
  Result,
  runWidget,
  SpellRef,
  spellChoices,
  starterLayout,
  unitOf,
  WidgetKind,
  WidgetSpec,
} from './analyze';
import { specializationById } from '../../main/constants';
import { SPEC_GUIDE } from './specPresets';
import { usePermissions } from '../usePermissions';
import { shortDate } from '../clock';
import { ErrorState, Skeleton } from '../components/States/States';
import { SimpleSelect } from '../components/Select/SimpleSelect';
import { BRAND, CHART_COLORS } from '../brand';

const GOOD = CHART_COLORS.good;
const OK = CHART_COLORS.late;
const BAD = CHART_COLORS.bad;
const ACCENT = BRAND;
const BLUE = CHART_COLORS.them;

const layoutKey = (specId: number) => PREF.analyzeLayout(specId);
// Each widget needs a string `id` and `kind`; anything else is corrupt.
const isLayout = (v: unknown): v is WidgetSpec[] =>
  Array.isArray(v) &&
  v.every(
    (w) =>
      isPlainObject(w) &&
      typeof w.id === 'string' &&
      typeof w.kind === 'string',
  );
/** This PC's own layout for a spec, if it changed one. */
const loadLayout = (specId: number): WidgetSpec[] | null =>
  local.getJson<WidgetSpec[] | null>(layoutKey(specId), null, isLayout);
const clearLayout = (specId: number) => {
  local.remove(layoutKey(specId));
};

/** A spec's layout shared with the guild (guild server, 1.9.112). */
type GuildPreset = {
  widgets: WidgetSpec[];
  updatedAt: number;
  updatedBy: string | null;
};
type Response<T> = { ok: true; data: T } | { ok: false; error: string };
const presetCall = (request: Record<string, unknown>) =>
  window.electron.ipcRenderer.invoke('pullDesk', [request]) as Promise<
    Response<{ presets: Record<string, GuildPreset> }>
  >;
const saveLayout = (specId: number, list: WidgetSpec[]) => {
  local.setJson(layoutKey(specId), list);
};

const specInfo = (id: number) =>
  (
    specializationById as Record<
      number,
      { label: string; name: string; role: string }
    >
  )[id];

const pctColor = (v: number, good = 0.9) => {
  if (v >= good) return GOOD;
  return v >= good - 0.15 ? OK : BAD;
};

const titleOf = (w: WidgetSpec) => {
  if (w.title) return w.title;
  switch (w.kind) {
    case 'cooldownWindow':
      return `${w.spell?.name ?? 'Cooldown'}: what was cast`;
    case 'resourceWaste':
      return w.power !== undefined && w.power !== MOST_WASTED
        ? `${POWER_NAMES[w.power] ?? 'Resource'} lost at the cap`
        : 'Resource lost at the cap';
    case 'count':
      return w.spells?.length
        ? w.spells.map((s) => s.name).join(', ')
        : `All ${w.what ?? 'casts'}`;
    case 'breakdown':
      return w.metric === 'damage' ? 'Damage by spell' : 'Healing by spell';
    case 'activeTime':
      return 'Active time';
    default:
      return w.spell?.name ?? KIND_INFO[w.kind].name;
  }
};

/** A strip the length of the pull with spans and ticks on it. */
const Strip = ({
  duration,
  spans = [],
  ticks = [],
  base = 'hsl(var(--panel-deep))',
  span = ACCENT,
  tick = 'hsl(var(--foreground-lighter))',
  onPick,
}: {
  duration: number;
  spans?: [number, number][];
  ticks?: number[];
  base?: string;
  span?: string;
  tick?: string;
  onPick?: (t: number) => void;
}) => {
  const pct = (t: number) =>
    `${duration > 0 ? Math.max(0, Math.min(100, (t / duration) * 100)) : 0}%`;
  return (
    <div
      className={`relative h-[18px] rounded-[3px] overflow-hidden ${onPick ? `cursor-pointer ${FOCUS_RING_INSET}` : ''}`}
      style={{ background: base }}
      onClick={(e) => {
        if (!onPick || duration <= 0) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (r.width <= 0) return;
        onPick(((e.clientX - r.left) / r.width) * duration);
      }}
      role={onPick ? 'button' : undefined}
      tabIndex={onPick ? 0 : undefined}
      aria-label={
        onPick ? 'Watch our VoD at the start of the first span' : undefined
      }
      onKeyDown={
        onPick ? activateOnKey(() => onPick(spans[0]?.[0] ?? 0)) : undefined
      }
      title={onPick ? 'Click to watch our VoD there' : undefined}
    >
      {spans.map(([a, b], i) => (
        <span
          key={`s${i}-${a}`}
          className="absolute inset-y-0"
          style={{
            left: pct(a),
            width: `${duration > 0 ? Math.max(0.3, ((b - a) / duration) * 100) : 0}%`,
            background: span,
          }}
        />
      ))}
      {ticks.map((t, i) => (
        <span
          key={`t${i}-${t}`}
          className="absolute top-0.5 bottom-0.5 w-0.5 -translate-x-1/2"
          style={{ left: pct(t), background: tick }}
        />
      ))}
    </div>
  );
};

const Big = ({
  children,
  color,
}: {
  children: React.ReactNode;
  color?: string;
}) => (
  <span
    className="text-[28px] leading-none font-bold tabular-nums"
    style={{ color }}
  >
    {children}
  </span>
);
const Note = ({ children }: { children: React.ReactNode }) => (
  <span className="text-xs text-foreground">{children}</span>
);

const WidgetBody = ({
  spec,
  result,
  duration,
  onWatch,
}: {
  spec: WidgetSpec;
  result: Result;
  duration: number;
  onWatch?: (t: number) => void;
}) => {
  switch (result.kind) {
    case 'empty':
      return <Note>{result.reason}</Note>;
    case 'notTalented':
      return <Note>Not talented.</Note>;
    case 'castEfficiency': {
      const idle = result.idle.reduce((s, [a, b]) => s + b - a, 0);
      // On cooldown (brass) everywhere it wasn't ready-but-unused (dark).
      return (
        <>
          <div className="flex items-baseline gap-x-2">
            <Big color={pctColor(result.efficiency, spec.target)}>
              {`${Math.round(result.efficiency * 100)}%`}
            </Big>
            <Note>
              {`of possible casts · ${result.casts.length} cast${result.casts.length === 1 ? '' : 's'}, about ${result.lost.toFixed(1)} lost${
                spec.target
                  ? ` · aim for ${Math.round(spec.target * 100)}%`
                  : ''
              }`}
            </Note>
          </div>
          <Strip
            duration={duration}
            base={ACCENT}
            spans={result.idle}
            span="hsl(var(--panel-deep))"
            ticks={result.casts}
            tick="hsl(var(--primary-foreground))"
            onPick={onWatch}
          />
          <Note>
            {`Highlighted = on cooldown · empty = ready but not cast (${formatDuration(idle)}) · cooldown ${Math.round(result.cooldown)} s${
              result.estimated
                ? ' (estimated from the casts; set it in Edit)'
                : ''
            }${result.charges > 1 ? ` · ${result.charges} charges` : ''}`}
          </Note>
        </>
      );
    }
    case 'cooldownWindow': {
      const good = result.windows.filter((w) => w.good).length;
      const graded = Boolean(spec.spells?.length);
      if (spec.show === 'number') {
        return (
          <div className="flex items-baseline gap-x-2">
            <Big
              color={pctColor(
                result.windows.length ? good / result.windows.length : 0,
              )}
            >
              {`${good}/${result.windows.length}`}
            </Big>
            <Note>windows good</Note>
          </div>
        );
      }
      if (spec.show === 'timeline') {
        return (
          <>
            <Strip
              duration={duration}
              spans={result.windows.map((w) => [
                w.at,
                Math.max(w.end, w.at + 1),
              ])}
              span={ACCENT}
              onPick={onWatch}
            />
            <Note>{`${result.windows.length} windows${graded ? ` · ${good} good` : ''}`}</Note>
          </>
        );
      }
      if (!result.windows.length) return <Note>Not pressed this pull.</Note>;
      return (
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="text-[11px] text-foreground text-left">
              <th className="px-2 py-1 font-medium">#</th>
              <th className="px-2 py-1 font-medium">Cast</th>
              <th className="px-2 py-1 font-medium">Ends</th>
              <th className="px-2 py-1 font-medium">Inside</th>
              {graded && <th className="px-2 py-1 font-medium">Grade</th>}
            </tr>
          </thead>
          <tbody>
            {result.windows.map((w, i) => (
              <tr key={w.at} className="border-t border-panel-line">
                <td className="px-2 py-1.5 text-foreground">{i + 1}</td>
                <td className="px-2 py-1.5 tabular-nums">
                  {onWatch ? (
                    <button
                      type="button"
                      className="hover:text-brand"
                      onClick={() => onWatch(w.at)}
                      title="Watch our VoD there"
                    >
                      {formatDuration(w.at)}
                    </button>
                  ) : (
                    formatDuration(w.at)
                  )}
                </td>
                <td className="px-2 py-1.5 tabular-nums">
                  {formatDuration(w.end)}
                </td>
                <td className="px-2 py-1.5">
                  {w.casts.length ? (
                    w.casts.map((c, n) => (
                      <span
                        key={c.name}
                        style={{ color: c.good ? ACCENT : undefined }}
                      >
                        {`${n ? ', ' : ''}${c.name}${c.count > 1 ? ` ×${c.count}` : ''}`}
                      </span>
                    ))
                  ) : (
                    <span className="text-foreground">nothing</span>
                  )}
                </td>
                {graded && (
                  <td
                    className="px-2 py-1.5"
                    style={{ color: w.good ? GOOD : BAD }}
                  >
                    {w.good ? 'Good' : 'Bad'}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case 'procConsumption': {
      const color = { perfect: BLUE, good: GOOD, wasted: BAD };
      const total = result.procs.length;
      const used = total ? (result.perfect + result.good) / total : 0;
      return (
        <>
          {spec.target && total ? (
            <div className="flex items-baseline gap-x-2">
              <Big color={pctColor(used, spec.target)}>
                {`${Math.round(used * 100)}%`}
              </Big>
              <Note>
                {`of ${total} proc${total === 1 ? '' : 's'} used · aim for ${Math.round(spec.target * 100)}%`}
              </Note>
            </div>
          ) : null}
          <div className="flex gap-2 flex-wrap text-xs">
            {spec.spells?.length ? (
              <span
                className="px-2.5 py-1 rounded-md border"
                style={{ borderColor: BLUE, color: BLUE }}
              >
                <b>{result.perfect}</b> on{' '}
                {spec.spells.map((s) => s.name).join(' / ')}
              </span>
            ) : null}
            <span
              className="px-2.5 py-1 rounded-md border"
              style={{ borderColor: GOOD, color: GOOD }}
            >
              <b>{result.good}</b>{' '}
              {spec.goodSpells?.length
                ? `on ${spec.goodSpells.map((s) => s.name).join(' / ')}`
                : spec.spells?.length
                  ? 'on something else'
                  : 'used'}
            </span>
            <span
              className="px-2.5 py-1 rounded-md border"
              style={{ borderColor: BAD, color: BAD }}
            >
              <b>{result.wasted}</b> wasted
            </span>
          </div>
          <div
            className="grid gap-[3px]"
            style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}
          >
            {result.procs.map((p, i) => (
              <span
                key={i}
                className="h-3.5 rounded-sm"
                style={{ background: color[p.grade], opacity: 0.8 }}
                title={`${formatDuration(p.at)}: ${p.grade}${p.by ? ` (${p.by})` : ''}`}
              />
            ))}
          </div>
          <Note>Wasted = it ran out, or a new one overwrote it.</Note>
        </>
      );
    }
    case 'buffUptime':
      return (
        <>
          {spec.measure === 'average' &&
          (spec.on === 'enemies' || spec.on === 'allies') ? (
            <div className="flex items-baseline gap-x-2">
              <Big
                color={
                  spec.target
                    ? pctColor(result.average / spec.target, 1)
                    : undefined
                }
              >
                {result.average.toFixed(1)}
              </Big>
              <Note>
                {`on average · ${result.targets} target${result.targets === 1 ? '' : 's'} · on someone ${Math.round(result.uptime * 100)}% of the pull${
                  spec.target ? ` · aim for ${spec.target}` : ''
                }`}
              </Note>
            </div>
          ) : (
            <div className="flex items-baseline gap-x-2">
              <Big
                // No target: no grade (a buff meant to be up part of the
                // time, like Eclipse, would read red against a made-up line).
                color={
                  spec.target ? pctColor(result.uptime, spec.target) : undefined
                }
              >{`${Math.round(result.uptime * 100)}%`}</Big>
              <Note>
                {`uptime${{ enemies: ' on enemies', allies: ' on anyone', self: '' }[spec.on ?? 'self']}${
                  spec.target
                    ? ` · aim for ${Math.round(spec.target * 100)}%`
                    : ''
                }`}
              </Note>
            </div>
          )}
          <Strip
            duration={duration}
            spans={result.windows}
            span={OK}
            onPick={onWatch}
          />
          <Note>
            {`${result.windows.length} window${result.windows.length === 1 ? '' : 's'}${
              result.filled !== null
                ? ` · ${spec.spells?.map((s) => s.name).join(' or ')} cast in ${result.filled}`
                : ''
            }`}
          </Note>
        </>
      );
    case 'resourceWaste':
      return (
        <>
          <div className="flex items-baseline gap-x-2">
            <Big
              color={
                result.gained && result.wasted / result.gained > 0.1
                  ? BAD
                  : undefined
              }
            >
              {result.wasted >= 1000
                ? compact(result.wasted)
                : result.wasted.toFixed(result.wasted % 1 ? 1 : 0)}
            </Big>
            <Note>
              {`${POWER_NAMES[result.power] ?? 'Resource'} lost at the cap${
                result.gained
                  ? ` (${Math.round((result.wasted / result.gained) * 100)}% of ${compact(result.gained)} gained)`
                  : ''
              }`}
            </Note>
          </div>
          {result.byPower.length > 1 && (
            <Note>
              {`Also: ${result.byPower
                .filter(([p]) => p !== result.power)
                .map(
                  ([p, w]) =>
                    `${POWER_NAMES[p] ?? p} ${w >= 1000 ? compact(w) : Math.round(w)}`,
                )
                .join(' · ')}`}
            </Note>
          )}
        </>
      );
    case 'count':
      return (
        <>
          <div className="flex items-baseline gap-x-2">
            <Big>{result.total}</Big>
            <Note>{`${spec.what ?? 'casts'} · ${result.perMinute.toFixed(1)} a minute`}</Note>
          </div>
          {result.total > 0 && (
            <Strip
              duration={duration}
              ticks={result.times}
              tick={ACCENT}
              onPick={onWatch}
            />
          )}
          {result.bySpell.length > 1 && (
            <Note>
              {result.bySpell
                .slice(0, 6)
                .map((s) => `${s.name} ${s.count}`)
                .join(' · ')}
            </Note>
          )}
        </>
      );
    case 'breakdown':
      return (
        <div className="flex flex-col gap-y-1">
          {result.rows.slice(0, 8).map((r) => (
            <div
              key={r.name}
              className="grid grid-cols-[minmax(0,1fr)_64px_44px] items-center gap-x-2 text-xs"
            >
              <span className="relative h-5 rounded-sm bg-walnut overflow-hidden">
                <span
                  className="absolute inset-y-0 left-0 bg-brand/30"
                  style={{
                    width: `${(r.total / result.rows[0].total) * 100}%`,
                  }}
                />
                <span className="relative flex items-center gap-x-1.5 px-1 h-5">
                  <SpellIcon spellId={r.id} name={r.name} />
                  <span className="truncate">{r.name}</span>
                </span>
              </span>
              <span className="text-right tabular-nums">
                {compact(r.total)}
              </span>
              <span className="text-right tabular-nums text-foreground">
                {ratioPercent(r.share)}
              </span>
            </div>
          ))}
        </div>
      );
    case 'activeTime':
      return (
        <>
          <div className="flex items-baseline gap-x-2">
            <Big color={pctColor(result.share)}>
              {ratioPercent(result.share)}
            </Big>
            <Note>{`active · ${formatDuration(result.active)} of ${formatDuration(duration)}`}</Note>
          </div>
          <Note>
            {`Casting or hitting, with a global cooldown after each.${
              result.begun
                ? ` ${ratioPercent(result.cancelled / result.begun)} of casts begun were cancelled (${result.cancelled} of ${result.begun}).`
                : ''
            }`}
          </Note>
        </>
      );
    default:
      return null;
  }
};

/* ------------------------------------------------------------------ */
/* Builder                                                             */
/* ------------------------------------------------------------------ */

// Size of the selects in the widget editor (the text fields' height).
const selectInput = 'h-[34px] text-[13px]';

const input =
  'bg-walnut border border-card rounded-md text-foreground-lighter px-2.5 py-1.5 text-[13px] min-h-[34px] box-border';

const SpellField = ({
  value,
  onChange,
  options,
  id,
  placeholder,
}: {
  value?: SpellRef;
  onChange: (v: SpellRef | undefined) => void;
  options: SpellRef[];
  id: string;
  placeholder: string;
}) => (
  <>
    <input
      className={input}
      list={id}
      value={value?.name ?? ''}
      placeholder={placeholder}
      onChange={(e) => {
        const name = e.target.value;
        const known = options.find(
          (o) => o.name.toLowerCase() === name.trim().toLowerCase(),
        );
        onChange(
          name ? { name: known?.name ?? name, id: known?.id } : undefined,
        );
      }}
    />
    <datalist id={id}>
      {options.map((o) => (
        <option key={`${o.id}${o.name}`} value={o.name} />
      ))}
    </datalist>
  </>
);

const SpellsField = ({
  value = [],
  onChange,
  options,
  id,
  placeholder,
}: {
  value?: SpellRef[];
  onChange: (v: SpellRef[]) => void;
  options: SpellRef[];
  id: string;
  placeholder: string;
}) => {
  const [text, setText] = React.useState('');
  const add = () => {
    const name = text.trim();
    if (!name) return;
    const known = options.find(
      (o) => o.name.toLowerCase() === name.toLowerCase(),
    );
    if (!value.some((v) => v.name.toLowerCase() === name.toLowerCase()))
      onChange([...value, { name: known?.name ?? name, id: known?.id }]);
    setText('');
  };
  return (
    <div className="flex flex-col gap-y-1.5">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((v) => (
            <span
              key={v.name}
              className="flex items-center gap-x-1 rounded-full bg-card px-2 py-0.5 text-xs"
            >
              {v.name}
              <button
                type="button"
                aria-label={`Remove ${v.name}`}
                onClick={() => onChange(value.filter((x) => x !== v))}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-x-1.5">
        <input
          className={`${input} flex-1 min-w-0`}
          list={id}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <button
          type="button"
          onClick={add}
          className="px-2.5 rounded-md border border-card text-xs hover:bg-card/50"
        >
          Add
        </button>
      </div>
      <datalist id={id}>
        {options.map((o) => (
          <option key={`${o.id}${o.name}`} value={o.name} />
        ))}
      </datalist>
    </div>
  );
};

const Builder = ({
  initial,
  choices,
  powers,
  specName,
  onSave,
  onClose,
}: {
  initial: WidgetSpec | null;
  choices: {
    casts: SpellRef[];
    buffs: SpellRef[];
    debuffs: SpellRef[];
    given: SpellRef[];
  };
  powers: number[];
  specName: string;
  onSave: (w: WidgetSpec) => void;
  onClose: () => void;
}) => {
  const [w, setW] = React.useState<WidgetSpec>(
    () =>
      initial ?? {
        id: newWidgetId(),
        kind: 'cooldownWindow',
        ends: 'buff',
        show: 'table',
      },
  );
  const set = (patch: Partial<WidgetSpec>) =>
    setW((old) => ({ ...old, ...patch }));
  const label = 'text-xs text-foreground';
  const k = w.kind;
  const all = [
    ...choices.casts,
    ...choices.buffs.filter(
      (b) => !choices.casts.some((c) => c.name === b.name),
    ),
  ];
  const saveWhyId = React.useId();
  const notReady = notReadyReason(w);
  const ready = notReady === null;

  return (
    <aside className="surface-card flex-[1_1_340px] min-w-0 self-start outline outline-1 -outline-offset-1 outline-brand/60 p-5 flex flex-col gap-y-3.5">
      <div className="flex items-center">
        <h2 className="m-0 text-base font-semibold">
          {initial ? 'Edit widget' : 'New widget'}
        </h2>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="ml-auto p-1.5 rounded hover:bg-card/50"
        >
          <X size={16} />
        </button>
      </div>
      <div className="flex flex-col gap-y-2">
        <span className={label}>1 · What it measures</span>
        <div className="grid grid-cols-2 gap-1.5">
          {(Object.keys(KIND_INFO) as WidgetKind[]).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setW((old) => withKind(old, kind))}
              className={`flex flex-col items-start gap-y-0.5 min-h-[52px] px-2.5 py-2 rounded-lg text-left border transition-colors ${
                k === kind
                  ? 'border-brand bg-row-selected'
                  : 'border-panel-line hover:bg-panel-raised/60'
              }`}
            >
              <b className="text-xs">{KIND_INFO[kind].name}</b>
              <span className="text-[11px] text-foreground">
                {KIND_INFO[kind].hint}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-y-2">
        <span className={label}>2 · Settings</span>
        {k === 'castEfficiency' && (
          <>
            <SpellField
              id="an-cd"
              value={w.spell}
              onChange={(spell) => set({ spell })}
              options={choices.casts}
              placeholder="The cooldown (e.g. Dream Breath)"
            />
            <div className="flex gap-x-2">
              <label className="flex flex-col gap-y-1 flex-1">
                <span className={label}>Cooldown (s, blank: estimate)</span>
                <input
                  className={input}
                  type="number"
                  min={1}
                  value={w.cooldown ?? ''}
                  onChange={(e) =>
                    set({ cooldown: Number(e.target.value) || undefined })
                  }
                />
              </label>
              <label className="flex flex-col gap-y-1 w-24">
                <span className={label}>Charges</span>
                <input
                  className={input}
                  type="number"
                  min={1}
                  max={5}
                  value={w.charges ?? 1}
                  onChange={(e) =>
                    set({ charges: Number(e.target.value) || 1 })
                  }
                />
              </label>
            </div>
          </>
        )}
        {k === 'cooldownWindow' && (
          <>
            <SpellField
              id="an-open"
              value={w.spell}
              onChange={(spell) => set({ spell })}
              options={choices.casts}
              placeholder="Cooldown that opens the window (e.g. Stasis)"
            />
            <span className={label}>Window ends</span>
            <div className="flex gap-x-2 items-center">
              <SimpleSelect
                className={selectInput}
                aria-label="Window ends"
                value={
                  w.ends === undefined || w.ends === 'buff' ? 'buff' : 'fixed'
                }
                onChange={(v) => set({ ends: v === 'buff' ? 'buff' : 15 })}
                options={[
                  { value: 'buff', label: 'When its buff ends' },
                  { value: 'fixed', label: 'After a fixed time' },
                ]}
              />
              {typeof w.ends === 'number' && (
                <input
                  className={`${input} w-20`}
                  type="number"
                  min={1}
                  value={w.ends}
                  onChange={(e) => set({ ends: Number(e.target.value) || 15 })}
                />
              )}
            </div>
            <span className={label}>
              3 · Good if it holds (leave empty to just list)
            </span>
            <SpellsField
              id="an-good"
              value={w.spells}
              onChange={(spells) => set({ spells })}
              options={choices.casts}
              placeholder="A spell, then Add"
            />
            {Boolean(w.spells?.length) && (
              <label className="flex items-center gap-x-2 text-xs">
                at least
                <input
                  className={`${input} w-16`}
                  type="number"
                  min={1}
                  value={w.min ?? 1}
                  onChange={(e) => set({ min: Number(e.target.value) || 1 })}
                />
                of them
              </label>
            )}
            <span className={label}>Show as</span>
            <div className="flex gap-1.5">
              {(['table', 'timeline', 'number'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => set({ show: s })}
                  className={`min-h-[32px] px-2.5 rounded-lg border text-xs transition-colors ${
                    (w.show ?? 'table') === s
                      ? 'border-brand bg-row-selected text-foreground-lighter'
                      : 'border-panel-line text-foreground hover:text-foreground-lighter'
                  }`}
                >
                  {
                    {
                      table: 'Table of casts',
                      timeline: 'Timeline',
                      number: 'Number',
                    }[s]
                  }
                </button>
              ))}
            </div>
          </>
        )}
        {k === 'procConsumption' && (
          <>
            <SpellField
              id="an-proc"
              value={w.spell}
              onChange={(spell) => set({ spell })}
              options={choices.buffs}
              placeholder="The proc, a buff (e.g. Essence Burst)"
            />
            <span className={label}>Best spent on</span>
            <SpellsField
              id="an-perfect"
              value={w.spells}
              onChange={(spells) => set({ spells })}
              options={choices.casts}
              placeholder="e.g. Emerald Blossom"
            />
            <span className={label}>Fine on</span>
            <SpellsField
              id="an-fine"
              value={w.goodSpells}
              onChange={(goodSpells) => set({ goodSpells })}
              options={choices.casts}
              placeholder="e.g. Echo"
            />
          </>
        )}
        {k === 'buffUptime' && (
          <>
            <SimpleSelect
              className={selectInput}
              aria-label="Where the aura is"
              value={w.on ?? 'self'}
              onChange={(v) =>
                set({
                  on: v === 'enemies' || v === 'allies' ? v : undefined,
                  // Average targets only means something on others.
                  ...(v === 'enemies' || v === 'allies'
                    ? {}
                    : { measure: undefined }),
                })
              }
              options={[
                { value: 'self', label: 'A buff on them' },
                { value: 'allies', label: 'Their buff on anyone (HoTs)' },
                { value: 'enemies', label: 'Their debuff on enemies (DoTs)' },
              ]}
            />
            {(w.on === 'enemies' || w.on === 'allies') && (
              <SimpleSelect
                className={selectInput}
                aria-label="What to show"
                value={w.measure ?? 'any'}
                onChange={(v) =>
                  set({ measure: v === 'average' ? 'average' : undefined })
                }
                options={[
                  { value: 'any', label: 'Uptime on at least one target' },
                  { value: 'average', label: 'Targets with it, on average' },
                ]}
              />
            )}
            <SpellField
              id="an-buff"
              value={w.spell}
              onChange={(spell) => set({ spell })}
              options={
                {
                  enemies: choices.debuffs,
                  allies: choices.given,
                  self: choices.buffs,
                }[w.on ?? 'self']
              }
              placeholder={
                w.on === 'enemies'
                  ? 'The debuff (e.g. Shadow Word: Pain)'
                  : 'The buff (e.g. Inner Flame)'
              }
            />
            <span className={label}>
              Casts that should land inside (optional)
            </span>
            <SpellsField
              id="an-inside"
              value={w.spells}
              onChange={(spells) => set({ spells })}
              options={choices.casts}
              placeholder="e.g. Dream Breath"
            />
          </>
        )}
        {k === 'resourceWaste' && (
          <SimpleSelect
            className={selectInput}
            aria-label="Resource"
            value={String(w.power ?? '')}
            onChange={(v) => set({ power: v === '' ? undefined : Number(v) })}
            options={[
              { value: '', label: "The spec's main resource" },
              { value: String(MOST_WASTED), label: 'The one wasted most' },
              ...powers.map((p) => ({
                value: String(p),
                label: POWER_NAMES[p] ?? `Power ${p}`,
              })),
            ]}
          />
        )}
        {k === 'count' && (
          <>
            <SimpleSelect
              className={selectInput}
              aria-label="Count"
              value={w.what ?? 'casts'}
              onChange={(v) => set({ what: v as WidgetSpec['what'] })}
              options={[
                { value: 'casts', label: 'Casts' },
                { value: 'hits', label: 'Hits and heals' },
                { value: 'dispels', label: 'Dispels' },
                { value: 'interrupts', label: 'Interrupts' },
              ]}
            />
            <span className={label}>Only these (optional)</span>
            <SpellsField
              id="an-count"
              value={w.spells}
              onChange={(spells) => set({ spells })}
              options={all}
              placeholder="A spell, then Add"
            />
          </>
        )}
        {k === 'breakdown' && (
          <SimpleSelect
            className={selectInput}
            aria-label="Breakdown"
            value={w.metric ?? 'healing'}
            onChange={(v) => set({ metric: v as 'healing' | 'damage' })}
            options={[
              { value: 'healing', label: 'Healing by spell' },
              { value: 'damage', label: 'Damage by spell' },
            ]}
          />
        )}
        {k === 'activeTime' && <Note>Nothing to set.</Note>}
        <label className="flex flex-col gap-y-1">
          <span className={label}>Title (optional)</span>
          <input
            className={input}
            value={w.title ?? ''}
            placeholder={titleOf(w)}
            onChange={(e) => set({ title: e.target.value || undefined })}
          />
        </label>
        <label className="flex flex-col gap-y-1">
          <span className={label}>Section (optional)</span>
          <input
            className={input}
            value={w.section ?? ''}
            placeholder="e.g. Core, Cooldowns, Procs"
            onChange={(e) => set({ section: e.target.value || undefined })}
          />
        </label>
      </div>
      <Note>{`Saved in the ${specName} layout on this PC.`}</Note>
      {notReady && (
        <span id={saveWhyId} className="text-xs text-foreground-lighter">
          {notReady}
        </span>
      )}
      <div className="flex gap-x-2 justify-end">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[36px] px-3.5 rounded-md border border-card text-[13px]"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!ready}
          aria-describedby={ready ? undefined : saveWhyId}
          onClick={() => onSave(w)}
          className="min-h-[36px] px-4 rounded-md bg-brand text-primary-foreground text-[13px] font-semibold disabled:opacity-50"
        >
          {initial ? 'Save' : 'Add widget'}
        </button>
      </div>
    </aside>
  );
};

/* ------------------------------------------------------------------ */
/* The tab                                                             */
/* ------------------------------------------------------------------ */

const AnalyzeView = ({
  ctx,
  onWatch,
}: {
  ctx: Ctx;
  onWatch?: (t: number, name: string | null) => void;
}) => {
  const store: PullStore | undefined = ctx.pulls[0];
  const roster = raiders(ctx);
  const [guid, setGuid] = React.useState(() =>
    local.getString(PREF.analyzeRaider, ''),
  );
  const me =
    roster.find((r) => r.guid === guid) ??
    roster.find((r) => r.name === guid) ??
    roster[0];
  const specId = me?.specId ?? 0;
  const spec = specInfo(specId);
  const healer = spec?.role === 'healer';
  const [layouts, setLayouts] = React.useState<
    Record<number, WidgetSpec[] | null>
  >({});
  const perms = usePermissions();
  // Sharing needs a yes from the server (respecting View-as; owner already
  // has analysisEdit: true outside View-as).
  const canShare = perms?.can.analysisEdit === true;
  const [guild, setGuild] = React.useState<Record<string, GuildPreset>>({});
  // The guild's presets: still coming, here, or couldn't be had (then the
  // starting widgets show, and say why).
  const [guildState, setGuildState] = React.useState<
    'loading' | 'ready' | 'unavailable'
  >('loading');
  const [guildError, setGuildError] = React.useState('');
  const [guildTick, setGuildTick] = React.useState(0);
  const [shareNote, setShareNote] = React.useState('');
  const [shareBusy, setShareBusy] = React.useState(false);
  const [confirmShare, setConfirmShare] = React.useState<
    'set' | 'clear' | null
  >(null);
  React.useEffect(() => {
    let live = true;
    presetCall({ action: 'analyzePresets' })
      .then((r) => {
        if (!live) return;
        if (r.ok) {
          setGuild(r.data.presets || {});
          setGuildState('ready');
        } else {
          setGuildError(r.error);
          setGuildState('unavailable');
        }
      })
      .catch((e) => {
        if (!live) return;
        setGuildError(String(e));
        setGuildState('unavailable');
      });
    return () => {
      live = false;
    };
  }, [guildTick]);
  const preset = guild[String(specId)];
  // This PC's layout, else the guild's, else the built-in one.
  const own = specId in layouts ? layouts[specId] : loadLayout(specId);
  // Without a layout of its own, wait for the guild's (no jump from the
  // starting widgets to the preset a moment later).
  const sourceId = React.useId();
  const waiting = !own && guildState === 'loading';
  const list =
    own ??
    (preset ? preset.widgets.map((w) => ({ ...w })) : null) ??
    starterLayout(healer, specId);
  const update = (next: WidgetSpec[]) => {
    setLayouts((l) => ({ ...l, [specId]: next }));
    saveLayout(specId, next);
  };
  const resetLayout = () => {
    clearLayout(specId);
    setLayouts((l) => ({ ...l, [specId]: null }));
  };
  const share = async (clear: boolean) => {
    if (shareBusy) return;
    setConfirmShare(null);
    setShareBusy(true);
    setShareNote('');
    const r = await presetCall(
      clear
        ? { action: 'clearAnalyzePreset', specId }
        : { action: 'setAnalyzePreset', specId, widgets: list },
    ).catch((e) => ({ ok: false as const, error: String(e) }));
    setShareBusy(false);
    if (!r.ok) {
      setShareNote(r.error);
      return;
    }
    setGuild(r.data.presets || {});
    // Follow the guild's layout from now on.
    resetLayout();
    setShareNote(clear ? 'Guild preset removed.' : 'Shared with the guild.');
  };
  const [editing, setEditing] = React.useState<WidgetSpec | null | 'new'>(null);

  if (!store || !me)
    return <p className="text-sm text-foreground">No raiders in this pull.</p>;
  const unit = unitOf(store, me.guid);
  const choices = spellChoices(store, unit);
  const powers = [...(store.powers.get(unit)?.keys() ?? [])];
  const specName = spec ? `${spec.name} ${spec.label}` : 'this spec';
  const watch = onWatch ? (t: number) => onWatch(t, me.name) : undefined;
  const pick = (g: string) => {
    setGuid(g);
    setEditing(null);
    setConfirmShare(null);
    local.setString(
      PREF.analyzeRaider,
      roster.find((r) => r.guid === g)?.name ?? g,
    );
  };
  const results = list.map((w) => runWidget(store, me.guid, w));
  const hidden = list.filter((_, i) => results[i].kind === 'notTalented');
  const visibleIndices = list.reduce<number[]>((acc, _, i) => {
    if (results[i].kind !== 'notTalented') acc.push(i);
    return acc;
  }, []);
  const firstVisible = visibleIndices[0] ?? -1;
  const lastVisible = visibleIndices[visibleIndices.length - 1] ?? -1;
  const move = (i: number, by: number) => {
    const pos = visibleIndices.indexOf(i);
    const targetPos = pos + by;
    if (pos < 0 || targetPos < 0 || targetPos >= visibleIndices.length) return;
    const target = visibleIndices[targetPos];
    const next = [...list];
    const [w] = next.splice(i, 1);
    next.splice(target, 0, w);
    update(next);
  };

  return (
    <div className="flex flex-wrap gap-4">
      <div className="flex-[999_1_640px] min-w-0 flex flex-col gap-y-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-x-2 text-[13px]">
            Raider
            <SimpleSelect
              className="h-7 text-[13px] font-semibold"
              value={me.guid}
              onChange={pick}
              aria-label="Raider"
              options={roster.map((r) => {
                const s = specInfo(r.specId);
                return {
                  value: r.guid,
                  label: (
                    <span style={{ color: classColor(r.specId) }}>
                      {`${r.name}${s ? ` · ${s.name} ${s.label}` : ''}`}
                    </span>
                  ),
                };
              })}
            />
          </label>
          <span id={sourceId} className="text-xs text-foreground">
            {waiting
              ? `Widgets: loading the guild's ${specName} preset…`
              : own
                ? `Widgets: your ${specName} layout on this PC`
                : preset
                  ? `Widgets: the guild's ${specName} preset${
                      preset.updatedBy ? `, shared by ${preset.updatedBy}` : ''
                    } (${shortDate(preset.updatedAt)})`
                  : `Widgets: starting ${specName} layout`}
          </span>
          {own && preset && (
            <span className="text-xs text-foreground">
              · the guild has a preset: Reset layout to use it
            </span>
          )}
          {canShare && preset && confirmShare !== 'clear' && (
            <button
              type="button"
              disabled={shareBusy}
              className="text-xs text-brand hover:underline disabled:opacity-50"
              onClick={() => setConfirmShare('clear')}
              title="Remove the guild's preset for this spec (everyone goes back to the starting widgets)"
            >
              Remove guild preset
            </button>
          )}
          {canShare && confirmShare && (
            <span className="inline-flex items-center gap-x-2 rounded border border-panel-line bg-panel px-2.5 py-1 text-xs text-foreground-lighter">
              <span>
                {confirmShare === 'clear'
                  ? `Remove the guild's ${specName} preset for everyone?`
                  : `Replace the guild's ${specName} preset for everyone?`}
              </span>
              <button
                type="button"
                disabled={shareBusy}
                onClick={() => share(confirmShare === 'clear')}
                className="font-semibold text-brand hover:underline disabled:opacity-50"
              >
                {confirmShare === 'clear' ? 'Remove' : 'Replace'}
              </button>
              <button
                type="button"
                disabled={shareBusy}
                onClick={() => setConfirmShare(null)}
                className="text-foreground hover:text-foreground-lighter"
              >
                Cancel
              </button>
            </span>
          )}
          {shareNote && (
            <span className="text-xs text-foreground-lighter">{shareNote}</span>
          )}
          {ctx.pulls.length > 1 && (
            <span className="text-xs text-warning">
              Analyze looks at the first pull picked.
            </span>
          )}
          <div className="ml-auto flex gap-2">
            {canShare && (
              <button
                type="button"
                disabled={waiting || shareBusy}
                aria-describedby={waiting ? sourceId : undefined}
                onClick={() => (preset ? setConfirmShare('set') : share(false))}
                className="min-h-[34px] px-3 rounded-lg border border-brand/60 text-brand bg-panel text-[13px] shadow-control transition-colors hover:bg-panel-raised disabled:opacity-50"
                title={`Make this the ${specName} layout for everyone in the guild who hasn't changed theirs`}
              >
                Share as guild preset
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                resetLayout();
                setEditing(null);
              }}
              className="min-h-[34px] px-3 rounded-lg border border-panel-line bg-panel text-[13px] shadow-control transition-colors hover:bg-panel-raised"
              title={
                preset
                  ? "Back to the guild's preset for this spec"
                  : 'Back to the starting widgets for this spec'
              }
            >
              Reset layout
            </button>
            <button
              type="button"
              onClick={() => setEditing('new')}
              className="flex items-center gap-x-1 min-h-[34px] px-3.5 rounded-lg bg-brand text-primary-foreground text-[13px] font-semibold shadow-control transition-all hover:brightness-105"
            >
              <Plus size={14} /> Add widget
            </button>
          </div>
        </div>
        {guildState === 'unavailable' && !own && (
          <ErrorState
            compact
            what="Couldn't load the guild's presets, so these are the starting widgets"
            error={guildError}
            onRetry={() => {
              setGuildState('loading');
              setGuildTick((n) => n + 1);
            }}
          />
        )}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {waiting &&
            [0, 1, 2, 3].map((k) => <Skeleton key={k} className="h-40" />)}
          {!waiting &&
            list.map((w, i) => {
              const result = results[i];
              if (result.kind === 'notTalented') return null;
              // A heading where the section changes (like WoWAnalyzer's
              // guide), counting only the widgets shown.
              const prev = list
                .slice(0, i)
                .filter((_, j) => results[j].kind !== 'notTalented')
                .pop();
              // A widget with no section after sectioned ones (added by the
              // user to a preset) goes under "Other".
              const section =
                w.section ?? (prev?.section ? 'Other' : undefined);
              const prevSection = prev
                ? (prev.section ??
                  (list.slice(0, list.indexOf(prev)).some((x) => x.section)
                    ? 'Other'
                    : undefined))
                : undefined;
              const heading =
                section && section !== prevSection ? section : null;
              const wide =
                (w.kind === 'cooldownWindow' &&
                  (w.show ?? 'table') === 'table') ||
                w.kind === 'breakdown';
              return (
                <React.Fragment key={w.id}>
                  {heading && (
                    <h2 className="lg:col-span-2 m-0 mt-2 font-display text-[17px] font-semibold tracking-[-0.015em] text-foreground-lighter border-b border-panel-line pb-1">
                      {heading}
                    </h2>
                  )}
                  <section
                    className={`surface-card px-4 py-3.5 flex flex-col gap-y-2.5 min-w-0 ${
                      wide ? 'lg:col-span-2' : ''
                    } ${editing !== 'new' && editing?.id === w.id ? 'outline outline-1 -outline-offset-1 outline-brand/60' : ''}`}
                  >
                    <div className="flex items-center gap-x-1.5">
                      <span className="text-[11px] text-foreground uppercase tracking-wide">
                        {w.kind === 'breakdown' && w.metric === 'damage'
                          ? 'Damage breakdown'
                          : KIND_INFO[w.kind].name}
                      </span>
                      <span className="ml-auto flex gap-x-0.5 text-foreground">
                        <button
                          type="button"
                          title="Move up"
                          aria-label="Move up"
                          disabled={i === firstVisible}
                          onClick={() => move(i, -1)}
                          className="p-1 rounded hover:bg-card/50 disabled:opacity-30"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          title="Move down"
                          aria-label="Move down"
                          disabled={i === lastVisible}
                          onClick={() => move(i, 1)}
                          className="p-1 rounded hover:bg-card/50 disabled:opacity-30"
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          title="Edit"
                          aria-label="Edit"
                          onClick={() => setEditing(w)}
                          className="p-1 rounded hover:bg-card/50"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          title="Remove"
                          aria-label="Remove"
                          onClick={() =>
                            update(list.filter((x) => x.id !== w.id))
                          }
                          className="p-1 rounded hover:bg-card/50"
                        >
                          <Trash2 size={13} />
                        </button>
                      </span>
                    </div>
                    <h3 className="m-0 text-[15px] font-semibold text-brand flex items-center gap-x-2">
                      {w.spell && result.kind !== 'empty' && (
                        <SpellIcon
                          spellId={w.spell.id ?? 0}
                          name={w.spell.name}
                        />
                      )}
                      {titleOf(w)}
                    </h3>
                    <WidgetBody
                      spec={w}
                      result={result}
                      duration={store.duration}
                      onWatch={watch}
                    />
                  </section>
                </React.Fragment>
              );
            })}
        </div>
        {!own && !preset && SPEC_GUIDE[specId]?.sections.length ? (
          <p className="text-xs text-foreground m-0">
            {`Starting widgets: the cooldowns WoWAnalyzer grades for ${specName}${
              SPEC_GUIDE[specId].patch
                ? ` (patch ${SPEC_GUIDE[specId].patch})`
                : ''
            }. Its guide also looks at: ${SPEC_GUIDE[specId].sections
              .filter(
                (x) => !/^(Always Be Casting|Defensives|Preparation)$/i.test(x),
              )
              .join(', ')}.`}
          </p>
        ) : null}
        {hidden.length > 0 && (
          <p className="text-xs text-foreground m-0">
            {`Hidden (not talented or never cast): ${hidden.map(titleOf).join(', ')}.`}
          </p>
        )}
        {!list.length && (
          <p className="text-sm text-foreground">
            No widgets for {specName} yet: Add widget, or Reset layout for the
            starting ones.
          </p>
        )}
      </div>
      {editing && (
        <Builder
          key={editing === 'new' ? 'new' : editing.id}
          initial={editing === 'new' ? null : editing}
          choices={choices}
          powers={powers}
          specName={specName}
          onClose={() => setEditing(null)}
          onSave={(w) => {
            const at = list.findIndex((x) => x.id === w.id);
            update(
              at >= 0 ? list.map((x) => (x.id === w.id ? w : x)) : [...list, w],
            );
            setEditing(null);
          }}
        />
      )}
    </div>
  );
};

export default AnalyzeView;
