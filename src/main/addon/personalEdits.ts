/**
 * [RoomFortyRecorder] Wave 6 personal layer b: pure helpers behind the Toolkit's
 * "My personal edits" view. Labels edits from the boss's current plan in the
 * last synced bundle (orphans are computed on read, never stored) and builds
 * the bucket changes for dismiss / clear. No Electron or fs imports.
 */
import type {
  AddonBundle,
  PersonalBossView,
  PersonalCustomView,
  PersonalEditsView,
  PersonalOverrideFields,
  PersonalOverrideView,
} from './types';
import type { PersonalBucket, PersonalBuckets } from './personalSync';

export type PlanLine = {
  kind: 'cd' | 'note';
  label: string | null;
  spellId: number | null;
  itemId: number | null;
  who: string | null;
  audience: string | null;
  t: number | null;
  timer: 'pull' | 'phase' | null;
  ph: number | null;
};

/** bossKey (`<encounterId>-<difficultyId>`) -> reminderId (`cd:<id>` / `note:<id>`) -> line. */
export type PlanIndex = Record<string, Record<string, PlanLine>>;

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const trimmed = (v: unknown): string | null => {
  const s = str(v)?.trim();
  return s || null;
};

/** Phase timers show the time into the phase (`pt`); pull timers `t`. */
const timing = (e: Rec): Pick<PlanLine, 't' | 'timer' | 'ph'> => {
  if (e.timer === 'phase') {
    return { t: num(e.pt) ?? num(e.t), timer: 'phase', ph: num(e.ph) };
  }
  return { t: num(e.t), timer: e.timer === 'pull' ? 'pull' : null, ph: null };
};

/**
 * Who a plan note (`NoteWho`) is for. `row:<id>` is one player: its row's name
 * (only the bundle has the rows). Every other token (`all`, `healer`,
 * `class:PALADIN`, `spec:105`, `g1`…) is a group, kept apart so a row named
 * like a token can't read as one. A note with no `who` is for everyone.
 */
const noteWho = (
  who: unknown,
  rows: Rec,
): Pick<PlanLine, 'who' | 'audience'> => {
  const token = trimmed(who);
  if (!token) return { who: null, audience: 'all' };
  if (!token.startsWith('row:')) return { who: null, audience: token };
  const id = token.slice(4);
  const row = Object.prototype.hasOwnProperty.call(rows, id) ? rows[id] : null;
  return {
    who: (isRec(row) && trimmed(row.name)) || 'A raider',
    audience: null,
  };
};

/** Mirrors PlanMerge.lua `SelectActivePlan`: current week first, highest planRev. */
export const buildPlanIndex = (bundle: AddonBundle): PlanIndex => {
  const best = new Map<string, { plan: Rec; current: boolean; rev: number }>();
  const plans = Array.isArray(bundle.plans) ? bundle.plans : [];
  for (const p of plans) {
    if (!isRec(p)) continue;
    const enc = num(p.encounterId);
    const diff = num(p.difficultyId);
    if (enc === null || diff === null) continue;
    const key = `${enc}-${diff}`;
    const cand = {
      plan: p,
      current: p.week === bundle.week,
      rev: num(p.planRev) ?? 0,
    };
    const cur = best.get(key);
    if (
      !cur ||
      (cand.current && !cur.current) ||
      (cand.current === cur.current && cand.rev > cur.rev)
    ) {
      best.set(key, cand);
    }
  }

  const index: PlanIndex = {};
  for (const [key, { plan }] of best) {
    const lines: Record<string, PlanLine> = {};
    const rows = isRec(plan.rows) ? plan.rows : {};
    if (isRec(plan.cds)) {
      for (const [id, cd] of Object.entries(plan.cds)) {
        if (!isRec(cd)) continue;
        const row = typeof cd.row === 'string' ? rows[cd.row] : undefined;
        lines[`cd:${id}`] = {
          kind: 'cd',
          label: trimmed(cd.note),
          // As the planner draws it: showSpellId, then itemId, then spellId.
          spellId: num(cd.showSpellId) ?? num(cd.spellId),
          itemId: num(cd.showSpellId) === null ? num(cd.itemId) : null,
          who: isRec(row) ? trimmed(row.name) : null,
          audience: null,
          ...timing(cd),
        };
      }
    }
    if (isRec(plan.notes)) {
      for (const [id, note] of Object.entries(plan.notes)) {
        const text = isRec(note) ? trimmed(note.text) : null;
        if (!isRec(note) || !text) continue;
        lines[`note:${id}`] = {
          kind: 'note',
          label: text,
          spellId: num(note.spellId),
          itemId: num(note.spellId) === null ? num(note.itemId) : null,
          ...noteWho(note.who, rows),
          ...timing(note),
        };
      }
    }
    index[key] = lines;
  }
  return index;
};

const parseFields = (v: unknown): PersonalOverrideFields => {
  const out: PersonalOverrideFields = {};
  if (!isRec(v)) return out;
  if (typeof v.hidden === 'boolean') out.hidden = v.hidden;
  if (typeof v.muted === 'boolean') out.muted = v.muted;
  const offset = num(v.offset);
  if (offset !== null) out.offset = offset;
  const countdown = num(v.countdown);
  if (countdown !== null) out.countdown = countdown;
  if (typeof v.text === 'string') out.text = v.text;
  if (typeof v.soundName === 'string') out.soundName = v.soundName;
  if (typeof v.ttsText === 'string') out.ttsText = v.ttsText;
  const spellId = num(v.spellId);
  if (spellId !== null) out.spellId = spellId;
  const itemId = num(v.itemId);
  if (itemId !== null) out.itemId = itemId;
  if (typeof v.displayType === 'string') out.displayType = v.displayType;
  if (Array.isArray(v.colors)) out.colored = true;
  const duration = num(v.duration);
  if (duration !== null) out.duration = duration;
  if (typeof v.ttsDisabled === 'boolean') out.ttsDisabled = v.ttsDisabled;
  const ttsTimer = num(v.ttsTimer);
  if (ttsTimer !== null) out.ttsTimer = ttsTimer;
  if (Array.isArray(v.glowUnits))
    out.glowUnits = v.glowUnits.filter((n) => typeof n === 'string');
  if (typeof v.glowOff === 'boolean') out.glowOff = v.glowOff;
  if (typeof v.tag === 'string') out.tag = v.tag;
  return out;
};

