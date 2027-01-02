// [RoomFortyRecorder] A page's text, with raiders and groups as chips. The
// text is only ever drawn as text (never HTML).
import React from 'react';
import { cn } from '../components/utils';
import { classColor, SpecIcon } from '../roster/team/look';
import { BOARD_HALO, BOARD_INK } from '../theme/colorways';
import { BoardData, BoardPeople, GONE_RAIDER, Mine, parseText } from './model';

const GONE_GROUP = 'Deleted group';

const CHIP =
  'inline-flex items-center gap-1 rounded border bg-panel-raised px-1 align-bottom';

const RichText = ({
  text,
  people,
  groups,
  mine,
  className,
}: {
  text: string;
  people: BoardPeople;
  groups: BoardData['groups'];
  /** My characters and groups: their chips stand out. */
  mine?: Mine;
  className?: string;
}) => (
  <div className={cn('whitespace-pre-wrap break-words', className)}>
    {parseText(text).map((part, i) => {
      // Parts have no ids and never reorder on their own.
      const key = i;
      if ('text' in part) return <span key={key}>{part.text}</span>;
      if ('cid' in part) {
        const person = people[part.cid];
        if (!person) {
          return (
            <span key={key} className={cn(CHIP, 'border-panel-line')}>
              {GONE_RAIDER}
            </span>
          );
        }
        return (
          <span
            key={key}
            className={cn(
              CHIP,
              mine?.cids.has(part.cid) ? 'border-brand' : 'border-panel-line',
            )}
          >
            <SpecIcon spec={person.spec} className="h-3.5 w-3.5" />
            <span style={{ color: classColor(person.class) }}>
              {person.name}
            </span>
          </span>
        );
      }
      const group = groups[part.gid];
      if (!group) {
        return (
          <span key={key} className={cn(CHIP, 'border-panel-line')}>
            {GONE_GROUP}
          </span>
        );
      }
      return (
        <span
          key={key}
          className={cn(
            CHIP,
            mine?.gids.has(part.gid) ? 'border-brand' : 'border-panel-line',
          )}
          title={group.who
            .map((cid) => people[cid]?.name ?? GONE_RAIDER)
            .join(', ')}
        >
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full"
            style={{
              backgroundColor: BOARD_INK[group.color],
              boxShadow: `0 0 0 1px ${
                group.color === 'black' ? BOARD_HALO.light : BOARD_HALO.dark
              }`,
            }}
          />
          {group.name}
        </span>
      );
    })}
  </div>
);

export default RichText;
