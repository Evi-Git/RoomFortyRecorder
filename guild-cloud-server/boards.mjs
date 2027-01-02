// [RoomFortyRecorder] The strategy board: the `boards` shared document type
// (collab.mjs), the list of guides, the names on them and the map pictures.
//
// One guide per boss and difficulty: doc id `<encounterId>-<difficultyId>`.
// The data, who may do what and the limits are in docs/StrategyBoard.md; the
// values both sides agree on are in tools/board/board-contract.json. The app
// mirrors them in src/renderer/board/model.ts; keep them in step.
//
//   GET  /api/guild/:guild/boards            the guides that exist, the season's bosses
//   GET  /api/guild/:guild/boards/people     roster characters, for the names
//   POST /api/guild/:guild/boards/pic        save a map picture (the image itself)
//   GET  /api/guild/:guild/boards/pic/:name  a map picture

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { characterKey } from './members.mjs';
import { CLASS_OF_SPEC } from './plan-info.mjs';
import { ROSTER_ID, ROSTER_TYPE } from './roster.mjs';
import { writeFileAtomic } from './safe-json.mjs';

/** The collab type name. */
export const BOARD_TYPE = 'boards';

export const LIMITS = {
  pages: 40,
  /** Things on one page; a phase's shared things have the same limit. */
  perPage: 150,
  groups: 40,
  inGroup: 60,
  title: 80,
  phase: 40,
  pageText: 4000,
  itemText: 200,
  label: 40,
  groupName: 30,
  picBytes: 3 * 1024 * 1024,
  maxTime: 1800,
};
/** Pictures kept at most; a picture no guide uses goes after this many days. */
export const MAX_PICS = 1000;
/** Pixels along a side: 3 MB of a flat color could otherwise need gigabytes to draw. */
export const MAX_PIC_SIDE = 4096;
export const PIC_KEEP_DAYS = 30;

export const COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'white', 'gray', 'black'];

const DAY = 86400000;
const DOC_ID = /^([1-9][0-9]{0,7})-(14|15|16|17)$/;
const PAGE_ID = /^p[a-z0-9]{6,20}$/;
const ITEM_ID = /^i[a-z0-9]{6,20}$/;
const GROUP_ID = /^g[a-z0-9]{6,20}$/;
const CHAR_ID = /^h[a-z0-9]{6,20}$/; // roster.mjs
const PIC = /^[a-f0-9]{64}\.(png|jpg|webp)$/;
// eslint-disable-next-line no-control-regex -- the point is to refuse control characters
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
// eslint-disable-next-line no-control-regex -- as above, but text with lines may have \n
const CONTROL_LINES = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;

/** `{ encounterId, difficultyId }` for a guide's doc id, or null. */
export const parseBoardId = (id) => {
  const m = typeof id === 'string' ? DOC_ID.exec(id) : null;
  return m ? { encounterId: Number(m[1]), difficultyId: Number(m[2]) } : null;
};

// ---- Validation -----------------------------------------------------------------

const MSG = {
  notBoard: "That isn't part of a strategy guide",
  shape: "That doesn't look like part of a strategy guide",
  shown: '"Raiders can see this" must be on or off',
  title: `A page title can be at most ${LIMITS.title} characters`,
  phase: `A phase name can be at most ${LIMITS.phase} characters`,
  pos: 'A page position must be a number',
  pageText: `The text of a page can be at most ${LIMITS.pageText} characters`,
  pic: "That isn't a map picture",
  groupName: `A group name must be 1 to ${LIMITS.groupName} characters`,
  color: "That isn't one of the board's colors",
  who: `A group holds at most ${LIMITS.inGroup} raiders, each once`,
  page: 'A thing on the map needs a page',
  place: 'A thing is on one page, or on every page of one phase',
  kind: "The board doesn't know that kind of thing",
  spot: 'That spot is outside the map',
  z: 'The drawing order must be a number',
  cid: 'A raider must be a character from the roster',
  gid: 'Pick a group of this guide',
  icon: 'An icon must be a class, a spec or a role',
  mark: 'A raid marker must be a whole number from 1 to 8',
  text: `Text on the map must be 1 to ${LIMITS.itemText} characters`,
  label: `A label can be at most ${LIMITS.label} characters`,
  size: 'A size must be between 0 and 1 of the map',
  inner: 'The hole of a ring must be 0.1 to 0.95 of it',
  angle: 'A cone must be 5 to 355 degrees wide',
  rot: 'A turn must be 0 to 359 degrees',
  thick: 'A line must be 1 to 4 thick',
  bool: 'That must be true or false',
  time: 'A time must be 0 to 1800 whole seconds',
  notDeletable: "That can't be removed on its own",
};

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, key) => (isPlain(v) && Object.hasOwn(v, key) ? v[key] : undefined);
const str = (v, min, max, control = CONTROL) => typeof v === 'string' && v.length >= min && v.length <= max && !control.test(v);
const num = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const order = (v) => num(v, -1e9, 1e9);
const bool = (v) => typeof v === 'boolean';
const idOf = (pattern) => (v) => typeof v === 'string' && pattern.test(v);
const size = (v) => num(v, 0.005, 1);

