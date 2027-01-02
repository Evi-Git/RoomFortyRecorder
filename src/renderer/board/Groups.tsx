// [RoomFortyRecorder] Strategy board: the guide's groups and who is in them.
import React, { useId, useState } from 'react';
import { Button } from '../components/Button/Button';
import { cn } from '../components/utils';
import { classColor, fieldClass } from '../roster/team/look';
import type { Editing } from './editing';
import { BOARD_COLORS, BOARD_LIMITS, BoardGroup, GONE_RAIDER } from './model';
import { addGroup, deleteGroup, newId, setGroup, toggleInGroup } from './ops';
import { DraftField, useLatest } from './Properties';
import Swatches, { dotStyle } from './Swatches';

const rank = (status: string) => ({ main: 0, alt: 1 })[status] ?? 2;

const Group = ({
  gid,
  group,
  data,
  people,
  send,
  selected,
  onDeleted,
}: Editing & { gid: string; group: BoardGroup; onDeleted: () => void }) => {
  const [query, setQuery] = useState('');
  const [sure, setSure] = useState(false);
  const now = useLatest(data);
  const why = useId();
  const full = group.who.length >= BOARD_LIMITS.inGroup;

  const q = query.trim().toLowerCase();
  const members = Object.entries(people)
    .filter(([, p]) => p.name.toLowerCase().includes(q))
    .sort(
      ([, a], [, b]) =>
        rank(a.status) - rank(b.status) || a.name.localeCompare(b.name),
    );
  const gone = q ? [] : group.who.filter((cid) => !people[cid]);
  const raiders = selected.flatMap((id) => {
    const item = data.items[id];
    return item?.kind === 'raider' ? [item.cid] : [];
  });
  const fresh = [...new Set(raiders)].filter((c) => !group.who.includes(c));
  const added = fresh.slice(0, BOARD_LIMITS.inGroup - group.who.length);

  const box = (cid: string, name: string, color?: string) => {
    const inIt = group.who.includes(cid);
    return (
      <li key={cid}>
        <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-panel-raised">
          <input
            type="checkbox"
            className="accent-brand"
            checked={inIt}
            disabled={full && !inIt}
            aria-describedby={full && !inIt ? why : undefined}
            onChange={() => send(toggleInGroup(data, gid, cid))}
          />
          <span
            className="truncate"
            title={name}
            style={color ? { color } : undefined}
          >
            {name}
          </span>
        </label>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-2 border-l-2 border-panel-line py-1 pl-2">
      <DraftField
        label="Group name"
        maxLength={BOARD_LIMITS.groupName}
        value={group.name}
        onSave={(v) => {
          const name = v.trim();
          const was = now.current.groups[gid];
          if (was && name && name !== was.name) {
            send(setGroup(gid, 'name', name));
          }
        }}
      />
      <Swatches
        label="Group color"
        value={group.color}
        onPick={(color) => send(setGroup(gid, 'color', color))}
      />
      <input
        type="search"
        aria-label="Search members"
        placeholder="Search raiders"
        className={fieldClass}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') setQuery('');
        }}
      />
      <ul aria-label="Members" className="max-h-48 overflow-y-auto">
        {gone.map((cid) => box(cid, GONE_RAIDER))}
        {members.map(([cid, p]) => box(cid, p.name, classColor(p.class)))}
      </ul>
      {full && (
        <p id={why} className="text-xs text-foreground">
          A group holds at most {BOARD_LIMITS.inGroup}.
        </p>
      )}
      {raiders.length > 0 && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={!added.length}
          title={
            added.length
              ? undefined
              : full
                ? `A group holds at most ${BOARD_LIMITS.inGroup}`
                : 'They are all in this group'
          }
          onClick={() => send(setGroup(gid, 'who', [...group.who, ...added]))}
        >
          Add selected raiders
        </Button>
      )}
      <Button
        type="button"
        variant={sure ? 'destructive' : 'outline'}
        size="xs"
        onBlur={() => setSure(false)}
        onClick={() => {
          if (!sure) {
            setSure(true);
            return;
          }
          send(deleteGroup(data, gid));
          onDeleted();
        }}
      >
        {sure ? 'Delete for real?' : 'Delete'}
      </Button>
    </div>
  );
};

const Groups = (props: Editing) => {
  const { data, send } = props;
  const [open, setOpen] = useState<string | null>(null);
  const why = useId();
  const groups = Object.entries(data.groups ?? {}).sort(([, a], [, b]) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const full = groups.length >= BOARD_LIMITS.groups;

  const add = () => {
    const names = new Set(groups.map(([, g]) => g.name));
    let n = groups.length + 1;
    while (names.has(`Group ${n}`)) n += 1;
    const used = new Set(groups.map(([, g]) => g.color));
    const color =
      BOARD_COLORS.find((c) => !used.has(c)) ??
      BOARD_COLORS[groups.length % BOARD_COLORS.length];
    const id = newId('g');
    send(addGroup(id, { name: `Group ${n}`, color, who: [] }));
    setOpen(id);
  };

  return (
    <section
      aria-label="Groups"
      className="flex flex-col gap-1 text-sm text-foreground-lighter"
    >
      <h3 className="m-0 px-2 text-xs font-semibold text-foreground">Groups</h3>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={full}
        aria-describedby={full ? why : undefined}
        onClick={add}
      >
        New group
      </Button>
      {full && (
        <p id={why} className="text-xs text-foreground">
          A guide holds at most {BOARD_LIMITS.groups} groups.
        </p>
      )}
      <ul className="flex flex-col gap-0.5">
        {groups.map(([gid, group]) => (
          <li key={gid}>
            <button
              type="button"
              aria-expanded={open === gid}
              onClick={() => setOpen(open === gid ? null : gid)}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                open === gid && 'bg-row-selected',
              )}
            >
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full border"
                style={dotStyle(group.color)}
              />
              <span className="min-w-0 flex-1 truncate" title={group.name}>
                {group.name}
              </span>
              <span className="num text-xs text-foreground">
                {group.who.length}
              </span>
            </button>
            {open === gid && (
              <Group
                {...props}
                gid={gid}
                group={group}
                onDeleted={() => setOpen(null)}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

export default Groups;
