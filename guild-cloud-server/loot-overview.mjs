// [RoomFortyRecorder] The officers' loot overview (wave 5): per player and
// per boss, who ranked what, their sim gains and what they already got.
// Built server-side from wishlists (collab.peek), sims (sims.simsOf),
// ledger (ledger.rowsOf) and the loot table so officers don't subscribe to
// up to 60 wishlist documents.
//
// Contract: docs/Loot.md "Overview".
//
//   GET /loot/overview   (lootEdit)

import {
  CONTENTS,
  COUNCIL_KINDS,
  WISHLIST_TYPE,
  simKey,
} from './loot.mjs';
import { createTierSets, pastRaids } from './tier-sets.mjs';

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, k) => (isPlain(v) && Object.hasOwn(v, k) ? v[k] : undefined);

const STATUS_ORDER = { main: 0, alt: 1, inactive: 2 };
const RAID_CONTENTS = ['raid-myth', 'raid-heroic'];

/** Newest simmedAt per content across all specs/targets of a character. */
const simAgesFor = (charSims) => {
  const out = {};
  for (const c of CONTENTS) out[c] = null;
  if (!isPlain(charSims)) return out;
  for (const rec of Object.values(charSims)) {
    if (!isPlain(rec) || !CONTENTS.includes(rec.content) || !Number.isFinite(rec.simmedAt)) continue;
    if (out[rec.content] === null || rec.simmedAt > out[rec.content]) {
      out[rec.content] = rec.simmedAt;
    }
  }
  return out;
};

/** Pick the ST sim for `(content, specId)` with no silent fallback to other specs. */
const pickRaidSim = (charSims, content, specId) => {
  if (!isPlain(charSims) || !Number.isInteger(specId) || specId <= 0) return null;
  const exact = own(charSims, simKey({ content, specId, targets: 'st' }));
  return isPlain(exact) ? exact : null;
};

/** Every item of the loot table, or null while it isn't complete (then nothing is left out). */
const tableItemIds = (table) => {
  const raids = table?.raids ?? [];
  if (table?.pending !== 0 || raids.some((r) => r.missing)) return null;
  const ids = new Set(raids.flatMap((r) => (r.bosses ?? []).flatMap((b) => (b.items ?? []).map((it) => String(it.id)))));
  return ids.size ? ids : null;
};

/**
 * What a sim says of a drop. A token is simmed as the piece it gives (`pieces`: the
 * class's, by slot); one for any slot counts as its best piece. Two bosses can give
 * the same piece at different item levels, and a sim has one of them: `otherBoss`.
 */
export const simItemOf = (sim, item, bossId, cls, pieces = {}) => {
  const mine = !item.classes?.length || item.classes.includes(cls);
  const given = !item.tokenSlot || !mine ? [] : item.tokenSlot === 'ANY' ? Object.values(pieces) : [pieces[item.tokenSlot]];
  const drop = own(sim?.items, String(item.id));
  if (isPlain(drop)) return drop;
  return given
    .map((id) => own(sim?.items, String(id)))
    // Only simmed as a catalyst version: no number for the piece itself.
    .filter((x) => isPlain(x) && !(x.catalyst && x.gain === 0 && x.pct === 0))
    .map((x) => (x.journalEncounterId && x.journalEncounterId !== bossId ? { ...x, otherBoss: true } : x))
    .reduce((best, x) => (!best || x.gain > best.gain ? x : best), null);
};

