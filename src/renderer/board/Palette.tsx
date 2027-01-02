// [RoomFortyRecorder] Strategy board: what can be put on the map. Picking an
// entry takes it in hand; the map puts it down where you press or drop.
import React, { useState } from 'react';
import {
  ArrowUpRight,
  Bug,
  Check,
  Circle,
  CircleDot,
  Clock,
  Cone,
  RectangleHorizontal,
  Skull,
  Slash,
  Type,
  X,
} from 'lucide-react';
import { Button } from '../components/Button/Button';
import { Segmented } from '../components/Segmented/Segmented';
import { cn } from '../components/utils';
import { classImages, roleImages, specImages } from '../images';
import {
  CLASS_INFO,
  CLASS_TOKENS,
  ClassToken,
  isClassToken,
  specLabel,
  specsOfClass,
} from '../roster/classData';
import { classColor, fieldClass, SpecIcon } from '../roster/team/look';
import type { Editing, Tool } from './editing';
import { BoardPerson, itemsOn } from './model';
import { addItems, NewItem, roomOn, unit } from './ops';
import { dotStyle } from './Swatches';
import { Thing, thingName } from './Things';

const at = { x: 0.5, y: 0.5 };

const SHAPES: [string, typeof Skull, Tool][] = [
  ['Boss', Skull, { ...at, kind: 'boss' }],
  ['Add', Bug, { ...at, kind: 'add' }],
  ['Text', Type, { ...at, kind: 'text', text: 'Text' }],
  ['Time', Clock, { ...at, kind: 'clock', t: 0 }],
  [
    'Arrow',
    ArrowUpRight,
    { ...at, kind: 'arrow', x2: 0.6, y2: 0.5, color: 'white' },
  ],
  ['Line', Slash, { ...at, kind: 'line', x2: 0.6, y2: 0.5, color: 'white' }],
  ['Circle', Circle, { ...at, kind: 'circle', w: 0.12, color: 'red' }],
  [
    'Donut',
    CircleDot,
    { ...at, kind: 'donut', w: 0.25, inner: 0.5, color: 'red' },
  ],
  ['Cone', Cone, { ...at, kind: 'cone', w: 0.2, angle: 60, color: 'red' }],
  [
    'Rectangle',
    RectangleHorizontal,
    { ...at, kind: 'rect', w: 0.15, h: 0.15, color: 'red' },
  ],
  ['Cross', X, { ...at, kind: 'cross', w: 0.05, color: 'red' }],
];

const ROLES = [
  { role: 'tank', heading: 'Tanks', src: () => roleImages.tank },
  { role: 'healer', heading: 'Healers', src: () => roleImages.healer },
  { role: 'melee', heading: 'Melee', src: () => roleImages.damage },
  { role: 'ranged', heading: 'Ranged', src: () => roleImages.damage },
];

const roleRank = (role: string) => {
  const i = ROLES.findIndex((r) => r.role === role);
  return i === -1 ? ROLES.length : i;
};

type Raider = [string, BoardPerson];
const inOrder = ([, a]: Raider, [, b]: Raider) =>
  roleRank(a.role) - roleRank(b.role) || a.name.localeCompare(b.name);

const keyOf = (tool: Tool) => JSON.stringify(Object.entries(tool).sort());

const PICK =
  'rounded-md border border-transparent hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand aria-pressed:border-brand aria-pressed:bg-row-selected';
const SQUARE = cn(PICK, 'flex h-9 w-9 items-center justify-center');

type Hold = Pick<Editing, 'tool' | 'setTool'>;

/** One entry: press to take it in hand, or drag it onto the map. */
const Entry = ({
  entry,
  tool,
  setTool,
  onPick,
  className,
  children,
  ...props
}: Hold &
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
    entry: Tool;
    onPick?: () => void;
  }) => {
  const held = !!tool && keyOf(tool) === keyOf(entry);
  return (
    <button
      type="button"
      {...props}
      className={className}
      aria-pressed={held}
      draggable
      onDragStart={(e) => {
        if (!held) setTool(entry);
        e.dataTransfer.setData('text/plain', 'board');
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => {
        setTool(held ? null : entry);
        onPick?.();
      }}
    >
      {children}
    </button>
  );
};

const Section = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <section aria-label={title} className="flex flex-col gap-1">
    <h3 className="text-xs font-semibold text-foreground">{title}</h3>
    {children}
  </section>
);

