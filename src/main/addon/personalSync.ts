/**
 * [RoomFortyRecorder] Wave 6 personal layer: pure helpers for the per-raider
 * reminder edits that travel game -> SavedVariables -> Toolkit -> server and
 * back through `Data.lua`. No Electron or fs imports; the wire shape is pinned
 * by `tools/addon/personal-contract.{json,sv.lua}`.
 */

export type PersonalBucket = {
  /** Epoch ms of the last edit to this bucket. */
  rev: number;
  overrides: Record<string, unknown>;
  custom: unknown[];
};

export type PersonalBuckets = Record<string, PersonalBucket>;

export type PersonalDoc = {
  rev: number;
  owner: string;
  buckets: PersonalBuckets;
};

const BUCKET_KEY = /^\d+-\d+$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

const asOverrides = (v: unknown): Record<string, unknown> => {
  // A Lua empty table parses as `[]`; anything non-object is treated as empty.
  if (isRecord(v)) return { ...v };
  return {};
};

const asCustom = (v: unknown): unknown[] => {
  if (Array.isArray(v)) return [...v];
  if (isRecord(v)) {
    // Sparse / numeric-keyed table: keep entries in key order.
    return Object.keys(v)
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => v[k]);
  }
  return [];
};

/** Legacy buckets (no `rev`): `max(op.at) * 1000`, or `1` when there are no ops. */
const legacyRev = (custom: unknown[]): number => {
  let max = 0;
  for (const op of custom) {
    if (isRecord(op) && typeof op.at === 'number' && Number.isFinite(op.at)) {
      if (op.at > max) max = op.at;
    }
  }
  return max > 0 ? Math.round(max * 1000) : 1;
};

/** Normalize buckets from parsed SavedVariables or server JSON. */
export const normalizeBuckets = (raw: unknown): PersonalBuckets => {
  const out: PersonalBuckets = {};
  if (!isRecord(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (!BUCKET_KEY.test(key)) continue;
    const b = raw[key];
    if (!isRecord(b)) continue;
    const overrides = asOverrides(b.overrides);
    const custom = asCustom(b.custom);
    // Floored like PlanMerge.lua and the server's safe-integer check.
    const rev =
      typeof b.rev === 'number' && Number.isFinite(b.rev) && b.rev >= 1
        ? Math.floor(b.rev)
        : legacyRev(custom);
    out[key] = { rev, overrides, custom };
  }
  return out;
};

/** Per bucket the higher `rev` wins; ties keep `a`. */
export const mergeNewest = (
  a: PersonalBuckets,
  b: PersonalBuckets,
): PersonalBuckets => {
  const out: PersonalBuckets = { ...a };
  for (const key of Object.keys(b)) {
    const cur = out[key];
    if (!cur || b[key].rev > cur.rev) out[key] = b[key];
  }
  return out;
};

/** Read the personal layer out of a parsed `RoomFortyDB`. */
export const extractPersonal = (
  db: Record<string, unknown> | null,
): { owner: string | null; buckets: PersonalBuckets } => {
  if (!db) return { owner: null, buckets: {} };
  const owner =
    typeof db.personalRemindersOwner === 'string' &&
    db.personalRemindersOwner.trim() !== ''
      ? db.personalRemindersOwner.trim()
      : null;
  return { owner, buckets: normalizeBuckets(db.personalReminders) };
};

/** Buckets newer than the server's copy (or missing there). */
export const bucketsToUpload = (
  local: PersonalBuckets,
  server: PersonalBuckets,
): PersonalBuckets => {
  const out: PersonalBuckets = {};
  for (const key of Object.keys(local)) {
    const s = server[key];
    if (!s || local[key].rev > s.rev) out[key] = local[key];
  }
  return out;
};

/**
 * Merge the personal layer of several SavedVariables files. A file stamped for
 * a different owner than `serverOwner` is skipped; unstamped files still count.
 */
export const mergeFiles = (
  files: Array<Record<string, unknown> | null>,
  serverOwner: string | null,
): PersonalBuckets => {
  let merged: PersonalBuckets = {};
  for (const db of files) {
    const { owner, buckets } = extractPersonal(db);
    if (owner && serverOwner && owner !== serverOwner) continue;
    merged = mergeNewest(merged, buckets);
  }
  return merged;
};
