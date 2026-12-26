// [RoomFortyRecorder] Cooldown plans: one change in words ("Shadeaux moved
// Divine Hymn to 3:20"), for Versions and the timeline's last-change line.
// Pure (tested in PlansDescribe.test.ts). Names come from the plan as it is
// now; things that are gone (a removed raider) are "a raider".
import type { AbilityKind, CollabOp, PlanData } from './model';
import { clock } from './layout';
import { LOOK_KEYS } from './look';
import { cdName } from './planItems';
import { planSpell } from './spells';

export const ABILITY_KIND_LABEL: Record<AbilityKind, string> = {
  raid: 'Raid damage',
  tank: 'Tank damage',
  soak: 'Soak',
  debuff: 'Debuff',
  move: 'Movement',
  other: 'Other',
};

export type DescribeContext = {
  /** A boss ability's name (from the timeline), for "set Dread Breath to ...". */
  abilityName?: (spellId: number) => string | undefined;
  /** This is the plan's first batch (version 1): a null timeline pull means "started the plan". */
  first?: boolean;
};

type Change = {
  kind: string;
  /** What it touched (row, cooldown, note or ability id). */
  id: string;
  /** Detail: the value written, when the sentence needs it. */
  value?: unknown;
  del?: boolean;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

/** The fields that only change how a line shows and sounds in game. */
const lookKinds = (kind: string, fields: readonly string[]) =>
  Object.fromEntries([...LOOK_KEYS, ...fields].map((field) => [field, kind]));

const CD_FIELD_KIND: Record<string, string> = {
  ...lookKinds('cd-look', ['showSpellId', 'itemId']),
  t: 'cd-move',
  ph: 'cd-move',
  pt: 'cd-move',
  row: 'cd-row',
  note: 'cd-note',
  anchor: 'cd-anchor',
  timer: 'cd-timer',
  countdown: 'cd-countdown',
};

const NOTE_FIELD_KIND: Record<string, string> = {
  ...lookKinds('note-look', ['spellId', 'itemId']),
  text: 'note-text',
  t: 'note-move',
  ph: 'note-move',
  pt: 'note-move',
  who: 'note-who',
  timer: 'note-timing',
  countdown: 'note-timing',
};

/** One op as the change it is (null: nothing we describe). */
const classify = (op: CollabOp): Change | null => {
  const [section, id, field] = op.path;
  const del = op.op === 'del';
  const value = op.op === 'set' ? op.value : undefined;
  if (section === 'timeline')
    return { kind: 'timeline', id: 'timeline', value };
  if (!id) return null;
  if (section === 'rows') {
    if (!field) return { kind: del ? 'row-remove' : 'row-add', id, value };
    if (field === 'inactive')
      return { kind: value === true ? 'row-absent' : 'row-present', id };
    if (field === 'order') return { kind: 'row-order', id: 'order' };
    return { kind: 'row-edit', id };
  }
  if (section === 'cds') {
    if (!field) return { kind: del ? 'cd-remove' : 'cd-add', id, value };
    // ph/pt travel with t (a move): the t op carries the sentence.
    if (field === 'ph' || field === 'pt') return null;
    return { kind: CD_FIELD_KIND[field] ?? 'cd-edit', id, value, del };
  }
  if (section === 'notes') {
    if (!field) return { kind: del ? 'note-remove' : 'note-add', id, value };
    if (field === 'ph' || field === 'pt') return null;
    return { kind: NOTE_FIELD_KIND[field] ?? 'note-text', id, value, del };
  }
  if (section === 'abilities') {
    if (!field) return { kind: 'ability', id, value, del };
    if (field === 'hidden')
      return { kind: value === true ? 'ability-hide' : 'ability-show', id };
    return { kind: 'ability', id, value: { kind: value }, del };
  }
  return null;
};

const plural = (n: number, one: string, many: string) =>
  n === 1 ? one : `${n} ${many}`;

/** Group changes by kind, in first-seen order, one entry per thing touched. */
const group = (ops: readonly CollabOp[]) => {
  const groups = new Map<string, Map<string, Change>>();
  ops.forEach((op) => {
    const c = classify(op);
    if (!c) return;
    const g = groups.get(c.kind) ?? new Map<string, Change>();
    // A later op on the same thing keeps the first one's value unless it has one.
    const old = g.get(c.id);
    g.set(c.id, old && c.value === undefined ? old : { ...old, ...c });
    groups.set(c.kind, g);
  });
  // Removing a raider removes their cooldowns first: those are part of it.
  if (groups.has('row-remove')) groups.delete('cd-remove');
  return [...groups.entries()].map(([kind, things]) => ({
    kind,
    things: [...things.values()],
  }));
};

export const describeChange = (
  ops: readonly CollabOp[],
  by: { userName: string } | null,
  plan: PlanData,
  context: DescribeContext = {},
): string => {
  const who = by?.userName || 'Someone';
  const spellName = (spellId: number | undefined) =>
    (spellId !== undefined && planSpell(spellId)?.name) || 'a spell';
  // A line about an item is called by the item's name.
  const lineName = (line: { spellId?: unknown; itemId?: unknown }) => {
    const spellId = typeof line.spellId === 'number' ? line.spellId : undefined;
    return typeof line.itemId === 'number'
      ? cdName({ spellId: spellId ?? 0, itemId: line.itemId })
      : spellName(spellId);
  };
  const cdSpell = (id: string) =>
    Object.hasOwn(plan.cds, id) ? lineName(plan.cds[id]) : 'a cooldown';
  const rowName = (id: string) =>
    Object.hasOwn(plan.rows, id) ? plan.rows[id].name : 'a raider';
  const abilityName = (id: string) =>
    context.abilityName?.(Number(id)) ?? 'a boss ability';
  const others = (n: number) => (n === 1 ? '1 other' : `${n} others`);

  const sentence = (kind: string, things: Change[]): string => {
    const n = things.length;
    const first = things[0];
    const value = isObject(first.value) ? first.value : {};
    switch (kind) {
      case 'row-add': {
        const name =
          typeof value.name === 'string' ? value.name : rowName(first.id);
        return n === 1 ? `added ${name}` : `added ${name} and ${others(n - 1)}`;
      }
      case 'row-remove':
        return `removed ${plural(n, 'a raider', 'raiders')}`;
      case 'row-absent':
        return n === 1
          ? `marked ${rowName(first.id)} absent`
          : `marked ${n} raiders absent`;
      case 'row-present':
        return n === 1
          ? `marked ${rowName(first.id)} present`
          : `marked ${n} raiders present`;
      case 'row-order':
        return 'reordered the roster';
      case 'row-edit':
        return n === 1
          ? `updated ${rowName(first.id)}`
          : `updated ${n} raiders`;
      case 'cd-add': {
        if (n > 1) return `placed ${n} cooldowns`;
        const row = typeof value.row === 'string' ? value.row : '';
        const spell = lineName(value);
        const at = typeof value.t === 'number' ? ` at ${clock(value.t)}` : '';
        return `placed ${spell} for ${rowName(row)}${at}`;
      }
      case 'cd-move': {
        if (n > 1) return `moved ${n} cooldowns`;
        const t = Object.hasOwn(plan.cds, first.id)
          ? plan.cds[first.id].t
          : undefined;
        const at = typeof first.value === 'number' ? first.value : t;
        return at === undefined || first.del
          ? `moved ${cdSpell(first.id)}`
          : `moved ${cdSpell(first.id)} to ${clock(at)}`;
      }
      case 'cd-row':
        return n === 1
          ? `gave ${cdSpell(first.id)} to ${rowName(String(first.value))}`
          : `gave ${n} cooldowns to other raiders`;
      case 'cd-remove':
        return `removed ${plural(n, 'a cooldown', 'cooldowns')}`;
      case 'cd-note':
        if (n > 1) return `changed the reminder text on ${n} cooldowns`;
        return first.del
          ? `cleared ${cdSpell(first.id)}'s reminder text`
          : `set ${cdSpell(first.id)}'s reminder text`;
      case 'cd-anchor':
        if (n > 1) return `changed what ${n} cooldowns cover`;
        return first.del
          ? `unlinked ${cdSpell(first.id)} from its boss cast`
          : `linked ${cdSpell(first.id)} to a boss cast`;
      case 'cd-timer':
        if (n > 1) return `changed the timer on ${n} cooldowns`;
        return first.del
          ? `reset ${cdSpell(first.id)}'s timer`
          : `set ${cdSpell(first.id)}'s timer to ${first.value === 'pull' ? 'the pull' : 'the phase'}`;
      case 'cd-countdown':
        if (n > 1) return `changed the countdown on ${n} cooldowns`;
        if (first.value === 0)
          return `turned off ${cdSpell(first.id)}'s countdown`;
        return first.del
          ? `removed ${cdSpell(first.id)}'s countdown`
          : `set ${cdSpell(first.id)}'s countdown to ${String(first.value)} s`;
      case 'cd-look':
        return `changed how ${n === 1 ? `${cdSpell(first.id)} shows` : `${n} cooldowns show`} in game`;
      case 'note-look':
        return n === 1
          ? 'changed how a general assignment shows in game'
          : `changed how ${n} general assignments show in game`;
      case 'cd-edit':
        return n === 1
          ? `changed ${cdSpell(first.id)}`
          : `changed ${n} cooldowns`;
      case 'note-add': {
        if (n > 1) return `added ${n} general assignments`;
        const text = typeof value.text === 'string' ? value.text : '';
        return text
          ? `added a general assignment: ${text.length > 40 ? `${text.slice(0, 39)}…` : text}`
          : 'added a general assignment';
      }
      case 'note-text':
        return `changed ${plural(n, 'a general assignment', 'general assignments')}`;
      case 'note-move':
        return `moved ${plural(n, 'a general assignment', 'general assignments')}`;
      case 'note-who':
        return n === 1
          ? 'changed who a general assignment is for'
          : `changed who ${n} general assignments are for`;
      case 'note-timing':
        return `changed the timer on ${plural(n, 'a general assignment', 'general assignments')}`;
      case 'note-remove':
        return `removed ${plural(n, 'a general assignment', 'general assignments')}`;
      case 'ability': {
        if (n > 1) return `set the kind of ${n} boss abilities`;
        if (first.del) return `reset ${abilityName(first.id)}`;
        const k = value.kind;
        const label =
          typeof k === 'string' && Object.hasOwn(ABILITY_KIND_LABEL, k)
            ? ABILITY_KIND_LABEL[k as AbilityKind]
            : null;
        return label
          ? `set ${abilityName(first.id)} to ${label}`
          : `changed ${abilityName(first.id)}`;
      }
      case 'ability-hide':
        return n === 1
          ? `hid ${abilityName(first.id)}`
          : `hid ${n} boss abilities`;
      case 'ability-show':
        return n === 1
          ? `showed ${abilityName(first.id)}`
          : `showed ${n} boss abilities`;
      case 'timeline':
        return context.first && first.value === null
          ? 'started the plan'
          : 'changed the boss timeline';
      default:
        return 'changed something';
    }
  };

  // A timer switch also pins `t` so the item stays put (model.ts
  // `switchTimer`): that `t` belongs to the timer change, not a move.
  const switched = new Set(
    ops
      .filter((op) => op.path[2] === 'timer')
      .map((op) => `${op.path[0]}/${op.path[1]}`),
  );
  const groups = group(
    switched.size === 0
      ? ops
      : ops.filter(
          (op) =>
            op.path[2] !== 't' || !switched.has(`${op.path[0]}/${op.path[1]}`),
        ),
  );
  if (groups.length === 0) {
    return `${who} changed ${ops.length === 1 ? 'one thing' : `${ops.length} things`}`;
  }
  const [head, ...rest] = groups;
  let text = `${who} ${sentence(head.kind, head.things)}`;
  const more = rest.reduce((sum, g) => sum + g.things.length, 0);
  if (more > 0)
    text += ` and ${more} more ${more === 1 ? 'change' : 'changes'}`;
  return text;
};
