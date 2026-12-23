// Recruiting scores. Shared by the server (tests) and the recruiting web page
// (served as /recruit/score.mjs), so changing weights re-ranks instantly in
// the browser without another crawl.
//
// A candidate looks like:
// {
//   key, name, server, className, spec (most played),
//   guild: { name, realm, worldRank, regionRank },
//   bosses: {
//     "<boss name>": {
//       pulls, kills, earlyDeaths, excusedDeaths, lateDeaths, deathCauses,
//       mechanics: { <id>: { count, pulls, pullsDone, raidAvg, label, assignedShare } },
//       parse: { best, median, kills },          every spec they play, together
//       specs: [{ spec, pulls, percents, parse }] most played first (missing
//                                                 in results from before 1.9.197)
//     }
//   }
// }

export const DEFAULT_WEIGHTS = { parse: 50, deaths: 30, mechanics: 20 };

const mean = (values) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

const stdev = (values) => {
  const m = mean(values);
  if (m === null || values.length < 2) return 0;
  return Math.sqrt(mean(values.map((v) => (v - m) ** 2)));
};

/** A spec has to be played this many counted pulls to list someone under it. */
export const MIN_SPEC_PULLS = 5;

const norm = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** "Death Knight", "Frost" -> "deathknight|frost": tells the two Frosts apart. */
export const specKey = (className, spec) => `${norm(className)}|${norm(spec)}`;

const summarize = (percents) => {
  const sorted = [...percents].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return {
    best: sorted.at(-1) ?? null,
    median: !sorted.length ? null : sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
    kills: sorted.length,
  };
};

/** A boss's specs, most played first. Older results only know one. */
export const bossSpecs = (candidate, boss) =>
  boss.specs || (candidate.spec ? [{ spec: candidate.spec, pulls: boss.pulls || 0, parse: boss.parse || {} }] : []);

/**
 * The specs that count as "plays this", most played first:
 * [{ spec, key, pulls, parse }] over all bosses. Their main spec always
 * counts; another needs MIN_SPEC_PULLS pulls, or to be what they mostly
 * played on a boss, so one odd pull doesn't list them under it.
 */
export const playedSpecs = (candidate) => {
  const out = new Map();
  Object.values(candidate.bosses || {}).forEach((boss) => {
    bossSpecs(candidate, boss).forEach((s, i) => {
      const key = specKey(candidate.className, s.spec);
      const row = out.get(key) || { spec: s.spec, key, pulls: 0, percents: [], main: false };
      row.pulls += s.pulls;
      row.percents.push(...(s.percents || []));
      if (!s.percents && typeof s.parse?.median === 'number') row.percents.push(s.parse.median);
      if (i === 0 && s.pulls > 0) row.main = true;
      out.set(key, row);
    });
  });
  return [...out.values()]
    .filter((s) => s.main || s.pulls >= MIN_SPEC_PULLS)
    .sort((a, b) => b.pulls - a.pulls)
    .map(({ percents, main, ...s }) => ({ ...s, parse: summarize(percents) }));
};

/**
 * The switched-off specs that apply: those with a chip on the current tab (a
 * Set of specKey). The rest stay remembered but change nothing here.
 */
export const specsOffIn = (specsOff, chips) =>
  new Set([...specsOff].filter((key) => chips.has(key)));

/**
 * The specs whose parses count. A class with a spec switched off is being
 * narrowed down: only its specs that have a chip and are on count, so an odd
 * pull or a farm kill on another one can't move the number. Every other class
 * counts all it has. Null (no filter) when nothing is off.
 *
 * @param {object[]} candidates
 * @param {Set<string>} off    from specsOffIn
 * @param {Set<string>} chips  specKeys with a chip on the current tab
 */
export const specsCounted = (candidates, off, chips) => {
  if (!off.size) return null;
  const narrowed = new Set([...off].map((key) => key.split('|')[0]));
  const keys = new Set();
  candidates.forEach((c) => {
    Object.values(c.bosses || {}).forEach((boss) => {
      bossSpecs(c, boss).forEach((s) => {
        const key = specKey(c.className, s.spec);
        if (!narrowed.has(key.split('|')[0]) || (chips.has(key) && !off.has(key))) keys.add(key);
      });
    });
  });
  return keys;
};

/** One boss's parse from the chosen specs only (null `specs` = all of them). */
export const bossParse = (candidate, boss, { parseKind = 'median', specs = null } = {}) => {
  const pick = (parse) => parse?.[parseKind] ?? parse?.best ?? null;
  if (!specs) return pick(boss.parse);
  const all = bossSpecs(candidate, boss);
  const chosen = all.filter((s) => specs.has(specKey(candidate.className, s.spec)));
  // Nothing of theirs is off here: the boss's own parse stands, which is all
  // there is when Warcraft Logs' ranks didn't name a spec.
  if (chosen.length === all.length) return pick(boss.parse);
  if (!chosen.length) return null;
  if (chosen.every((s) => s.percents)) return pick(summarize(chosen.flatMap((s) => s.percents)));
  return pick(chosen[0].parse);
};

