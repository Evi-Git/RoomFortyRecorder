import { isNotFound } from '../../admin/api';
import { characterLabel, type MemberRow } from '../../admin/model';
import { call } from '../../pulldesk/api';
import { useCardData } from '../useCardData';
import { Card, CardError, CardLoading } from './Card';
import { EmptyState } from '../../components/States/States';
import type { CardProps } from './types';

type Mine =
  | { unavailable: true }
  | { unavailable: false; me: MemberRow | null };

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Your characters, from the guild server's member list (1.9.178+; the app
 * has no Discord id of its own, so "me" is the member with your signed-in
 * name). Not shown on an older server or when signed out.
 */
const CharactersCard = ({ active, userName }: CardProps) => {
  const data = useCardData<Mine>({
    active,
    enabled: Boolean(userName),
    load: async () => {
      const r = await call<{ members: MemberRow[] }>({ action: 'members' });
      if (r.ok) {
        const me =
          r.data.members.find((m) => sameName(m.userName, userName)) ?? null;
        return { ok: true, data: { unavailable: false, me } };
      }
      // An older server has no such route; signed out has no one to show.
      if (isNotFound(r.error) || ('signedOut' in r && r.signedOut))
        return { ok: true, data: { unavailable: true } };
      return r;
    },
  });
  if (!userName || data.data?.unavailable) return null;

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
