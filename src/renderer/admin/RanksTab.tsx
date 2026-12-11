import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Button } from '../components/Button/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/Dialog/Dialog';
import { SimpleSelect } from '../components/Select/SimpleSelect';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/States/States';
import { Tooltip } from '../components/Tooltip/Tooltip';
import { dateTime as stamp } from '../clock';
import { refreshPermissions } from '../usePermissions';
import { call } from './api';
import {
  MAX_BUCKETS,
  accessLosses,
  moveBucket,
  missingNeeds,
  needsFrom,
  renumberRanks,
  rolesUsing,
  sameDraft,
  slugifyBucketId,
  sortBuckets,
  type Bucket,
} from './model';
import { Card, FIELD, TH, roleColor } from './parts';
import type { AdminData, PermissionsV2 } from './useAdminData';

/**
 * [RoomFortyRecorder] Admin > Ranks & permissions: the ranks (buckets) as
 * columns with a tick per permission, and which rank each Discord role gives.
 * One Save / Discard bar for both; nothing is sent until Save.
 */

type Draft = {
  buckets: Bucket[];
  roleMap: Record<string, string>;
  grantOnly: Record<string, string>;
};

const NO_ACCESS = '';

const fromServer = (p: PermissionsV2): Draft => ({
  buckets: p.buckets.map((b) => ({ ...b, grants: [...b.grants] })),
  roleMap: { ...p.roleMap },
  grantOnly: { ...(p.grantOnly ?? {}) },
});

