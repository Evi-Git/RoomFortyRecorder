// [RoomFortyRecorder] Roster, Raid team: how a character looks (wave 3): the
// class-coloured name, the spec icon and the status chip.
import React from 'react';
import { classColorOf } from '../../plans/grid/rowLook';
import { specImages } from '../../images';
import { cn } from '../../components/utils';
import { CLASS_INFO, ClassToken, isClassToken, specLabel } from '../classData';
import { CharStatus, ROLE_LABEL, Role } from '../model';

export const classNameOf = (token: string): string =>
  isClassToken(token) ? CLASS_INFO[token].name : '';

/** Spec as the game writes it ("Holy Paladin") or the class alone, or ''. */
export const specText = (spec: number, cls: string): string =>
  (spec && specLabel(spec)) || classNameOf(cls);

export const classColor = (token: string): string => classColorOf(token);

/** The spec's icon (16 px), or an empty box while the spec is unknown. */
export const SpecIcon = ({
  spec,
  className,
}: {
  spec: number;
  className?: string;
}) => {
  const src = spec ? specImages[spec as keyof typeof specImages] : undefined;
  return src ? (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      className={cn('h-4 w-4 shrink-0 rounded-sm', className)}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block h-4 w-4 shrink-0 rounded-sm border border-dashed border-panel-line',
        className,
      )}
    />
  );
};

const STATUS_LABEL: Record<CharStatus, string> = {
  main: 'Main',
  alt: 'Alt',
  inactive: 'Inactive',
};
export const statusLabel = (status: CharStatus) => STATUS_LABEL[status];

export const StatusChip = ({ status }: { status: CharStatus }) => (
  <span
    className={cn(
      'rounded-full border px-1.5 py-px text-[11px] leading-4',
      status === 'main' && 'border-brand text-brand',
      status === 'alt' && 'border-panel-line text-foreground',
      status === 'inactive' && 'border-panel-line text-foreground',
    )}
  >
    {STATUS_LABEL[status]}
  </span>
);

export const roleSingular: Record<Role, string> = {
  tank: 'Tank',
  healer: 'Healer',
  melee: 'Melee',
  ranged: 'Ranged',
};

export const roleTitle = (role: Role) => ROLE_LABEL[role];
export type { ClassToken };

/** Inputs and selects in dialogs and cards. */
export const fieldClass =
  'h-8 rounded-md border border-panel-line bg-panel-raised px-2 text-sm text-foreground-lighter placeholder:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand';
