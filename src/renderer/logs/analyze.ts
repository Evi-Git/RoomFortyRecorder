/**
 * [RoomFortyRecorder] Logs → Analyze (1.9.108): a widget engine after
 * WoWAnalyzer. A widget is plain data (saved per spec on this PC, later
 * shared as guild presets); `runWidget` works it out for one raider in one
 * pull. Pure, tested in src/__tests__/parsing/Analyze.test.ts.
 *
 * Kinds:
 *   castEfficiency   casts vs possible, from the cooldown (and charges)
 *   cooldownWindow   what was cast while a cooldown (or its buff) was up
 *   procConsumption  a proc buff spent on the right spell, other, or wasted;
 *                    one proc per stack when it stacks (1.9.177)
 *   buffUptime       % up and its windows (and casts made inside them); a
 *                    buff on the raider, (on: 'enemies') a debuff the
 *                    raider keeps on enemies, or (on: 'allies') a buff they
 *                    keep on anyone (Lifebloom, Earth Shield); any target
 *                    counts (1.9.177)
 *   resourceWaste    resource lost at the cap
 *   count            casts, hits, dispels or interrupts
 *   breakdown        healing or damage by spell
 *   activeTime       always be casting
 */
import { DEFAULT_FILTERS, makeCtx, meterRows, unionLength } from './query';
import { F, K, PullStore, Spell } from './store';
import { SPEC_PRESETS } from './specPresets';
import { PRIMARY_POWER } from './primaryPower';

/** WidgetSpec.power: the resource wasted most in the pull. */
export const MOST_WASTED = -1;

export type SpellRef = { name: string; id?: number; exact?: boolean };

export type WidgetKind =
  | 'castEfficiency'
  | 'cooldownWindow'
  | 'procConsumption'
  | 'buffUptime'
  | 'resourceWaste'
  | 'count'
  | 'breakdown'
  | 'activeTime';

export type WidgetSpec = {
  id: string;
  kind: WidgetKind;
  title?: string;
  /** Heading the widget sits under, like WoWAnalyzer's guide sections
   * ("Core", "Cooldowns", "Procs"). Presets set it; unset sits on top. */
  section?: string;
  /** The cooldown, buff or proc it's about. */
  spell?: SpellRef;
  /** castEfficiency: other forms on the same cooldown (Death Sweep for
   * Blade Dance, Lunar for Solar Eclipse). */
  forms?: SpellRef[];
  /** Match this widget's spells by ID only (two auras can share a name:
   * Shining Light's stack counter and its free Word of Glory). */
  exact?: boolean;
  /** castEfficiency: seconds (estimated from the casts when missing). */
  cooldown?: number;
  /** castEfficiency: the cooldown (and charges) for raiders with one of a
   * talent's entry IDs; the first that matches wins (presets: WoWAnalyzer's
   * talent-dependent cooldowns). */
  talentCooldowns?: { talent: number[]; cooldown: number; charges?: number }[];
  charges?: number;
  /** cooldownWindow: when the window ends: its buff ends, or seconds. */
  ends?: 'buff' | number;
  /** cooldownWindow: good casts inside; count: what to count;
   * buffUptime: casts that should land inside; procConsumption: best use. */
  spells?: SpellRef[];
  /** cooldownWindow: how many good casts make it good (default 1). */
  min?: number;
  /** procConsumption: fine uses (not best). */
  goodSpells?: SpellRef[];
  /** count */
  what?: 'casts' | 'hits' | 'dispels' | 'interrupts';
  /** resourceWaste: power type (see POWER_NAMES); unset is the spec's main
   * resource, MOST_WASTED the one wasted most. */
  power?: number;
  /** breakdown */
  metric?: 'healing' | 'damage';
  /** cooldownWindow */
  show?: 'table' | 'timeline' | 'number';
  /**
   * Talent entry IDs (COMBATANT_INFO's second number): the widget is hidden
   * for a raider whose talents are known and has none of them (presets).
   */
  talent?: number[];
  /**
   * The share that counts as good (WoWAnalyzer's thresholds):
   * castEfficiency efficiency, buffUptime uptime, procConsumption procs used.
   */
  target?: number;
  /** buffUptime: a buff on the raider (default), a debuff they keep on
   * enemies (their DoTs), or a buff they keep on anyone, themselves
   * included (allies); time with it on at least one target. */
  on?: 'self' | 'enemies' | 'allies';
  /** buffUptime on enemies/allies: 'average' shows how many targets had it
   * on average (Atonement, Renewing Mist) instead of any-target uptime;
   * target is then a count. */
  measure?: 'average';
  /** castEfficiency: hidden when never cast (a talent we can't check). */
  optional?: boolean;
};