const CLASSES = new Set(CLASS_OF_SPEC.values());
const ROLES = ['tank', 'healer', 'melee', 'ranged'];
const iconOk = (v) => {
  const [, type, value] = (typeof v === 'string' && /^(class|spec|role):([A-Za-z0-9]{1,20})$/.exec(v)) || [];
  if (type === 'class') return CLASSES.has(value);
  if (type === 'spec') return /^[1-9][0-9]*$/.test(value) && CLASS_OF_SPEC.has(Number(value));
  return type === 'role' && ROLES.includes(value);
};

const whoOk = (v) =>
  Array.isArray(v) && v.length <= LIMITS.inGroup && Array.from(v).every((cid) => typeof cid === 'string' && CHAR_ID.test(cid)) && new Set(v).size === v.length;

// field -> [validator for a `set` value, message]
const PAGE_FIELDS = {
  title: [(v) => str(v, 0, LIMITS.title), MSG.title],
  phase: [(v) => str(v, 0, LIMITS.phase), MSG.phase],
  pos: [order, MSG.pos],
  text: [(v) => str(v, 0, LIMITS.pageText, CONTROL_LINES), MSG.pageText],
  pic: [idOf(PIC), MSG.pic],
};
const GROUP_FIELDS = {
  name: [(v) => str(v, 1, LIMITS.groupName) && v.trim() !== '', MSG.groupName],
  color: [(v) => COLORS.includes(v), MSG.color],
  who: [whoOk, MSG.who],
};
const ITEM_FIELDS = {
  page: [idOf(PAGE_ID), MSG.page],
  phase: [(v) => str(v, 0, LIMITS.phase), MSG.phase],
  kind: [(v) => typeof v === 'string' && Object.hasOwn(KINDS, v), MSG.kind],
  x: [(v) => num(v, 0, 1), MSG.spot],
  y: [(v) => num(v, 0, 1), MSG.spot],
  z: [order, MSG.z],
  x2: [(v) => num(v, 0, 1), MSG.spot],
  y2: [(v) => num(v, 0, 1), MSG.spot],
  cid: [idOf(CHAR_ID), MSG.cid],
  gid: [idOf(GROUP_ID), MSG.gid],
  icon: [iconOk, MSG.icon],
  mark: [(v) => int(v, 1, 8), MSG.mark],
  t: [(v) => int(v, 0, LIMITS.maxTime), MSG.time],
  text: [(v) => str(v, 1, LIMITS.itemText, CONTROL_LINES) && v.trim() !== '', MSG.text],
  label: [(v) => str(v, 0, LIMITS.label), MSG.label],
  size: [size, MSG.size],
  w: [size, MSG.size],
  h: [size, MSG.size],
  inner: [(v) => num(v, 0.1, 0.95), MSG.inner],
  angle: [(v) => num(v, 5, 355), MSG.angle],
  rot: [(v) => num(v, 0, 360) && v < 360, MSG.rot],
  thick: [(v) => int(v, 1, 4), MSG.thick],
  color: [(v) => COLORS.includes(v), MSG.color],
  fill: [bool, MSG.bool],
  dash: [bool, MSG.bool],
};
const EVERY_ITEM = ['kind', 'x', 'y', 'z'];
/** What each kind of thing must and may have besides `page` or `phase`, `kind`, `x`, `y` and `z`. */
export const KINDS = {
  raider: { required: ['cid'], optional: ['label', 'size', 'color'] },
  icon: { required: ['icon'], optional: ['label', 'size'] },
  marker: { required: ['mark'], optional: ['size'] },
  boss: { required: [], optional: ['label', 'size', 'rot'] },
  add: { required: [], optional: ['label', 'size', 'rot'] },
  group: { required: ['gid'], optional: ['size'] },
  text: { required: ['text'], optional: ['size', 'color', 'rot'] },
  clock: { required: ['t'], optional: ['label', 'size', 'color'] },
  arrow: { required: ['x2', 'y2'], optional: ['color', 'thick', 'dash'] },
  line: { required: ['x2', 'y2'], optional: ['color', 'thick', 'dash'] },
  circle: { required: ['w'], optional: ['color', 'fill', 'label'] },
  donut: { required: ['w', 'inner'], optional: ['color', 'fill', 'label'] },
  cone: { required: ['w', 'angle'], optional: ['color', 'fill', 'label', 'rot'] },
  rect: { required: ['w', 'h'], optional: ['color', 'fill', 'label', 'rot'] },
  cross: { required: ['w'], optional: ['color', 'rot'] },
};

