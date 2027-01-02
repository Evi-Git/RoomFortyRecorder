// The icon and name are read from a module-level cache that fills in after a
// render (see logs/SpellIcon.tsx), so the React Compiler must not memoize here.
'use no memo';

// [RoomFortyRecorder] One aura rule: its sound, its picture, or both. Every
// control sends one small change.
import React from 'react';
import { Play, Trash2, X } from 'lucide-react';
import { specializationById } from 'main/constants';
import { Button } from '../../components/Button/Button';
import MiniSwitch from '../../components/Switch/MiniSwitch';
import { cn } from '../../components/utils';
import SpellIcon, { useSpell } from '../../logs/SpellIcon';
import type { CollabOp, NoteWho } from '../model';
import { isNoteWho } from '../model';
import { FIELD } from '../ReminderSettings';
import { specLabel, whoLabel } from '../timeline/geometry';
import { GroupOptions } from '../timeline/NotesLane';
import { FIELD_LABEL, Options } from './fields';
import { firstLook } from './mixUps';
import {
  AuraRule,
  DIFF_LABEL,
  DIFFS,
  LIMITS,
  ON_LABEL,
  removeRule,
  ruleWarnings,
  sectionOf,
  setRuleField,
  soundFile,
  UNIT_LABEL,
} from './model';
import PictureFields from './PictureFields';
import {
  canStandAlone,
  isMisfit,
  PICTURE_LABEL,
  picturesFor,
  setPicture,
  setSound,
  setUnit,
} from './pictures';
import playSound from './play';
import SoundPicker from './SoundPicker';
import type { Found } from './useSeen';

const SPECS = Object.keys(specializationById)
  .map(Number)
  .filter((id) => id > 0)
  .sort((a, b) => specLabel(a).localeCompare(specLabel(b)));

const EVERY = [0, 1, 2, 3, 5];

const only = (labels: Record<string, string>, keys: readonly string[]) =>
  Object.fromEntries(keys.map((key) => [key, labels[key]]));

