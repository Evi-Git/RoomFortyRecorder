import { isNotFound } from '../../admin/api';
import { characterLabel, type MemberRow } from '../../admin/model';
import { useServerCheck } from '../../useSidebarStatus';
import { compareVersions, parseVersion } from '../../serverVersion';
import { call } from '../../pulldesk/api';
import { useCardData } from '../useCardData';
import { Card, CardError, CardLoading } from './Card';
import { EmptyState } from '../../components/States/States';
import type { CardProps } from './types';

type Mine =
  | { unavailable: true }
  | { unavailable: false; me: MemberRow | null };

const OLD_SERVER = /not set up on the guild server/i;
const MEMBERS_SINCE = [1, 9, 178];

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Your characters, from the guild server's member list (1.9.178+; the app
 * has no Discord id of its own, so "me" is the member with your signed-in
 * name). Not shown on an older server or when signed out.
 */
const CharactersCard = ({ active, userName }: CardProps) => {
  // The route came with 1.9.178: skip the call on a known older server.
  // (Compared with 1.9.178 itself, not SERVER_CHANGED_IN, which moves on.)
  const check = useServerCheck();
  const server = check.state === 'unknown' ? null : parseVersion(check.server);
  const olderServer =
    server !== null && compareVersions(server, MEMBERS_SINCE) < 0;
  const data = useCardData<Mine>({
    active,
    enabled: Boolean(userName) && !olderServer,
    refetchKey: userName,
    load: async () => {
      const r = await call<{ members: MemberRow[] }>({ action: 'members' });
      if (r.ok) {
        // Display names aren't unique and the app has no Discord id (wave 2:
        // /members/me): if two members share the name, don't guess.
        const mine = r.data.members.filter((m) =>
          sameName(m.userName, userName),
        );
        return {
          ok: true,
          data: { unavailable: false, me: mine.length === 1 ? mine[0] : null },
        };
      }
      // An older server has no such route (main words that 404 as "not set
      // up"); signed out has no one to show.
      if (
        isNotFound(r.error) ||
        OLD_SERVER.test(r.error) ||
        ('signedOut' in r && r.signedOut)
      )
        return { ok: true, data: { unavailable: true } };
      return r;
    },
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