const SECTIONS = {
  pages: { id: PAGE_ID, fields: PAGE_FIELDS, required: ['title', 'phase', 'pos', 'text'], optional: ['pic'] },
  groups: { id: GROUP_ID, fields: GROUP_FIELDS, required: ['name', 'color', 'who'], optional: [] },
  items: { id: ITEM_ID, fields: ITEM_FIELDS },
};
// Fields of a thing that say what it is: to change one, set the whole thing.
const FIXED = ['kind'];
const ITEM_OPTIONAL = new Set(Object.values(KINDS).flatMap((k) => k.optional));

const fieldProblem = (fields, key, value) => {
  const [ok, message] = fields[key];
  return ok(value) ? null : message;
};

const validateWhole = (section, value) => {
  const def = SECTIONS[section];
  if (!isPlain(value)) return MSG.shape;
  let { required, optional } = def;
  if (section === 'items') {
    if (Object.hasOwn(value, 'page') === Object.hasOwn(value, 'phase')) return MSG.place;
    const problem = fieldProblem(ITEM_FIELDS, 'kind', value.kind);
    if (problem) return problem;
    required = [...EVERY_ITEM, ...KINDS[value.kind].required];
    optional = ['page', 'phase', ...KINDS[value.kind].optional];
  }
  for (const key of required) if (!Object.hasOwn(value, key)) return MSG.shape;
  for (const [key, v] of Object.entries(value)) {
    if (!required.includes(key) && !optional.includes(key)) return MSG.shape;
    const problem = fieldProblem(def.fields, key, v);
    if (problem) return problem;
  }
  return true;
};

/** Does this op change a guide in a way the type allows? true, or the message to show. */
export const validateBoardOp = (op) => {
  const p = Array.isArray(op?.path) ? op.path : [];
  const [section, id, field] = p;
  if (op?.op === 'inc') return MSG.notBoard; // nothing on a board is a count
  if (section === 'shown') {
    if (p.length !== 1 || op.op !== 'set') return MSG.notBoard;
    return bool(op.value) || MSG.shown;
  }
  if (!Object.hasOwn(SECTIONS, section) || p.length < 2 || p.length > 3 || !SECTIONS[section].id.test(id)) return MSG.notBoard;
  if (p.length === 2) return op.op === 'del' ? true : validateWhole(section, op.value);
  const def = SECTIONS[section];
  if (!Object.hasOwn(def.fields, field) || (section === 'items' && FIXED.includes(field))) return MSG.notBoard;
  if (op.op === 'del') {
    const optional = section === 'items' ? ITEM_OPTIONAL.has(field) : def.optional.includes(field);
    return optional || MSG.notDeletable;
  }
  return fieldProblem(def.fields, field, op.value) ?? true;
};

// ---- Who may do what ---------------------------------------------------------------

const GONE = { pages: "That page isn't there any more", groups: "That group isn't there any more", items: "That isn't on the map any more" };
const FULL = {
  pages: `A guide can have at most ${LIMITS.pages} pages`,
  groups: `A guide can have at most ${LIMITS.groups} groups`,
};

const countOf = (v) => (isPlain(v) ? Object.keys(v).length : 0);

/** Is there room for one more thing where `item` is (its page, or its phase's shared things)? */
const roomFor = (items, item, exceptId) => {
  const key = Object.hasOwn(item, 'page') ? 'page' : 'phase';
  let count = 0;
  // for…in: a batch of 200 on a full guide looks at over a million things.
  for (const id in isPlain(items) ? items : {}) if (id !== exceptId && items[id]?.[key] === item[key]) count += 1;
  return count < LIMITS.perPage;
};