const isTombstone = (b: PersonalBucket): boolean =>
  Object.keys(b.overrides).length === 0 && b.custom.length === 0;

const sortKey = (o: PersonalOverrideView): number => o.t ?? Infinity;

const describeBoss = (
  key: string,
  b: PersonalBucket,
  lines: Record<string, PlanLine> | undefined,
): PersonalBossView => {
  const [encounterId, difficultyId] = key.split('-').map(Number);
  const overrides = Object.entries(b.overrides).map(([id, raw]) => {
    const line = lines?.[id];
    const kind = id.startsWith('cd:')
      ? 'cd'
      : id.startsWith('note:')
        ? 'note'
        : 'other';
    return {
      reminderId: id,
      kind,
      orphan: !!lines && !line,
      label: line?.label ?? null,
      spellId: line?.spellId ?? null,
      itemId: line?.itemId ?? null,
      who: line?.who ?? null,
      audience: line?.audience ?? null,
      t: line?.t ?? null,
      timer: line?.timer ?? null,
      ph: line?.ph ?? null,
      fields: parseFields(raw),
    } satisfies PersonalOverrideView;
  });
  overrides.sort(
    (a, z) =>
      sortKey(a) - sortKey(z) || a.reminderId.localeCompare(z.reminderId),
  );
  const custom: PersonalCustomView[] = [];
  for (const raw of b.custom) {
    if (!isRec(raw) || typeof raw.id !== 'string') continue;
    custom.push({
      id: raw.id,
      kind: str(raw.kind) ?? '',
      source: str(raw.source) ?? '',
      text: trimmed(raw.text),
      spellId: num(raw.spellId),
      ...timing(raw),
      at: num(raw.at) ?? 0,
      // Hiding or muting an added or pasted line is stored on the line itself.
      ...(raw.hidden === true && { hidden: true }),
      ...(raw.muted === true && { muted: true }),
    });
  }
  return {
    key,
    encounterId,
    difficultyId,
    rev: b.rev,
    hasPlan: !!lines,
    overrides,
    custom,
  };
};

export const describePersonal = (
  buckets: PersonalBuckets,
  index: PlanIndex | null,
  updatedAt: number | null,
): PersonalEditsView => {
  const bosses = Object.keys(buckets)
    .filter((k) => !isTombstone(buckets[k]))
    .sort((a, z) => {
      const [ae, ad] = a.split('-').map(Number);
      const [ze, zd] = z.split('-').map(Number);
      return ae - ze || ad - zd;
    })
    .map((k) => describeBoss(k, buckets[k], index?.[k]));
  const pasteCount = bosses.reduce(
    (n, b) => n + b.custom.filter((c) => c.source === 'paste').length,
    0,
  );
  return { available: true, bosses, pasteCount, updatedAt };
};

const nextRev = (prev: PersonalBucket, nowMs: number): number =>
  Math.max(nowMs, prev.rev + 1);

const isPaste = (e: unknown): boolean => isRec(e) && e.source === 'paste';

/** Drop one override (`reminderId`) or one custom entry (`customId`); null when nothing changes. */
export const dismissEdit = (
  buckets: PersonalBuckets,
  key: string,
  target: { reminderId?: string; customId?: string },
  nowMs: number,
): PersonalBuckets | null => {
  const { reminderId, customId } = target;
  if ((reminderId === undefined) === (customId === undefined)) return null;
  const prev = buckets[key];
  if (!prev) return null;
  let overrides = prev.overrides;
  let custom = prev.custom;
  if (reminderId !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(overrides, reminderId))
      return null;
    overrides = Object.fromEntries(
      Object.entries(overrides).filter(([id]) => id !== reminderId),
    );
  } else {
    custom = custom.filter((e) => !(isRec(e) && e.id === customId));
    if (custom.length === prev.custom.length) return null;
  }
  return { [key]: { rev: nextRev(prev, nowMs), overrides, custom } };
};

/** Tombstone one boss: an empty newer bucket is how a clear reaches the game. */
export const clearBoss = (
  buckets: PersonalBuckets,
  key: string,
  nowMs: number,
): PersonalBuckets | null => {
  const prev = buckets[key];
  if (!prev || isTombstone(prev)) return null;
  return { [key]: { rev: nextRev(prev, nowMs), overrides: {}, custom: [] } };
};

/** Remove every `source === 'paste'` custom entry from every bucket. */
export const clearPastes = (
  buckets: PersonalBuckets,
  nowMs: number,
): PersonalBuckets | null => {
  const out: PersonalBuckets = {};
  for (const [key, prev] of Object.entries(buckets)) {
    if (!prev.custom.some(isPaste)) continue;
    out[key] = {
      rev: nextRev(prev, nowMs),
      overrides: prev.overrides,
      custom: prev.custom.filter((e) => !isPaste(e)),
    };
  }
  return Object.keys(out).length > 0 ? out : null;
};
