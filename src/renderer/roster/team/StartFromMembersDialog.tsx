// [RoomFortyRecorder] Roster, Raid team: "Start from members" (wave 3): shows
// what one click would create, then creates it on confirm.
import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { Button } from '../../components/Button/Button';
import type { RosterData, SeenCharacter } from '../model';
import type { Member } from './seen';
import { planCharCount, planFromMembers } from './startFromMembers';
import { classColor, roleTitle, specText } from './look';

const StartFromMembersDialog = ({
  open,
  data,
  members,
  seen,
  loading,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  data: RosterData;
  members: Member[];
  seen: SeenCharacter[];
  loading: boolean;
  error: string | null;
  onConfirm: (plan: ReturnType<typeof planFromMembers>) => void;
  onClose: () => void;
}) => {
  const plan = React.useMemo(
    () => planFromMembers(members, seen, data),
    [members, seen, data],
  );
  const chars = planCharCount(plan);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-xl">
        <div>
          <DialogTitle>Start from members</DialogTitle>
          <DialogDescription>
            One card for every guild member with linked characters. The role
            comes from their newest spec, the main is the character seen in a
            pull most recently. You can change everything afterwards.
          </DialogDescription>
        </div>
        {loading && (
          <p className="m-0 text-sm text-foreground">
            Loading the guild members…
          </p>
        )}
        {!loading && error && (
          <p role="alert" className="m-0 text-sm text-error-text">
            Couldn&apos;t load the members: {error}
          </p>
        )}
        {!loading && !error && (
          <>
            <p
              className="m-0 text-sm text-foreground-lighter"
              data-testid="start-summary"
            >
              {plan.cards.length === 0
                ? 'There is nobody to add: every member with linked characters already has a card.'
                : `This adds ${plan.cards.length} ${plan.cards.length === 1 ? 'card' : 'cards'} with ${chars} ${chars === 1 ? 'character' : 'characters'}.`}
              {plan.skipped > 0 &&
                ` ${plan.skipped} ${plan.skipped === 1 ? 'member is' : 'members are'} left out (no linked characters, or already on the team).`}
              {plan.truncated && ' The team limit cuts the list short.'}
            </p>
            {plan.conflicts.length > 0 && (
              <p
                className="m-0 text-sm text-foreground"
                data-testid="start-conflicts"
              >
                Left out because they are on a card already:{' '}
                {plan.conflicts
                  .map((c) => `${c.name} (${c.player}'s card)`)
                  .join(', ')}
                .
              </p>
            )}
            {plan.cards.length > 0 && (
              <ul
                aria-label="Cards that would be added"
                className="m-0 grid max-h-64 list-none grid-cols-1 gap-x-4 overflow-y-auto rounded-md border border-panel-line bg-panel-deep p-2 sm:grid-cols-2"
              >
                {plan.cards.map((card) => (
                  <li
                    key={card.discordId}
                    className="flex items-baseline gap-2 py-0.5 text-sm"
                  >
                    <span className="truncate font-semibold text-foreground-lighter">
                      {card.name}
                    </span>
                    <span className="shrink-0 text-xs text-foreground">
                      {roleTitle(card.role)}
                    </span>
                    <span
                      className="min-w-0 truncate text-xs"
                      style={{ color: classColor(card.chars[0].class) }}
                      title={specText(card.chars[0].spec, card.chars[0].class)}
                    >
                      {card.chars[0].name}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={loading || Boolean(error) || plan.cards.length === 0}
            onClick={() => {
              onConfirm(plan);
              onClose();
            }}
          >
            Add {plan.cards.length || ''}{' '}
            {plan.cards.length === 1 ? 'card' : 'cards'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default StartFromMembersDialog;
