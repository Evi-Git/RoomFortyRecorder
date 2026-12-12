import { FOCUS_RING_INSET, activateOnKey } from '../a11y';
import React from 'react';
import { auraRows, AuraRow, CONSUMABLE, Ctx, viewSeconds } from './query';
import {
  AuraSection,
  SECTION_ORDER,
  SECTION_TITLES,
  sectionOf,
} from './auraSections';
import { loadSpellTexts } from './SpellIcon';
import { grouped, pct } from '../format';
import SpellIcon from './SpellIcon';
import { sortRows, SortTh, useSort } from './sort';
import AuraDetail from './AuraDetail';
import { useViewWindow } from './zoom';
import { useRoving } from '../roving';

/**
 * [RoomFortyRecorder] Logs page Buffs and Debuffs: uptime tables in
 * Warcraft Logs' sections (major group and individual cooldowns, damage,
 * defensive, healing and movement buffs, raid buffs...), each row with its
 * uptime drawn across the fight.
 */

const th = 'px-2 py-1.5 font-normal whitespace-nowrap';
const td = 'px-2 py-1 tabular-nums whitespace-nowrap';

/** The aura's time up, drawn across the fight (or the slice zoomed into). */
const UptimeBar = ({
  spans,
  total,
  bands,
  onPick,
  range,
  roving,
}: {
  spans: [number, number][];
  total: number;
  bands: [number, number][];
  onPick?: (t: number) => void;
  range: [number, number] | null;
  /** The group's roving tab stop props (one tab stop for all the bars). */
  roving?: { 'data-roving-key': string; tabIndex: 0 | -1 };
}) => {
  const [v0, v1] = useViewWindow(range, total);
  const len = v1 - v0;
  const left = (t: number) => `${((Math.max(v0, t) - v0) / len) * 100}%`;
  const width = (s: number, e: number) =>
    `${Math.max(0.25, ((Math.min(v1, e) - Math.max(v0, s)) / len) * 100)}%`;
  const inView = ([s, e]: [number, number]) => e > v0 && s < v1;
  return (
    <div
      className={`relative h-3 w-full rounded-sm bg-card/40 ${onPick ? `cursor-pointer ${FOCUS_RING_INSET}` : ''}`}
      onClick={(e) => {
        if (!onPick) return;
        const box = e.currentTarget.getBoundingClientRect();
        onPick(v0 + ((e.clientX - box.left) / box.width) * len);
      }}
      role={onPick ? 'button' : undefined}
      {...(onPick ? roving : {})}
      aria-label={
        onPick
          ? 'Open a recording at the first moment this aura is up'
          : undefined
      }
      onKeyDown={
        onPick
          ? activateOnKey(() =>
              onPick(
                Math.max(
                  v0,
                  spans.find(([s, e]) => e > v0 && s < v1)?.[0] ?? v0,
                ),
              ),
            )
          : undefined
      }
    >
      {bands.filter(inView).map(([s, e]) => (
        <span
          key={`l${s}`}
          className="absolute inset-y-0"
          style={{
            left: left(s),
            width: width(s, e),
            background: 'hsl(200 70% 55% / 0.18)',
          }}
        />
      ))}
      {spans.filter(inView).map(([s, e]) => (
        <span
          key={s}
          className="absolute top-[2px] bottom-[2px] rounded-[2px]"
          style={{
            left: left(s),
            width: width(s, e),
            background: 'hsl(var(--brand))',
            opacity: 0.85,
          }}
        />
      ))}
    </div>
  );
};

