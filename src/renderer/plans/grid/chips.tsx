// [RoomFortyRecorder] Cooldown plans, Grid: spell chips. The real spell icon
// is the mark once its name is known; until then (and offline) the catalog's
// short abbreviation stands in. States are rings, never changes to the icon.
import React from 'react';
import SpellIcon, { useSpell } from '../../logs/SpellIcon';
import { cn } from '../../components/utils';
import { MECH_COLORS } from '../../brand';
import type { AbilityKind } from '../model';
import { tint } from './rowLook';

export const ChipFace = ({
  spellId,
  abbr,
  name,
  muted,
}: {
  spellId: number;
  abbr: string;
  name?: string;
  /** Absent raider: fade the icon (a graphic), never the text. */
  muted?: boolean;
}) => {
  const icon = useSpell(spellId)?.icon;
  if (icon)
    return (
      <span className={cn('inline-flex', muted && 'opacity-60')}>
        <SpellIcon spellId={spellId} name={name} />
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className={cn(
        'text-xs font-semibold leading-none',
        muted && 'text-foreground-lighter',
      )}
    >
      {abbr}
    </span>
  );
};

type ChipProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  spellId: number;
  abbr: string;
  name?: string;
  /** Class colour of the raider. */
  color: string;
  selected?: boolean;
  onCooldown?: boolean;
  muted?: boolean;
  className?: string;
  style?: React.CSSProperties;
};

/** A placed cooldown (24 px). */
export const SpellChip = ({
  spellId,
  abbr,
  name,
  color,
  selected,
  onCooldown,
  muted,
  className,
  style,
  ...rest
}: ChipProps) => (
  <button
    type="button"
    {...rest}
    style={{ background: muted ? tint(color, 40) : color, ...style }}
    className={cn(
      'grid h-6 w-6 shrink-0 place-items-center rounded-[5px] border-0 p-0 text-primary-foreground',
      onCooldown && 'ring-2 ring-error-text',
      selected && 'outline outline-2 outline-offset-2 outline-brand',
      className,
    )}
  >
    <ChipFace spellId={spellId} abbr={abbr} name={name} muted={muted} />
  </button>
);

/** A boss cast in a column header: kind ring, 20% tint fill. */
export const BossChip = ({
  spellId,
  kind,
  name,
}: {
  spellId: number;
  kind: AbilityKind | null;
  name: string;
}) => {
  const color = MECH_COLORS[kind ?? 'other'];
  return (
    <span
      className="grid h-[22px] w-[22px] place-items-center rounded-[5px] text-foreground-lighter"
      style={{
        background: `color-mix(in srgb, ${color} 20%, transparent)`,
        border: `1.5px solid ${color}`,
      }}
    >
      <ChipFace
        spellId={spellId}
        abbr={(name.trim()[0] ?? '?').toUpperCase()}
        name={name}
      />
    </span>
  );
};
