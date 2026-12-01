// [RoomFortyRecorder] Cooldown plans, Grid: spell chips. The real spell icon
// is the mark once its name is known; until then (and offline) the catalog's
// short abbreviation stands in. States are rings, never changes to the icon.
import React from 'react';
import SpellIcon, { useSpell } from '../../logs/SpellIcon';
import { cn } from '../../components/utils';
import { MECH_COLORS } from '../../brand';
import type { AbilityKind } from '../model';

export const ChipFace = ({
  spellId,
  abbr,
  name,
}: {
  spellId: number;
  abbr: string;
  name?: string;
}) => {
  const icon = useSpell(spellId)?.icon;
  if (icon) return <SpellIcon spellId={spellId} name={name} />;
  return (
    <span aria-hidden="true" className="text-xs font-semibold leading-none">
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
    style={{ background: color, ...style }}
    className={cn(
      'grid h-6 w-6 shrink-0 place-items-center rounded-[5px] border-0 p-0 text-walnut',
      onCooldown && 'ring-2 ring-error-text',
      selected && 'outline outline-2 outline-offset-2 outline-brand',
      muted && 'opacity-60',
      className,
    )}
  >
    <ChipFace spellId={spellId} abbr={abbr} name={name} />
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