/**
 * The type's authorize(): true or the message to show. `hasPic(name)` says
 * whether a picture is saved here.
 */
const makeAuthorize = (hasPic) => async (person, op, doc, ctx) => {
  if (!parseBoardId(ctx?.id ?? doc?.id)) return 'Not a strategy guide';
  if (!(await ctx.can(person, 'planEditAll'))) return 'Only officers can change a strategy guide';
  const [section, id, field] = op.path;
  if (section === 'shown') return true;
  const data = doc.data ?? {};
  const existing = own(data[section], id);
  const whole = op.path.length === 2;
  // Of something already gone: nothing happens, but it must not make a guide.
  if (op.op === 'del') return Boolean(doc.version) || existing !== undefined || 'Nobody has made this guide yet';
  // A field of something that isn't there would leave a half-made one.
  if (!whole && existing === undefined) return GONE[section];

  if (section !== 'items') {
    if (whole && existing === undefined && countOf(data[section]) >= LIMITS[section]) return FULL[section];
    const pic = section === 'pages' ? (whole ? op.value.pic : field === 'pic' ? op.value : undefined) : undefined;
    if (pic !== undefined && !(await hasPic(pic))) return "That picture isn't on the guild server any more. Add it again";
    return true;
  }

  const next = whole ? op.value : { ...existing, [field]: op.value };
  if (!whole) {
    const kind = own(KINDS, existing.kind);
    const fits = [...EVERY_ITEM, ...(kind?.required ?? []), ...(kind?.optional ?? [])].includes(field);
    // A thing keeps being on a page or shared: to change that, set it whole.
    if (!fits && !((field === 'page' || field === 'phase') && Object.hasOwn(existing, field))) return MSG.shape;
  }
  if (next.kind === 'group' && own(existing, 'gid') !== next.gid && own(data.groups, next.gid) === undefined) return GONE.groups;
  const moved = existing === undefined || own(existing, 'page') !== own(next, 'page') || own(existing, 'phase') !== own(next, 'phase');
  if (moved) {
    if (Object.hasOwn(next, 'page') && own(data.pages, next.page) === undefined) return GONE.pages;
    if (!roomFor(data.items, next, id)) return `There can be at most ${LIMITS.perPage} things on a page`;
  }
  return true;
};

/**
 * Who may open a guide: `planView`, once an officer has switched "Raiders can
 * see this" on; officers (`planEditAll`) always.
 */
export const viewBoard = async (person, ctx) => {
  if (!parseBoardId(ctx?.id) || (await ctx.can(person, 'planView')) !== true) return false;
  if ((await ctx.can(person, 'planEditAll')) === true) return true;
  return (await ctx.peek(BOARD_TYPE, ctx.id))?.data?.shown === true;
};

/** The `boards` document type, as collab.registerDocType takes it. */
export const boardDocType = ({ hasPic = async () => true } = {}) => ({
  view: viewBoard,
  authorize: makeAuthorize(hasPic),
  validate: validateBoardOp,
  initial: () => ({ v: 1, shown: false, pages: {}, items: {}, groups: {} }),
});

// ---- Map pictures ---------------------------------------------------------------------

const jpegSize = (b) => {
  let at = 2;
  while (at + 9 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1];
    // A start of frame: its height and width. C4, C8 and CC are other things.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
    at += marker === 0xff ? 1 : 2 + b.readUInt16BE(at + 2);
  }
  return null;
};
const webpSize = (b) => {
  const kind = b.subarray(12, 16).toString('latin1');
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (kind !== 'VP8L') return null;
  const bits = b.readUInt32LE(21);
  return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
};

