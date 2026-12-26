// Read live from module-level caches that fill in after a render (see
// logs/SpellIcon.tsx), so the React Compiler must not memoize here.
'use no memo';

// [RoomFortyRecorder] Cooldown plans: a spell's icon as the planner's chip
// mark (rounded square). Falls back to the catalog's two-letter mark while
// the icon loads. Rings and tints are drawn by the caller.
import React from 'react';
import { GameIcon } from '../../AbilityCard';
import { useSpell } from '../../logs/SpellIcon';
import { cn } from '../../components/utils';
import { useItem } from '../itemInfo';

const ChipIcon = ({
  spellId,
  itemId,
  size = 22,
  mark,
  className,
  style,
}: {
  spellId: number;
  /** Show this item's icon instead (the spell's until it is known). */
  itemId?: number;
  size?: number;
  /** Shown behind the icon until it loads. */
  mark?: string;
  className?: string;
  style?: React.CSSProperties;
}) => {
  const spell = useSpell(spellId);
  const item = useItem(itemId).info;
  const icon = item?.icon ?? spell?.icon;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative grid shrink-0 place-items-center overflow-hidden rounded-[5px] bg-panel-raised text-[10px] font-semibold text-foreground-lighter',
        className,
      )}
      style={{ width: size, height: size, ...style }}
    >
      {mark}
      {icon && (
        <GameIcon
          icon={icon}
          className="absolute inset-0 h-full w-full rounded-[5px]"
        />
      )}
    </span>
  );
};

export default ChipIcon;