const Raiders = (props: Editing) => {
  const { data, pageId, people, send, select, tool, setTool } = props;
  const [query, setQuery] = useState('');
  const [alts, setAlts] = useState(false);

  const everyone = Object.entries(people).sort(inOrder);
  const q = query.trim().toLowerCase();
  const shown = everyone.filter(([, p]) =>
    q
      ? p.name.toLowerCase().includes(q)
      : p.status === 'main' || (alts && p.status === 'alt'),
  );
  const here = new Set(
    itemsOn(data, pageId).flatMap(([, i]) =>
      i.kind === 'raider' ? [i.cid] : [],
    ),
  );
  const missing = everyone.filter(
    ([cid, p]) => p.status === 'main' && !here.has(cid),
  );
  const room = data.pages[pageId] ? roomOn(data, { page: pageId }) : 0;

  const addMissing = () => {
    const count = Math.min(missing.length, room);
    const rows = Math.ceil(count / 10);
    const items = missing.slice(0, count).map(([cid], n): NewItem => {
      const row = Math.floor(n / 10);
      const inRow = Math.min(10, count - row * 10);
      return {
        kind: 'raider',
        cid,
        x: unit(0.5 + ((n % 10) - (inRow - 1) / 2) * 0.09),
        y: unit(0.9 - (rows - 1 - row) * 0.13),
      };
    });
    const { ids, ops } = addItems(data, { page: pageId }, items);
    send(ops);
    select(ids);
  };

  // The roles in order, then everyone without one.
  const sections = [...ROLES, { role: '', heading: 'No role' }]
    .map(({ role, heading }) => ({
      heading,
      list: shown.filter(([, p]) => roleRank(p.role) === roleRank(role)),
    }))
    .filter((s) => s.list.length);

  return (
    <Section title="Raiders">
      {everyone.length > 12 && (
        <input
          type="search"
          aria-label="Search raiders"
          placeholder="Search raiders"
          className={fieldClass}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') setQuery('');
          }}
        />
      )}
      {sections.map(({ heading, list }) => (
        <div key={heading}>
          <h4 className="text-xs text-foreground">{heading}</h4>
          {list.map(([cid, p]) => (
            <Entry
              key={cid}
              entry={{ ...at, kind: 'raider', cid }}
              tool={tool}
              setTool={setTool}
              className={cn(PICK, 'flex w-full items-center gap-2 px-1 py-0.5')}
            >
              <SpecIcon
                spec={p.spec}
                className={cn(here.has(cid) && 'opacity-40')}
              />
              <span
                className="min-w-0 flex-1 truncate text-left"
                title={p.name}
                style={{ color: classColor(p.class) }}
              >
                {p.name}
              </span>
              {here.has(cid) && (
                <>
                  <Check
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-foreground"
                  />
                  <span className="sr-only">on this page</span>
                </>
              )}
            </Entry>
          ))}
        </div>
      ))}
      {!shown.length && (
        <p className="text-xs text-foreground">No raiders to show.</p>
      )}
      {everyone.some(([, p]) => p.status === 'alt') && (
        <button
          type="button"
          aria-pressed={alts}
          onClick={() => setAlts(!alts)}
          className={cn(PICK, 'self-start px-1 text-xs text-foreground')}
        >
          Show alts
        </button>
      )}
      {missing.length > 0 && (
        <>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={room <= 0}
            onClick={addMissing}
          >
            Add everyone missing ({missing.length})
          </Button>
          {room < missing.length && (
            <p className="text-xs text-foreground">
              {room <= 0
                ? 'This page is full.'
                : `There is only room for ${room} more on this page.`}
            </p>
          )}
        </>
      )}
    </Section>
  );
};

