// [RoomFortyRecorder] The text of a page, as officers write it: a chip shows
// as "@Name" in the field and is stored as `@{<id>}`.
import React from 'react';
import { cn } from '../components/utils';
import type { Editing } from './editing';
import {
  BOARD_LIMITS,
  BoardData,
  BoardPeople,
  chipText,
  parseText,
} from './model';
import type { RemoteChange } from '../plans/usePlanDoc';
import { cursorIn, isLostIn, mergeText } from './merge';
import { setPage } from './ops';

const SAVE_MS = 800;
/** Two saves this close may have crossed. */
const CROSSED_MS = 5000;
const MAX_SUGGESTIONS = 8;
// Invisible. JOIN says "the chip or '@' ends here"; MARK, repeated n times,
// says which of several with one name is meant.
const JOIN = '\u2060';
const MARK = '\u2063';
const WORD = /^[\p{L}\p{N}]/u;

type Groups = BoardData['groups'];

type Roster = {
  /** Longest first. */
  names: string[];
  /** Ids with that name: mains first, then by id. */
  byName: Map<string, string[]>;
  nameOf: Map<string, string>;
  /** Ids the text uses, by first appearance. */
  used: string[];
  /** Of those, the ones that have no name any more. */
  unknown: string[];
};

const rosterOf = (
  people: BoardPeople,
  groups: Groups,
  before: string,
): Roster => {
  const all = [
    ...Object.entries(people).map(([id, p]) => ({
      id,
      name: p.name,
      rank: p.status === 'main' ? 0 : 1,
    })),
    ...Object.entries(groups ?? {}).map(([id, g]) => ({
      id,
      name: g.name,
      rank: 1,
    })),
  ]
    .filter((e) => e.name)
    .sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1));
  const byName = new Map<string, string[]>();
  all.forEach(({ id, name }) =>
    byName.set(name, [...(byName.get(name) ?? []), id]),
  );
  const nameOf = new Map(all.map((e) => [e.id, e.name]));
  const used = [
    ...new Set(
      parseText(before).flatMap((part) => {
        if ('cid' in part) return [part.cid];
        return 'gid' in part ? [part.gid] : [];
      }),
    ),
  ];
  return {
    names: [...byName.keys()].sort((a, b) => b.length - a.length),
    byName,
    nameOf,
    used,
    unknown: used.filter((id) => !nameOf.has(id)),
  };
};

const followed = (s: string, at: number) => WORD.test(s.slice(at, at + 2));

/** The chip written at `at`, if one is. */
const matchAt = (s: string, at: number, r: Roster) => {
  if (s[at] !== '@') return null;
  if (s[at + 1] === '?') {
    const digits = /^[0-9]+/.exec(s.slice(at + 2, at + 8))?.[0] ?? '';
    const id = r.unknown[Number(digits) - 1];
    const end = at + 2 + digits.length;
    if (id && !followed(s, end)) return { id, end };
  }
  for (const name of r.names) {
    if (s.startsWith(name, at + 1)) {
      let end = at + 1 + name.length;
      let marks = 0;
      while (s[end] === MARK) {
        end += 1;
        marks += 1;
      }
      if (!followed(s, end)) {
        const ids = r.byName.get(name) as string[];
        const id =
          (ids.length > 1 ? ids[marks - 1] : undefined) ??
          r.used.find((u) => ids.includes(u)) ??
          ids[0];
        return { id, end };
      }
    }
  }
  return null;
};

const labelOf = (id: string, r: Roster) => {
  const name = r.nameOf.get(id);
  if (name === undefined) return `?${r.unknown.indexOf(id) + 1}`;
  const ids = r.byName.get(name) as string[];
  return ids.length > 1 ? name + MARK.repeat(ids.indexOf(id) + 1) : name;
};

/** The stored text as the field shows it. */
export const toShown = (
  text: string,
  people: BoardPeople,
  groups: Groups,
): string => {
  const r = rosterOf(people, groups, text);
  // From the end, so that what follows each '@' is known.
  let out = '';
  const parts = parseText(text);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const part = parts[i];
    if ('text' in part) {
      for (let c = part.text.length - 1; c >= 0; c -= 1) {
        const char = part.text[c];
        if (
          char === '@' &&
          (out.startsWith(JOIN) || matchAt(`@${out}`, 0, r))
        ) {
          out = JOIN + out;
        }
        out = char + out;
      }
    } else {
      const id = 'cid' in part ? part.cid : part.gid;
      let token = `@${labelOf(id, r)}`;
      const m = matchAt(token + out, 0, r);
      if (m?.id !== id || m.end !== token.length || out.startsWith(JOIN))
        token += JOIN;
      out = token + out;
    }
  }
  return out;
};

