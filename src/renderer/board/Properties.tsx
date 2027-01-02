// [RoomFortyRecorder] Strategy board: the panel for the things picked on the map.
import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Button } from '../components/Button/Button';
import Switch from '../components/Switch/Switch';
import { cn } from '../components/utils';
import { fieldClass } from '../roster/team/look';
import type { Editing } from './editing';
import {
  BOARD_KINDS,
  BOARD_LIMITS,
  BoardColor,
  BoardItem,
  clockText,
  isShared,
  sizeOf,
} from './model';
import {
  deleteItems,
  duplicateItems,
  patchItems,
  placeItems,
  restack,
  roomOn,
  unit,
} from './ops';
import Swatches from './Swatches';
import { thingName } from './Things';

/** The newest value, for handlers that may run after a render went by. */
export const useLatest = <T,>(value: T) => {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
};

/**
 * A text field that saves on blur, Enter or going away; Escape restores. Until
 * typed in, it follows the value.
 */
export const DraftField = ({
  label,
  value,
  onSave,
  maxLength,
  multiline,
  inputMode,
}: {
  label: string;
  value: string;
  /** Returns why the text wasn't taken. */
  onSave: (text: string) => string | void;
  maxLength?: number;
  multiline?: boolean;
  inputMode?: 'numeric';
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const pending = useRef<string | null>(null);
  const save = useLatest(onSave);
  const id = useId();
  // Picking something else can take the field away before it loses focus.
  useEffect(
    () => () => {
      if (pending.current !== null) save.current(pending.current);
    },
    [save],
  );

  const drop = () => {
    pending.current = null;
    setDraft(null);
  };
  const commit = () => {
    const text = pending.current;
    if (text === null) return;
    drop();
    setProblem(onSave(text) || '');
  };
  const props = {
    id,
    value: draft ?? value,
    maxLength,
    inputMode,
    'aria-describedby': problem ? `${id}-problem` : undefined,
    onChange: (
      e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      pending.current = e.target.value;
      setDraft(e.target.value);
      setProblem('');
    },
    onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') drop();
      else if (e.key === 'Enter' && !(multiline && e.shiftKey)) {
        e.preventDefault();
        commit();
      }
    },
  };

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-foreground">
        {label}
      </label>
      {multiline ? (
        <textarea
          {...props}
          rows={3}
          className={cn(fieldClass, 'h-auto py-1')}
        />
      ) : (
        <input {...props} type="text" className={fieldClass} />
      )}
      {problem && (
        <p
          id={`${id}-problem`}
          role="alert"
          className="text-xs text-error-text"
        >
          {problem}
        </p>
      )}
    </div>
  );
};

/** "1:35" or plain seconds; null when it is no time in a fight. */
const parseTime = (text: string): number | null => {
  const m = /^\s*(?:(\d{1,2}):([0-5]\d)|(\d{1,4}))\s*$/.exec(text);
  if (!m) return null;
  const t = m[3] ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
  return t <= BOARD_LIMITS.maxTime ? t : null;
};

type Patch = Record<string, unknown>;
type Entry = [string, BoardItem];
type Field = 'color' | 'label' | 'size' | 'w' | 'rot' | 'fill' | 'thick';

const has = (item: BoardItem, field: Field) =>
  [
    ...BOARD_KINDS[item.kind].required,
    ...BOARD_KINDS[item.kind].optional,
  ].includes(field);

const read = (item: BoardItem, field: string) =>
  (item as unknown as Record<string, unknown>)[field];

/** What all of them have, or null when they differ. */
const common = <T,>(values: T[]): T | null =>
  values.every((v) => v === values[0]) ? values[0] : null;

const clampSize = (v: number) => Math.min(1, Math.max(0.01, unit(v)));

const Row = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <div role="group" aria-label={title} className="flex flex-col gap-1">
    <span className="text-xs text-foreground">{title}</span>
    <div className="flex flex-wrap items-center gap-1">{children}</div>
  </div>
);

const Press = ({
  name,
  children,
  ...props
}: {
  name?: string;
  children: React.ReactNode;
} & Omit<React.ComponentProps<typeof Button>, 'name'>) => (
  <Button
    type="button"
    variant="outline"
    size="xs"
    aria-label={name}
    title={name}
    {...props}
  >
    {children}
  </Button>
);

