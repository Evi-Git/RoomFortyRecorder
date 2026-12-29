// [RoomFortyRecorder] Timer lengths: which boss timer is which spell, and which
// timers tell that a phase started (pure; no file system, no network).
//
// The game hides a boss timer's ability, but not its length. A pull's timers
// (from the addon) are compared with the boss casts of the same pull (from the
// combat log, boss-timeline.mjs). Docs: docs/AddonSync.md, "Timer lengths: server".

/** A cast this close to the moment a timer ended may be its spell. */
const CAST_WINDOW = 1.5;
/** A winner's casts sit this close to its usual offset from the timer's end. */
const STEADY = 0.5;
/** Two lengths this close are one; a chain of them spans at most twice that. */
const SAME_LENGTH = 0.06;
/** Timers this close together arrived as one batch. */
const BATCH = 0.3;
/** A phase's batch is at most this far from the log's phase start. */
const PHASE_REACH = 4;
/** `how` of a timer that ended in a cast. */
const CAST = 1;
/** Right at least this often. */
const SURE = 0.9;
const EPS = 1e-6;

export const MAX_ROWS = 200;

const round = (value, places = 2) => Math.round(value * 10 ** places) / 10 ** places;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

// ---- Phase numbers (port of NumberPhases, assets/addon/RoomForty/EncounterBus.lua) ----

const isIntermission = (phase) =>
  typeof phase.intermission === 'boolean' ? phase.intermission : String(phase.label ?? '').toLowerCase().includes('intermission');

/**
 * The saved phases in time order, each with `stage` as the addon's clock counts:
 * 1, 2, 2.5 (an intermission), 3. A second intermission in a row is 1.75.
 */
export const numberPhases = (phases) => {
  const order = (Array.isArray(phases) ? phases : [])
    .filter((p) => p && typeof p.n === 'number' && typeof p.t === 'number')
    .map((p) => ({ ...p }))
    .sort((a, b) => a.t - b.t || a.n - b.n);
  let last = 0;
  order.forEach((phase, i) => {
    const whole = Math.floor(last) + 1;
    last = i > 0 && isIntermission(phase) ? (last + whole) / 2 : whole;
    phase.stage = last;
  });
  return order;
};

// ---- Preparing a pull --------------------------------------------------------

/** Lengths that are the same, as one number: rounded to 0.05, neighbours merged. */
const lengthClusters = (pulls) => {
  const values = pulls.flatMap((p) => p.timers.map((t) => round(Math.round(t[1] * 20) / 20))).sort((a, b) => a - b);
  const clusters = [];
  for (const v of values) {
    const c = clusters.at(-1);
    if (c && v - c.at(-1) <= SAME_LENGTH + EPS && v - c[0] <= SAME_LENGTH * 2 + EPS) c.push(v);
    else clusters.push([v]);
  }
  const of = new Map();
  for (const c of clusters) {
    const name = round(median(c));
    for (const v of c) of.set(v, name);
  }
  return (duration) => of.get(round(Math.round(duration * 20) / 20));
};

const batchesOf = (timers) => {
  const out = [];
  for (const timer of [...timers].sort((a, b) => a.at - b.at)) {
    const batch = out.at(-1);
    if (batch && timer.at - batch.at <= BATCH + EPS) batch.timers.push(timer);
    else out.push({ at: timer.at, timers: [timer] });
  }
  for (const batch of out) batch.lengths = new Set(batch.timers.map((t) => t.length));
  return out;
};

/** The casts near `at`, as `spell|kind` -> their offsets from it, nearest first. */
const candidatesAt = (casts, at) => {
  let lo = 0;
  let hi = casts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (casts[mid].t < at - CAST_WINDOW - EPS) lo = mid + 1;
    else hi = mid;
  }
  const out = new Map();
  for (let i = lo; i < casts.length && casts[i].t <= at + CAST_WINDOW + EPS; i += 1) {
    const { spellId, name, kind, t } = casts[i];
    const key = `${spellId}|${kind}`;
    if (!out.has(key)) out.set(key, { spellId, name, offsets: [] });
    out.get(key).offsets.push(t - at);
  }
  for (const c of out.values()) c.offsets.sort((a, b) => Math.abs(a) - Math.abs(b));
  return out;
};