export const KIND_INFO: Record<WidgetKind, { name: string; hint: string }> = {
  castEfficiency: { name: 'Cast efficiency', hint: 'casts vs possible' },
  cooldownWindow: { name: 'Cooldown window', hint: 'what happened inside' },
  procConsumption: { name: 'Proc consumption', hint: 'spent, other or wasted' },
  buffUptime: { name: 'Buff uptime', hint: '% and windows' },
  resourceWaste: { name: 'Resource waste', hint: 'lost at the cap' },
  count: { name: 'Count', hint: 'casts, hits, dispels' },
  breakdown: { name: 'Healing breakdown', hint: 'by spell (or damage)' },
  activeTime: { name: 'Active time', hint: 'always be casting' },
};

/**
 * Why the widget builder's Add widget / Save button is disabled, or null when
 * the widget is ready: the kinds that are about one spell need it picked.
 */
export const notReadyReason = (w: WidgetSpec): string | null => {
  if (w.spell?.name) return null;
  switch (w.kind) {
    case 'castEfficiency':
      return 'Pick the cooldown first.';
    case 'cooldownWindow':
      return 'Pick the cooldown that opens the window first.';
    case 'procConsumption':
      return 'Pick the proc (a buff) first.';
    case 'buffUptime':
      return 'Pick the buff first.';
    default:
      return null;
  }
};

const norm = (s: string) => s.trim().toLowerCase();
/** By ID, or by name: "Stasis" also matches "Stasis (Store)". */
export const matches = (
  ref: SpellRef | undefined,
  spell: Spell | undefined,
) => {
  if (!ref || !spell) return false;
  if (ref.id && spell.id === ref.id) return true;
  // exact: by ID only (two auras can share a name: Shining Light). A ref
  // with no ID still matches by name.
  if (ref.exact && ref.id) return false;
  const a = norm(ref.name);
  const b = norm(spell.name);
  return Boolean(a) && (a === b || b.startsWith(`${a} (`));
};
const matchesAny = (refs: SpellRef[] | undefined, spell: Spell | undefined) =>
  Boolean(refs?.some((r) => matches(r, spell)));

export const unitOf = (store: PullStore, guid: string) =>
  store.units.findIndex((u) => u.guid === guid);

/** A raider's own casts (not procs), in time order. */
export const castsBy = (store: PullStore, unit: number) => {
  const out: { t: number; spell: Spell }[] = [];
  for (let i = 0; i < store.n; i += 1) {
    if (
      store.k[i] === K.CAST &&
      store.s[i] === unit &&
      !(store.f[i] & F.PROC)
    ) {
      const spell = store.spells[store.sp[i]];
      if (spell) out.push({ t: store.t[i], spell });
    }
  }
  return out;
};

/** The raider, or one of their pets. */
const ownedBy = (store: PullStore, src: number, unit: number) =>
  src === unit || (src >= 0 && store.units[src]?.root === unit);

/** The fields each kind reads (besides id, title, section, talent, exact):
 * switching kind in the builder drops the rest, so a stale field can't
 * change what the new kind counts. */
