// [RoomFortyRecorder] The strategy board: the data shape and the pure helpers
// its pages build on. It mirrors guild-cloud-server/boards.mjs (the server
// decides); keep the two in step. The rules are in docs/StrategyBoard.md, and
// contract.test.ts checks both against tools/board/board-contract.json.
import type { CollabOp } from '../plans/model';

export const BOARD_TYPE = 'boards';

export const BOARD_LIMITS = {
  pages: 40,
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
  picSide: 4096,
  maxTime: 1800,
} as const;

export const BOARD_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'white',
  'gray',
  'black',
] as const;
export type BoardColor = (typeof BOARD_COLORS)[number];

/** The map in drawing units: always 16:9. */
export const MAP_W = 1600;
export const MAP_H = 900;

export type BoardPage = {
  title: string;
  /** The phase's name; pages with the same one are one phase. */
  phase: string;
  /** Pages are in this order. */
  pos: number;
  /** Plain text; `@{<cid>}` is a raider, `@{<gid>}` a group. */
  text: string;
  /** A map picture on the guild server. */
  pic?: string;
};

export type BoardGroup = { name: string; color: BoardColor; who: string[] };

/** On one page, or on every page of a phase ("shared"). */
type Place = { page: string; phase?: never } | { phase: string; page?: never };
/** `x`, `y`: the middle (a cone's tip, a line's start), 0 to 1 of the map. */
type Spot = Place & { x: number; y: number; z: number };
type Zone = { color?: BoardColor; fill?: boolean; label?: string };
type Stroke = {
  x2: number;
  y2: number;
  color?: BoardColor;
  thick?: number;
  dash?: boolean;
};

/** `size` and `h` are of the map's height, `w` of its width. */
export type BoardItem = Spot &
  (
    | {
        kind: 'raider';
        cid: string;
        label?: string;
        size?: number;
        color?: BoardColor;
      }
    | { kind: 'icon'; icon: string; label?: string; size?: number }
    | { kind: 'marker'; mark: number; size?: number }
    | { kind: 'boss' | 'add'; label?: string; size?: number; rot?: number }
    | { kind: 'group'; gid: string; size?: number }
    | {
        kind: 'text';
        text: string;
        size?: number;
        color?: BoardColor;
        rot?: number;
      }
    | {
        kind: 'clock';
        t: number;
        label?: string;
        size?: number;
        color?: BoardColor;
      }
    | ({ kind: 'arrow' | 'line' } & Stroke)
    | ({ kind: 'circle'; w: number } & Zone)
    | ({ kind: 'donut'; w: number; inner: number } & Zone)
    | ({ kind: 'cone'; w: number; angle: number; rot?: number } & Zone)
    | ({ kind: 'rect'; w: number; h: number; rot?: number } & Zone)
    | { kind: 'cross'; w: number; color?: BoardColor; rot?: number }
  );
export type BoardKind = BoardItem['kind'];

/** What each kind must and may have besides its place, `kind`, `x`, `y`, `z`. */
export const BOARD_KINDS: Record<
  BoardKind,
  { required: string[]; optional: string[] }
> = {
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
  cone: {
    required: ['w', 'angle'],
    optional: ['color', 'fill', 'label', 'rot'],
  },
  rect: { required: ['w', 'h'], optional: ['color', 'fill', 'label', 'rot'] },
  cross: { required: ['w'], optional: ['color', 'rot'] },
};

/** `size` of a thing that doesn't say. */
export const DEFAULT_SIZE: Partial<Record<BoardKind, number>> = {
  raider: 0.075,
  icon: 0.075,
  marker: 0.07,
  boss: 0.14,
  add: 0.09,
  group: 0.06,
  text: 0.045,
  clock: 0.05,
};
export const sizeOf = (item: BoardItem): number =>
  ('size' in item ? item.size : undefined) ?? DEFAULT_SIZE[item.kind] ?? 0.07;

export type BoardData = {
  v?: number;
  /** Raiders can see this guide. */
  shown?: boolean;
  pages: Record<string, BoardPage>;
  items: Record<string, BoardItem>;
  groups: Record<string, BoardGroup>;
};

/** A guide that doesn't exist yet. */
export const EMPTY_BOARD: BoardData = {
  v: 1,
  shown: false,
  pages: {},
  items: {},
  groups: {},
};

// ---- Ids ------------------------------------------------------------------------

export const DIFFICULTIES = [16, 15, 14, 17] as const;
export const DIFFICULTY_LABEL: Record<number, string> = {
  14: 'Normal',
  15: 'Heroic',
  16: 'Mythic',
  17: 'LFR',
};

const DOC_ID = /^([1-9][0-9]{0,7})-(14|15|16|17)$/;