export const createLootOverview = (context) => {
  const now = context.now ?? Date.now;
  // Only reads what the sims have found: without a journal it asks for nothing.
  const tierSets = context.dir ? createTierSets({ dir: context.dir, journal: () => null, now }) : null;

  const build = async () => {
    const [team, season, tableData] = await Promise.all([
      context.team(),
      context.currentSeason?.().catch(() => null),
      context.table().catch(() => ({ season: null, raids: [], pending: 0, builtAt: now() })),
    ]);

    const playersMap = isPlain(team?.players) ? team.players : {};
    const charsMap = isPlain(team?.chars) ? team.chars : {};
    const pids = Object.keys(playersMap);
    const cids = Object.keys(charsMap);

    const [simsByCid, ledgerRows, wishDocs] = await Promise.all([
      context.sims?.simsOf ? context.sims.simsOf(cids) : {},
      context.ledger?.rowsOf ? context.ledger.rowsOf(season?.id ?? undefined) : [],
      Promise.all(
        pids.map((pid) =>
          context.collab?.peek
            ? context.collab.peek(WISHLIST_TYPE, pid).then((d) => [pid, d?.data ?? null]).catch(() => [pid, null])
            : [pid, null],
        ),
      ),
    ]);

    const wishByPid = new Map(wishDocs);
    const tier = (await tierSets?.of(tableData?.raids))?.sets ?? {};
    const inTable = tableItemIds(tableData);

    // Index ledger counts per character for the current season.
    const ledgerByCid = new Map(); // cid -> { lootCount, lootByKind, bonusCount, personalCount }
    for (const row of Array.isArray(ledgerRows) ? ledgerRows : []) {
      if (!isPlain(row) || !row.cid) continue;
      let stats = ledgerByCid.get(row.cid);
      if (!stats) {
        stats = { lootCount: 0, lootByKind: {}, bonusCount: 0, personalCount: 0 };
        ledgerByCid.set(row.cid, stats);
      }
      stats.lootByKind[row.kind] = (stats.lootByKind[row.kind] ?? 0) + 1;
      if (COUNCIL_KINDS.includes(row.kind)) stats.lootCount += 1;
      else if (row.kind === 'bonus') stats.bonusCount += 1;
      else if (row.kind === 'personal') stats.personalCount += 1;
    }

    // Group characters under their roster player cards.
    const charsByPid = new Map();
    for (const [cid, c] of Object.entries(charsMap)) {
      if (!isPlain(c) || !c.player || !own(playersMap, c.player)) continue;
      const list = charsByPid.get(c.player) ?? [];
      list.push({ cid, ...c });
      charsByPid.set(c.player, list);
    }

    const players = pids
      .map((pid) => {
        const p = playersMap[pid];
        if (!isPlain(p)) return null;
        const wishData = wishByPid.get(pid);
        const charList = (charsByPid.get(pid) ?? [])
          .sort(
            (a, b) =>
              (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3) ||
              String(a.name || '').localeCompare(String(b.name || '')),
          )
          .map((c) => {
            const wChar = own(wishData?.chars, c.cid);
            const itemsObj = isPlain(wChar?.items) ? wChar.items : {};
            const gotObj = isPlain(wChar?.got) ? wChar.got : {};
            const wantObj = isPlain(wChar?.want) ? wChar.want : {};
            // Left over from before this season (the app's rule, mine/derive.ts oldWishIds).
            const allSims = Object.values(simsByCid[c.cid] ?? {});
            const sims = allSims.filter((sim) => !sim?.old);
            // Any sim placing it in one of this season's raids keeps it current (tier pieces).
            const inRaids = (id) =>
              allSims.some((sim) => (tableData?.raids ?? []).some((r) => r.id === own(sim?.items, id)?.instanceId));
            const isOld = (id) => {
              if (!season || !inTable || inTable.has(id) || sims.some((sim) => own(sim.items, id)) || inRaids(id)) return false;
              const times = [own(itemsObj, id)?.at, own(gotObj, id)].filter(Number.isFinite);
              return times.length > 0 && Math.max(...times) < season.startAt;
            };
            const led = ledgerByCid.get(c.cid) ?? {
              lootCount: 0,
              lootByKind: {},
              bonusCount: 0,
              personalCount: 0,
            };
            return {
              cid: c.cid,
              name: String(c.name || ''),
              realm: String(c.realm || ''),
              class: String(c.class || ''),
              spec: Number(c.spec || 0),
              status: String(c.status || 'main'),
              simAge: simAgesFor(simsByCid[c.cid]),
              rankedCount: Object.keys(itemsObj).filter((id) => !isOld(id)).length,
              gotCount: Object.keys(gotObj).filter((id) => !isOld(id)).length,
              lootCount: led.lootCount,
              lootByKind: led.lootByKind,
              bonusCount: led.bonusCount,
              personalCount: led.personalCount,
              want: wantObj,
            };
          });

        return {
          pid,
          name: String(p.name || ''),
          role: String(p.role || ''),
          order: Number.isFinite(p.order) ? p.order : 9999,
          chars: charList,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

    // Pre-index each character's wishlist and main-spec raid ST sims for fast per-item lookup.
    const charEntries = [];
    for (const player of players) {
      const wishData = wishByPid.get(player.pid);
      for (const ch of player.chars) {
        const wChar = own(wishData?.chars, ch.cid);
        const itemsObj = isPlain(wChar?.items) ? wChar.items : {};
        const gotObj = isPlain(wChar?.got) ? wChar.got : {};
        // Gains come from this season's sims only; `simAge` shows the old ones too.
        const charSims = Object.fromEntries(Object.entries(simsByCid[ch.cid] ?? {}).filter(([, sim]) => !sim?.old));
        const raidSims = {};
        for (const content of RAID_CONTENTS) {
          raidSims[content] = pickRaidSim(charSims, content, ch.spec);
        }
        charEntries.push({ player, ch, itemsObj, gotObj, charSims, raidSims });
      }
    }

    const bosses = [];
    const past = pastRaids(tableData?.raids ?? []);
    for (const raid of tableData?.raids ?? []) {
      for (const boss of raid.bosses ?? []) {
        const items = (boss.items ?? []).map((it) => {
          const itemKey = String(it.id);
          const entries = [];
          for (const { player, ch, itemsObj, gotObj, charSims, raidSims } of charEntries) {
            const wish = own(itemsObj, itemKey);
            const gotAt = own(gotObj, itemKey);
            const wishSpec = Number.isInteger(wish?.spec) && wish.spec > 0 ? wish.spec : null;
            const gains = {};
            let hasPositiveGain = false;
            for (const content of RAID_CONTENTS) {
              const sim =
                wishSpec !== null && wishSpec !== ch.spec
                  ? pickRaidSim(charSims, content, wishSpec)
                  : raidSims[content];
              const simItem = simItemOf(sim, it, boss.journalId, ch.class, past.has(raid.id) ? {} : tier[ch.class]);
              if (simItem) {
                gains[content] = {
                  gain: simItem.gain,
                  pct: simItem.pct,
                  ilvl: simItem.ilvl ?? null,
                  ...(simItem.otherBoss ? { otherBoss: true } : {}),
                };
                if (simItem.gain > 0) hasPositiveGain = true;
              } else {
                gains[content] = null;
              }
            }
            if (!wish && !hasPositiveGain) continue;
            entries.push({
              pid: player.pid,
              playerName: player.name,
              cid: ch.cid,
              charName: ch.name,
              class: ch.class,
              spec: ch.spec,
              rank: wish ? wish.rank : null,
              note: wish ? wish.note : '',
              wishSpec,
              got: gotAt !== undefined,
              gotAt: gotAt ?? null,
              gains,
            });
          }

          entries.sort((a, b) => {
            // Ranked items first (1..5), then unranked positive-sim items; ties by Mythic pct desc.
            const ra = a.rank ?? 99;
            const rb = b.rank ?? 99;
            if (ra !== rb) return ra - rb;
            const pa = a.gains['raid-myth']?.pct ?? a.gains['raid-heroic']?.pct ?? -Infinity;
            const pb = b.gains['raid-myth']?.pct ?? b.gains['raid-heroic']?.pct ?? -Infinity;
            return pb - pa || a.charName.localeCompare(b.charName);
          });

          return {
            id: it.id,
            name: it.name,
            slot: it.slot,
            quality: it.quality,
            icon: it.icon,
            entries,
          };
        });

        bosses.push({
          raidId: raid.id,
          raidName: raid.name,
          journalId: boss.journalId,
          encounterId: boss.encounterId,
          name: boss.name,
          items,
        });
      }
    }

    return {
      season: season ? { id: season.id, label: season.label, startAt: season.startAt, raids: season.raids } : null,
      builtAt: now(),
      players,
      bosses,
    };
  };

  const handle = async (req, res, rest, io) => {
    if ((await io.can?.('lootEdit')) !== true) {
      return io.fail(res, 403, 'Only officers can view the Team loot overview');
    }
    if (rest.length === 0 && req.method === 'GET') {
      try {
        return io.json(res, 200, await build());
      } catch (error) {
        context.log?.(`[loot-overview] ${error?.message || error}`);
        return io.fail(res, 500, 'Could not build the Team loot overview');
      }
    }
    return io.fail(res, 404, 'Unknown API route');
  };

  return { handle, build };
};
