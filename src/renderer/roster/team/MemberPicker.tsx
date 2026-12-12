// [RoomFortyRecorder] Roster, Raid team: pick a guild member from a list
// (wave 3). Members already on the team are greyed and can't be picked.
import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../components/utils';
import { fold, Member } from './seen';
import { fieldClass } from './look';

const MemberPicker = ({
  members,
  taken,
  value,
  onPick,
  label = 'Member',
}: {
  members: Member[];
  /** Discord ids that already have a card. */
  taken: ReadonlySet<string>;
  value: string | null;
  onPick: (discordId: string) => void;
  label?: string;
}) => {
  const [query, setQuery] = React.useState('');
  const q = fold(query.trim());
  const shown = members
    .filter(
      (m) =>
        !q ||
        fold(m.userName).includes(q) ||
        m.characters.some((c) => fold(c.name).includes(q)),
    )
    .sort((a, b) => a.userName.localeCompare(b.userName));
  return (
    <div className="flex flex-col gap-2">
      <input
        aria-label={`Search ${label.toLowerCase()}s`}
        className={fieldClass}
        placeholder="Search by name or character"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul
        aria-label={`${label}s`}
        className="m-0 flex max-h-56 list-none flex-col overflow-y-auto rounded-md border border-panel-line bg-panel-deep p-0"
      >
        {shown.length === 0 && (
          <li className="px-3 py-2 text-sm text-foreground">
            No member matches.
          </li>
        )}
        {shown.map((m) => {
          const isTaken = taken.has(m.discordId);
          const picked = value === m.discordId;
          return (
            <li
              key={m.discordId}
              className="border-t border-panel-line first:border-t-0"
            >
              <button
                type="button"
                disabled={isTaken}
                aria-pressed={picked}
                onClick={() => onPick(m.discordId)}
                className={cn(
                  'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-brand',
                  isTaken
                    ? 'cursor-not-allowed text-foreground'
                    : 'text-foreground-lighter hover:bg-panel-raised',
                  picked && 'bg-row-selected',
                )}
              >
                <span className="min-w-0 flex-1 truncate font-semibold">
                  {m.userName || m.characters[0]?.name || 'Unnamed member'}
                </span>
                <span className="shrink-0 text-xs text-foreground">
                  {isTaken
                    ? 'On the team'
                    : m.characters.length
                      ? `${m.characters.length} linked`
                      : 'No characters linked'}
                </span>
                {picked && <Check size={14} className="shrink-0 text-brand" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default MemberPicker;