const RuleCard = ({
  id,
  rule,
  inUse,
  pictures,
  found,
  canEdit,
  send,
}: {
  id: string;
  rule: AuraRule;
  /** The sounds this list's rules use. */
  inUse: readonly string[];
  /** The server knows pictures. */
  pictures: boolean;
  /** The debuffs of this boss; null for every boss. */
  found: Found | null;
  canEdit: boolean;
  send: (ops: CollabOp[]) => void;
}) => {
  // A rule added before its name was known gets the looked-up one here.
  const spell = useSpell(rule.spellId);
  const name =
    rule.name === `Spell ${rule.spellId}` && spell?.name
      ? spell.name
      : String(rule.name);
  const who = Array.isArray(rule.who) ? rule.who : [];
  const diffs = Array.isArray(rule.diffs) ? rule.diffs : [...DIFFS];
  const hasSound = rule.sound !== undefined;
  const file = hasSound ? soundFile(String(rule.sound)) : null;
  const section = sectionOf(rule);
  const set = <F extends keyof AuraRule>(
    field: F,
    value: AuraRule[F] | undefined,
  ) => send(setRuleField(id, field, value, section));
  const shows = pictures && !!rule.show;
  const fitting = picturesFor(rule.unit);
  const misfit = shows && isMisfit(rule);
  let whoTitle = 'Who hears it';
  if (shows) whoTitle = hasSound ? 'Who gets it' : 'Who sees it';

  const toggleDiff = (d: number) => {
    const next = diffs.includes(d)
      ? diffs.filter((x) => x !== d)
      : [...diffs, d].sort((a, b) => a - b);
    if (!next.length) return;
    set('diffs', DIFFS.every((x) => next.includes(x)) ? undefined : next);
  };
  const setWho = (next: NoteWho[]) =>
    set('who', next.length ? next : undefined);

  return (
    <li
      aria-label={`${name} ${hasSound ? 'sound' : 'picture'}`}
      data-rule={id}
      className="flex flex-col gap-3 rounded-lg border border-panel-line bg-panel p-3 text-[13px]"
    >
      <div className="flex items-center gap-2.5">
        <SpellIcon spellId={rule.spellId} name={name} />
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h3 className="m-0 truncate text-sm font-semibold">{name}</h3>
          <span className="shrink-0 text-xs text-foreground num">
            {rule.spellId}
          </span>
        </div>
        {rule.off && <span className="text-xs text-warning">Off</span>}
        {canEdit && (
          <>
            <MiniSwitch
              label={`${name}: on`}
              checked={!rule.off}
              onChange={(on) => set('off', on ? undefined : true)}
            />
            <Button
              variant="ghost"
              size="xs"
              aria-label={`Delete ${name}`}
              title="Delete (Ctrl+Z brings it back)"
              onClick={() => send(removeRule(id, section))}
            >
              <Trash2 size={15} />
            </Button>
          </>
        )}
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
        <label className={FIELD_LABEL}>
          Whose debuff
          <select
            className={FIELD}
            disabled={!canEdit}
            value={rule.unit}
            onChange={(e) =>
              // A server from before pictures takes one field, not the picture.
              pictures
                ? send(setUnit(id, rule, e.target.value))
                : set('unit', e.target.value)
            }
          >
            <Options
              labels={
                hasSound
                  ? UNIT_LABEL
                  : only(UNIT_LABEL, ['me', 'cotank', 'raid'])
              }
              value={rule.unit}
            />
          </select>
        </label>
        {hasSound && (
          <label className={FIELD_LABEL}>
            When
            <select
              className={FIELD}
              disabled={!canEdit}
              value={rule.on}
              onChange={(e) => set('on', e.target.value)}
            >
              <Options labels={ON_LABEL} value={rule.on} />
            </select>
          </label>
        )}
        <div className="flex items-end gap-1">
          <div className={cn(FIELD_LABEL, 'flex-1')}>
            Sound
            <SoundPicker
              value={hasSound ? String(rule.sound) : undefined}
              inUse={inUse}
              disabled={!canEdit}
              onPick={(v) => send(setSound(id, rule, v))}
              onNone={
                hasSound && shows && canStandAlone(rule)
                  ? () => send(setSound(id, rule, null))
                  : undefined
              }
            />
          </div>
          {hasSound && (
            <Button
              variant="secondary"
              size="xs"
              className="h-8"
              aria-label={`Play ${rule.sound}`}
              title={file ? 'Play' : 'Only Toolkit sounds play here'}
              disabled={!file}
              onClick={() => file && playSound(file)}
            >
              <Play size={14} />
            </Button>
          )}
        </div>
        {hasSound && (
          <label className={FIELD_LABEL}>
            How often
            <select
              className={FIELD}
              disabled={!canEdit}
              value={rule.every ?? ''}
              onChange={(e) =>
                set(
                  'every',
                  e.target.value === '' ? undefined : Number(e.target.value),
                )
              }
            >
              <option value="">
                {rule.unit === 'raid' ? 'Once a second at most' : 'Every time'}
              </option>
              {EVERY.map((n) => (
                <option key={n} value={n}>
                  {n ? `${n} s apart at least` : 'No limit'}
                </option>
              ))}
              {rule.every !== undefined && !EVERY.includes(rule.every) && (
                <option value={rule.every}>
                  {rule.every} s apart at least
                </option>
              )}
            </select>
          </label>
        )}
        {pictures && (
          <label className={FIELD_LABEL}>
            Picture
            <select
              className={FIELD}
              // One that is there can always go. A first one goes by what our pulls saw.
              disabled={
                !canEdit ||
                (!rule.show && (!fitting.length || found?.status === 'loading'))
              }
              title={
                fitting.length || rule.show
                  ? undefined
                  : 'The boss can only have a sound'
              }
              value={rule.show?.as ?? ''}
              onChange={(e) =>
                send(
                  setPicture(
                    id,
                    rule,
                    e.target.value || null,
                    firstLook(
                      rule,
                      found?.status === 'ready' ? found.seen : null,
                    ),
                  ),
                )
              }
            >
              {hasSound && <option value="">None</option>}
              <Options
                labels={only(
                  PICTURE_LABEL,
                  misfit ? [...fitting, rule.show!.as] : fitting,
                )}
                value={rule.show?.as ?? ''}
              />
            </select>
          </label>
        )}
      </div>

      {misfit && (
        <p className="m-0 text-xs text-warning">
          Nobody sees this picture: it can&apos;t be{' '}
          {UNIT_LABEL[rule.unit].toLowerCase()}. Choose another one, or None.
        </p>
      )}
      {shows && !misfit && (
        <PictureFields
          id={id}
          rule={rule}
          name={name}
          found={found}
          canEdit={canEdit}
          send={send}
        />
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div
          role="group"
          aria-label={whoTitle}
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="text-xs text-foreground">{whoTitle}</span>
          {!who.length && <span>Everyone</span>}
          {who.map((w) => (
            <span
              key={w}
              className="flex items-center gap-1 rounded-full border border-panel-line bg-panel-raised px-2 py-0.5 text-xs"
            >
              {whoLabel(w, {})}
              {canEdit && (
                <button
                  type="button"
                  aria-label={`Remove ${whoLabel(w, {})}`}
                  className="grid place-items-center rounded border-0 bg-transparent p-0 text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
                  onClick={() => setWho(who.filter((x) => x !== w))}
                >
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
          {canEdit && who.length < LIMITS.who && (
            <select
              aria-label={`Add ${whoTitle.toLowerCase()}`}
              className="h-7 w-24 rounded-md border border-input bg-walnut px-1 text-xs text-foreground-lighter"
              value=""
              onChange={(e) => {
                const w = e.target.value;
                if (isNoteWho(w) && !who.includes(w)) setWho([...who, w]);
              }}
            >
              <option value="">{who.length ? 'Add…' : 'Only…'}</option>
              <GroupOptions />
              <optgroup label="Specs">
                {SPECS.map((s) => (
                  <option key={s} value={`spec:${s}`}>
                    {specLabel(s)}
                  </option>
                ))}
              </optgroup>
            </select>
          )}
        </div>
        <div
          role="group"
          aria-label="Difficulties"
          className="flex items-center gap-1"
        >
          {DIFFS.map((d) => {
            const last = diffs.length === 1 && diffs[0] === d;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={diffs.includes(d)}
                disabled={!canEdit || last}
                title={last ? 'At least one difficulty' : undefined}
                onClick={() => toggleDiff(d)}
                className={cn(
                  'rounded-md border px-2 py-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  diffs.includes(d)
                    ? 'border-brand bg-row-selected text-foreground-lighter'
                    : 'border-panel-line bg-transparent text-foreground',
                )}
              >
                {DIFF_LABEL[d]}
              </button>
            );
          })}
        </div>
      </div>

      {ruleWarnings(rule).length > 0 && (
        <ul role="note" className="m-0 list-none p-0 text-xs text-warning">
          {ruleWarnings(rule).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </li>
  );
};

export default RuleCard;