const OnOff = ({
  label,
  checked,
  onChange,
  disabled,
  note,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  note?: string;
}) => {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs text-foreground">
          {label}
        </label>
        <Switch
          id={id}
          checked={checked}
          onCheckedChange={onChange}
          disabled={disabled}
          aria-describedby={note ? `${id}-note` : undefined}
        />
      </div>
      {note && (
        <p id={`${id}-note`} className="text-xs text-foreground">
          {note}
        </p>
      )}
    </div>
  );
};

const Properties = (props: Editing & { phase: string }) => {
  const { data, pageId, people, send, selected, select, phase } = props;
  const now = useLatest(data);
  const entries = selected.flatMap((id): Entry[] =>
    data.items[id] ? [[id, data.items[id]]] : [],
  );
  if (!entries.length) return null;

  const ids = entries.map(([id]) => id);
  const only = entries.length === 1 ? entries[0] : null;
  const all = (test: (item: BoardItem) => boolean) =>
    entries.filter(([, item]) => test(item));

  /** One step of undo; `change` says what to patch on each. */
  const patch = (list: Entry[], change: (item: BoardItem) => Patch) =>
    send(
      patchItems(
        now.current,
        Object.fromEntries(
          list.flatMap(([id]) => {
            const item = now.current.items[id];
            return item ? [[id, change(item)]] : [];
          }),
        ),
      ),
    );

  const colored = all((i) => has(i, 'color'));
  const raiders = all((i) => i.kind === 'raider');
  const sized = all((i) => has(i, 'size') || has(i, 'w'));
  const strokes = all((i) => i.kind === 'arrow' || i.kind === 'line');
  const areas = all((i) => has(i, 'fill'));
  const donuts = all((i) => i.kind === 'donut');
  const cones = all((i) => i.kind === 'cone');
  const turning = all((i) => has(i, 'rot'));
  const facing = all((i) => i.kind === 'boss' || i.kind === 'add');

  const resize = (by: number) =>
    patch(sized, (i) =>
      'w' in i
        ? {
            w: clampSize(i.w * by),
            ...('h' in i ? { h: clampSize(i.h * by) } : {}),
          }
        : { size: clampSize(sizeOf(i) * by) },
    );
  const hole = (by: number) =>
    patch(donuts, (i) =>
      i.kind === 'donut'
        ? { inner: Math.min(0.9, Math.max(0.1, unit(i.inner + by))) }
        : {},
    );
  const turn = (by: number) =>
    patch(turning, (i) => ({
      rot: (Number(read(i, 'rot') ?? 0) + by + 360) % 360,
    }));

  const filled = areas.map(([, i]) => read(i, 'fill') !== false);
  const shared = entries.filter(([, i]) => isShared(i)).length;
  const allShared = shared === entries.length;
  const moving = allShared ? shared : entries.length - shared;
  const fits = moving <= roomOn(data, allShared ? { page: pageId } : { phase });
  let placeNote = shared && !allShared ? 'some are' : undefined;
  if (!fits) {
    placeNote = allShared
      ? 'There is no room left on this page.'
      : 'There is no room left for things on every page.';
  }

  const duplicate = () => {
    const copies = duplicateItems(data, ids);
    send(copies.ops);
    select(copies.ids);
  };
  const canCopy = entries.some(
    ([, i]) =>
      roomOn(
        data,
        isShared(i) ? { phase: i.phase as string } : { page: i.page as string },
      ) > 0,
  );

  const labelled = only && has(only[1], 'label') ? only : null;
  const text = only && only[1].kind === 'text' ? only[1] : null;
  const clock = only && only[1].kind === 'clock' ? only[1] : null;
  const thick = common(strokes.map(([, i]) => Number(read(i, 'thick') ?? 2)));
  const angle = common(cones.map(([, i]) => Number(read(i, 'angle'))));

  return (
    <section
      aria-label="Selected things"
      className="flex flex-col gap-3 text-sm text-foreground-lighter"
    >
      <h3 className="truncate font-display font-semibold">
        {only
          ? thingName(only[1], people, data.groups)
          : `${entries.length} things`}
      </h3>

      {colored.length > 0 && (
        <Row title="Color">
          <Swatches
            label="Color"
            value={common(
              colored.map(
                ([, i]) => read(i, 'color') as BoardColor | undefined,
              ),
            )}
            onPick={(color) => patch(colored, () => ({ color }))}
            onClear={
              raiders.length
                ? () => patch(raiders, () => ({ color: undefined }))
                : undefined
            }
          />
        </Row>
      )}

      {labelled && (
        <DraftField
          key={`label-${labelled[0]}`}
          label="Label"
          maxLength={BOARD_LIMITS.label}
          value={String(read(labelled[1], 'label') ?? '')}
          onSave={(v) =>
            patch([labelled], () => ({ label: v.trim() || undefined }))
          }
        />
      )}
      {only && text && (
        <DraftField
          key={`text-${only[0]}`}
          label="Text"
          multiline
          maxLength={BOARD_LIMITS.itemText}
          value={text.text}
          onSave={(v) => {
            if (v.trim()) patch([only], () => ({ text: v }));
          }}
        />
      )}
      {only && clock && (
        <DraftField
          key={`time-${only[0]}`}
          label="Time in the fight"
          value={clockText(clock.t)}
          onSave={(v) => {
            const t = parseTime(v);
            if (t === null) {
              return `Use a time like 1:35, up to ${clockText(BOARD_LIMITS.maxTime)}.`;
            }
            patch([only], () => ({ t }));
            return undefined;
          }}
        />
      )}

      {sized.length > 0 && (
        <Row title="Size">
          <Press name="Smaller" onClick={() => resize(1 / 1.15)}>
            −
          </Press>
          <Press name="Bigger" onClick={() => resize(1.15)}>
            +
          </Press>
        </Row>
      )}

      {strokes.length > 0 && (
        <>
          <Row title="Thickness">
            {[1, 2, 3, 4].map((n) => (
              <Press
                key={n}
                name={`Thickness ${n}`}
                aria-pressed={thick === n}
                className={cn(thick === n && 'border-brand bg-row-selected')}
                onClick={() => patch(strokes, () => ({ thick: n }))}
              >
                {n}
              </Press>
            ))}
          </Row>
          <OnOff
            label="Dashed"
            checked={strokes.every(([, i]) => read(i, 'dash') === true)}
            onChange={(on) =>
              patch(strokes, () => ({ dash: on ? true : undefined }))
            }
          />
        </>
      )}

      {areas.length > 0 && (
        <OnOff
          label="Filled"
          checked={filled.every(Boolean)}
          note={common(filled) === null ? 'some are' : undefined}
          onChange={(on) =>
            patch(areas, () => ({ fill: on ? undefined : false }))
          }
        />
      )}

      {donuts.length > 0 && (
        <Row title="Hole">
          <Press name="Smaller hole" onClick={() => hole(-0.1)}>
            −
          </Press>
          <Press name="Bigger hole" onClick={() => hole(0.1)}>
            +
          </Press>
        </Row>
      )}

      {cones.length > 0 && (
        <DraftField
          key={`angle-${cones.map(([id]) => id).join()}`}
          label="Angle"
          inputMode="numeric"
          value={angle === null ? '' : String(angle)}
          onSave={(v) => {
            const n = v.trim() ? Number(v) : NaN;
            if (!(n >= 5 && n <= 355)) return 'Use a number from 5 to 355.';
            patch(cones, () => ({ angle: n }));
            return undefined;
          }}
        />
      )}

      {turning.length > 0 && (
        <Row title="Turn">
          <Press name="Turn left" onClick={() => turn(-15)}>
            −15°
          </Press>
          <Press name="Turn right" onClick={() => turn(15)}>
            +15°
          </Press>
          {facing.length > 0 && (
            <Press onClick={() => patch(facing, () => ({ rot: undefined }))}>
              No direction
            </Press>
          )}
        </Row>
      )}

      <OnOff
        label={phase ? `On every page of ${phase}` : 'On every page'}
        checked={allShared}
        disabled={!fits}
        note={placeNote}
        onChange={(on) =>
          send(placeItems(data, ids, on ? { phase } : { page: pageId }))
        }
      />

      <div className="flex flex-wrap gap-1">
        <Press onClick={() => send(restack(data, ids, 1))}>To front</Press>
        <Press onClick={() => send(restack(data, ids, -1))}>To back</Press>
        <Press
          onClick={duplicate}
          disabled={!canCopy}
          title={canCopy ? undefined : 'No room for more things'}
        >
          Duplicate
        </Press>
        <Press
          onClick={() => {
            send(deleteItems(ids));
            select([]);
          }}
        >
          Delete
        </Press>
      </div>
    </section>
  );
};

export default Properties;
