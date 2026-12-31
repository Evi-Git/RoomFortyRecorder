// Item names are read live from a module-level cache (itemInfo.ts), so the
// React Compiler must not memoize here.
'use no memo';

// [RoomFortyRecorder] Cooldown plans: the settings of two or more selected
// lines (cooldowns and general assignments) at once.
import React from 'react';
import { X } from 'lucide-react';
import { getWoWClassColor } from '../rendererutils';
import type { WoWCharacterClassType } from 'main/constants';
import { Button } from '../components/Button/Button';
import { cn } from '../components/utils';
import { usePlanEditor } from './editor';
import { useItem } from './itemInfo';
import { clock } from './layout';
import { isNoteId, lineOf } from './look';
import { removeCd, removeNote } from './model';
import { cdName, shownSpell } from './planItems';
import ReminderSettings from './ReminderSettings';
import { planSpell } from './spells';
import ChipIcon from './timeline/ChipIcon';
import { rowClass, whoLabel } from './timeline/geometry';

const LISTED = 8;

/** A line's icon: a cooldown's on its class color, a note's own or a dashed mark. */
export const LineIcon = ({ id, size = 22 }: { id: string; size?: number }) => {
  const { plan } = usePlanEditor();
  const cd = plan.cds[id];
  if (cd) {
    const row = plan.rows[cd.row];
    return (
      <ChipIcon
        spellId={cd.showSpellId ?? cd.spellId}
        itemId={cd.showSpellId ? undefined : cd.itemId}
        size={size}
        mark={planSpell(shownSpell(cd))?.abbr}
        style={{
          background: getWoWClassColor(
            ((row && rowClass(row)) || 'UNKNOWN') as WoWCharacterClassType,
          ),
        }}
      />
    );
  }
  const note = plan.notes[id];
  if (note?.spellId || note?.itemId)
    return (
      <ChipIcon
        spellId={note.spellId ?? 0}
        itemId={note.spellId ? undefined : note.itemId}
        size={size}
      />
    );
  return (
    <span
      aria-hidden="true"
      className="shrink-0 rounded-[5px] border border-dashed border-brand bg-panel-raised"
      style={{ width: size, height: size }}
    />
  );
};

const Line = ({ id }: { id: string }) => {
  const { plan } = usePlanEditor();
  const cd = plan.cds[id];
  const note = plan.notes[id];
  const item = useItem(cd?.itemId);
  const line = cd ?? note;
  if (!line) return null;
  const name = cd ? cdName(cd, item.info?.name) : note.text;
  const who = cd
    ? (plan.rows[cd.row]?.name ?? 'Someone')
    : whoLabel(note.who, plan.rows);
  return (
    <li className="flex items-center gap-2">
      <LineIcon id={id} />
      <span className="min-w-0 flex-1 truncate" title={name}>
        {name}
      </span>
      <span className="max-w-[90px] truncate text-foreground">{who}</span>
      <span className="tabular-nums text-foreground">{clock(line.t)}</span>
    </li>
  );
};

const LinesSettings = ({
  ids,
  onClose,
  variant = 'panel',
}: {
  ids: readonly string[];
  onClose: () => void;
  variant?: 'panel' | 'popover';
}) => {
  const { plan, doc, mayEditCd, mayEditAll } = usePlanEditor();
  const lines = ids
    .filter((id) => lineOf(plan, id))
    .sort(
      (a, b) => lineOf(plan, a)!.t - lineOf(plan, b)!.t || a.localeCompare(b),
    );
  const editable = lines.filter((id) =>
    isNoteId(id) ? mayEditAll : mayEditCd(plan.cds[id]),
  );
  const title = `${lines.length} lines`;
  return (
    <section
      aria-label={`${title} settings`}
      data-testid="lines-settings"
      className={cn(
        'flex flex-col gap-3.5 text-[13px] text-foreground-lighter',
        variant === 'popover' && 'w-[320px] p-4',
      )}
    >
      <div className="flex items-center gap-2.5">
        <h2 className="m-0 flex-1 font-display text-lg font-bold leading-[22px]">
          {title}
        </h2>
        <Button variant="ghost" size="xs" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </Button>
      </div>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {lines.slice(0, LISTED).map((id) => (
          <Line key={id} id={id} />
        ))}
        {lines.length > LISTED && (
          <li className="text-foreground">+{lines.length - LISTED} more</li>
        )}
      </ul>
      {editable.length < lines.length && (
        <p role="note" className="m-0 text-foreground">
          {editable.length} of {lines.length} can be changed. The others are
          other raiders&apos;.
        </p>
      )}
      <ReminderSettings ids={editable} />
      {editable.length > 0 && (
        <Button
          size="xs"
          variant="ghost"
          className="self-start border border-input text-error-text"
          onClick={() => {
            doc.send(
              editable.flatMap((id) =>
                isNoteId(id) ? removeNote(id) : removeCd(id),
              ),
            );
            onClose();
          }}
        >
          Remove {editable.length}
        </Button>
      )}
    </section>
  );
};

export default LinesSettings;
