// Read live from a module-level cache that fills in after a render (see
// logs/SpellIcon.tsx), so the React Compiler must not memoize here.
'use no memo';

// [RoomFortyRecorder] Cooldown plans: how one or several lines look and sound in
// game, for everyone. One control per field; "Mixed" where the lines differ.
// Every change is one send (one undo step) of only what differs.
import React from 'react';
import { WoWClassColor } from 'main/constants';
import { Button } from '../components/Button/Button';
import MiniSwitch from '../components/Switch/MiniSwitch';
import { cn } from '../components/utils';
import { usePlanEditor } from './editor';
import GlowGrid from './GlowGrid';
import ItemPicker from './ItemPicker';
import { useItem, useItems } from './itemInfo';
import {
  DisplayType,
  isNoteId,
  LineIds,
  lineValue,
  LOOK_LIMITS,
  resetLines,
  setLineField,
  Shared,
  sharedValue,
} from './look';
import type { CollabOp } from './model';
import { cdName, planText, shownItem } from './planItems';
import { planSpell } from './spells';
import { classLabel } from './timeline/geometry';
import { TOOLKIT_SOUNDS } from './toolkitSounds';

export type ReminderSettingsProps = {
  /** The cooldowns and notes to change: only ones this person may edit. */
  ids: LineIds;
};

export const FIELD =
  'h-8 w-full rounded-md border border-input bg-walnut px-2 text-[13px] text-foreground-lighter disabled:opacity-100';

/** A text field that applies on blur or Enter; remote changes replace the draft. */
export const useDraft = (stored: string, base: string = stored) => {
  const [draft, setDraft] = React.useState<{
    base: string;
    text: string;
  } | null>(null);
  const text = draft && draft.base === base ? draft.text : stored;
  return {
    text,
    edit: (v: string) => setDraft({ base, text: v }),
    done: () => setDraft(null),
    dirty: text !== stored,
  };
};

const STYLE_LABEL: Record<DisplayType, string> = {
  icontext: 'Big Text + Icon',
  text: 'Big Text',
  icon: 'Icon',
  bar: 'Bar',
  circle: 'Circle',
};

/** Every client has these (the addon's Theme.lua BUILTIN_SOUNDS). */
const BUILTIN_SOUNDS = [
  'Raid Warning',
  'Ready Check',
  'Alarm Clock',
  'PvP Queue Ready',
];
const NO_SOUND = 'None';

/** The game's own class colors: these are stored in the plan, not drawn by theme. */
const SWATCHES = Object.entries(WoWClassColor).filter(
  ([token]) => token !== 'UNKNOWN',
);

