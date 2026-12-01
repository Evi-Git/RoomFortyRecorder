import { characterLabel } from '../../admin/model';
import { useServerCheck } from '../../useSidebarStatus';
import { call } from '../../pulldesk/api';
import { useCardData } from '../useCardData';
import { Card, CardError, CardLoading } from './Card';
import { EmptyState } from '../../components/States/States';
import type { CardProps } from './types';
import {
  loadMine,
  MEMBERS_ME_SINCE,
  MEMBERS_SINCE,
  olderThan,
  type Mine,
} from './charactersMine';

/**
 * Your characters. A server at 1.9.180+ answers GET /members/me with your
 * own entry; a 1.9.178 or 1.9.179 server only has the member list, where "me"
 * is the member with your signed-in name (see charactersMine.ts). Not shown
 * on an older server or when signed out.
 */
const CharactersCard = ({ active, userName }: CardProps) => {
  // The list route came with 1.9.178, /members/me with 1.9.180: skip the
  // calls on a known older server. (Compared with those versions
  // themselves, not SERVER_CHANGED_IN, which moves on.)
  const check = useServerCheck();
  const serverVersion = check.state === 'unknown' ? null : check.server;
  const olderServer = olderThan(serverVersion, MEMBERS_SINCE);
  const useMe = !olderThan(serverVersion, MEMBERS_ME_SINCE);
  const data = useCardData<Mine>({
    active,
    enabled: Boolean(userName) && !olderServer,
    refetchKey: `${userName}|${useMe}`,
    load: () => loadMine(call, userName, useMe),
  });
  if (!userName || olderServer || data.data?.unavailable) return null;

  let body;
  if (data.status === 'loading') body = <CardLoading />;
  else if (data.status === 'error')
    body = (
      <CardError
        error={data.error}
        what="Couldn't load your characters"
        onRetry={data.reload}
      />
    );
  else {
    const list =
      (data.data && !data.data.unavailable && data.data.me?.characters) || [];
    body =
      list.length === 0 ? (
        <EmptyState>Record a pull and your character shows up here.</EmptyState>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {list.map((c) => (
            <li
              key={c.key}
              className="flex items-center gap-x-3 border-b border-panel-line py-1.5 text-sm last:border-b-0"
            >
              <span className="min-w-0 flex-1 truncate font-medium text-foreground-lighter">
                {characterLabel(c)}
              </span>
              <span className="shrink-0 text-[13px] text-foreground">
                {c.source === 'auto' ? 'from your recordings' : 'added by hand'}
              </span>
            </li>
          ))}
        </ul>
      );
  }
  return (
    <Card id="characters" title="Your characters">
      {body}
    </Card>
  );
};

export default CharactersCard;
