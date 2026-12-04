// [RoomFortyRecorder] Roster, Raid team: link a card to a guild member (or
// unlink it) so the member can edit their own card (wave 3).
import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { Button } from '../../components/Button/Button';
import type { RosterData } from '../model';
import type { Member } from './seen';
import MemberPicker from './MemberPicker';

const LinkMemberDialog = ({
  pid,
  data,
  members,
  loading,
  error,
  onLink,
  onClose,
}: {
  /** The card; null = closed. */
  pid: string | null;
  data: RosterData;
  members: Member[];
  loading: boolean;
  error: string | null;
  onLink: (pid: string, discordId: string | null) => void;
  onClose: () => void;
}) => {
  const player = pid ? data.players[pid] : undefined;
  // The card was deleted by someone else while this was open.
  const gone = Boolean(pid) && !player;
  React.useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);
  const [picked, setPicked] = React.useState<string | null>(null);
  const taken = React.useMemo(
    () =>
      new Set(
        Object.entries(data.players)
          .filter(([id, p]) => id !== pid && p.discordId)
          .map(([, p]) => p.discordId as string),
      ),
    [data.players, pid],
  );
  return (
    <Dialog
      open={Boolean(pid) && !gone}
      onOpenChange={(next) => !next && onClose()}
    >
      <DialogContent className="max-w-md">
        {pid && player && (
          <>
            <div>
              <DialogTitle>Link {player.name} to a member</DialogTitle>
              <DialogDescription>
                A linked member can edit this card&apos;s note and characters
                themselves.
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
              <MemberPicker
                members={members}
                taken={taken}
                value={picked ?? player.discordId}
                onPick={setPicked}
              />
            )}
            <DialogFooter className="gap-2">
              {player.discordId && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-error-text sm:mr-auto"
                  onClick={() => {
                    onLink(pid, null);
                    onClose();
                  }}
                >
                  Unlink
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={!picked || picked === player.discordId}
                onClick={() => {
                  if (picked) onLink(pid, picked);
                  onClose();
                }}
              >
                Link
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default LinkMemberDialog;