/** One pull with its timers given a length and a stage, and its phase batches. */
const prepare = (pull, lengthOf) => {
  const casts = [...pull.casts].sort((a, b) => a.t - b.t);
  const phases = numberPhases(pull.phases);
  const stageAt = (at) => {
    let stage = 1;
    for (const p of phases) if (p.t <= at + EPS) stage = p.stage;
    return stage;
  };
  const timers = pull.timers.map(([at, duration, ended, how]) => ({ at, ended, how, length: lengthOf(duration), stage: stageAt(at) }));
  const batches = batchesOf(timers);
  const arrivals = new Map(); // stage -> the batch that came with that phase's start
  for (const phase of phases.slice(1)) {
    const near = batches
      .filter((b) => Math.abs(b.at - phase.t) <= PHASE_REACH + EPS)
      .sort((a, b) => Math.abs(a.at - phase.t) - Math.abs(b.at - phase.t));
    if (!near.length) continue;
    arrivals.set(phase.stage, near[0]);
    // The log's phase time is a second or so off at times: what arrives with
    // the phase belongs to it, as it will on the addon's clock.
    for (const timer of near[0].timers) timer.stage = phase.stage;
  }
  return { seconds: pull.seconds, casts, phases, timers, batches, arrivals };
};

// ---- Lengths -----------------------------------------------------------------

/** The spell that explains these timers best; null when none, or on a tie. */
const winnerOf = (occurrences) => {
  const offsets = new Map(); // `spell|kind` -> { spellId, name, list: nearest offset per timer }
  for (const o of occurrences) {
    for (const [key, c] of o.candidates) {
      if (!offsets.has(key)) offsets.set(key, { spellId: c.spellId, name: c.name, list: [] });
      offsets.get(key).list.push(c.offsets[0]);
    }
  }
  // One ability can be logged as a start and a cast, and under two spell ids of
  // one name: the steadiest of those counts, then the closest, then the lower id.
  const spells = new Map();
  for (const [key, { spellId, name, list }] of offsets) {
    const ability = name ? name.toLowerCase() : spellId;
    const usual = median(list);
    const hits = occurrences.filter((o) => explains(o, key, usual)).length;
    const best = spells.get(ability);
    const closer = best ? Math.abs(best.usual) - Math.abs(usual) : 0;
    if (!best || hits > best.hits || (hits === best.hits && (closer > EPS || (closer > -EPS && spellId < best.spellId)))) {
      spells.set(ability, { ability, spellId, key, usual, hits });
    }
  }
  const [first, second] = [...spells.values()].sort((a, b) => b.hits - a.hits);
  if (!first || !first.hits || second?.hits === first.hits) return null;
  return first;
};

const explains = (occurrence, key, usual) => Boolean(occurrence.candidates.get(key)?.offsets.some((d) => Math.abs(d - usual) <= STEADY + EPS));

/** [duration, spellId, stage, seen, right, sure] from one group of timers. */
const rowOf = (length, stage, occurrences, winner) => {
  const from = new Set(occurrences.map((o) => o.pull));
  const seen = occurrences.length;
  if (from.size < 2) return [length, winner.spellId, stage, seen, winner.hits, 0];
  let right = 0;
  for (const pull of from) {
    // Checked against a winner that never saw this pull.
    const other = winnerOf(occurrences.filter((o) => o.pull !== pull));
    if (other?.ability !== winner.ability) continue;
    right += occurrences.filter((o) => o.pull === pull && explains(o, other.key, other.usual)).length;
  }
  return [length, winner.spellId, stage, seen, right, seen >= 3 && right / seen >= SURE - EPS ? 1 : 0];
};

