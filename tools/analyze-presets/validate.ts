/**
 * [RoomFortyRecorder] Dev tool: runs every spec's Analyze preset on every
 * raider of that spec in real pull logs and reports what looks wrong.
 * Run through validate.mjs (bundles this with esbuild):
 *   node tools/analyze-presets/validate.mjs --logs <folder of .log.gz>
 *     [--spec 102,103] [--json out.json] [--cache <dir for parsed pulls>]
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import v8 from 'v8';
import { StoreBuilder, PullStore, K, F } from '../../src/renderer/logs/store';
import {
  runWidget,
  starterLayout,
  matches,
  WidgetSpec,
} from '../../src/renderer/logs/analyze';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const logsDir = arg('logs');
if (!logsDir) {
  console.error(
    'usage: --logs <folder> [--spec 102,103] [--json out.json] [--cache <dir>]',
  );
  process.exit(2);
}
const onlySpecs = arg('spec')?.split(',').map(Number).filter(Boolean);

const HEALERS = new Set([65, 105, 256, 257, 264, 270, 1468]);
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

const cacheDir = arg('cache');
/** Set by validate.mjs: a hash of store.ts, so a parser change re-parses. */
const PARSER = process.env.RF_PARSER_HASH ?? 'dev';
/** Parsed pulls kept with v8.serialize, so repeat runs skip the parsing. */
const load = (file: string): PullStore | null => {
  if (!cacheDir) return parse(file);
  const cached = path.join(cacheDir, `${path.basename(file)}.${PARSER}.v8`);
  if (fs.existsSync(cached))
    return v8.deserialize(fs.readFileSync(cached)) as PullStore;
  const store = parse(file);
  fs.mkdirSync(cacheDir, { recursive: true });
  if (store) fs.writeFileSync(cached, v8.serialize(store));
  return store;
};
const parse = (file: string): PullStore | null => {
  const text = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  const start = text.match(/ENCOUNTER_START,(\d+),"[^"]*",(\d+)/);
  if (!start) return null;
  const end = text.match(/ENCOUNTER_END,\d+,"[^"]*",\d+,\d+,(\d)/);
  const b = new StoreBuilder();
  for (const line of text.split('\n'))
    if (line) b.feed(line.endsWith('\r') ? line.slice(0, -1) : line);
  return b.finish({
    id: path.basename(file),
    label: path.basename(file),
    encounterId: Number(start[1]),
    difficultyId: Number(start[2]),
    startedAt: 0,
    result: end?.[1] === '1' ? 'kill' : 'wipe',
  });
};

type Stat = {
  widget: WidgetSpec;
  seen: number;
  hidden: number;
  /** Hidden for a talent, yet they cast the spell (talent IDs wrong?). */
  hiddenButCast: number;
  empty: string[];
  values: number[];
  extra: number[];
  sooner: number;
};
type SpecReport = {
  raiders: number;
  pulls: Set<string>;
  stats: Map<string, Stat>;
  casts: Map<string, { id: number; n: number; raiders: Set<string> }>;
  buffs: Map<string, { id: number; up: number[] }>;
  debuffs: Map<string, { id: number; up: number[] }>;
};
const reports = new Map<number, SpecReport>();

const files = fs
  .readdirSync(logsDir)
  .filter((f) => f.endsWith('.log.gz'))
  .map((f) => path.join(logsDir, f));