const Icons = ({ tool, setTool }: Hold) => {
  const [picked, setPicked] = useState<ClassToken | null>(null);
  // The class in hand, or whose spec is in hand, also shows its specs.
  const inHand =
    tool?.kind === 'icon' ? tool.icon.replace('class:', '') : undefined;
  const open = picked ?? (inHand && isClassToken(inHand) ? inHand : null);

  const icon = (
    id: string,
    name: string,
    src?: string,
    onPick?: () => void,
    /** For two icons that look the same. */
    word?: string,
  ) => (
    <Entry
      key={id}
      entry={{ ...at, kind: 'icon', icon: id }}
      tool={tool}
      setTool={setTool}
      onPick={onPick}
      aria-label={name}
      title={name}
      className={
        word ? cn(PICK, 'flex h-9 items-center gap-1 px-1 text-xs') : SQUARE
      }
    >
      <img src={src} alt="" className="h-6 w-6 rounded-full" />
      {word}
    </Entry>
  );

  return (
    <Section title="Icons">
      <div className="flex flex-wrap gap-0.5">
        {ROLES.map(({ role, src }) => {
          const name = role.charAt(0).toUpperCase() + role.slice(1);
          const same = src() === roleImages.damage ? name : undefined;
          return icon(`role:${role}`, name, src(), undefined, same);
        })}
      </div>
      <div className="flex flex-wrap gap-0.5">
        {CLASS_TOKENS.map((token) =>
          icon(
            `class:${token}`,
            CLASS_INFO[token].name,
            classImages[token],
            () => setPicked(token),
          ),
        )}
      </div>
      {open && (
        <div
          role="group"
          aria-label={`${CLASS_INFO[open].name} specs`}
          className="flex flex-wrap gap-0.5"
        >
          {specsOfClass(open).map((id) =>
            icon(
              `spec:${id}`,
              specLabel(id),
              specImages[id as keyof typeof specImages],
            ),
          )}
        </div>
      )}
    </Section>
  );
};

const Palette = (props: Editing) => {
  const { data, tool, setTool } = props;
  const hold = { tool, setTool };
  const [tab, setTab] = useState<'who' | 'what'>('who');
  const groups = Object.entries(data.groups ?? {}).sort(([, a], [, b]) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  );

  return (
    <div className="flex flex-col gap-3 p-1 text-sm text-foreground-lighter">
      <Segmented
        label="What to put down"
        size="sm"
        items={[
          { key: 'who', label: 'Raiders' },
          { key: 'what', label: 'Shapes & icons' },
        ]}
        value={tab}
        onChange={(key) => setTab(key as typeof tab)}
      />
      {tab === 'who' ? (
        <>
          {groups.length > 0 && (
            <Section title="Groups">
              <div className="flex flex-wrap gap-1">
                {groups.map(([gid, group]) => (
                  <Entry
                    key={gid}
                    {...hold}
                    entry={{ ...at, kind: 'group', gid }}
                    title={group.name}
                    className={cn(
                      PICK,
                      'flex max-w-full items-center gap-1 border-panel-line px-2 py-0.5',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full border"
                      style={dotStyle(group.color)}
                    />
                    <span className="truncate">{group.name}</span>
                  </Entry>
                ))}
              </div>
            </Section>
          )}

          <Raiders {...props} />
        </>
      ) : (
        <>
          <Section title="Markers">
            <div className="flex flex-wrap gap-0.5">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((mark) => {
                const entry: Tool = { ...at, kind: 'marker', mark };
                const item = { ...entry, page: '', z: 0 };
                const name = thingName(item, {}, {});
                return (
                  <Entry
                    key={mark}
                    {...hold}
                    entry={entry}
                    aria-label={name}
                    title={name}
                    className={SQUARE}
                  >
                    {/* The middle of the map, where the marker is drawn. */}
                    <svg
                      viewBox="764 414 72 72"
                      aria-hidden="true"
                      className="h-6 w-6"
                    >
                      <Thing
                        id=""
                        item={item}
                        people={{}}
                        groups={{}}
                        mine={false}
                        dim={false}
                      />
                    </svg>
                  </Entry>
                );
              })}
            </div>
          </Section>

          <Section title="Shapes & words">
            <div className="grid grid-cols-2 gap-0.5">
              {SHAPES.map(([name, Icon, entry]) => (
                <Entry
                  key={name}
                  {...hold}
                  entry={entry}
                  className={cn(PICK, 'flex items-center gap-2 px-1 py-1')}
                >
                  <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                  {name}
                </Entry>
              ))}
            </div>
          </Section>

          <Icons {...hold} />
        </>
      )}
    </div>
  );
};

export default Palette;