/**
 * Raw metrics for one candidate. With `specs` (a Set of specKey), only those
 * specs' parses count; deaths and mechanics are always the whole player's.
 */
export const metricsFor = (candidate, { parseKind = 'median', minMechanicPulls = 5, specs = null } = {}) => {
  const bosses = Object.entries(candidate.bosses || {});
  let pulls = 0;
  let earlyDeaths = 0;
  const parses = [];
  const ratios = [];
  const assigned = [];

  bosses.forEach(([bossName, b]) => {
    pulls += b.pulls || 0;
    earlyDeaths += b.earlyDeaths || 0;
    const p = bossParse(candidate, b, { parseKind, specs });
    if (typeof p === 'number') parses.push(p);
    Object.entries(b.mechanics || {}).forEach(([id, m]) => {
      if (!m || m.pulls < minMechanicPulls) return;
      const rate = m.count / m.pulls;
      if (m.raidAvg > 0) ratios.push(Math.min(rate / m.raidAvg, 3));
      if (m.assignedShare && m.pullsDone / m.pulls >= m.assignedShare) {
        assigned.push(`${m.label || id} (${bossName})`);
      }
    });
  });

  return {
    pulls,
    earlyDeaths,
    deathRate: pulls ? earlyDeaths / pulls : null,
    parse: mean(parses),
    mechanics: mean(ratios),
    assigned,
  };
};

const zScorer = (values) => {
  const present = values.filter((v) => typeof v === 'number');
  const m = mean(present);
  const s = stdev(present);
  return (v) => (typeof v !== 'number' || m === null || s === 0 ? 0 : (v - m) / s);
};

/**
 * Score and rank candidates within their group (e.g. one spec).
 *
 * @param {object[]} candidates
 * @param {object} options
 * @param {{parse:number, deaths:number, mechanics:number}} options.weights
 * @param {number} options.minPulls     hide players with fewer counted pulls
 * @param {'median'|'best'} options.parseKind
 * @param {Set<string>|null} options.specs   specKeys whose parses count (null = all)
 * @returns {object[]} candidates with { metrics, z, score, percentile, reasons }
 */
export const rankCandidates = (candidates, options = {}) => {
  const weights = { ...DEFAULT_WEIGHTS, ...(options.weights || {}) };
  const minPulls = options.minPulls ?? 15;
  const rows = candidates
    .map((c) => ({ ...c, metrics: metricsFor(c, options) }))
    .filter((c) => c.metrics.pulls >= minPulls);

  const zParse = zScorer(rows.map((r) => r.metrics.parse));
  const zDeath = zScorer(rows.map((r) => r.metrics.deathRate));
  const zMech = zScorer(rows.map((r) => r.metrics.mechanics));
  const totalWeight = weights.parse + weights.deaths + weights.mechanics || 1;

  rows.forEach((r) => {
    r.z = {
      parse: zParse(r.metrics.parse),
      // Fewer deaths is better.
      deaths: -zDeath(r.metrics.deathRate),
      mechanics: zMech(r.metrics.mechanics),
    };
    r.score =
      (weights.parse * r.z.parse +
        weights.deaths * r.z.deaths +
        weights.mechanics * r.z.mechanics) /
      totalWeight;
  });

  rows.sort((a, b) => b.score - a.score);
  rows.forEach((r, i) => {
    r.rank = i + 1;
    r.percentile = rows.length > 1 ? Math.round(100 * (1 - i / (rows.length - 1))) : 100;
    r.reasons = reasonsFor(r);
  });
  return rows;
};

const pct = (v) => `${Math.round(v)}`;

/** Short plain-English reasons, strongest first. */
export const reasonsFor = (row) => {
  const out = [];
  const { metrics, z } = row;
  if (z.parse >= 1) out.push(`parses well above the group (${pct(metrics.parse)})`);
  else if (z.parse <= -1) out.push(`parses below the group (${pct(metrics.parse)})`);
  if (z.deaths >= 1) out.push('dies early far less than the group');
  else if (z.deaths <= -1) out.push('dies early more than the group');
  if (metrics.assigned.length) out.push(`on assigned mechanics: ${metrics.assigned.join(', ')}`);
  else if (z.mechanics >= 1) out.push('does more mechanics than their raid');
  return out;
};
