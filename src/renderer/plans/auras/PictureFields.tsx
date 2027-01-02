// [RoomFortyRecorder] What an aura rule's picture goes by, and which other
// debuffs it also shows for.
import React from 'react';
import type { CollabOp } from '../model';
import { planText } from '../planItems';
import { FIELD, useDraft } from '../ReminderSettings';
import { FIELD_LABEL, Options } from './fields';
import { lengthHint, mixUps, mixUpText } from './mixUps';
import {
  AuraRule,
  Look,
  PICTURE_LIMITS,
  sectionOf,
  setRuleField,
} from './model';
import { DISPELS, filled } from './pictures';
import type { Found } from './useSeen';

const DISPEL_LABEL = Object.fromEntries(DISPELS.map((d) => [d, d]));
const KEEP_ONE = 'A picture has to go by at least one of these';

/** Applies on blur or Enter; what it can't take goes back to what it was. */
const Box = ({
  label,
  stored,
  onCommit,
  ...rest
}: {
  label: string;
  stored: string;
  onCommit: (text: string) => void;
} & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'onBlur' | 'onKeyDown'
>) => {
  const draft = useDraft(stored);
  const commit = () => {
    const text = planText(draft.text);
    draft.done();
    if (text !== stored) onCommit(text);
  };
  return (
    <label className={FIELD_LABEL}>
      {label}
      <input
        {...rest}
        className={FIELD}
        value={draft.text}
        onChange={(e) => draft.edit(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  );
};

const PictureFields = ({
  id,
  rule,
  name,
  found,
  canEdit,
  send,
}: {
  id: string;
  rule: AuraRule;
  /** The debuff's name, also when the rule was added before it was known. */
  name: string;
  /** The debuffs of this boss; null for every boss. */
  found: Found | null;
  canEdit: boolean;
  send: (ops: CollabOp[]) => void;
}) => {
  const section = sectionOf(rule);
  const look = rule.look ?? {};
  const onlyOne = Object.keys(look).length === 1;
  const setLook = (change: Look) => {
    const next = filled({ ...look, ...change });
    if (Object.keys(next).length) send(setRuleField(id, 'look', next, section));
  };
  const setLength = (text: string) => {
    // It has to go by something.
    if (!text)
      return setLook({ maxDur: undefined, ...(onlyOne && { boss: true }) });
    const seconds = Math.round(Number(text.replace(',', '.')) * 10) / 10;
    const [min, max] = PICTURE_LIMITS.maxDur;
    return seconds >= min && seconds <= max && setLook({ maxDur: seconds });
  };
  const setText = (text: string) =>
    send(
      setRuleField(
        id,
        'show',
        filled({ ...rule.show!, text: text || undefined }),
        section,
      ),
    );

  const seen = found?.status === 'ready' ? found.seen : null;
  let others: string;
  if (!found || seen) others = mixUpText({ ...rule, name }, seen);
  else if (found.status === 'loading') others = 'Comparing with our pulls…';
  else
    others =
      "The debuffs of this boss didn't load, so we can't say what else it shows for.";

  return (
    <div
      role="group"
      aria-label="What the picture goes by"
      className="flex flex-col gap-2 rounded-md border border-panel-line bg-panel-deep p-2.5"
    >
      <p className="m-0 text-xs text-foreground">
        The game doesn&apos;t let an addon pick this debuff by name. The picture
        shows for every debuff that fits all of these, as long as it lasts.
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] items-end gap-2">
        {rule.show?.as === 'text' && (
          <Box
            label="Text"
            stored={rule.show.text ?? ''}
            placeholder={name}
            maxLength={PICTURE_LIMITS.text}
            disabled={!canEdit}
            onCommit={setText}
          />
        )}
        <Box
          label="Lasts at most (seconds)"
          stored={String(look.maxDur ?? '')}
          placeholder="Any length"
          inputMode="decimal"
          disabled={!canEdit}
          onCommit={setLength}
        />
        <label className={FIELD_LABEL}>
          Dispel type
          <select
            className={FIELD}
            disabled={!canEdit}
            title={onlyOne && look.dispel ? KEEP_ONE : undefined}
            value={look.dispel ?? ''}
            onChange={(e) => setLook({ dispel: e.target.value || undefined })}
          >
            {!(onlyOne && look.dispel) && <option value="">Any</option>}
            <Options labels={DISPEL_LABEL} value={look.dispel ?? ''} />
          </select>
        </label>
        <label
          className="flex h-8 items-center gap-2 text-[13px]"
          title={onlyOne && look.boss ? KEEP_ONE : undefined}
        >
          <input
            type="checkbox"
            className="accent-brand"
            disabled={!canEdit || (onlyOne && look.boss)}
            checked={!!look.boss}
            onChange={(e) => setLook({ boss: e.target.checked || undefined })}
          />
          Boss debuffs only
        </label>
      </div>
      {seen && (
        <p className="m-0 text-xs text-foreground num">
          {lengthHint(rule, seen)}
        </p>
      )}
      {look.boss && (
        <p className="m-0 text-xs text-warning">
          A debuff from an add or the ground may not count as a boss debuff. If
          this one doesn&apos;t, its picture never shows.
        </p>
      )}
      {seen && ['no', 'partly'].includes(mixUps(rule, seen).own) && (
        <p role="status" className="m-0 text-xs text-warning num">
          {name} lasted longer than {look.maxDur} s in our pulls, so its picture
          may never show.
        </p>
      )}
      <p
        data-testid="mix-ups"
        className="m-0 text-[13px] text-foreground-lighter num"
      >
        {others}
      </p>
    </div>
  );
};

export default PictureFields;