const Section = ({
  title,
  rows,
  seconds,
  total,
  bands,
  debuffs,
  onPick,
  onOpen,
  range,
}: {
  range: [number, number] | null;
  title: string;
  rows: AuraRow[];
  seconds: number;
  total: number;
  bands: [number, number][];
  debuffs: boolean;
  onPick?: (t: number) => void;
  onOpen: (spellId: number) => void;
}) => {
  const [all, setAll] = React.useState(false);
  const [sort, onSort] = useSort('uptime');
  const sorted = sortRows(rows, sort, {
    name: (r) => r.name,
    count: (r) => r.count,
    targets: (r) => r.targets,
    uptime: (r) => r.uptime,
    source: (r) => r.sources[0]?.[0] ?? '',
  });
  const shown = all ? sorted : sorted.slice(0, 15);
  const { groupProps, itemProps } = useRoving(shown.map((r) => r.key));
  const sh = (label: string, column: string, left = false) => (
    <SortTh
      label={label}
      column={column}
      state={sort}
      onSort={onSort}
      numeric={column !== 'name' && column !== 'source'}
      className={`${th} ${left ? 'text-left' : 'text-right'}`}
    />
  );
  return (
    <section className="surface-card overflow-hidden">
      <h4 className="m-0 border-b border-panel-line bg-panel-raised px-3.5 py-2.5 text-sm font-semibold text-foreground-lighter">
        {title}
        <span className="ml-2 font-normal text-xs text-foreground">
          {rows.length}
        </span>
      </h4>
      <div className="overflow-x-auto">
        <table className="w-full text-sm table-fixed">
          <colgroup>
            <col className="w-[22%]" />
            <col className="w-[7%]" />
            {debuffs && <col className="w-[7%]" />}
            <col className="w-[8%]" />
            <col />
            <col className="w-[20%]" />
          </colgroup>
          <thead className="text-xs text-foreground border-b border-card">
            <tr>
              {sh('Name', 'name', true)}
              {sh('Count', 'count')}
              {debuffs && sh('Raiders', 'targets')}
              {sh('Uptime', 'uptime')}
              <th className={`${th} text-left`}>Over time</th>
              {sh('Source', 'source', true)}
            </tr>
          </thead>
          <tbody {...groupProps}>
            {shown.map((r) => (
              <tr
                key={r.key}
                className="border-b border-card/40 hover:bg-card/30"
              >
                <td className={`${td} text-foreground-lighter truncate`}>
                  <button
                    type="button"
                    onClick={() => onOpen(r.spellId)}
                    className="inline-flex items-center gap-x-2 max-w-full hover:underline text-left"
                    title={
                      r.ids.length > 1
                        ? `See who had it, when, and its stacks (spell IDs ${r.ids.join(', ')})`
                        : 'See who had it, when, and its stacks'
                    }
                  >
                    <SpellIcon spellId={r.spellId} name={r.name} />
                    <span className="truncate">{r.name}</span>
                  </button>
                </td>
                <td className={`${td} text-right`}>{grouped(r.count)}</td>
                {debuffs && <td className={`${td} text-right`}>{r.targets}</td>}
                <td className={`${td} text-right text-foreground-lighter`}>
                  {pct(r.uptime, seconds)}
                </td>
                <td className="px-2 py-1">
                  <UptimeBar
                    spans={r.spans}
                    total={total}
                    bands={bands}
                    onPick={onPick}
                    range={range}
                    roving={itemProps(r.key)}
                  />
                </td>
                <td
                  className={`${td} text-xs text-foreground max-w-[240px] truncate`}
                >
                  {r.sources.length
                    ? r.sources
                        .slice(0, 3)
                        .map(([name]) => name)
                        .join(', ') +
                      (r.sources.length > 3 ? ` +${r.sources.length - 3}` : '')
                    : '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 15 && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="w-full py-1.5 text-xs text-brand hover:underline"
        >
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  );
};

const AuraTables = ({
  ctx,
  debuffs,
  who,
  bands,
  boundaries,
  range,
  setRange,
  onPick,
  setWho,
}: {
  ctx: Ctx;
  debuffs: boolean;
  who: string | null;
  bands: [number, number][];
  boundaries: { t: number; label: string }[];
  range: [number, number] | null;
  setRange: (r: [number, number] | null) => void;
  onPick?: (t: number) => void;
  /** Look at one raider's auras (null: everyone's). */
  setWho?: (guid: string | null) => void;
}) => {
  const rawRows = React.useMemo(
    () => auraRows(ctx, { debuffs, who }),
    [ctx, debuffs, who],
  );
  // Buffs from before the pull come with no name in the log; the spell
  // lookup fills them in (and a flask or food then lands in Consumables).
  const [names, setNames] = React.useState<Map<number, string>>(new Map());
  const rows = React.useMemo(
    () =>
      rawRows.map((r) => {
        if (r.name) return r;
        const name = names.get(r.spellId) || `Spell ${r.spellId}`;
        return {
          ...r,
          name,
          category: CONSUMABLE.test(name)
            ? ('consumable' as const)
            : r.category,
        };
      }),
    [rawRows, names],
  );
  // Sections go by the whole raid: one raider's Rallying Cry is still a
  // group cooldown.
  const raidCategory = React.useMemo(
    () =>
      new Map(
        (who ? auraRows(ctx, { debuffs, who: null }) : rows).map((r) => [
          r.key,
          !r.name && CONSUMABLE.test(names.get(r.spellId) ?? '')
            ? 'consumable'
            : r.category,
        ]),
      ),
    [ctx, debuffs, who, rows, names],
  );
  // Buff descriptions, to sort the rest into damage, defensive, healing...
  const [texts, setTexts] = React.useState<Map<number, string>>(new Map());
  const ids = rows
    .map((r) => r.spellId)
    .filter((id) => !texts.has(id))
    .sort((a, b) => a - b)
    .join(',');
  React.useEffect(() => {
    if (debuffs || !ids) return undefined;
    let cancelled = false;
    loadSpellTexts(ids.split(',').map(Number)).then((found) => {
      if (cancelled) return;
      setTexts((old) => {
        const next = new Map(old);
        ids.split(',').forEach((id) => {
          next.set(Number(id), found.get(Number(id))?.text ?? '');
        });
        return next;
      });
      setNames((old) => {
        const next = new Map(old);
        found.forEach((info, id) => {
          if (info.name) next.set(id, info.name);
        });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [ids, debuffs]);
  const section = (r: AuraRow): AuraSection =>
    debuffs
      ? r.category === 'mechanic' || r.category === 'yours'
        ? r.category
        : 'other'
      : sectionOf(
          { ...r, category: raidCategory.get(r.key) ?? r.category },
          texts.get(r.spellId) ?? '',
        );
  // The aura opened up (per tab and side).
  const [opened, setOpened] = React.useState<{
    key: string;
    spellId: number;
  } | null>(null);
  const openKey = `${debuffs}|${ctx.filters.side}`;
  const seconds = viewSeconds(ctx);
  if (opened && opened.key === openKey) {
    // The picker: what the raider in view (or anyone) had, by section.
    const groups = SECTION_ORDER.map((cat) => ({
      title: SECTION_TITLES[cat],
      options: rows
        .filter((r) => section(r) === cat)
        .sort((x, y) => x.name.localeCompare(y.name))
        .map((r) => ({ id: r.spellId, name: r.name })),
    })).filter((g) => g.options.length);
    return (
      <AuraDetail
        groups={groups}
        onSwitch={(spellId) => setOpened({ key: openKey, spellId })}
        setWho={setWho}
        ctx={ctx}
        spellId={opened.spellId}
        debuffs={debuffs}
        who={who}
        bands={bands}
        boundaries={boundaries}
        range={range}
        setRange={setRange}
        onPick={onPick}
        onBack={() => setOpened(null)}
      />
    );
  }
  if (!rows.length) {
    return (
      <p className="text-sm text-foreground">
        Nothing here with these filters.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-y-3">
      {SECTION_ORDER.map((cat) => {
        const list = rows.filter((r) => section(r) === cat);
        if (!list.length) return null;
        return (
          <Section
            key={cat}
            title={debuffs && cat === 'other' ? 'Other' : SECTION_TITLES[cat]}
            rows={list}
            seconds={seconds}
            total={ctx.total}
            bands={bands}
            debuffs={debuffs && ctx.filters.side === 'friendly'}
            onPick={onPick}
            onOpen={(spellId) => setOpened({ key: openKey, spellId })}
            range={range}
          />
        );
      })}
      <p className="text-xs text-foreground m-0">
        Uptime: time it was on {who ? 'them' : 'anyone'} in the part of the
        fight you&apos;re looking at. Major cooldowns are spells their caster
        pressed now and then (group ones reached several raiders at once); the
        other sections go by each buff&apos;s description. Click a bar to watch
        that moment, or a name to open it up.
      </p>
    </div>
  );
};

export default AuraTables;