const Editor = ({
  data,
  server,
}: {
  data: AdminData;
  server: PermissionsV2;
}) => {
  const hintIds = React.useId();
  const [draft, setDraft] = React.useState<Draft>(() => fromServer(server));
  const [synced, setSynced] = React.useState(server);
  const [error, setError] = React.useState('');
  const [errorWhat, setErrorWhat] = React.useState("Couldn't save the ranks");
  const [retry, setRetry] = React.useState<'save' | 'reset' | null>(null);
  const [notice, setNotice] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [confirmReset, setConfirmReset] = React.useState(false);
  const focusId = React.useRef<string | null>(null);
  const nameRefs = React.useRef(new Map<string, HTMLInputElement>());

  const hadLocalEdits = !sameDraft(draft, fromServer(synced));

  // A newer answer from the server replaces the draft unless it has edits.
  if (synced !== server) {
    setSynced(server);
    if (!hadLocalEdits) setDraft(fromServer(server));
  }

  const dirty = !sameDraft(draft, fromServer(server));

  // A rank just added gets its name field focused, ready to type over.
  React.useEffect(() => {
    const id = focusId.current;
    if (!id) return;
    focusId.current = null;
    const input = nameRefs.current.get(id);
    input?.focus();
    input?.select();
  }, [draft.buckets]);

  const ordered = sortBuckets(draft.buckets);
  const capabilities = server.capabilities;
  const needs = needsFrom(capabilities);
  const groups = [...new Set(capabilities.map((c) => c.group))];
  const labelOf = (key: string) =>
    capabilities.find((c) => c.key === key)?.label ?? key;
  const roleByName = new Map(
    server.roles.map((r) => [r.name.toLowerCase(), r]),
  );
  const roleName = (lower: string) => roleByName.get(lower)?.name ?? lower;

  // Discord's roles (highest first), then mapped names Discord doesn't list.
  const roleRows = [
    ...[...server.roles]
      .sort((a, b) => b.position - a.position)
      .map((r) => ({
        lower: r.name.toLowerCase(),
        name: r.name,
        color: r.color,
        known: true,
      })),
    ...[...Object.keys(draft.roleMap), ...Object.keys(draft.grantOnly)]
      .filter((r) => !roleByName.has(r))
      .map((r) => ({ lower: r, name: r, color: 0, known: false })),
  ];

  const mappedCount = Object.keys(draft.roleMap).length;
  const namesOk = draft.buckets.every((b) => {
    const n = b.name.trim();
    return n.length >= 1 && n.length <= 40;
  });
  const losses = accessLosses(
    data.members.rows ?? [],
    server.roleMap,
    draft.roleMap,
  );

  const edit = (next: Draft) => {
    setDraft(next);
    setNotice('');
  };
  const patchBucket = (id: string, patch: Partial<Bucket>) =>
    edit({
      ...draft,
      buckets: draft.buckets.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });

  const toggle = (id: string, cap: string) => {
    const b = draft.buckets.find((x) => x.id === id);
    if (!b) return;
    patchBucket(id, {
      grants: b.grants.includes(cap)
        ? b.grants.filter((g) => g !== cap)
        : [...b.grants, cap],
    });
  };

  const addBucket = () => {
    const id = slugifyBucketId(
      'New rank',
      draft.buckets.map((b) => b.id),
    );
    const added: Bucket = { id, name: 'New rank', rank: 0, grants: [] };
    edit({
      ...draft,
      buckets: renumberRanks([...sortBuckets(draft.buckets), added]),
    });
    focusId.current = id;
  };

  const removeBucket = (id: string) =>
    edit({ ...draft, buckets: draft.buckets.filter((b) => b.id !== id) });

  // A role is in one list at most: it lets people in ("in:<rank>"), only
  // adds the rank for people already in ("add:<rank>"), or does neither.
  const setRole = (lower: string, choice: string) => {
    const roleMap = { ...draft.roleMap };
    const grantOnly = { ...draft.grantOnly };
    delete roleMap[lower];
    delete grantOnly[lower];
    if (choice.startsWith('in:')) roleMap[lower] = choice.slice(3);
    else if (choice.startsWith('add:')) grantOnly[lower] = choice.slice(4);
    edit({ ...draft, roleMap, grantOnly });
  };
  const roleChoice = (lower: string) =>
    Object.hasOwn(draft.roleMap, lower)
      ? `in:${draft.roleMap[lower]}`
      : Object.hasOwn(draft.grantOnly, lower)
        ? `add:${draft.grantOnly[lower]}`
        : NO_ACCESS;

  const applyAnswer = (answer: unknown) => {
    if (answer && (answer as { version?: unknown }).version === 2) {
      data.setPermsData(answer as PermissionsV2);
    } else {
      data.loadPerms();
    }
  };

  const save = async () => {
    setBusy(true);
    setError('');
    const response = await call<unknown>({
      action: 'setPermissions',
      buckets: draft.buckets.map((b) => ({ ...b, name: b.name.trim() })),
      roleMap: draft.roleMap,
      grantOnly: draft.grantOnly,
    });
    setBusy(false);
    if (!response.ok) {
      setErrorWhat("Couldn't save the ranks");
      setRetry('save');
      setError(response.error);
      return;
    }
    applyAnswer(response.data);
    // Show what the server says it saved, not what was asked: a server that
    // ignored something (an older one, a bug) then shows the difference.
    if ((response.data as PermissionsV2)?.version === 2) {
      setDraft(fromServer(response.data as PermissionsV2));
    }
    setNotice('Saved. It applies right away, in every open app.');
    refreshPermissions();
    data.loadMembers();
  };

  const reset = async () => {
    setConfirmReset(false);
    setBusy(true);
    setError('');
    const response = await call<unknown>({ action: 'resetPermissions' });
    setBusy(false);
    if (!response.ok) {
      setErrorWhat("Couldn't reset the ranks");
      setRetry('reset');
      setError(response.error);
      return;
    }
    applyAnswer(response.data);
    // Unsaved edits are dropped (the confirm said so).
    if ((response.data as PermissionsV2)?.version === 2) {
      setDraft(fromServer(response.data as PermissionsV2));
    }
    setNotice('Back to the defaults.');
    refreshPermissions();
    data.loadMembers();
  };

  const discard = () => {
    setDraft(fromServer(server));
    setError('');
    setNotice('');
  };

  return (
    <div className="flex flex-col gap-y-[22px]">
      <Card
        title="Ranks"
        aside={
          <Button
            size="xs"
            variant="ghost"
            disabled={draft.buckets.length >= MAX_BUCKETS}
            onClick={addBucket}
          >
            <Plus size={14} className="mr-1" /> Rank
          </Button>
        }
      >
        <p className="m-0 text-sm text-foreground">
          A rank is a set of permissions. Each Discord role below gives one
          rank, and everyone gets the permissions of every rank they have. You
          can still change one person at a time on the Members tab.
        </p>
        <div className="overflow-x-auto rounded-lg border border-panel-line bg-panel-deep">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={`${TH} min-w-[220px] text-left`}>Permission</th>
                <th className={`${TH} text-center`}>You</th>
                {ordered.map((b, index) => {
                  const using = rolesUsing(
                    draft.roleMap,
                    b.id,
                    draft.grantOnly,
                  ).map(roleName);
                  const blocked = using.length > 0;
                  return (
                    <th
                      key={b.id}
                      className={`${TH} min-w-[130px] align-top font-normal`}
                    >
                      <div className="flex flex-col items-center gap-y-1 py-1.5">
                        <input
                          ref={(el) => {
                            if (el) nameRefs.current.set(b.id, el);
                            else nameRefs.current.delete(b.id);
                          }}
                          aria-label={`Rank name (${b.name})`}
                          value={b.name}
                          maxLength={40}
                          onChange={(e) =>
                            patchBucket(b.id, { name: e.target.value })
                          }
                          className={`${FIELD} h-8 w-32 text-center text-[13px] font-semibold`}
                        />
                        <span className="inline-flex items-center gap-x-0.5">
                          <button
                            type="button"
                            aria-label={`Move ${b.name} left (more senior)`}
                            disabled={index === 0}
                            onClick={() =>
                              edit({
                                ...draft,
                                buckets: moveBucket(draft.buckets, b.id, -1),
                              })
                            }
                            className="rounded-sm p-1 text-foreground hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:opacity-30"
                          >
                            <ArrowLeft size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${b.name} right (less senior)`}
                            disabled={index === ordered.length - 1}
                            onClick={() =>
                              edit({
                                ...draft,
                                buckets: moveBucket(draft.buckets, b.id, 1),
                              })
                            }
                            className="rounded-sm p-1 text-foreground hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:opacity-30"
                          >
                            <ArrowRight size={14} />
                          </button>
                          <Tooltip
                            content={
                              blocked
                                ? `Move ${using.join(', ')} off this rank first`
                                : `Delete ${b.name}`
                            }
                            side="top"
                            maxWidth={240}
                          >
                            <span className="inline-flex">
                              <button
                                type="button"
                                aria-label={`Delete ${b.name}`}
                                aria-disabled={blocked || undefined}
                                onClick={() => !blocked && removeBucket(b.id)}
                                className={`rounded-sm p-1 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 ${
                                  blocked
                                    ? 'cursor-not-allowed opacity-30'
                                    : 'hover:text-error-text'
                                }`}
                              >
                                <Trash2 size={14} />
                              </button>
                            </span>
                          </Tooltip>
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <React.Fragment key={group}>
                  <tr className="border-t border-panel-line bg-panel">
                    <td
                      colSpan={ordered.length + 2}
                      className="px-3 pb-1 pt-3 text-xs uppercase tracking-wide text-brand"
                    >
                      {group}
                    </td>
                  </tr>
                  {capabilities
                    .filter((c) => c.group === group)
                    .map((cap) => (
                      <tr
                        key={cap.key}
                        className="border-t border-panel-line hover:bg-panel-raised"
                      >
                        <td className="px-3 py-1.5">
                          <div className="text-foreground-lighter">
                            {cap.label}
                          </div>
                          <div className="text-[11px] text-foreground">
                            {cap.help}
                          </div>
                        </td>
                        <td className="px-3 py-1.5 text-center">
                          <Tooltip
                            content="You always have every permission"
                            side="top"
                          >
                            <span className="inline-flex">
                              <Check
                                size={14}
                                aria-label="You always have this"
                                className="text-foreground"
                              />
                            </span>
                          </Tooltip>
                        </td>
                        {ordered.map((b) => {
                          const direct = b.grants.includes(cap.key);
                          const lacking = direct
                            ? missingNeeds(cap.key, b.grants, needs).map(
                                labelOf,
                              )
                            : [];
                          const needsId = `${hintIds}-${cap.key}-${b.id}`;
                          const needsText = `Only works for members who also have ${lacking.join(' and ')}, from this rank or another.`;
                          return (
                            <td key={b.id} className="px-3 py-1.5 text-center">
                              {/* One shape whether or not the hint shows, so
                                  ticking a box never re-creates it (keyboard
                                  focus stays put). */}
                              <span className="relative inline-flex">
                                <input
                                  type="checkbox"
                                  aria-label={`${cap.label}: ${b.name}`}
                                  aria-describedby={
                                    lacking.length ? needsId : undefined
                                  }
                                  checked={direct}
                                  onChange={() => toggle(b.id, cap.key)}
                                  className={`h-4 w-4 cursor-pointer ${
                                    lacking.length
                                      ? 'accent-[hsl(var(--foreground))]'
                                      : 'accent-[hsl(var(--brand))]'
                                  }`}
                                />
                                {lacking.length > 0 && (
                                  <Tooltip
                                    content={needsText}
                                    side="top"
                                    maxWidth={240}
                                  >
                                    <span className="absolute left-full top-1/2 ml-1 inline-flex -translate-y-1/2 text-foreground">
                                      <CircleAlert size={12} aria-hidden />
                                    </span>
                                  </Tooltip>
                                )}
                                <span id={needsId} hidden>
                                  {lacking.length ? needsText : ''}
                                </span>
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Discord roles">
        <p className="m-0 text-sm text-foreground">
          Members with this role can sign in and get the rank&apos;s
          permissions. Everyone gets the rank of each role they have. A role set
          to &ldquo;adds the rank only&rdquo; gives its rank to people who can
          already sign in, but doesn&apos;t let anyone in.
        </p>
        {server.roleError && (
          <ErrorState
            error={server.roleError}
            what="Couldn't load the Discord roles (names show as saved)"
            message="The guild server couldn't reach Discord. Try again in a minute."
            onRetry={() => {
              data.loadPerms();
            }}
            compact
          />
        )}
        <ul className="m-0 flex list-none flex-col p-0">
          {roleRows.map((r) => (
            <li
              key={r.lower}
              className="flex min-h-11 items-center gap-x-3 border-t border-panel-line py-1.5 first:border-t-0"
            >
              <span
                aria-hidden
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: roleColor(r.color) }}
              />
              <span className="min-w-0 flex-1 truncate text-sm text-foreground-lighter">
                {r.name}
                {!r.known && (
                  <span className="ml-2 text-xs text-foreground">
                    not on Discord any more
                  </span>
                )}
              </span>
              <SimpleSelect
                className="w-64"
                aria-label={`Rank for ${r.name}`}
                value={roleChoice(r.lower)}
                onChange={(v) => setRole(r.lower, v)}
                groups={[
                  {
                    label: 'Can sign in',
                    options: ordered.map((b) => ({
                      value: `in:${b.id}`,
                      label: `${b.name || '(unnamed)'} (can sign in)`,
                    })),
                  },
                  {
                    label: 'Adds the rank only',
                    options: ordered.map((b) => ({
                      value: `add:${b.id}`,
                      label: `${b.name || '(unnamed)'} (adds the rank only)`,
                    })),
                  },
                ]}
                options={[{ value: NO_ACCESS, label: 'No access' }]}
              />
            </li>
          ))}
        </ul>
        {losses.length > 0 && (
          <p
            role="status"
            className="m-0 flex items-start gap-x-1.5 text-sm text-warning"
          >
            <CircleAlert size={14} aria-hidden className="mt-0.5 shrink-0" />
            <span>
              {`Saving this takes sign-in away from ${losses.length} ${losses.length === 1 ? 'person' : 'people'} who ${losses.length === 1 ? 'has' : 'have'} signed in: ${losses
                .slice(0, 5)
                .map((m) => m.userName)
                .join(
                  ', ',
                )}${losses.length > 5 ? ` and ${losses.length - 5} more` : ''}.`}
            </span>
          </p>
        )}
      </Card>

      {error && (
        <ErrorState
          error={error}
          what={errorWhat}
          onRetry={() => {
            const kind = retry;
            setError('');
            if (kind === 'save') save();
            else if (kind === 'reset') reset();
          }}
        />
      )}
      {notice && (
        <p role="status" className="m-0 text-sm text-success">
          {notice}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Button
          size="sm"
          disabled={!dirty || busy || mappedCount === 0 || !namesOk}
          onClick={save}
        >
          Save
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!dirty || busy}
          onClick={discard}
        >
          Discard changes
        </Button>
        {server.customized && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => setConfirmReset(true)}
          >
            <RotateCcw size={14} className="mr-1" /> Reset to defaults
          </Button>
        )}
        {dirty && mappedCount === 0 && (
          <span className="text-xs text-warning">
            Give at least one Discord role a rank, or nobody can sign in.
          </span>
        )}
        {dirty && !namesOk && (
          <span className="text-xs text-warning">
            Every rank needs a name (up to 40 characters).
          </span>
        )}
        <span className="ml-auto text-xs text-foreground">
          {server.updatedAt
            ? `Last saved ${stamp(server.updatedAt)} by ${server.updatedBy}`
            : 'Using the defaults'}
        </span>
      </div>
      <Dialog open={confirmReset} onOpenChange={setConfirmReset}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset ranks to the defaults?</DialogTitle>
            <DialogDescription>
              Ranks and the Discord role list go back to the defaults the server
              works out from its .env. Your unsaved edits here are dropped.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button variant="destructive" onClick={reset}>
              Reset to defaults
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const RanksTab = ({ data }: { data: AdminData }) => {
  const { perms } = data;
  if (perms.kind === 'loading')
    return <LoadingState label="Loading ranks…" shape="table" />;
  if (perms.kind === 'error') {
    return (
      <ErrorState
        error={perms.error}
        what="Couldn't load the permissions"
        onRetry={() => {
          data.loadPerms();
        }}
      />
    );
  }
  if (perms.kind === 'old') {
    return (
      <EmptyState>
        Update the guild server to use ranks and per-person permissions.
      </EmptyState>
    );
  }
  return <Editor data={data} server={perms.data} />;
};

export default RanksTab;
