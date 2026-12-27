// [RoomFortyRecorder] Who is who: the people who use the server, their WoW
// characters, the owner's per-person permission overrides, which app version
// and when each was last seen, and when each first signed in (`joinedAt`:
// attendance counts from there). One file: <storage>/members.json.
//
// Presence and app version live in memory and are written at most once a
// minute (and when the updater asks the server to flush; see handleFlush in
// server.mjs): `touch` runs on every authorized request, so it
// writes only a member's first sign-in. Overrides and characters change rarely
// and are written at once.
//
//   GET  /api/guild/:guild/members                      everyone still allowed in
//   GET  /api/guild/:guild/members/me                   the caller's own entry
//   POST /api/guild/:guild/members/me/characters        the app reports its character
//   PUT  /api/guild/:guild/members/:discordId/characters  link / unlink (charactersManage)
//
// Overrides are read by permissions.mjs (`overridesOf`) and edited through
// its owner-only route; this module only stores them.

import { writeJsonSafe, readJsonSafe } from './safe-json.mjs';
import path from 'node:path';
import { mapLimit } from './permissions.mjs';

const MAX_CHARACTERS = 40;
const MAX_PEOPLE = 5000;
const FIELD_MAX = 40;
const GUID = /^Player-(\d{1,6})-([0-9A-Fa-f]{1,16})$/;
const DISCORD_ID = /^\d{1,25}$/;
const VERSION = /^[0-9][0-9A-Za-z.+-]*$/;
const isVersion = (v) => typeof v === 'string' && v.length <= 32 && VERSION.test(v);
/** `none`: the Toolkit looked and no WoW addon is installed. */
const isAddonVersion = (v) => v === 'none' || isVersion(v);
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const CAP_KEY = /^[A-Za-z][A-Za-z0-9]{0,39}$/;

/** `lower(name)-lower(realm)`, the realm without spaces and apostrophes. */
export const characterKey = (name, realm) => {
  const n = String(name).toLowerCase();
  const r = String(realm ?? '').toLowerCase().replace(/[\s'’`]/g, '');
  return r ? `${n}-${r}` : n;
};

const text = (value, max = FIELD_MAX) => {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  if (!t || t.length > max || CONTROL.test(t)) return null;
  return t;
};

// { name, realm, region } -> a clean entry, or { error }.
const parseNameRealm = (input, { realmRequired }) => {
  if (!input || typeof input !== 'object') return { error: 'Expected a character' };
  const name = text(input.name);
  if (!name) return { error: 'A character needs a name of 1 to 40 characters' };
  let realm = '';
  if (input.realm !== undefined && input.realm !== null && input.realm !== '') {
    realm = text(input.realm);
    if (!realm) return { error: 'The realm must be 1 to 40 characters' };
  } else if (realmRequired) {
    return { error: `${name} needs a realm` };
  }
  const region = typeof input.region === 'string' && /^[A-Za-z]{2,4}$/.test(input.region.trim())
    ? input.region.trim().toUpperCase()
    : null;
  return { value: { name, realm, region } };
};

const normalGuid = (guid) => {
  const m = GUID.exec(String(guid ?? '').trim());
  return m ? `Player-${m[1]}-${m[2].toUpperCase()}` : null;
};

const cleanCharacter = (c) => {
  if (!c || typeof c !== 'object') return null;
  const name = text(c.name);
  if (!name) return null;
  const realm = typeof c.realm === 'string' ? c.realm.trim().slice(0, FIELD_MAX) : '';
  return {
    key: characterKey(name, realm),
    guid: normalGuid(c.guid),
    name,
    realm,
    region: typeof c.region === 'string' && /^[A-Za-z]{2,4}$/.test(c.region) ? c.region.toUpperCase() : null,
    source: c.source === 'manual' ? 'manual' : 'auto',
    addedAt: Number.isFinite(c.addedAt) ? c.addedAt : 0,
    addedBy: typeof c.addedBy === 'string' && DISCORD_ID.test(c.addedBy) ? c.addedBy : null,
  };
};

const cleanOverrides = (raw) => {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw).slice(0, 80)) {
    if (CAP_KEY.test(key) && typeof value === 'boolean') out[key] = value;
  }
  return out;
};