/** `{ ext, width, height }` by the first bytes, or null (an SVG, a page, a program, half a picture...). */
export const pictureInfo = (bytes) => {
  let ext = null;
  let size = null;
  if (bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    ext = 'png';
    size = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  } else if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    ext = 'jpg';
    size = jpegSize(bytes);
  } else if (bytes.length >= 30 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') {
    ext = 'webp';
    size = webpSize(bytes);
  }
  return size && size[0] > 0 && size[1] > 0 ? { ext, width: size[0], height: size[1] } : null;
};
const PIC_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** Map pictures in `<storage>/board-pics/<sha256>.<ext>`. A file's date is when it was last added or in use. */
export const createBoardPics = ({ storage, now = Date.now, max = MAX_PICS } = {}) => {
  const dir = path.join(storage, 'board-pics');
  const fileOf = (name) => path.join(dir, name);
  // One at a time: a picture put on a page while the clean-up looks at it stays.
  let queue = Promise.resolve();
  const inTurn = (work) => {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  };
  const names = async () => {
    try {
      return (await fsp.readdir(dir)).filter((name) => PIC.test(name));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  };
  const touchNow = async (name) => {
    if (!PIC.test(name)) return false;
    try {
      const at = new Date(now());
      await fsp.utimes(fileOf(name), at, at);
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  };
  /** Is it here? Then its 30 days start again. */
  const touch = (name) => inTurn(() => touchNow(name));
  /** Save a picture; the same one twice is one file. Answers its name, or null when there are too many. */
  const save = (bytes, ext) => inTurn(async () => {
    const name = `${crypto.createHash('sha256').update(bytes).digest('hex')}.${ext}`;
    if (await touchNow(name)) return name;
    if ((await names()).length >= max) return null;
    await fsp.mkdir(dir, { recursive: true });
    await writeFileAtomic(fileOf(name), bytes);
    await touchNow(name);
    return name;
  });
  const read = (name) => fsp.readFile(fileOf(name));
  /** Delete pictures that are not in `used` and were last used over 30 days ago. Answers how many. */
  const clean = async (used) => {
    let removed = 0;
    for (const name of await names()) {
      await inTurn(async () => {
        if (used.has(name)) await touchNow(name);
        else if (now() - (await fsp.stat(fileOf(name))).mtimeMs > PIC_KEEP_DAYS * DAY) {
          await fsp.rm(fileOf(name), { force: true });
          removed += 1;
        }
      });
    }
    return removed;
  };
  return { save, read, touch, clean, names };
};

const readPicture = async (req) => {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > LIMITS.picBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};

// ---- The list, the names, the routes -----------------------------------------------------

/**
 * Registers the document type and answers the routes.
 * @param {object} options
 * @param {string} options.storage the server's storage folder
 * @param {ReturnType<import('./collab.mjs').createCollab>} options.collab
 * @param {object} [options.hub] live.mjs: told when a guide appears or is hidden
 * @param {object} [options.members] members.mjs (charactersOf)
 * @param {() => Promise<{ encounterId: number, name: string }[]>} [options.seasonBosses]
 */
export const createBoards = ({ storage, collab, hub = null, members = null, seasonBosses = async () => [], now = Date.now, log = console.warn }) => {
  const pics = createBoardPics({ storage, now });
  const type = boardDocType({ hasPic: pics.touch });
  // Guides whose switch is in a batch being applied, and to what (a refused batch only costs an extra check).
  const switched = new Map();
  collab.registerDocType(BOARD_TYPE, {
    ...type,
    authorize: async (person, op, doc, ctx) => {
      const verdict = await type.authorize(person, op, doc, ctx);
      if (verdict === true && op.path[0] === 'shown') switched.set(ctx.id, op.value);
      return verdict;
    },
  });
  // A guide was made, shown or hidden: every open app asks for its list, and
  // whoever has the guide open follows it again (`boards` carries nothing: not
  // everyone may know which). In the same tick as the change, so no later one
  // reaches a raider: looking up who may still see it can take seconds.
  collab.onCommit(({ type: changed, id, version }) => {
    if (changed !== BOARD_TYPE) return;
    const shown = switched.get(id);
    switched.delete(id);
    // What officers wrote before is not for raiders catching up.
    if (shown === true) collab.forgetHistory(BOARD_TYPE, id);
    if (shown === false) hub?.connections().forEach((c) => hub.unsubscribe(c.connectionId, `doc:${BOARD_TYPE}:${id}`));
    if (shown !== undefined || version === 1) hub?.broadcast('boards', {});
  });

  const guides = async (officer) => {
    const ids = (await collab.listIds(BOARD_TYPE)).filter(parseBoardId);
    const found = await Promise.all(
      ids.map(async (id) => {
        let doc;
        try {
          doc = await collab.peek(BOARD_TYPE, id, { strict: true });
        } catch {
          return officer ? { id, ...parseBoardId(id), broken: true } : null;
        }
        if (!doc || (!officer && doc.data.shown !== true)) return null;
        return {
          id,
          ...parseBoardId(id),
          shown: doc.data.shown === true,
          pages: countOf(doc.data.pages),
          updatedAt: doc.updatedAt ?? null,
        };
      }),
    );
    return found.filter(Boolean).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  };

  /**
   * Every roster character by id: what a guide needs to show a name, and
   * `mine` for the person's own (their roster card and their linked characters).
   */
  const people = async (discordId) => {
    const data = (await collab.peek(ROSTER_TYPE, ROSTER_ID))?.data;
    const compact = (key) => key.replace(/(?<=-.*)-/g, ''); // one realm, two spellings (plans.mjs)
    const linked = new Set((members?.charactersOf(discordId) ?? []).map((c) => compact(c.key)));
    const out = {};
    for (const [cid, c] of Object.entries(isPlain(data?.chars) ? data.chars : {})) {
      if (!isPlain(c) || typeof c.name !== 'string') continue;
      const card = own(data.players, c.player);
      out[cid] = {
        name: c.name,
        class: c.class ?? '',
        spec: c.spec ?? 0,
        role: card?.role ?? '',
        status: c.status ?? 'main',
        ...((card?.discordId && card.discordId === String(discordId)) || linked.has(compact(characterKey(c.name, c.realm))) ? { mine: true } : {}),
      };
    }
    return out;
  };

  /** Once a day: pictures no guide uses. Nothing goes while a guide can't be read. */
  const cleanPics = async () => {
    const used = new Set();
    const ids = (await collab.listIds(BOARD_TYPE)).filter(parseBoardId);
    if (!ids.length) return 0;
    for (const id of ids) {
      const doc = await collab.peek(BOARD_TYPE, id, { strict: true });
      for (const page of Object.values(isPlain(doc?.data?.pages) ? doc.data.pages : {})) if (page?.pic) used.add(page.pic);
    }
    return pics.clean(used);
  };
  const cleaning = () => cleanPics().catch((error) => log('[boards] Could not clean up map pictures', error?.message || error));
  setTimeout(cleaning, 10 * 60000).unref?.();
  setInterval(cleaning, DAY).unref?.();

  const sendPicture = async (res, name, fail) => {
    if (!PIC.test(name)) return fail(res, 404, 'No such picture');
    let bytes;
    try {
      bytes = await pics.read(name);
    } catch (error) {
      if (error.code === 'ENOENT') return fail(res, 404, 'No such picture');
      throw error;
    }
    res.writeHead(200, {
      'Content-Type': PIC_TYPES[name.split('.')[1]],
      'Content-Length': bytes.length,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      'Cache-Control': 'private, max-age=31536000, immutable',
    });
    res.end(bytes);
    return undefined;
  };

  const handle = async (req, res, rest, { json, fail, person, can }) => {
    if (!(await can('planView'))) return fail(res, 403, 'Your Discord role cannot see strategy guides');
    const [what, name] = rest;
    if (rest.length === 0 && req.method === 'GET') {
      const [list, bosses] = await Promise.all([guides(await can('planEditAll')), seasonBosses().catch(() => [])]);
      return json(res, 200, { guides: list, bosses });
    }
    if (what === 'people' && rest.length === 1 && req.method === 'GET') return json(res, 200, { people: await people(person.discordId) });
    if (what === 'pic' && rest.length === 2 && req.method === 'GET') return sendPicture(res, name, fail);
    if (what === 'pic' && rest.length === 1 && req.method === 'POST') {
      if (!(await can('planEditAll'))) return fail(res, 403, 'Only officers can change a strategy guide');
      const bytes = Number(req.headers['content-length']) > LIMITS.picBytes ? null : await readPicture(req);
      if (!bytes) return fail(res, 413, 'A map picture can be at most 3 MB');
      const info = pictureInfo(bytes);
      if (!info) return fail(res, 415, 'A map picture must be a PNG, JPEG or WebP');
      if (Math.max(info.width, info.height) > MAX_PIC_SIDE) return fail(res, 413, `A map picture can be at most ${MAX_PIC_SIDE} pixels wide or high`);
      const saved = await pics.save(bytes, info.ext);
      return saved ? json(res, 200, { pic: saved }) : fail(res, 507, 'The guild server has too many map pictures');
    }
    return fail(res, 404, 'Unknown API route');
  };
  return { handle, cleanPics, people };
};
