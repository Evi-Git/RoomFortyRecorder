import React from 'react';
import { dateTime } from '../clock';
import { Button } from '../components/Button/Button';
import { SimpleSelect } from '../components/Select/SimpleSelect';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/States/States';
import { call } from './api';
import {
  AUDIT_ACTIONS,
  describeAudit,
  type AuditEntry,
  type AuditNames,
} from './model';
import { Card } from './parts';
import type { AdminData } from './useAdminData';

/**
 * [RoomFortyRecorder] Admin > Activity: the guild server's audit log, newest
 * first, one sentence per entry.
 */

const PAGE = 50;
const ALL = '';

type Page = { entries: AuditEntry[]; more: boolean };

const ActivityTab = ({
  data,
  active,
}: {
  data: AdminData;
  active: boolean;
}) => {
  const [action, setAction] = React.useState(ALL);
  const [entries, setEntries] = React.useState<AuditEntry[] | null>(null);
  const [more, setMore] = React.useState(false);
  const [error, setError] = React.useState('');
  const [oldServer, setOldServer] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const seq = React.useRef(0);
  // Boss names for plan edits ("plan 3421-16-…" → the boss). Read once, when
  // the tab first opens; without them a plan shows as "boss <id>".
  const [bosses, setBosses] = React.useState<Record<number, string> | null>(
    null,
  );

  const load = React.useCallback(
    async (before: number | null) => {
      seq.current += 1;
      const mine = seq.current;
      setBusy(true);
      const response = await call<Page>({
        action: 'audit',
        limit: PAGE,
        ...(before ? { before } : {}),
        ...(action ? { actionFilter: action } : {}),
      });
      if (mine !== seq.current) return;
      setBusy(false);
      if (!response.ok) {
        if (/not found|unknown api route/i.test(response.error)) {
          setOldServer(true);
        } else {
          setError(response.error);
        }
        return;
      }
      setError('');
      setOldServer(false);
      setMore(Boolean(response.data.more));
      setEntries((prev) =>
        before && prev
          ? [...prev, ...response.data.entries]
          : response.data.entries,
      );
    },
    [action],
  );

  // Reads the log when the tab opens (and again when it is opened later, so
  // it is never stale) and when the filter changes.
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the log when the tab opens or the filter changes
    if (active) load(null);
  }, [active, load]);

  React.useEffect(() => {
    if (!active || bosses) return undefined;
    let live = true;
    call<{ bosses: { encounterId: number; encounterName: string }[] }>({
      action: 'planBosses',
    })
      .then((response) => {
        if (!live) return;
        setBosses(
          response.ok
            ? Object.fromEntries(
                (response.data.bosses ?? []).map((b) => [
                  b.encounterId,
                  b.encounterName,
                ]),
              )
            : {},
        );
      })
      .catch(() => {
        if (live) setBosses({});
      });
    return () => {
      live = false;
    };
  }, [active, bosses]);

  const names: AuditNames = React.useMemo(
    () => ({
      people: Object.fromEntries(
        (data.members.rows ?? []).map((m) => [m.discordId, m.userName]),
      ),
      characters: Object.fromEntries(
        (data.members.rows ?? []).flatMap((m) =>
          (m.characters ?? []).map((c) => [c.key, `${c.name}-${c.realm}`]),
        ),
      ),
      capabilities:
        data.perms.kind === 'ready'
          ? Object.fromEntries(
              data.perms.data.capabilities.map((c) => [c.key, c.label]),
            )
          : {},
      bosses: bosses ?? {},
    }),
    [data.members.rows, data.perms, bosses],
  );

  if (oldServer) {
    return (
      <Card title="Activity">
        <EmptyState>
          Update the guild server to see the activity log.
        </EmptyState>
      </Card>
    );
  }

  return (
    <Card
      title="Activity"
      aside={
        <>
          <SimpleSelect
            className="h-8 w-60 text-xs"
            aria-label="Kind of activity"
            value={action}
            onChange={setAction}
            options={[{ value: ALL, label: 'All activity' }, ...AUDIT_ACTIONS]}
          />
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              load(null);
            }}
          >
            Refresh
          </Button>
        </>
      }
    >
      <p className="m-0 text-sm text-foreground">
        Who changed what, kept for 13 months.
      </p>
      {error && (
        <ErrorState
          error={error}
          what="Couldn't load the activity"
          onRetry={() => {
            load(null);
          }}
        />
      )}
      {!entries && !error && <LoadingState label="Loading activity…" />}
      {entries && entries.length === 0 && (
        <EmptyState>Nothing here yet.</EmptyState>
      )}
      {entries && entries.length > 0 && (
        <ul className="m-0 flex list-none flex-col overflow-hidden rounded-lg border border-panel-line bg-panel-deep p-0 text-sm">
          {entries.map((e, i) => (
            <li
              key={`${e.at}-${i}`}
              className="flex min-h-10 items-baseline gap-x-4 border-t border-panel-line px-3 py-2 first:border-t-0"
            >
              <time
                dateTime={new Date(e.at).toISOString()}
                className="w-36 shrink-0 whitespace-nowrap tabular-nums text-foreground"
              >
                {dateTime(e.at)}
              </time>
              <span className="min-w-0 flex-1 text-foreground-lighter">
                {describeAudit(e, names)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {entries && more && (
        <div>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              load(entries[entries.length - 1].at);
            }}
          >
            Load more
          </Button>
        </div>
      )}
    </Card>
  );
};

export default ActivityTab;