type Color = [number, number, number, number];
const fromHex = (hex: string): Color => {
  const part = (i: number) =>
    Math.round((parseInt(hex.slice(i, i + 2), 16) / 255) * 1000) / 1000;
  return [part(1), part(3), part(5), 1];
};
const toHex = (c: Color) =>
  `#${c
    .slice(0, 3)
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/**
 * A box over a shared value. Empty + "Mixed" when the lines differ. Leaving it
 * untouched sends nothing; emptying one shared value clears the field.
 */
const TextBox = ({
  id,
  shared,
  onCommit,
  placeholder,
  parse,
  ...rest
}: {
  id: string;
  shared: Shared<string | number>;
  /** null = clear. */
  onCommit: (value: string | null) => void;
  placeholder?: string;
  /** False: not a value this box takes, so it goes back to what it was. */
  parse?: (text: string) => boolean;
} & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'id' | 'placeholder' | 'value'
>) => {
  const stored = shared.mixed ? '' : String(shared.value ?? '');
  const draft = useDraft(stored, shared.mixed ? '\0mixed' : stored);
  const commit = () => {
    const v = planText(draft.text);
    const changed = draft.dirty && v !== stored;
    draft.done();
    if (!changed) return;
    if (v === '') onCommit(null);
    else if (!parse || parse(v)) onCommit(v);
  };
  return (
    <input
      {...rest}
      id={id}
      className={FIELD}
      placeholder={shared.mixed ? 'Mixed' : placeholder}
      value={draft.text}
      onChange={(e) => draft.edit(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
};

/** The color wheel. It fires `input` while dragging; only `change` is sent. */
const ColorWheel = ({
  shared,
  onPick,
}: {
  shared: Shared<Color>;
  onPick: (color: Color) => void;
}) => {
  const input = React.useRef<HTMLInputElement>(null);
  const stored = shared.value ? toHex(shared.value) : '';
  const base = shared.mixed ? 'mixed' : stored;
  const [draft, setDraft] = React.useState<{
    base: string;
    hex: string;
  } | null>(null);
  const hex = draft && draft.base === base ? draft.hex : stored;
  React.useEffect(() => {
    const el = input.current;
    if (!el) return undefined;
    const done = () => {
      // Sent: from here the shared color shows, so Clear and Undo do too.
      setDraft(null);
      onPick(fromHex(el.value));
    };
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  });
  return (
    <span
      className="relative flex h-8 w-20 shrink-0 items-center justify-center rounded-md border border-input bg-walnut text-xs text-foreground focus-within:ring-2 focus-within:ring-brand"
      style={hex ? { background: hex } : undefined}
    >
      {!hex && (shared.mixed ? 'Mixed' : 'Default')}
      <input
        ref={input}
        type="color"
        aria-label="Color"
        title="Pick any color"
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        value={hex || '#ffffff'}
        onChange={(e) => setDraft({ base, hex: e.target.value })}
      />
    </span>
  );
};

const Fields = ({ ids }: ReminderSettingsProps) => {
  const { plan, doc, lookSupported } = usePlanEditor();
  const uid = React.useId();
  const send = (ops: CollabOp[]) => {
    if (ops.length) doc.send(ops);
  };
  const set = <F extends Parameters<typeof setLineField>[2]>(
    field: F,
    value: Parameters<typeof setLineField<F>>[3],
  ) => send(setLineField(doc.plan, ids, field, value));

  const noteIds = ids.filter(isNoteId);
  const hasCds = noteIds.length < ids.length;
  const style = sharedValue(plan, ids, 'displayType');
  const text = sharedValue(plan, ids, 'text');
  const shownSpell = sharedValue(plan, ids, 'shownSpell');
  const colors = sharedValue(plan, ids, 'colors');
  const duration = sharedValue(plan, ids, 'duration');
  const voiceOff = sharedValue(plan, ids, 'ttsDisabled');
  const says = sharedValue(plan, ids, 'ttsText');
  const early = sharedValue(plan, ids, 'ttsTimer');
  const countdown = sharedValue(plan, ids, 'countdown');
  const sound = sharedValue(plan, ids, 'soundName');

  const noteItems = noteIds.map((id) => plan.notes[id]?.itemId);
  const noteItem = noteItems.every((i) => i === noteItems[0])
    ? noteItems[0]
    : undefined;
  const item = useItem(noteItem);
  const hasNoteItem = noteItems.some((i) => i !== undefined);

  const itemOf = (id: string) => plan.cds[id] && shownItem(plan.cds[id]);
  const cdItems = useItems(ids.map(itemOf));

  /** What a line shows when nothing else is written: the voice reads this. */
  const shownText = (id: string) => {
    const own = lineValue(plan, id, 'text');
    if (own) return own;
    const cd = plan.cds[id];
    if (!cd) return '';
    return cd.showSpellId
      ? (planSpell(cd.showSpellId)?.name ?? '')
      : cdName(cd, cdItems.get(itemOf(id)).info?.name);
  };
  const shown = ids.map(shownText);
  const spoken = shown.every((s) => s === shown[0]) ? shown[0] : '';

  const soundNames = [
    ...new Set(
      [...Object.values(plan.cds), ...Object.values(plan.notes)]
        .map((line) => line.soundName)
        .filter((n): n is string => !!n),
    ),
  ]
    .filter(
      (n) =>
        n !== NO_SOUND &&
        !BUILTIN_SOUNDS.includes(n) &&
        !TOOLKIT_SOUNDS.includes(n),
    )
    .sort((a, b) => a.localeCompare(b));

  const resets = resetLines(doc.plan, ids);

  /** A number in range (clamped, one decimal), or nothing changes. */
  const setNumber = (field: 'duration' | 'ttsTimer', value: string | null) => {
    if (value === null) return set(field, null);
    const [min, max] = LOOK_LIMITS[field];
    const n = Math.round(Number(value) * 10) / 10;
    return set(field, Math.min(max, Math.max(min, n)));
  };
  const isNumber = (v: string) => Number.isFinite(Number(v));

  const label = 'flex flex-col gap-1.5 text-foreground';
  const help = 'm-0 text-xs text-foreground';

  const textField = (
    <label className={label} htmlFor={`${uid}-text`}>
      {noteIds.length ? 'Text' : 'Reminder text'}
      <TextBox
        id={`${uid}-text`}
        shared={text}
        maxLength={hasCds ? 120 : 200}
        placeholder={hasCds ? 'Shown with the icon' : ''}
        onCommit={(v) => set('text', v)}
      />
    </label>
  );

  const countdownField = (
    <label className={label} htmlFor={`${uid}-cd`}>
      Countdown
      <select
        id={`${uid}-cd`}
        className={FIELD}
        value={countdown.mixed ? 'mixed' : (countdown.value ?? '')}
        onChange={(e) =>
          set(
            'countdown',
            e.target.value === '' ? null : Number(e.target.value),
          )
        }
      >
        {countdown.mixed && (
          <option value="mixed" disabled>
            Mixed
          </option>
        )}
        <option value="">Raider&apos;s setting</option>
        {(lookSupported || countdown.value === 0) && (
          <option value={0}>Off</option>
        )}
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
          <option key={n} value={n}>
            {n} s before
          </option>
        ))}
      </select>
    </label>
  );

  if (!lookSupported)
    return (
      <div className="flex flex-col gap-3.5" data-testid="reminder-settings">
        {textField}
        {countdownField}
        <p className={help}>
          The guild server needs an update for style, color, voice, sound and
          glow.
        </p>
      </div>
    );

  return (
    <div className="flex flex-col gap-3.5" data-testid="reminder-settings">
      <div className="flex flex-col gap-1.5">
        <label className={label} htmlFor={`${uid}-style`}>
          Style
          <select
            id={`${uid}-style`}
            className={FIELD}
            value={style.mixed ? 'mixed' : (style.value ?? '')}
            onChange={(e) =>
              set('displayType', (e.target.value as DisplayType) || null)
            }
          >
            {style.mixed && (
              <option value="mixed" disabled>
                Mixed
              </option>
            )}
            <option value="">Raider&apos;s default</option>
            {Object.entries(STYLE_LABEL).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {!style.mixed && !style.value && (
          <p className={help}>
            Big Text + Icon unless a raider changed it in /rf.
          </p>
        )}
      </div>

      {textField}

      <div className="flex flex-col gap-1.5">
        <label className={label} htmlFor={`${uid}-spell`}>
          Spell ID
          <TextBox
            id={`${uid}-spell`}
            shared={shownSpell}
            inputMode="numeric"
            placeholder="The line's own"
            parse={(v) => /^\d{1,7}$/.test(v) && Number(v) >= 1}
            onCommit={(v) => set('shownSpell', v === null ? null : Number(v))}
          />
        </label>
        <p className={help}>Shows that spell&apos;s icon and name.</p>
        {noteIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <ItemPicker
              onPick={(picked) =>
                send(
                  noteIds.flatMap((id): CollabOp[] => {
                    const note = doc.plan.notes[id];
                    if (!note) return [];
                    const ops: CollabOp[] = [];
                    if (note.spellId !== undefined)
                      ops.push({ op: 'del', path: ['notes', id, 'spellId'] });
                    if (note.itemId !== picked.itemId)
                      ops.push({
                        op: 'set',
                        path: ['notes', id, 'itemId'],
                        value: picked.itemId,
                      });
                    return ops;
                  }),
                )
              }
            >
              <Button size="xs" variant="secondary">
                Use an item&apos;s icon
              </Button>
            </ItemPicker>
            {hasNoteItem && (
              <span className="flex items-center gap-1">
                <span>
                  {noteItem === undefined
                    ? 'Mixed'
                    : cdName({ spellId: 0, itemId: noteItem }, item.info?.name)}
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label="Clear the item"
                  onClick={() =>
                    send(
                      noteIds
                        .filter(
                          (id) => doc.plan.notes[id]?.itemId !== undefined,
                        )
                        .map(
                          (id): CollabOp => ({
                            op: 'del',
                            path: ['notes', id, 'itemId'],
                          }),
                        ),
                    )
                  }
                >
                  Clear
                </Button>
              </span>
            )}
          </div>
        )}
      </div>

      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1.5 p-0 text-foreground">Color</legend>
        <div className="flex items-center gap-2">
          <ColorWheel shared={colors} onPick={(c) => set('colors', c)} />
          {(colors.mixed || colors.value) && (
            <Button
              size="xs"
              variant="ghost"
              aria-label="Clear the color"
              onClick={() => set('colors', null)}
            >
              Clear
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SWATCHES.map(([token, hex]) => {
            const on =
              !!colors.value && toHex(colors.value) === toHex(fromHex(hex));
            const name = `${classLabel(token)} color`;
            return (
              <button
                key={token}
                type="button"
                aria-label={name}
                aria-pressed={on}
                title={name}
                onClick={() => set('colors', fromHex(hex))}
                className={cn(
                  'h-5 w-5 rounded border border-input p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  on && 'ring-2 ring-brand',
                )}
                style={{ background: hex }}
              />
            );
          })}
        </div>
      </fieldset>

      <label className={label} htmlFor={`${uid}-dur`}>
        Seconds on screen
        <TextBox
          id={`${uid}-dur`}
          shared={duration}
          inputMode="decimal"
          placeholder="Raider's setting"
          parse={isNumber}
          onCommit={(v) => setNumber('duration', v)}
        />
      </label>

      <div className="flex items-center gap-2">
        <span className="text-foreground">Voice</span>
        <MiniSwitch
          label="Voice"
          checked={!voiceOff.mixed && !voiceOff.value}
          onChange={(on) => set('ttsDisabled', on ? null : true)}
        />
        <span>{voiceOff.mixed ? 'Mixed' : voiceOff.value ? 'Off' : 'On'}</span>
      </div>
      <label className={label} htmlFor={`${uid}-says`}>
        Says
        <TextBox
          id={`${uid}-says`}
          shared={says}
          maxLength={LOOK_LIMITS.ttsText}
          placeholder={spoken || 'The shown text'}
          onCommit={(v) => set('ttsText', v)}
        />
      </label>
      <label className={label} htmlFor={`${uid}-early`}>
        Seconds early
        <TextBox
          id={`${uid}-early`}
          shared={early}
          inputMode="decimal"
          placeholder="Raider's setting"
          parse={isNumber}
          onCommit={(v) => setNumber('ttsTimer', v)}
        />
      </label>

      {countdownField}

      <div className="flex flex-col gap-1.5">
        <label className={label} htmlFor={`${uid}-sound`}>
          Sound
          <TextBox
            id={`${uid}-sound`}
            shared={sound}
            list={`${uid}-sounds`}
            maxLength={LOOK_LIMITS.soundName}
            placeholder={NO_SOUND}
            onCommit={(v) => set('soundName', v === NO_SOUND ? null : v)}
          />
        </label>
        <datalist id={`${uid}-sounds`}>
          {[NO_SOUND, ...BUILTIN_SOUNDS, ...TOOLKIT_SOUNDS, ...soundNames].map(
            (n) => (
              <option key={n} value={n} />
            ),
          )}
        </datalist>
        <p className={help}>
          A sound replaces the voice. The name from the raider&apos;s sound
          pack; without it they hear the voice.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-foreground">Raid frame glow</span>
        <GlowGrid
          lists={Object.fromEntries(
            ids.map((id) => [id, lineValue(plan, id, 'glowUnits') ?? []]),
          )}
          onChange={(next) =>
            send(
              Object.entries(next).flatMap(([id, names]) =>
                setLineField(
                  doc.plan,
                  [id],
                  'glowUnits',
                  names.length ? names : null,
                ),
              ),
            )
          }
        />
      </div>

      <Button
        size="xs"
        variant="ghost"
        className="self-start border border-input"
        disabled={!resets.length}
        title="Style, color, voice, sound, glow and countdown back to each raider's own"
        onClick={() => send(resets)}
      >
        Reset all
      </Button>
    </div>
  );
};

/** Keyed by the lines, so a half-typed value never moves to other lines. */
const ReminderSettings = ({ ids }: ReminderSettingsProps) =>
  ids.length ? <Fields key={ids.join()} ids={ids} /> : null;

export default ReminderSettings;
