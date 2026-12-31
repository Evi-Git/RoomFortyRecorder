// The icon and name are read from a module-level cache that fills in after a
// render (see logs/SpellIcon.tsx), so the React Compiler must not memoize here.
'use no memo';

// [RoomFortyRecorder] One aura sound rule. Every control sends one small op.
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
import {
  AuraRule,
  DIFF_LABEL,
  DIFFS,
  LIMITS,
  ON_LABEL,
  removeRule,
  ruleWarnings,
  setRuleField,
  soundFile,
  UNIT_LABEL,
} from './model';
import playSound from './play';
import SoundPicker from './SoundPicker';

const SPECS = Object.keys(specializationById)
  .map(Number)
  .filter((id) => id > 0)
  .sort((a, b) => specLabel(a).localeCompare(specLabel(b)));

const EVERY = [0, 1, 2, 3, 5];

/** A value from a newer server is listed too, so the box doesn't lie. */
const Options = ({
  labels,
  value,
}: {
  labels: Record<string, string>;
  value: string;
}) => (
  <>
    {Object.entries(labels).map(([key, label]) => (
      <option key={key} value={key}>
        {label}
      </option>
    ))}
    {!Object.hasOwn(labels, value) && <option value={value}>{value}</option>}
  </>
);

const label = 'flex min-w-0 flex-col gap-1 text-xs text-foreground';

const RuleCard = ({
  id,
  rule,
  inUse,
  canEdit,
  send,
}: {
  id: string;
  rule: AuraRule;
  /** The sounds this list's rules use. */
  inUse: readonly string[];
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
  const file = soundFile(String(rule.sound));
  const set = <F extends keyof AuraRule>(
    field: F,
    value: AuraRule[F] | undefined,
  ) => send(setRuleField(id, field, value));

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
      aria-label={`${name} sound`}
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
              onClick={() => send(removeRule(id))}
            >
              <Trash2 size={15} />
            </Button>
          </>
        )}
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
        <label className={label}>
          Whose debuff
          <select
            className={FIELD}
            disabled={!canEdit}
            value={rule.unit}
            onChange={(e) => set('unit', e.target.value)}
          >
            <Options labels={UNIT_LABEL} value={rule.unit} />
          </select>
        </label>
        <label className={label}>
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
        <div className="flex items-end gap-1">
          <div className={cn(label, 'flex-1')}>
            Sound
            <SoundPicker
              value={String(rule.sound)}
              inUse={inUse}
              disabled={!canEdit}
              onPick={(v) => set('sound', v)}
            />
          </div>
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
        </div>
        <label className={label}>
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
              <option value={rule.every}>{rule.every} s apart at least</option>
            )}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div
          role="group"
          aria-label="Who hears it"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="text-xs text-foreground">Who hears it</span>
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
              aria-label="Add who hears it"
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
            const only = diffs.length === 1 && diffs[0] === d;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={diffs.includes(d)}
                disabled={!canEdit || only}
                title={only ? 'At least one difficulty' : undefined}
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