export const KIND_FIELDS: Record<WidgetKind, (keyof WidgetSpec)[]> = {
  castEfficiency: [
    'spell',
    'forms',
    'cooldown',
    'charges',
    'talentCooldowns',
    'target',
    'optional',
  ],
  cooldownWindow: ['spell', 'ends', 'spells', 'min', 'show'],
  procConsumption: ['spell', 'spells', 'goodSpells', 'target'],
  buffUptime: ['spell', 'on', 'measure', 'spells', 'target'],
  resourceWaste: ['power'],
  count: ['what', 'spells'],
  breakdown: ['metric'],
  activeTime: [],
};

/** A widget switched to another kind, keeping only what that kind uses. */
export const withKind = (w: WidgetSpec, kind: WidgetKind): WidgetSpec => {
  const keep: (keyof WidgetSpec)[] = [
    'id',
    'title',
    'section',
    'talent',
    'exact',
    ...KIND_FIELDS[kind],
  ];
  const out: Record<string, unknown> = { kind };
  keep.forEach((key) => {
    if (w[key] !== undefined) out[key] = w[key];
  });
  return out as WidgetSpec;
};

/** Spells to offer in the builder: what they cast, and buffs on them. */
export const spellChoices = (store: PullStore, unit: number) => {
  const casts = new Map<string, SpellRef>();
  castsBy(store, unit).forEach(({ spell }) =>
    casts.set(norm(spell.name), { name: spell.name, id: spell.id }),
  );
  const buffs = new Map<string, SpellRef>();
  const debuffs = new Map<string, SpellRef>();
  const given = new Map<string, SpellRef>();
  store.auras.forEach((a) => {
    const spell = store.spells[a.spell];
    if (!spell) return;
    const ref = { name: spell.name, id: spell.id };
    if (a.debuff) {
      if (ownedBy(store, a.src, unit)) debuffs.set(norm(spell.name), ref);
      return;
    }
    if (a.dst === unit) buffs.set(norm(spell.name), ref);
    if (ownedBy(store, a.src, unit)) given.set(norm(spell.name), ref);
  });
  const sort = (m: Map<string, SpellRef>) =>
    [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  return {
    casts: sort(casts),
    buffs: sort(buffs),
    debuffs: sort(debuffs),
    given: sort(given),
  };
};

/** Spans of a buff on the raider (or one they put up), merged. */
const buffSpans = (store: PullStore, unit: number, ref?: SpellRef) =>
  store.auras
    .filter(
      (a) =>
        !a.debuff &&
        (a.dst === unit || a.src === unit) &&
        matches(ref, store.spells[a.spell]),
    )
    .map((a) => ({
      start: a.start,
      end: Math.min(a.end, store.duration),
      bumps: a.bumps ?? 0,
      dst: a.dst,
      src: a.src,
      spell: a.spell,
    }));

const merge = (spans: [number, number][]) => {
  const out: [number, number][] = [];
  [...spans]
    .sort((a, b) => a[0] - b[0])
    .forEach(([a, b]) => {
      const last = out[out.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    });
  return out;
};

export type Result =
  /** The raider doesn't have the talent the widget is about. */
  | { kind: 'notTalented' }
  | {
      kind: 'castEfficiency';
      casts: number[];
      cooldown: number;
      charges: number;
      estimated: boolean;
      efficiency: number;
      /** Ready but not cast. */
      idle: [number, number][];
      lost: number;
    }
  | {
      kind: 'cooldownWindow';
      windows: {
        at: number;
        end: number;
        casts: { name: string; count: number; good: boolean }[];
        good: boolean;
      }[];
    }
  | {
      kind: 'procConsumption';
      procs: {
        at: number;
        grade: 'perfect' | 'good' | 'wasted';
        by?: string;
      }[];
      perfect: number;
      good: number;
      wasted: number;
    }
  | {
      kind: 'buffUptime';
      uptime: number;
      windows: [number, number][];
      /** Windows with a wanted cast in them (null when none asked). */
      filled: number | null;
      /** Targets with it on, on average (1 at most for a buff on them). */
      average: number;
      /** Different targets it was on. */
      targets: number;
    }
  | {
      kind: 'resourceWaste';
      power: number;
      wasted: number;
      gained: number;
      byPower: [number, number][];
    }
  | {
      kind: 'count';
      total: number;
      perMinute: number;
      bySpell: { name: string; id: number; count: number }[];
      times: number[];
    }
  | {
      kind: 'breakdown';
      metric: 'healing' | 'damage';
      total: number;
      rows: { name: string; id: number; total: number; share: number }[];
    }
  | {
      kind: 'activeTime';
      active: number;
      share: number;
      /** Casts with a cast time begun, and how many never finished. */
      begun: number;
      cancelled: number;
    }
  | { kind: 'empty'; reason: string };

/**
 * Charges recharging one at a time: time spent at full charges (ready but
 * not cast) is what was lost.
 */
export const idleTime = (
  casts: number[],
  cooldown: number,
  charges: number,
  duration: number,
) => {
  let have = charges;
  let rechargeAt = Infinity;
  let t = 0;
  const idle: [number, number][] = [];
  const advance = (to: number) => {
    for (;;) {
      if (have >= charges) {
        if (to > t) idle.push([t, to]);
        t = to;
        return;
      }
      if (rechargeAt > to) {
        t = to;
        return;
      }
      t = rechargeAt;
      have += 1;
      rechargeAt = have < charges ? t + cooldown : Infinity;
    }
  };
  casts.forEach((c) => {
    advance(Math.min(c, duration));
    if (have > 0) {
      have -= 1;
      if (rechargeAt === Infinity) rechargeAt = c + cooldown;
    } else {
      // Pressed sooner than the cooldown allows (a reset): start again.
      rechargeAt = c + cooldown;
    }
  });
  advance(duration);
  return merge(idle);
};

export const runWidget = (
  store: PullStore,
  guid: string,
  spec: WidgetSpec,
): Result => {
  if (spec.exact) {
    const ex = (r?: SpellRef) => r && { ...r, exact: true };
    const exs = (rs?: SpellRef[]) => rs?.map((r) => ({ ...r, exact: true }));
    return runWidget(store, guid, {
      ...spec,
      exact: false,
      spell: ex(spec.spell),
      spells: exs(spec.spells),
      goodSpells: exs(spec.goodSpells),
      forms: exs(spec.forms),
    });
  }
  const unit = unitOf(store, guid);
  if (unit < 0) return { kind: 'empty', reason: 'Not in this pull.' };
  if (spec.talent?.length) {
    const taken = store.units[unit].talents;
    if (
      taken?.length &&
      !taken.some(([, entry]) => spec.talent?.includes(entry))
    )
      return { kind: 'notTalented' };
  }
  const duration = store.duration;
  const casts = () => castsBy(store, unit);

  switch (spec.kind) {
    case 'castEfficiency': {
      if (!spec.spell) return { kind: 'empty', reason: 'Pick a spell.' };
      // forms: other forms on the same cooldown (Death Sweep for Blade
      // Dance, Crushing Blow for Raging Blow).
      const times = casts()
        .filter(
          (c) =>
            matches(spec.spell, c.spell) || matchesAny(spec.forms, c.spell),
        )
        .map((c) => c.t);
      if (!times.length && spec.optional) return { kind: 'notTalented' };
      const taken = store.units[unit].talents;
      const byTalent = spec.talentCooldowns?.find((tc) =>
        taken?.some(([, entry]) => tc.talent.includes(entry)),
      );
      let cooldown = byTalent?.cooldown ?? spec.cooldown ?? 0;
      const estimated = !cooldown;
      if (!cooldown) {
        const gaps = times.slice(1).map((t, i) => t - times[i]);
        cooldown = gaps.length ? Math.max(5, Math.min(...gaps)) : duration;
      }
      cooldown = Math.max(1, cooldown);
      const charges = Math.max(1, byTalent?.charges ?? spec.charges ?? 1);
      const idle = idleTime(times, cooldown, charges, duration);
      const idleSeconds = idle.reduce((s, [a, b]) => s + b - a, 0);
      const lost = duration > 0 ? idleSeconds / cooldown : 0;
      return {
        kind: 'castEfficiency',
        casts: times,
        cooldown,
        charges,
        estimated,
        lost,
        efficiency:
          times.length + lost > 0 ? times.length / (times.length + lost) : 0,
        idle,
      };
    }
    case 'cooldownWindow': {
      if (!spec.spell) return { kind: 'empty', reason: 'Pick the cooldown.' };
      const all = casts();
      const spans = buffSpans(store, unit, spec.spell);
      let opens = all.filter((c) => matches(spec.spell, c.spell));
      // A cooldown logged only as its buff (Doom Winds): the buff opens it.
      if (!opens.length)
        opens = spans
          // Their own buff on them (not a same-named one from someone else).
          .filter((s) => s.dst === unit && s.src === unit)
          .map((s) => ({ t: s.start, spell: store.spells[s.spell] }))
          .filter((o): o is { t: number; spell: Spell } => Boolean(o.spell))
          .sort((a, b) => a.t - b.t);
      const min = Math.max(1, spec.min ?? 1);
      const windows = opens.map((o, i) => {
        let end: number;
        if (spec.ends === 'buff' || spec.ends === undefined) {
          const span = spans.find(
            (s) => s.start >= o.t - 0.5 && s.start <= o.t + 2,
          );
          end = span ? span.end : o.t + 15;
        } else end = o.t + spec.ends;
        // Never into the next press of the same cooldown.
        if (i + 1 < opens.length) end = Math.min(end, opens[i + 1].t);
        end = Math.min(end, duration);
        const inside = new Map<
          string,
          { name: string; count: number; good: boolean }
        >();
        let good = 0;
        all.forEach((c) => {
          if (c.t <= o.t || c.t > end + 0.05 || c === o) return;
          const key = norm(c.spell.name);
          const isGood = matchesAny(spec.spells, c.spell);
          const e = inside.get(key) ?? {
            name: c.spell.name,
            count: 0,
            good: isGood,
          };
          e.count += 1;
          inside.set(key, e);
          if (isGood) good += 1;
        });
        return {
          at: o.t,
          end,
          casts: [...inside.values()].sort(
            (a, b) => Number(b.good) - Number(a.good) || b.count - a.count,
          ),
          good: spec.spells?.length ? good >= min : true,
        };
      });
      return { kind: 'cooldownWindow', windows };
    }
    case 'procConsumption': {
      if (!spec.spell)
        return { kind: 'empty', reason: 'Pick the proc (a buff).' };
      // Spending counts the start of a cast too: channels and cast-time
      // spells take the buff when they begin.
      const uses: { t: number; spell: Spell }[] = [];
      for (let i = 0; i < store.n; i += 1) {
        const k = store.k[i];
        if (
          (k === K.CAST || k === K.BEGIN) &&
          store.s[i] === unit &&
          !(store.f[i] & F.PROC)
        ) {
          const spell = store.spells[store.sp[i]];
          if (spell) uses.push({ t: store.t[i], spell });
        }
      }
      // Each cast spends one proc (a cast that takes every stack at once is
      // handled where the buff falls off).
      const taken = new Set<number>();
      // Of the casts right then, the best use wins (two can share a moment).
      const usedAt = (t: number, from: number) => {
        const free = uses
          .map((c, i) => ({ ...c, i }))
          .filter((c) => !taken.has(c.i) && c.t >= from - 0.05);
        const near = free.filter((c) => c.t >= t - 0.4 && c.t <= t + 0.4);
        const wanted = (c: { spell: Spell }) =>
          matchesAny(spec.spells, c.spell) ||
          matchesAny(spec.goodSpells, c.spell);
        // A channel can hold the buff a while after it begins (Power of the
        // Dark Side into Penance): a wanted spell begun in the 3 s before,
        // with no other cast of it since (so it was still channelling).
        const channel = free.filter(
          (c) =>
            c.t >= t - 3 &&
            c.t < t - 0.4 &&
            wanted(c) &&
            !uses.some(
              (o) =>
                o.t > c.t &&
                o.t < t &&
                norm(o.spell.name) === norm(c.spell.name),
            ),
        );
        const pick =
          near.find((c) => matchesAny(spec.spells, c.spell)) ??
          near.find((c) => matchesAny(spec.goodSpells, c.spell)) ??
          channel.find((c) => matchesAny(spec.spells, c.spell)) ??
          channel.find((c) => matchesAny(spec.goodSpells, c.spell)) ??
          near[0];
        if (pick) taken.add(pick.i);
        return pick;
      };
      const gradeOf = (used?: { spell: Spell }) => {
        if (used && matchesAny(spec.spells, used.spell)) return 'perfect';
        if (
          used &&
          (matchesAny(spec.goodSpells, used.spell) ||
            (!spec.spells?.length && !spec.goodSpells?.length))
        )
          return 'good';
        return 'wasted';
      };
      const procs: {
        at: number;
        grade: 'perfect' | 'good' | 'wasted';
        by?: string;
      }[] = [];
      const add = (at: number, used?: { spell: Spell }) => {
        const grade = gradeOf(used);
        procs.push({
          at,
          grade,
          by: grade === 'wasted' ? undefined : used?.spell.name,
        });
      };
      // Stack changes of this buff on them (1.9.177): a buff that stacks
      // (Killing Machine, Clearcasting, Demonic Core) is one proc per stack.
      const doses = new Map<number, { t: number; n: number }[]>();
      for (let i = 0; i < store.n; i += 1) {
        if (store.k[i] !== K.DOSE || store.d[i] !== unit) continue;
        const sp = store.sp[i];
        if (!matches(spec.spell, store.spells[sp])) continue;
        const list = doses.get(sp) ?? [];
        list.push({ t: store.t[i], n: store.x[i] });
        doses.set(sp, list);
      }
      buffSpans(store, unit, spec.spell)
        .filter((s) => s.dst === unit)
        .forEach((s) => {
          const steps = (doses.get(s.spell) ?? []).filter(
            (d) => d.t >= s.start && d.t <= s.end,
          );
          // Still up when the pull ended: not spent, not wasted either.
          const open = s.end >= duration - 0.05;
          if (!steps.length) {
            // One proc: spent if a cast came right when it fell off.
            if (!open) add(s.start, usedAt(s.end, s.start));
            // A refresh while it was up overwrote a proc.
            for (let b = 0; b < s.bumps; b += 1)
              procs.push({ at: s.start, grade: 'wasted' });
            return;
          }
          // Stacks: each one gained is a proc; each one lost with a cast
          // right then was spent; what's left when it ends ran out.
          let have = 1;
          // Stacks gained after the apply: the store's bumps count those plus
          // its refreshes, so refreshes = bumps - these.
          let laterDoses = 0;
          const pending: number[] = [s.start];
          steps.forEach((d) => {
            if (d.n > have && d.t > s.start) laterDoses += 1;
            if (d.n > have) {
              for (let g = have; g < d.n; g += 1) pending.push(d.t);
            } else if (d.n < have) {
              const by = usedAt(d.t, s.start);
              for (let l = d.n; l < have; l += 1)
                add(pending.shift() ?? d.t, by);
            }
            have = d.n;
          });
          // Falling off with a cast right then: that cast spent every stack
          // left (Obliterate takes all of Killing Machine); else they ran out.
          const last = open ? undefined : usedAt(s.end, s.start);
          if (have > 0 && last) pending.forEach((at) => add(at, last));
          else if (!open)
            pending.forEach((at) => procs.push({ at, grade: 'wasted' }));
          // Refreshes that didn't add a stack: a proc at the cap, lost.
          for (let b = 0; b < Math.max(0, s.bumps - laterDoses); b += 1)
            procs.push({ at: s.start, grade: 'wasted' });
        });
      procs.sort((a, b) => a.at - b.at);
      const n = (g: string) => procs.filter((p) => p.grade === g).length;
      return {
        kind: 'procConsumption',
        procs,
        perfect: n('perfect'),
        good: n('good'),
        wasted: n('wasted'),
      };
    }
    case 'buffUptime': {
      if (!spec.spell) return { kind: 'empty', reason: 'Pick a buff.' };
      const spansOn: { dst: number; span: [number, number] }[] =
        spec.on === 'enemies' || spec.on === 'allies'
          ? store.auras
              .filter(
                (a) =>
                  a.debuff === (spec.on === 'enemies') &&
                  ownedBy(store, a.src, unit) &&
                  // On anyone = on players and their own pets (Frenzy), not
                  // other people's pets or guardians.
                  (spec.on === 'enemies' ||
                    Boolean(store.units[a.dst]?.guid.startsWith('Player-')) ||
                    ownedBy(store, a.dst, unit)) &&
                  matches(spec.spell, store.spells[a.spell]),
              )
              .map((a) => ({
                dst: a.dst,
                span: [a.start, Math.min(a.end, duration)] as [number, number],
              }))
          : buffSpans(store, unit, spec.spell)
              .filter((s) => s.dst === unit)
              .map((s) => ({
                dst: s.dst,
                span: [s.start, s.end] as [number, number],
              }));
      const windows = merge(spansOn.map((x) => x.span));
      // Per target, merged, then added up: the average count.
      const byTarget = new Map<number, [number, number][]>();
      spansOn.forEach((x) =>
        byTarget.set(x.dst, [...(byTarget.get(x.dst) ?? []), x.span]),
      );
      let covered = 0;
      byTarget.forEach((list) => {
        covered += unionLength(merge(list));
      });
      const up = unionLength(windows);
      let filled: number | null = null;
      if (spec.spells?.length) {
        const wanted = casts().filter((c) => matchesAny(spec.spells, c.spell));
        filled = windows.filter(([a, b]) =>
          wanted.some((c) => c.t >= a && c.t <= b),
        ).length;
      }
      return {
        kind: 'buffUptime',
        uptime: duration > 0 ? up / duration : 0,
        windows,
        filled,
        average: duration > 0 ? covered / duration : 0,
        targets: byTarget.size,
      };
    }
    case 'resourceWaste': {
      const by = new Map<number, [number, number]>();
      for (let i = 0; i < store.n; i += 1) {
        // Their own gains only: someone else's gift (Mana Spring, Source of
        // Magic) landing on a full bar isn't their waste.
        if (
          store.k[i] === K.ENERGIZE &&
          store.d[i] === unit &&
          ownedBy(store, store.s[i], unit)
        ) {
          const e = by.get(store.aux[i]) ?? [0, 0];
          e[0] += store.x[i];
          // Spending (Void Metamorphosis logs Fury as -2) isn't a gain.
          e[1] += Math.max(0, store.a[i] + store.x[i]);
          by.set(store.aux[i], e);
        }
      }
      const byPower = [...by.entries()]
        .map(([p, [w]]) => [p, w] as [number, number])
        .sort((a, b) => b[1] - a[1]);
      // The widget's own pick; MOST_WASTED for the one wasted most; else the
      // spec's main resource when the pull logged gains of it (0 if none was
      // lost). Passive regen (Mana, Energy) isn't logged, so a spec whose
      // main resource has no gains falls back to the most wasted.
      const primary = PRIMARY_POWER[store.units[unit].specId];
      const power =
        spec.power === MOST_WASTED
          ? byPower[0]?.[0]
          : (spec.power ??
            (primary !== undefined && by.has(primary)
              ? primary
              : byPower[0]?.[0]));
      if (power === undefined || !by.size)
        return { kind: 'empty', reason: 'No resource gains in this pull.' };
      const [wasted, gained] = by.get(power) ?? [0, 0];
      return { kind: 'resourceWaste', power, wasted, gained, byPower };
    }
    case 'count': {
      const what = spec.what ?? 'casts';
      const kinds: Record<string, number[]> = {
        casts: [K.CAST],
        hits: [K.DMG, K.HEAL],
        dispels: [K.DISPEL],
        interrupts: [K.INTERRUPT],
      };
      const want = new Set(kinds[what]);
      const counts = new Map<
        string,
        { name: string; id: number; count: number }
      >();
      const times: number[] = [];
      for (let i = 0; i < store.n; i += 1) {
        if (!want.has(store.k[i])) continue;
        const s = store.s[i];
        // Hits count the raider's pets too.
        const mine =
          s === unit ||
          (what === 'hits' && s >= 0 && store.units[s].root === unit);
        if (!mine || (what === 'casts' && store.f[i] & F.PROC)) continue;
        const spell = store.spells[store.sp[i]];
        if (!spell || (spec.spells?.length && !matchesAny(spec.spells, spell)))
          continue;
        const key = norm(spell.name);
        const e = counts.get(key) ?? {
          name: spell.name,
          id: spell.id,
          count: 0,
        };
        e.count += 1;
        counts.set(key, e);
        times.push(store.t[i]);
      }
      const total = times.length;
      return {
        kind: 'count',
        total,
        perMinute: duration > 0 ? (total * 60) / duration : 0,
        bySpell: [...counts.values()].sort((a, b) => b.count - a.count),
        times,
      };
    }
    case 'breakdown': {
      const metric = spec.metric ?? 'healing';
      const ctx = makeCtx([store], DEFAULT_FILTERS);
      const row = meterRows(ctx, metric).find((r) => r.key === guid);
      if (!row) return { kind: 'empty', reason: `No ${metric} this pull.` };
      const byName = new Map<
        string,
        { name: string; id: number; total: number }
      >();
      row.abilities.forEach((a) => {
        const key = norm(a.name);
        const e = byName.get(key) ?? { name: a.name, id: a.spellId, total: 0 };
        e.total += a.total;
        byName.set(key, e);
      });
      const total = [...byName.values()].reduce((s, r) => s + r.total, 0);
      return {
        kind: 'breakdown',
        metric,
        total,
        rows: [...byName.values()]
          .filter((r) => r.total > 0)
          .sort((a, b) => b.total - a.total)
          .map((r) => ({ ...r, share: total ? r.total / total : 0 })),
      };
    }
    case 'activeTime': {
      const ctx = makeCtx([store], DEFAULT_FILTERS);
      const active = Math.max(
        ...(['damage', 'healing'] as const).map(
          (m) => meterRows(ctx, m).find((r) => r.key === guid)?.active ?? 0,
        ),
      );
      // Cancelled casts: a cast begun that no cast of it finished (before
      // their next cast began).
      const begins: { t: number; sp: number }[] = [];
      const done: { t: number; sp: number }[] = [];
      for (let i = 0; i < store.n; i += 1) {
        if (store.s[i] !== unit) continue;
        if (store.k[i] === K.BEGIN)
          begins.push({ t: store.t[i], sp: store.sp[i] });
        else if (store.k[i] === K.CAST)
          done.push({ t: store.t[i], sp: store.sp[i] });
      }
      let cancelled = 0;
      begins.forEach((b, i) => {
        const until = begins[i + 1]?.t ?? Infinity;
        const finished = done.some(
          (d) =>
            d.sp === b.sp && d.t >= b.t && d.t <= Math.min(until, b.t + 15),
        );
        if (!finished) cancelled += 1;
      });
      return {
        kind: 'activeTime',
        active,
        share: duration > 0 ? active / duration : 0,
        begun: begins.length,
        cancelled,
      };
    }
    default:
      return { kind: 'empty', reason: 'Unknown widget.' };
  }
};

/** A starting layout for a spec with nothing saved yet. */
/**
 * A spec's starting widgets: from WoWAnalyzer (specPresets.ts) when we
 * have that spec, else active time, a breakdown and resource waste.
 */
export const starterLayout = (healer: boolean, specId = 0): WidgetSpec[] =>
  SPEC_PRESETS[specId]?.map((w) => ({ ...w })) ?? [
    { id: 'active', kind: 'activeTime' },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: healer ? 'healing' : 'damage',
    },
    { id: 'waste', kind: 'resourceWaste' },
  ];

export const newWidgetId = () =>
  `w${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