class Refused extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * @param {object} options
 * @param {string} options.storage
 * @param {() => number} [options.now] epoch ms
 * @param {(change: {kind: string, discordId?: string}) => void} [options.onChange]
 * @param {{append: (entry: object) => void}} [options.audit]
 * @param {(discordId: string) => boolean} [options.isOnline]
 * @param {() => {discordId: string, userName: string}[]} [options.knownUsers] everyone who has signed in
 * @param {(discordId: string) => Promise<{owner: boolean, rolesKnown: boolean, allowed: boolean, buckets: string[]}>} [options.accessOf]
 * @param {(discordIds: string[]) => Promise<void>} [options.warmMemberRoles] before accessOf for many people: one Discord request for all
 * @param {(req: object, key: string) => Promise<boolean>} [options.can]
 * @param {number} [options.flushMs] longest wait before presence is written
 */
export const createMembers = ({
  storage,
  now = Date.now,
  onChange = () => {},
  audit = { append: () => {} },
  isOnline = () => false,
  knownUsers = () => [],
  accessOf,
  warmMemberRoles = async () => {},
  can = async () => false,
  flushMs = 60 * 1000,
}) => {
  const file = path.join(storage, 'members.json');
  /** @type {Map<string, {userName: string, appVersion: string|null, addonVersion: string|null, lastSeenAt: number|null, joinedAt: number|null, overrides: Record<string, boolean>, characters: object[]}>} */
  const people = new Map();
  // Since when first sign-ins are recorded, and who had signed in by then:
  // they were already here (`joinedAt` 0), also those who haven't opened the
  // app for months and so have no presence on file.
  let joinsSince = null;
  let hereBefore = new Set();
  let dirty = false;
  let lastSaveOk = true;
  let timer = null;
  let unreadable = null;
  let saveQueue = Promise.resolve();
  const stats = { writes: 0 };

  let loaded = null;
  const ready = () => {
    loaded ??= readJsonSafe(file)
      .then(async ({ value }) => {
        const raw = value?.people && typeof value.people === 'object' ? value.people : {};
        for (const [id, p] of Object.entries(raw).slice(0, MAX_PEOPLE)) {
          if (!DISCORD_ID.test(id) || !p || typeof p !== 'object') continue;
          people.set(id, {
            userName: typeof p.userName === 'string' ? p.userName.slice(0, 80) : '',
            appVersion: isVersion(p.appVersion) ? p.appVersion : null,
            addonVersion: isAddonVersion(p.addonVersion) ? p.addonVersion : null,
            lastSeenAt: Number.isFinite(p.lastSeenAt) ? p.lastSeenAt : null,
            joinedAt: Number.isFinite(p.joinedAt) && p.joinedAt >= 0 ? p.joinedAt : null,
            overrides: cleanOverrides(p.overrides),
            characters: (Array.isArray(p.characters) ? p.characters : []).map(cleanCharacter).filter(Boolean).slice(0, MAX_CHARACTERS),
          });
        }
        if (Number.isFinite(value?.joinsSince)) {
          joinsSince = value.joinsSince;
          hereBefore = new Set((Array.isArray(value.hereBefore) ? value.hereBefore : []).filter((id) => DISCORD_ID.test(String(id))));
        } else await startJoins();
      })
      .catch((error) => {
        // Don't start from empty over a file someone could still repair, and
        // don't write over it: this run keeps everything in memory only.
        unreadable = error.message;
        console.warn('[members] Could not read members.json; changes will not be saved:', error.message);
      });
    return loaded;
  };

  const personOf = (id, create = false) => {
    let p = people.get(id);
    if (!p && create && people.size < MAX_PEOPLE) {
      p = { userName: '', appVersion: null, addonVersion: null, lastSeenAt: null, joinedAt: hereBefore.has(id) ? 0 : null, overrides: {}, characters: [] };
      people.set(id, p);
    }
    return p;
  };

  // Once per members.json: whoever has signed in by now was here already.
  // Written at once: a restart before the timer would do this again and take
  // someone who joined in between for one of them.
  async function startJoins() {
    joinsSince = now();
    hereBefore = new Set(knownUsers().map((u) => String(u.discordId)).filter((id) => DISCORD_ID.test(id)));
    for (const [id, p] of people) if (p.lastSeenAt !== null || hereBefore.has(id)) p.joinedAt = 0;
    dirty = true;
    if (!(await write())) schedule();
  }

  // True when what was pending is on disk (or nothing was pending).
  const write = async () => {
    if (unreadable) return false;
    if (!dirty) {
      await saveQueue;
      return lastSaveOk;
    }
    dirty = false;
    const snapshot = JSON.stringify({ version: 1, joinsSince, hereBefore: [...hereBefore], people: Object.fromEntries(people) }, null, 1);
    let ok = true;
    saveQueue = saveQueue
      .then(() => writeJsonSafe(file, snapshot, { backup: true }))
      .then(() => {
        lastSaveOk = true;
        stats.writes += 1;
      })
      .catch((error) => {
        ok = false;
        lastSaveOk = false;
        dirty = true;
        console.warn('[members] Could not save members.json', error?.message || error);
      });
    await saveQueue;
    return ok;
  };

  let mutateLock = Promise.resolve();
  const serialize = (fn) => {
    const run = mutateLock.then(fn);
    mutateLock = run.catch(() => {});
    return run;
  };

  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      write().catch(() => {});
    }, flushMs);
    timer.unref?.();
  };

  /** Write what is pending now (shutdown, or after an owner's change). */
  const flush = async () => {
    await ready();
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    return write();
  };

  const mustSave = async () => {
    if (unreadable) throw new Refused('members.json could not be read, so changes are not saved. See the server log.', 503);
    dirty = true;
    if (await flush()) return;
    // The caller now puts the old values back. Another write (a first sign-in)
    // may have saved the refused ones in between, so write once more after that.
    setImmediate(() => {
      dirty = true;
      schedule();
      write().catch(() => {});
    });
    throw new Refused('Could not save members.json. See the server log.', 500);
  };

  const rowOf = (id, p) => ({
    discordId: id,
    userName: p.userName,
    appVersion: p.appVersion,
    addonVersion: p.addonVersion,
    lastSeenAt: p.lastSeenAt,
    online: Boolean(isOnline(id)),
    overrides: { ...p.overrides },
    characters: p.characters.map((c) => ({ ...c })),
  });

  const touch = (discordId, userName, appVersion, addonVersion) => {
    if (!DISCORD_ID.test(String(discordId ?? ''))) return;
    const p = personOf(discordId, true);
    if (!p) return;
    let changed = p.lastSeenAt === null;
    p.lastSeenAt = now();
    const firstSignIn = p.joinedAt === null;
    if (firstSignIn) p.joinedAt = p.lastSeenAt;
    const name = typeof userName === 'string' ? userName.trim().slice(0, 80) : '';
    if (name && name !== p.userName) {
      p.userName = name;
      changed = true;
    }
    if (isVersion(appVersion) && appVersion !== p.appVersion) {
      p.appVersion = appVersion;
      changed = true;
    }
    // No header (an older Toolkit, or one that hasn't looked yet) keeps the value.
    if (isAddonVersion(addonVersion) && addonVersion !== p.addonVersion) {
      p.addonVersion = addonVersion;
      changed = true;
    }
    dirty = true;
    schedule();
    // A first sign-in happens once and can't be worked out again, so it doesn't
    // wait for the timer (once the file is loaded: before that it would be lost).
    if (firstSignIn && joinsSince !== null) write().catch(() => {});
    if (changed) onChange({ kind: 'members', discordId });
  };

  const get = (id) => {
    const p = people.get(id);
    return p ? rowOf(id, p) : null;
  };
  const all = () => [...people].map(([id, p]) => rowOf(id, p));
  /** Every character of every person: { discordId, userName, name, realm } (read-only; the planner's roster). */
  const allCharacters = () =>
    [...people].flatMap(([id, p]) => p.characters.map((c) => ({ discordId: id, userName: p.userName, name: c.name, realm: c.realm })));
  const charactersOf = (id) => (people.get(id)?.characters ?? []).map((c) => ({ ...c }));
  const publicCharactersOf = (id) =>
    (people.get(id)?.characters ?? []).map(({ guid: _guid, ...rest }) => ({ ...rest }));
  const overridesOf = (id) => ({ ...(people.get(id)?.overrides ?? {}) });

  /** Who has this character: a guid (`Player-…`) or a key (`name-realm`). */
  const ownerOf = (guidOrKey) => {
    const guid = normalGuid(guidOrKey);
    const key = String(guidOrKey ?? '').toLowerCase();
    for (const [id, p] of people) {
      if (p.characters.some((c) => (guid ? c.guid === guid : c.key === key))) return id;
    }
    return null;
  };

  /**
   * From when this member's attendance counts: their first sign-in (epoch ms),
   * 0 when they were here before sign-ins were recorded, or null when they
   * have never signed in. 0 for everyone when members.json couldn't be read:
   * nobody loses nights over a damaged file.
   */
  const joinedAt = (id) => (unreadable || hereBefore.has(id) ? 0 : (people.get(id)?.joinedAt ?? null));

  const known = (id) => people.has(id) || knownUsers().some((u) => u.discordId === id);
  const nameOf = (id) => people.get(id)?.userName || knownUsers().find((u) => u.discordId === id)?.userName || '';
  /** Name and realm as shown ("Puzzlebox", "Zul'jin"): the audit keeps them, since an unlinked key can't be looked up later. */
  const shown = (c) => ({ name: c.name, realm: c.realm });

  const setOverrides = (discordId, patch) => serialize(async () => {
    await ready();
    if (!DISCORD_ID.test(String(discordId))) throw new Refused('Unknown member');
    const p = personOf(discordId, true);
    if (!p) throw new Refused('Too many members', 503);
    const before = { ...p.overrides };
    for (const [key, value] of Object.entries(patch ?? {})) {
      if (!CAP_KEY.test(key)) throw new Refused('Unknown capability');
      if (value === null) delete p.overrides[key];
      else if (typeof value === 'boolean') p.overrides[key] = value;
      else throw new Refused('Overrides are true, false or null');
    }
    try {
      await mustSave();
    } catch (error) {
      p.overrides = before;
      throw error;
    }
    return { ...p.overrides };
  });

  /** Drop every per-person override (someone taken off the members list). */
  const clearOverrides = (discordId) => serialize(async () => {
    await ready();
    const p = people.get(String(discordId));
    if (!p || !Object.keys(p.overrides).length) return {};
    const before = p.overrides;
    p.overrides = {};
    try {
      await mustSave();
    } catch (error) {
      p.overrides = before;
      throw error;
    }
    return {};
  });

  // ---- Characters --------------------------------------------------------------

  const dropOldestAuto = (p, keep) => {
    let oldest = -1;
    p.characters.forEach((c, i) => {
      if (c.source === 'auto' && c !== keep && (oldest < 0 || c.addedAt < p.characters[oldest].addedAt)) oldest = i;
    });
    if (oldest < 0) return false;
    p.characters.splice(oldest, 1);
    return true;
  };

  const undoer = () => {
    const before = new Map();
    return {
      snap: (pid) => {
        const q = people.get(pid);
        if (q && !before.has(pid)) before.set(pid, structuredClone(q.characters));
      },
      restore: () => before.forEach((chars, pid) => people.has(pid) && (people.get(pid).characters = chars)),
    };
  };

  const findByGuid = (guid) => {
    for (const [id, p] of people) {
      const c = p.characters.find((entry) => entry.guid === guid);
      if (c) return { id, p, c };
    }
    return null;
  };

  const findKeyHolder = (key, exceptId) => {
    for (const [id, p] of people) {
      if (id === exceptId) continue;
      const c = p.characters.find((entry) => entry.key === key);
      if (c) return { id, p, c };
    }
    return null;
  };

  const REFUSED_COOLDOWN_MS = 60 * 60 * 1000;
  const MAX_REFUSED_LOG = 500;
  const refusedAt = new Map();

  const recordRefusal = (reporterId, reporterName, holderId, key, character, reason, at) => {
    const rkey = `${reporterId}\n${holderId}\n${key}`;
    const prev = refusedAt.get(rkey);
    if (prev !== undefined && at - prev < REFUSED_COOLDOWN_MS) return;
    if (refusedAt.size >= MAX_REFUSED_LOG) refusedAt.delete(refusedAt.keys().next().value);
    refusedAt.set(rkey, at);
    console.warn(`[members] Refused character claim ${key} by ${reporterId} (held by ${holderId}, ${reason})`);
    audit.append({
      at,
      by: reporterId,
      byName: String(reporterName ?? ''),
      action: 'characters.refused',
      target: reporterId,
      detail: { key, character, holder: holderId, holderName: nameOf(holderId), reason },
    });
  };

  /**
   * The app reports the character it recorded (`body` is { guid, name,
   * realm?, region? }). Idempotent by guid. Once a character (guid or
   * name+realm) is claimed by a member, it stays locked to that Discord ID;
   * only an admin can reassign it via setCharacters.
   * -> { linked: true, character } | { linked: false, reason }
   */
  const reportCharacter = (person, body) => serialize(async () => {
    await ready();
    const id = String(person?.discordId ?? '');
    if (!DISCORD_ID.test(id)) throw new Refused('Unknown member');
    const guid = normalGuid(body?.guid);
    if (!guid) throw new Refused('A character guid looks like Player-1234-0ABCDEF1');
    const parsed = parseNameRealm(body, { realmRequired: false });
    if (parsed.error) throw new Refused(parsed.error);
    const { name, realm, region } = parsed.value;
    const key = characterKey(name, realm);
    const p = personOf(id, true);
    if (!p) throw new Refused('Too many members', 503);
    const at = now();

    // Only the people this change touches are put back if it fails.
    const { snap, restore } = undoer();
    snap(id);
    const bail = (answer) => {
      restore();
      return answer;
    };
    const refuseClaim = (holderId, source) => {
      const reason = source === 'manual' ? 'manual' : 'claimed';
      recordRefusal(id, person?.userName, holderId, key, { name, realm }, reason, at);
      return bail({ linked: false, reason });
    };
    const changedIds = new Set();
    const audits = [];
    let result;
    try {
      const hit = findByGuid(guid);
      if (hit && hit.id !== id) {
        return refuseClaim(hit.id, hit.c.source);
      }
      const mine = p.characters.find((c) => c.guid === guid) ?? null;
      if (mine) {
        let keep = mine;
        if (mine.name !== name || mine.realm !== realm || (region && mine.region !== region)) {
          if (mine.key !== key) {
            const other = findKeyHolder(key, id);
            if (other) {
              return refuseClaim(other.id, other.c.source);
            }
          }
          // Renamed or transferred: no two entries on one person share a key.
          const clash = p.characters.find((c) => c !== mine && c.key === key);
          if (clash && clash.source === 'manual' && clash.guid === null) {
            clash.guid = guid; // the hand-made entry takes the guid; the old one goes
            p.characters = p.characters.filter((c) => c !== mine);
            keep = clash;
          } else if (clash && clash.source === 'manual') {
            return bail({ linked: false, reason: 'manual' });
          } else {
            if (clash) p.characters = p.characters.filter((c) => c !== clash);
            Object.assign(mine, { name, realm, key, ...(region ? { region } : {}) });
          }
          changedIds.add(id);
        }
        result = { linked: true, character: { ...keep } };
      } else {
        // The same name and realm on this person without a guid yet (a manual
        // entry gets its guid, and stays manual), or another guid.
        const same = p.characters.find((c) => c.key === key);
        if (same && same.guid === null) {
          same.guid = guid;
          if (region) same.region = region;
          changedIds.add(id);
          result = { linked: true, character: { ...same } };
        } else if (same && same.source === 'manual') {
          return bail({ linked: false, reason: 'manual' });
        } else {
          const other = findKeyHolder(key, id);
          if (other) {
            return refuseClaim(other.id, other.c.source);
          }
          if (same) p.characters = p.characters.filter((c) => c !== same); // a new character with the old one's name
          const entry = { key, guid, name, realm, region, source: 'auto', addedAt: at, addedBy: id };
          p.characters.push(entry);
          while (p.characters.length > MAX_CHARACTERS && dropOldestAuto(p, entry)) { /* make room */ }
          if (p.characters.length > MAX_CHARACTERS) return bail({ linked: false, reason: 'full' });
          changedIds.add(id);
          result = { linked: true, character: { ...entry } };
        }
      }
      if (changedIds.size) await mustSave();
    } catch (error) {
      restore();
      throw error;
    }
    for (const entry of audits) audit.append({ at, by: id, byName: String(person.userName ?? ''), ...entry });
    for (const changed of changedIds) onChange({ kind: 'characters', discordId: changed });
    return result;
  });

  /**
   * `actor` links or unlinks characters for `discordId`:
   * body { add?: [{name, realm, region?}], remove?: [key] } -> the person's characters.
   */
  const setCharacters = (actor, discordId, body) => serialize(async () => {
    await ready();
    if (!DISCORD_ID.test(String(discordId))) throw new Refused('Unknown member');
    if (!known(discordId)) throw new Refused('Unknown member');
    const add = body?.add === undefined ? [] : body.add;
    const remove = body?.remove === undefined ? [] : body.remove;
    if (!Array.isArray(add) || !Array.isArray(remove)) throw new Refused('Expected { add, remove } lists');
    if (add.length > 20 || remove.length > MAX_CHARACTERS) throw new Refused('Too many characters in one request');
    const wanted = add.map((entry) => {
      const parsed = parseNameRealm(entry, { realmRequired: true });
      if (parsed.error) throw new Refused(parsed.error);
      return parsed.value;
    });
    const removeKeys = remove.map((k) => {
      if (typeof k !== 'string' || !k || k.length > 100) throw new Refused('A character key is text');
      return k.toLowerCase();
    });

    const target = personOf(discordId, true);
    if (!target) throw new Refused('Too many members', 503);
    const by = String(actor?.discordId ?? '') || null;
    const byName = String(actor?.userName ?? '');
    const at = now();
    // Only the people this change touches are put back if it fails.
    const { snap, restore } = undoer();
    snap(discordId);
    const audits = [];
    const changedIds = new Set([discordId]);
    try {
      const removed = [];
      for (const key of removeKeys) {
        const gone = target.characters.find((c) => c.key === key);
        if (!gone) continue;
        target.characters = target.characters.filter((c) => c.key !== key);
        removed.push(gone);
      }
      const added = [];
      const targetName = nameOf(discordId);
      for (const { name, realm, region } of wanted) {
        const key = characterKey(name, realm);
        const mine = target.characters.find((c) => c.key === key);
        if (mine) {
          if (mine.source !== 'manual') {
            mine.source = 'manual';
            mine.addedBy = by;
            added.push(mine);
          }
          if (region && mine.region !== region) mine.region = region;
          continue;
        }
        // Someone else already has it: an auto link moves, a manual one stays.
        // Drop the old holder's guid so a wrong or forged guid does not lock
        // out the real player's next self-report.
        const guid = null;
        for (const [pid, q] of people) {
          if (pid === discordId) continue;
          const theirs = q.characters.find((c) => c.key === key);
          if (!theirs) continue;
          if (theirs.source === 'manual') {
            throw new Refused(`${name} is already linked to ${nameOf(pid) || 'another member'} by hand; remove it there first`);
          }
          snap(pid);
          q.characters = q.characters.filter((c) => c !== theirs);
          changedIds.add(pid);
          audits.push({
            action: 'characters.remove',
            target: pid,
            detail: {
              keys: [key],
              characters: [shown(theirs)],
              targetName: nameOf(pid),
              movedTo: discordId,
              movedToName: targetName,
            },
          });
        }
        const entry = { key, guid, name, realm, region, source: 'manual', addedAt: at, addedBy: by };
        target.characters.push(entry);
        while (target.characters.length > MAX_CHARACTERS && dropOldestAuto(target, entry)) { /* make room */ }
        if (target.characters.length > MAX_CHARACTERS) throw new Refused(`A person can have at most ${MAX_CHARACTERS} characters`);
        added.push(entry);
      }
      const detail = (list) => ({ keys: list.map((c) => c.key), characters: list.map(shown), targetName });
      if (added.length) audits.push({ action: 'characters.add', target: discordId, detail: detail(added) });
      if (removed.length) audits.push({ action: 'characters.remove', target: discordId, detail: detail(removed) });
      if (audits.length) await mustSave();
    } catch (error) {
      restore();
      throw error;
    }
    for (const entry of audits) audit.append({ at, by, byName, ...entry });
    if (audits.length) for (const changed of changedIds) onChange({ kind: 'characters', discordId: changed });
    return { characters: charactersOf(discordId) };
  });

  // ---- Routes ------------------------------------------------------------------

  const listEveryone = async () => {
    const byId = new Map(knownUsers().map((u) => [u.discordId, u.userName]));
    for (const [id, p] of people) if (!byId.has(id) || p.userName) byId.set(id, p.userName || byId.get(id) || '');
    const ids = [...byId.keys()];
    // Discord gets 8 s in all: the member list first, then one lookup per
    // person still unknown.
    const started = Date.now();
    if (accessOf) await warmMemberRoles(ids);
    const left = Math.max(3000, 8000 - (Date.now() - started));
    const access = accessOf ? await mapLimit(ids, 8, (id) => accessOf(id), left) : [];
    const out = [];
    ids.forEach((id, i) => {
      const a = access[i];
      // Allowed in, or roles unknown right now (Discord down): listed. Left or unmapped: not.
      if (a && a.rolesKnown && !a.owner && !a.allowed) return;
      out.push({
        discordId: id,
        userName: byId.get(id) ?? '',
        buckets: a?.rolesKnown ? a.buckets : [],
        characters: publicCharactersOf(id),
      });
    });
    return out.sort((a, b) => a.userName.localeCompare(b.userName) || (a.discordId < b.discordId ? -1 : 1));
  };

  // The caller's own entry, in the same shape as one entry of the list, even
  // when they aren't in it (left the server, or never signed in with a name).
  const entryOfMe = async (person) => {
    const a = accessOf ? (await mapLimit([person.discordId], 1, (id) => accessOf(id), 8000))[0] : null;
    return {
      discordId: person.discordId,
      userName:
        people.get(person.discordId)?.userName ||
        knownUsers().find((u) => u.discordId === person.discordId)?.userName ||
        person.userName ||
        '',
      buckets: a?.rolesKnown ? a.buckets : [],
      characters: publicCharactersOf(person.discordId),
    };
  };

  const refusal = (error, res, fail) => {
    if (error instanceof Refused) return fail(res, error.status, error.message);
    throw error;
  };

  /** `rest` is what follows /members in the path. */
  const handle = async (req, res, rest, { readBody, json, fail }) => {
    await ready();
    const person = { discordId: req.cloudUserId, userName: req.cloudUserName };
    const bodyOf = async (max) => {
      try {
        return await readBody(req, max);
      } catch {
        fail(res, 400, 'Invalid request body');
        return undefined;
      }
    };
    try {
      if (rest.length === 0 && req.method === 'GET') {
        return json(res, 200, { members: await listEveryone() });
      }
      if (rest.length === 1 && rest[0] === 'me' && req.method === 'GET') {
        return json(res, 200, await entryOfMe(person));
      }
      if (rest.length === 2 && rest[0] === 'me' && rest[1] === 'characters' && req.method === 'POST') {
        const body = await bodyOf(4 * 1024);
        if (body === undefined) return undefined;
        return json(res, 200, await reportCharacter(person, body));
      }
      if (rest.length === 2 && rest[1] === 'characters' && rest[0] !== 'me' && req.method === 'PUT') {
        if (!(await can(req, 'charactersManage'))) return fail(res, 403, 'Your Discord role cannot link characters');
        const body = await bodyOf(16 * 1024);
        if (body === undefined) return undefined;
        return json(res, 200, await setCharacters(person, rest[0], body));
      }
    } catch (error) {
      return refusal(error, res, fail);
    }
    return fail(res, 404, 'Not found');
  };

  const close = async () => {
    await flush();
  };

  return {
    ready,
    touch,
    get,
    all,
    charactersOf,
    allCharacters,
    overridesOf,
    ownerOf,
    joinedAt,
    reportCharacter,
    setCharacters,
    setOverrides,
    clearOverrides,
    flush,
    close,
    handle,
    stats,
  };
};