/** The field's text as it is stored. `before`: the stored text it came from. */
export const toStored = (
  shown: string,
  people: BoardPeople,
  groups: Groups,
  before: string,
): string => {
  const r = rosterOf(people, groups, before);
  let out = '';
  let i = 0;
  while (i < shown.length) {
    const literal = shown[i] === '@' && shown[i + 1] === JOIN;
    const m = literal ? null : matchAt(shown, i, r);
    if (m) {
      out += chipText(m.id);
      i = shown[m.end] === JOIN ? m.end + 1 : m.end;
    } else {
      out += shown[i];
      i += literal ? 2 : 1;
    }
  }
  return out;
};

type Draft = {
  shown: string;
  /** Not saved yet. */
  dirty: boolean;
  /** The stored text as last seen to match the field. */
  saved: string;
  /** What the field's names stand for: as when writing began. */
  before: string;
  people: BoardPeople;
  groups: Groups;
};

type Latest = Pick<Editing, 'data' | 'people' | 'send'>;

const storedOf = (draft: Draft, now: Latest) =>
  toStored(
    draft.shown,
    // Renamed or removed meanwhile: the field still means who it meant.
    { ...now.people, ...draft.people },
    { ...now.data.groups, ...draft.groups },
    draft.before,
  );

/** What to save: with what someone else wrote since, if they did. */
const nextOf = (draft: Draft, now: Latest, theirs: string) =>
  mergeText(draft.saved, storedOf(draft, now), theirs);

type Option = { id: string; name: string; hint: string; order: number };

const optionsFor = (
  query: string,
  people: BoardPeople,
  groups: Groups,
): Option[] => {
  const q = query.toLowerCase();
  return [
    ...Object.entries(people).map(([id, p]) => ({
      id,
      name: p.name,
      hint: [p.class.toLowerCase(), p.status].filter(Boolean).join(' · '),
      order: p.status === 'main' ? 0 : 1,
    })),
    ...Object.entries(groups ?? {}).map(([id, g]) => ({
      id,
      name: g.name,
      hint: 'group',
      order: 2,
    })),
  ]
    .filter((o) => o.name && o.name.toLowerCase().includes(q))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
    .slice(0, MAX_SUGGESTIONS);
};

/** What is being typed after an '@' that ends at the cursor. */
const typedAt = (value: string, cursor: number) => {
  const m = /(?:^|[^\p{L}\p{N}])@([^@\n\u2060\u2063]{0,30})$/u.exec(
    value.slice(0, cursor),
  );
  return m && !m[1].startsWith(' ')
    ? { at: cursor - m[1].length - 1, query: m[1], cursor }
    : null;
};