files.forEach((file, fi) => {
  let store: PullStore | null = null;
  try {
    store = load(file);
  } catch (e) {
    console.error(`skip ${file}: ${(e as Error).message}`);
  }
  if (!store || store.duration < 60) return;
  process.stderr.write(`\r${fi + 1}/${files.length} ${path.basename(file)}   `);
  const s = store;
  s.units.forEach((u, unit) => {
    const specId = u.specId;
    if (!specId || !u.guid.startsWith('Player-')) return;
    if (onlySpecs && !onlySpecs.includes(specId)) return;
    const rep = reports.get(specId) ?? {
      raiders: 0,
      pulls: new Set(),
      stats: new Map(),
      casts: new Map(),
      buffs: new Map(),
      debuffs: new Map(),
    };
    reports.set(specId, rep);
    rep.raiders += 1;
    rep.pulls.add(s.id);
    const layout = starterLayout(HEALERS.has(specId), specId);
    // What they did, for "not covered yet".
    const myCasts: { t: number; id: number; name: string }[] = [];
    for (let i = 0; i < s.n; i += 1)
      if (s.k[i] === K.CAST && s.s[i] === unit && !(s.f[i] & F.PROC)) {
        const sp = s.spells[s.sp[i]];
        if (!sp) continue;
        myCasts.push({ t: s.t[i], id: sp.id, name: sp.name });
        const c = rep.casts.get(sp.name) ?? {
          id: sp.id,
          n: 0,
          raiders: new Set<string>(),
        };
        c.n += 1;
        c.raiders.add(`${s.id}/${u.guid}`);
        rep.casts.set(sp.name, c);
      }
    const upBy = new Map<string, { id: number; debuff: boolean; t: number }>();
    s.auras.forEach((a) => {
      const sp = s.spells[a.spell];
      if (!sp) return;
      const mine = a.debuff
        ? a.src === unit || (a.src >= 0 && s.units[a.src]?.root === unit)
        : a.dst === unit;
      if (!mine) return;
      const key = `${a.debuff ? 'd' : 'b'}:${sp.name}`;
      const e = upBy.get(key) ?? { id: sp.id, debuff: a.debuff, t: 0 };
      e.t += Math.min(a.end, s.duration) - a.start;
      upBy.set(key, e);
    });
    upBy.forEach((e, key) => {
      const m = e.debuff ? rep.debuffs : rep.buffs;
      const name = key.slice(2);
      const x = m.get(name) ?? { id: e.id, up: [] };
      x.up.push(Math.min(1, e.t / s.duration));
      m.set(name, x);
    });

    layout.forEach((w) => {
      const st = rep.stats.get(w.id) ?? {
        widget: w,
        seen: 0,
        hidden: 0,
        hiddenButCast: 0,
        empty: [],
        values: [],
        extra: [],
        sooner: 0,
      };
      rep.stats.set(w.id, st);
      const r = runWidget(s, u.guid, w);
      if (r.kind === 'notTalented') {
        st.hidden += 1;
        if (
          w.talent?.length &&
          w.spell &&
          myCasts.some((c) =>
            matches(w.spell, { id: c.id, name: c.name } as never),
          )
        )
          st.hiddenButCast += 1;
        return;
      }
      st.seen += 1;
      switch (r.kind) {
        case 'empty':
          st.empty.push(r.reason);
          break;
        case 'castEfficiency': {
          st.values.push(r.efficiency);
          st.extra.push(r.casts.length);
          const gaps = r.casts.slice(1).map((t, i) => t - r.casts[i]);
          // The raider's own cooldown (talentCooldowns picked), not the base.
          if (
            !r.estimated &&
            r.charges === 1 &&
            gaps.some((g) => g < r.cooldown * 0.85)
          )
            st.sooner += 1;
          break;
        }
        case 'buffUptime':
          // measure: 'average' prints the average count as a % (240% = 2.4).
          st.values.push(w.measure === 'average' ? r.average : r.uptime);
          st.extra.push(r.windows.length);
          break;
        case 'procConsumption': {
          const total = r.procs.length;
          st.extra.push(total);
          if (total) st.values.push((r.perfect + r.good) / total);
          break;
        }
        case 'cooldownWindow':
          st.extra.push(r.windows.length);
          if (r.windows.length)
            st.values.push(
              r.windows.filter((x) => x.good).length / r.windows.length,
            );
          break;
        case 'count':
          st.extra.push(r.total);
          break;
        case 'resourceWaste':
          if (r.gained) st.values.push(r.wasted / r.gained);
          break;
        case 'activeTime':
          st.values.push(r.share);
          break;
        case 'breakdown':
          st.extra.push(r.rows.length);
          break;
        default:
          break;
      }
    });
  });
});
process.stderr.write('\n');

const pct = (v: number) =>
  Number.isNaN(v) ? '  -  ' : `${Math.round(v * 100)}%`.padStart(5);