const learnLengths = (pulls) => {
  const groups = new Map(); // length -> occurrences of timers that ended in a cast
  pulls.forEach((pull, i) => {
    for (const timer of pull.timers) {
      if (timer.how !== CAST) continue;
      if (!groups.has(timer.length)) groups.set(timer.length, []);
      groups.get(timer.length).push({ pull: i, stage: timer.stage, candidates: candidatesAt(pull.casts, timer.ended) });
    }
  });
  const rows = [];
  for (const [length, all] of groups) {
    const stages = [...new Set(all.map((o) => o.stage))].map((stage) => {
      const occurrences = all.filter((o) => o.stage === stage);
      const winner = winnerOf(occurrences);
      return { winner, hits: winner ? winner.hits / occurrences.length : 0, row: winner && rowOf(length, stage, occurrences, winner) };
    });
    // Any phase (0) only once two phases are sure of the same spell by
    // themselves and no phase speaks against it: a chance hit in a phase hardly
    // seen must not make that phase, or one never seen, sure.
    const { ability } = stages[0].winner ?? {};
    const agreed = stages.filter((s) => s.row?.[5] === 1).length >= 2 && stages.every((s) => s.winner?.ability === ability && s.hits >= SURE - EPS);
    const whole = agreed ? winnerOf(all) : null;
    const any = whole && whole.ability === ability ? rowOf(length, 0, all, whole) : null;
    // Its casts may come at another moment in each phase: then both rows stay.
    if (any?.[5] === 1) rows.push(any);
    else for (const s of stages) if (s.row) rows.push(s.row);
  }
  return rows.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
};

// ---- Phases ------------------------------------------------------------------

const holds = (batch, lengths) => lengths.every((l) => batch.lengths.has(l));

/** [stage, [durations], seen, sure] for each phase after the first. */
const learnPhases = (pulls) => {
  const stages = [...new Set(pulls.flatMap((p) => [...p.arrivals.keys()]))].sort((a, b) => a - b);
  const rows = [];
  for (const stage of stages) {
    const batches = pulls.map((p) => p.arrivals.get(stage)).filter(Boolean);
    const lengths = [...batches[0].lengths].filter((l) => batches.every((b) => b.lengths.has(l))).sort((a, b) => a - b);
    if (!lengths.length) continue;
    // Pulls that got far enough to have shown it, whether they did or not.
    const reached = pulls.filter((p) => p.arrivals.has(stage) || p.phases.some((ph) => ph.stage === stage && p.seconds >= ph.t + PHASE_REACH)).length;
    // The addon only takes a stage above its own, so only earlier moments matter.
    const elsewhere = pulls.some((p) => {
      const own = p.arrivals.get(stage);
      const start = p.phases.find((ph) => ph.stage === stage)?.t;
      const before = own?.at ?? (start === undefined ? Infinity : start - PHASE_REACH);
      return p.batches.some((b) => b.at < before && holds(b, lengths));
    });
    const sure = batches.length >= 2 && batches.length / reached >= SURE - EPS && !elsewhere;
    rows.push([stage, lengths, batches.length, sure ? 1 : 0]);
  }
  return rows;
};

/**
 * What the pulls of one boss and difficulty teach.
 * @param {Array<{ seconds: number, timers: number[][], casts: object[], phases: object[] }>} pulls
 *   timers: [at, duration, ended, how]; casts (with their ability's name) and
 *   phases: the saved timeline's
 * @returns {{ pulls: number, lengths: Array, phases: Array }}
 */
export const learnTimers = (pulls) => {
  const lengthOf = lengthClusters(pulls);
  const ready = pulls.map((p) => prepare(p, lengthOf));
  return { pulls: pulls.length, lengths: learnLengths(ready).slice(0, MAX_ROWS), phases: learnPhases(ready).slice(0, MAX_ROWS) };
};

const isCount = (v) => Number.isInteger(v) && v >= 0;
const isLength = (v) => Number.isFinite(v) && v > 0 && v <= 900;
const isStage = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
const isFlag = (v) => v === 0 || v === 1;

/** Whether an entry of the bundle's `timerLengths` has the shape the addon reads. */
export const validEntry = (entry) =>
  Boolean(entry) &&
  isCount(entry.pulls) &&
  Array.isArray(entry.lengths) &&
  entry.lengths.length <= MAX_ROWS &&
  entry.lengths.every(
    (r) =>
      Array.isArray(r) && r.length === 6 && isLength(r[0]) && Number.isInteger(r[1]) && r[1] > 0 && isStage(r[2]) && isCount(r[3]) && isCount(r[4]) && r[4] <= r[3] && isFlag(r[5]),
  ) &&
  Array.isArray(entry.phases) &&
  entry.phases.length <= MAX_ROWS &&
  entry.phases.every((r) => Array.isArray(r) && r.length === 4 && isStage(r[0]) && Array.isArray(r[1]) && r[1].length > 0 && r[1].every(isLength) && isCount(r[2]) && isFlag(r[3]));