const Field = ({
  pageId,
  data,
  people,
  latest,
  heard,
}: {
  pageId: string;
  data: BoardData;
  people: BoardPeople;
  latest: React.RefObject<Latest>;
  /** The newest change by someone else. */
  heard?: RemoteChange;
}) => {
  const id = React.useId();
  const stored = data.pages[pageId]?.text ?? '';
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [typing, setTyping] = React.useState<ReturnType<typeof typedAt>>(null);
  const [active, setActive] = React.useState(0);
  const draftRef = React.useRef<Draft | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const area = React.useRef<HTMLTextAreaElement>(null);
  const cursor = React.useRef<number | null>(null);
  // Where the cursor was last, and in which text: one that changes under it
  // would send it to the end.
  const seen = React.useRef({ value: '', at: 0 });
  const lastSave = React.useRef<{
    before: string;
    text: string;
    at: number;
  } | null>(null);

  const held = draft && (draft.dirty || draft.saved === stored) ? draft : null;
  const value = held ? held.shown : toShown(stored, people, data.groups);
  const tooLong =
    !!held?.dirty &&
    nextOf(held, { data, people, send: () => {} }, stored).length >
      BOARD_LIMITS.pageText;
  const options = typing ? optionsFor(typing.query, people, data.groups) : [];
  const chosen = Math.min(active, options.length - 1);

  const put = (next: Draft) => {
    draftRef.current = next;
    setDraft(next);
  };

  const flush = () => {
    clearTimeout(timer.current);
    const d = draftRef.current;
    const now = latest.current;
    if (!d?.dirty || !now) return;
    const page = now.data.pages[pageId];
    if (!page) return;
    const mine = storedOf(d, now);
    const next = nextOf(d, now, page.text);
    if (next.length > BOARD_LIMITS.pageText) return;
    if (next !== page.text) {
      now.send(setPage(pageId, 'text', next));
      lastSave.current = { before: page.text, text: next, at: Date.now() };
    }
    if (next === mine) {
      draftRef.current = { ...d, saved: next, dirty: false };
      setDraft(draftRef.current);
      return;
    }
    // Both are in it now: show that.
    draftRef.current = null;
    setDraft(null);
  };
  // The newest one, for the timer and for when the field goes away.
  const flushRef = React.useRef(flush);
  React.useEffect(() => {
    flushRef.current = flush;
  });
  // Early: the page's document stops taking changes right after this.
  React.useLayoutEffect(() => () => flushRef.current(), []);

  // Their save crossed mine and took its place: put mine in again.
  React.useEffect(() => {
    const mine = lastSave.current;
    const now = latest.current;
    const theirs = heard?.ops.find(
      (op) => op.op === 'set' && op.path.join('/') === `pages/${pageId}/text`,
    );
    if (!mine || !now || theirs?.op !== 'set') return;
    const text = now.data.pages[pageId]?.text;
    if (text !== theirs.value || text === mine.text) return;
    lastSave.current = null;
    if (Date.now() - mine.at > CROSSED_MS) return;
    if (!isLostIn(mine.before, mine.text, text)) return;
    const d = draftRef.current;
    if (d?.dirty) {
      // With what I am typing, when that is saved.
      draftRef.current = { ...d, saved: mine.before };
      setDraft(draftRef.current);
      return;
    }
    const both = mergeText(mine.before, mine.text, text);
    if (both.length <= BOARD_LIMITS.pageText)
      now.send(setPage(pageId, 'text', both));
  }, [heard, latest, pageId]);

  React.useLayoutEffect(() => {
    const el = area.current;
    const was = seen.current;
    if (!el) return;
    if (cursor.current !== null) {
      el.setSelectionRange(cursor.current, cursor.current);
      cursor.current = null;
    } else if (was.value !== value && document.activeElement === el) {
      const at = cursorIn(was.value, value, was.at);
      el.setSelectionRange(at, at);
    }
    seen.current = { value, at: el.selectionStart };
  }, [draft, value]);

  const write = (shown: string) => {
    seen.current = { value: shown, at: area.current?.selectionStart ?? 0 };
    const d = draftRef.current;
    const base =
      d && (d.dirty || d.saved === stored)
        ? d
        : { before: stored, saved: stored, people, groups: data.groups };
    put({ ...base, shown, dirty: true });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flushRef.current(), SAVE_MS);
  };

  const look = (next: string, at: number) => {
    setTyping(typedAt(next, at));
    setActive(0);
  };

  const pick = (option: Option) => {
    if (!typing) return;
    const d = draftRef.current;
    const label = labelOf(
      option.id,
      rosterOf(
        { ...people, ...d?.people },
        { ...data.groups, ...d?.groups },
        stored,
      ),
    );
    const token = `@${label} `;
    write(value.slice(0, typing.at) + token + value.slice(typing.cursor));
    cursor.current = typing.at + token.length;
    setTyping(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!options.length || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const by = e.key === 'ArrowDown' ? 1 : -1;
      setActive((chosen + by + options.length) % options.length);
    } else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
      pick(options[chosen]);
    } else if (e.key === 'Escape') {
      setTyping(null);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-foreground">
        Text of this page
      </label>
      <textarea
        id={id}
        ref={area}
        rows={3}
        maxLength={BOARD_LIMITS.pageText}
        className="w-full resize-y rounded-md border border-panel-line bg-panel px-3 py-2 text-sm leading-6 text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
        placeholder="Type @ to name a raider or group"
        aria-autocomplete="list"
        aria-controls={options.length ? `${id}-list` : undefined}
        aria-activedescendant={
          options.length ? `${id}-${options[chosen].id}` : undefined
        }
        value={value}
        onChange={(e) => {
          write(e.target.value);
          look(e.target.value, e.target.selectionStart);
        }}
        onSelect={(e) => {
          const at = e.currentTarget.selectionStart;
          seen.current = { value, at };
          if (typing && at !== typing.cursor) look(value, at);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setTyping(null);
          flush();
        }}
      />
      {options.length > 0 && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Raiders and groups"
          className="max-h-48 overflow-y-auto rounded-md border border-panel-line bg-panel p-1"
        >
          {options.map((o, i) => (
            // The keys are handled by the textarea.
            <li
              key={o.id}
              id={`${id}-${o.id}`}
              role="option"
              aria-selected={i === chosen}
              className={cn(
                'flex cursor-pointer justify-between gap-2 rounded px-2 py-1 text-sm text-foreground-lighter',
                i === chosen && 'bg-row-selected',
              )}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
            >
              <span>{o.name}</span>
              <span className="text-xs text-foreground">{o.hint}</span>
            </li>
          ))}
        </ul>
      )}
      {tooLong && (
        <p role="alert" className="m-0 text-[13px] text-error-text">
          Not saved: the text is too long. Make it shorter.
        </p>
      )}
    </div>
  );
};

const PageText = ({
  data,
  pageId,
  people,
  send,
  heard,
}: Pick<Editing, 'data' | 'pageId' | 'people' | 'send'> & {
  heard?: RemoteChange;
}) => {
  // Read when a field saves, also as it goes away.
  const latest = React.useRef<Latest>({ data, people, send });
  React.useLayoutEffect(() => {
    latest.current = { data, people, send };
  });
  if (!data.pages[pageId]) return null;
  return (
    <Field
      key={pageId}
      pageId={pageId}
      data={data}
      people={people}
      latest={latest}
      heard={heard}
    />
  );
};

export default PageText;