const out: Record<string, unknown> = {};
[...reports.entries()]
  .sort((a, b) => a[0] - b[0])
  .forEach(([specId, rep]) => {
    const lines: string[] = [];
    const flagsAll: string[] = [];
    lines.push(
      `\n=== spec ${specId}: ${rep.raiders} raider-pulls in ${rep.pulls.size} pulls`,
    );
    const covered = new Set<string>();
    rep.stats.forEach((st) => {
      const w = st.widget;
      [w.spell, ...(w.spells ?? []), ...(w.goodSpells ?? [])].forEach(
        (x) => x && covered.add(x.name.toLowerCase()),
      );
      const flags: string[] = [];
      if (st.hiddenButCast)
        flags.push(`HIDDEN-BUT-CAST x${st.hiddenButCast} (talent IDs wrong?)`);
      if (st.seen && st.empty.length === st.seen)
        flags.push(`EMPTY for all: ${st.empty[0]}`);
      if (w.kind === 'castEfficiency' && st.seen && median(st.extra) === 0)
        flags.push('NEVER CAST (spell ID/name wrong, or rarely talented)');
      if (w.kind === 'castEfficiency' && st.sooner > st.seen / 3)
        flags.push(
          `CAST SOONER than ${w.cooldown}s by ${st.sooner}/${st.seen} (CDR/reset or wrong cooldown/charges?)`,
        );
      if (w.kind === 'buffUptime' && st.seen && Math.max(0, ...st.values) === 0)
        flags.push('NEVER UP (aura ID/name wrong, or on: self/enemies wrong?)');
      if (
        w.kind === 'procConsumption' &&
        st.seen &&
        Math.max(0, ...st.extra) === 0
      )
        flags.push('NO PROCS (aura ID/name wrong?)');
      if (
        w.kind === 'cooldownWindow' &&
        st.seen &&
        Math.max(0, ...st.extra) === 0
      )
        flags.push('NO WINDOWS (opener never cast?)');
      if (!st.seen && st.hidden) flags.push('hidden for everyone');
      const name = w.title ?? w.spell?.name ?? w.kind;
      lines.push(
        `  ${(w.section ?? '').padEnd(10).slice(0, 10)} ${w.kind.padEnd(15)} ${name.slice(0, 34).padEnd(34)} seen ${String(st.seen).padStart(3)} hid ${String(st.hidden).padStart(3)}  med ${pct(median(st.values))}  n~${Number.isNaN(median(st.extra)) ? '-' : median(st.extra)}${w.target ? ` aim ${pct(w.target)}` : ''}  ${flags.join('; ')}`,
      );
      flags.forEach((f) => flagsAll.push(`${name}: ${f}`));
    });
    const casters = (r: Set<string>) => r.size;
    const notCovered = [...rep.casts.entries()]
      .filter(([n]) => !covered.has(n.toLowerCase()))
      .sort(
        (a, b) =>
          casters(b[1].raiders) - casters(a[1].raiders) || b[1].n - a[1].n,
      )
      .slice(0, 15)
      .map(
        ([n, c]) =>
          `${n} (${c.id}) ${c.n} casts by ${casters(c.raiders)}/${rep.raiders}`,
      );
    const topAuras = (m: Map<string, { id: number; up: number[] }>) =>
      [...m.entries()]
        .filter(([n]) => !covered.has(n.toLowerCase()))
        .map(([n, x]) => [n, x.id, median(x.up), x.up.length] as const)
        .filter(([, , , c]) => c >= Math.max(1, rep.raiders / 3))
        .sort((a, b) => b[2] - a[2])
        .slice(0, 12)
        .map(([n, id, up, c]) => `${n} (${id}) ${pct(up)} on ${c}`);
    lines.push(`  not covered, cast: ${notCovered.join(' | ')}`);
    lines.push(
      `  not covered, buffs on them: ${topAuras(rep.buffs).join(' | ')}`,
    );
    lines.push(
      `  not covered, their debuffs: ${topAuras(rep.debuffs).join(' | ')}`,
    );
    console.log(lines.join('\n'));
    out[specId] = { raiders: rep.raiders, flags: flagsAll };
  });
const json = arg('json');
if (json) fs.writeFileSync(json, JSON.stringify(out, null, 1));