export const parseBoardId = (
  id: string,
): { encounterId: number; difficultyId: number } | null => {
  const m = DOC_ID.exec(id);
  return m ? { encounterId: Number(m[1]), difficultyId: Number(m[2]) } : null;
};

/** The guide's doc id, or null. Flex Mythic (233, Kith'ix) is Mythic. */
export const boardId = (encounterId: number, difficultyId: number) => {
  const id = `${encounterId}-${difficultyId === 233 ? 16 : difficultyId}`;
  return parseBoardId(id) ? id : null;
};

// ---- People ----------------------------------------------------------------------

/** A roster character, as `GET /boards/people` answers it. */
export type BoardPerson = {
  name: string;
  /** Class token ("SHAMAN"), '' when unknown. */
  class: string;
  /** Spec id, 0 when unknown. */
  spec: number;
  role: string;
  status: string;
  /** One of my own characters. */
  mine?: boolean;
};
export type BoardPeople = Record<string, BoardPerson>;

export const GONE_RAIDER = 'No longer on the roster';

// ---- Reading a guide ----------------------------------------------------------------

/** Pages in order. */
export const sortedPages = (data: BoardData): [string, BoardPage][] =>
  Object.entries(data.pages ?? {}).sort(
    ([a, p], [b, q]) => p.pos - q.pos || (a < b ? -1 : 1),
  );

export type PhaseOfPages = { phase: string; pages: [string, BoardPage][] };

/** Pages in order, cut where the phase changes. */
export const pagesByPhase = (data: BoardData): PhaseOfPages[] => {
  const out: PhaseOfPages[] = [];
  for (const entry of sortedPages(data)) {
    const last = out[out.length - 1];
    if (last && last.phase === entry[1].phase) last.pages.push(entry);
    else out.push({ phase: entry[1].phase, pages: [entry] });
  }
  return out;
};

/** A thing that shows on every page of its phase. */
export const isShared = (item: BoardItem) => item.page === undefined;

/** Zones lie on the floor: under everyone who stands in them, whatever their `z`. */
const FLOOR: BoardKind[] = ['circle', 'donut', 'cone', 'rect'];
const layerOf = (item: BoardItem) => (FLOOR.includes(item.kind) ? 0 : 1);

/** What a page shows, bottom first: its own things and its phase's shared ones. */
export const itemsOn = (
  data: BoardData,
  pageId: string,
): [string, BoardItem][] => {
  const page = data.pages?.[pageId];
  if (!page) return [];
  return Object.entries(data.items ?? {})
    .filter(([, item]) =>
      isShared(item) ? item.phase === page.phase : item.page === pageId,
    )
    .sort(
      ([a, p], [b, q]) =>
        layerOf(p) - layerOf(q) || p.z - q.z || (a < b ? -1 : 1),
    );
};

/** A page's text in parts. */
export type TextPart = { text: string } | { cid: string } | { gid: string };

const CHIP = /@\{([hg][a-z0-9]{6,20})\}/g;

export const parseText = (text: string): TextPart[] => {
  const out: TextPart[] = [];
  let at = 0;
  for (const m of text.matchAll(CHIP)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push(m[1][0] === 'h' ? { cid: m[1] } : { gid: m[1] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
};

export const chipText = (id: string) => `@{${id}}`;

// ---- My jobs ---------------------------------------------------------------------------

/** My characters, and the groups of this guide they are in. */
export type Mine = { cids: ReadonlySet<string>; gids: ReadonlySet<string> };

export const mineOf = (data: BoardData, people: BoardPeople): Mine => {
  const cids = new Set(Object.keys(people).filter((cid) => people[cid].mine));
  return {
    cids,
    gids: new Set(
      Object.entries(data.groups ?? {})
        .filter(([, g]) => g.who.some((cid) => cids.has(cid)))
        .map(([gid]) => gid),
    ),
  };
};

/** Is this my spot, or my group's? */
export const isMine = (item: BoardItem, mine: Mine) =>
  (item.kind === 'raider' && mine.cids.has(item.cid)) ||
  (item.kind === 'group' && mine.gids.has(item.gid));

/** The pages with a job for me: my spot, a group I'm in, or either in the text. */
export const myPages = (data: BoardData, mine: Mine): Set<string> =>
  new Set(
    Object.entries(data.pages ?? {})
      .filter(
        ([id, page]) =>
          itemsOn(data, id).some(([, item]) => isMine(item, mine)) ||
          parseText(page.text).some(
            (part) =>
              ('cid' in part && mine.cids.has(part.cid)) ||
              ('gid' in part && mine.gids.has(part.gid)),
          ),
      )
      .map(([id]) => id),
  );

/** "1:35". */
export const clockText = (t: number) =>
  `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;

export type { CollabOp };
