import React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { CircleAlert, Trash2, X } from 'lucide-react';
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
import { cn } from '../components/utils';
import { friendlyError } from '../friendlyError';
import { call } from './api';
import {
  characterLabel,
  isOutOfDate,
  lastSeenLabel,
  needsFrom,
  overrideChange,
  personAccess,
  sortBuckets,
  withOverride,
  type Capability,
  type MemberRow,
} from './model';
import { FIELD, OwnerChip, RankChip, WarnChip } from './parts';
import type { AdminData } from './useAdminData';

/**
 * [RoomFortyRecorder] The side panel for one member: their permissions with
 * a per-person override (rank default / allow / deny), their characters,
 * sign-out and, once signed out, removing them from the list. A dialog
 * underneath, so Tab stays inside and Escape closes it.
 */

type State = 'default' | 'allow' | 'deny';

/** A three-way choice as a radio group (arrow keys move and choose). */
const ThreeState = ({
  label,
  value,
  rankDefault,
  disabled,
  onChange,
}: {
  label: string;
  value: State;
  rankDefault: boolean;
  disabled?: boolean;
  onChange: (next: State) => void;
}) => {
  const items: { key: State; text: string; hint?: string }[] = [
    {
      key: 'default',
      text: 'Rank default',
      hint: rankDefault ? '✓' : '✗',
    },
    { key: 'allow', text: 'Allow' },
    { key: 'deny', text: 'Deny' },
  ];
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + items.length) % items.length;
    onChange(items[next].key);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex overflow-hidden rounded-md border border-panel-line"
    >
      {items.map((item, index) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={
              item.hint
                ? `${item.text} (${rankDefault ? 'allowed' : 'not allowed'})`
                : item.text
            }
            tabIndex={active ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(item.key)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              'h-7 whitespace-nowrap border-l border-panel-line px-2 text-xs first:border-l-0',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60 disabled:opacity-50',
              active
                ? item.key === 'deny'
                  ? 'bg-panel-raised font-semibold text-error-text'
                  : item.key === 'allow'
                    ? 'bg-panel-raised font-semibold text-success'
                    : 'bg-panel-raised font-semibold text-foreground-lighter'
                : 'text-foreground hover:bg-panel-raised',
            )}
          >
            {item.text}
            {item.hint && (
              <span aria-hidden className="ml-1">
                {item.hint}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <h3 className="m-0 font-display text-base font-bold text-foreground-lighter">
    {children}
  </h3>
);

const Permissions = ({
  data,
  member,
}: {
  data: AdminData;
  member: MemberRow;
}) => {
  const { perms } = data;
  const [error, setError] = React.useState('');
  // Edits in flight: the server's row is shown only after the last one.
  const pending = React.useRef(0);
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());

  if (perms.kind !== 'ready' || !member.overrides || !member.buckets) {
    return (
      <p className="m-0 text-sm text-foreground">
        Update the guild server to use ranks and per-person permissions.
      </p>
    );
  }
  const { capabilities, buckets } = perms.data;
  const needs = needsFrom(capabilities);
  const access = personAccess(capabilities, buckets, member, needs);
  const accessByKey = new Map(access.map((a) => [a.key, a]));
  const labels = new Map(capabilities.map((c) => [c.key, c.label]));
  const groups = [...new Set(capabilities.map((c) => c.group))];

  const change = (cap: Capability, state: State) => {
    const next = withOverride(member.overrides ?? {}, cap.key, state);
    setError('');
    data.setMemberRow({ ...member, overrides: next });
    pending.current += 1;
    const body = {
      action: 'setMemberOverrides',
      discordId: member.discordId,
      overrides: overrideChange(cap.key, state),
    };
    queue.current = queue.current
      .then(async () => {
        try {
          const response = await call<MemberRow>(body);
          if (!response.ok) {
            setError(response.error);
            data.loadMembers();
          } else if (pending.current === 1 && response.data?.discordId) {
            data.setMemberRow(response.data);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
          data.loadMembers();
        } finally {
          pending.current = Math.max(0, pending.current - 1);
        }
      })
      .catch(() => {});
  };

  return (
    <div className="flex flex-col gap-y-3">
      {member.owner ? (
        <p className="m-0 text-sm text-foreground">
          The owner has every permission, always.
        </p>
      ) : (
        <p className="m-0 text-xs text-foreground">
          Ranks give the default. Allow or Deny here applies to this person
          only, right away.
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-sm text-error-text">
          {`Couldn't save that: ${friendlyError(error)}`}
        </p>
      )}
      {groups.map((group) => (
        <div key={group} className="flex flex-col">
          <div className="pb-1 pt-2 text-xs uppercase tracking-wide text-brand">
            {group}
          </div>
          {capabilities
            .filter((c) => c.group === group)
            .map((cap) => {
              const a = accessByKey.get(cap.key);
              if (!a) return null;
              const lacking = a.lacking.map((k) => labels.get(k) ?? k);
              const hintId = `need-${member.discordId}-${cap.key}`;
              return (
                <div
                  key={cap.key}
                  className="flex flex-col gap-y-1 border-t border-panel-line py-2"
                >
                  <div className="flex items-start gap-x-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm text-foreground-lighter">
                        {cap.label}
                      </div>
                      <div className="text-[11px] text-foreground">
                        {cap.help}
                      </div>
                    </div>
                    {member.owner ? (
                      <span className="text-xs text-success">Can</span>
                    ) : (
                      <div className="flex flex-col items-end gap-y-1">
                        <ThreeState
                          label={`${cap.label}: permission for ${member.userName}`}
                          value={a.override}
                          rankDefault={a.rankDefault}
                          onChange={(s) => change(cap, s)}
                        />
                        <span
                          className={cn(
                            'text-[11px]',
                            a.effective ? 'text-success' : 'text-foreground',
                          )}
                        >
                          {a.effective ? 'Can' : "Can't"}
                          {a.override !== 'default' && ' (set for them)'}
                        </span>
                      </div>
                    )}
                  </div>
                  {lacking.length > 0 && (
                    <p
                      id={hintId}
                      className="m-0 flex items-center gap-x-1 text-[11px] text-warning"
                    >
                      <CircleAlert size={12} aria-hidden />
                      {`Only works with ${lacking.join(' and ')}, which they don't have.`}
                    </p>
                  )}
                </div>
              );
            })}
        </div>
      ))}
    </div>
  );
};

const Characters = ({
  data,
  member,
}: {
  data: AdminData;
  member: MemberRow;
}) => {
  const [name, setName] = React.useState('');
  const [realm, setRealm] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const idBase = React.useId();

  if (!member.characters) return null;

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      const response = await call<{ characters: MemberRow['characters'] }>({
        action: 'setMemberCharacters',
        discordId: member.discordId,
        ...body,
      });
      if (!response.ok) {
        setError(response.error);
        return false;
      }
      if (response.data?.characters) {
        data.patchMemberRow(member.discordId, {
          characters: response.data.characters,
        });
      } else {
        data.loadMembers();
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    const r = realm.trim();
    if (!n || !r) return;
    if (await run({ add: [{ name: n, realm: r }] })) {
      setName('');
      setRealm('');
    }
  };

  return (
    <div className="flex flex-col gap-y-2">
      <SectionTitle>Characters</SectionTitle>
      {member.characters.length === 0 && (
        <p className="m-0 text-sm text-foreground">
          None linked yet. Their app links the character it records, or add one
          below.
        </p>
      )}
      <ul className="m-0 flex list-none flex-col p-0">
        {member.characters.map((c) => (
          <li
            key={c.key}
            className="flex items-center gap-x-2 border-t border-panel-line py-1.5 text-sm"
          >
            <span className="min-w-0 flex-1 truncate text-foreground-lighter">
              {characterLabel(c)}
              <span className="ml-2 text-xs text-foreground">
                {c.source === 'auto'
                  ? 'from their recordings'
                  : 'added by hand'}
              </span>
            </span>
            <Button
              size="xs"
              variant="ghost"
              disabled={busy}
              aria-label={`Remove ${characterLabel(c)}`}
              onClick={() => run({ remove: [c.key] })}
            >
              <Trash2 size={13} className="mr-1" /> Remove
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-y-1 text-xs text-foreground">
          Name
          <input
            id={`${idBase}-name`}
            className={`${FIELD} w-36`}
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-y-1 text-xs text-foreground">
          Realm
          <input
            id={`${idBase}-realm`}
            className={`${FIELD} w-40`}
            value={realm}
            maxLength={40}
            onChange={(e) => setRealm(e.target.value)}
          />
        </label>
        <Button
          type="submit"
          size="sm"
          disabled={busy || !name.trim() || !realm.trim()}
        >
          Add character
        </Button>
      </form>
      {error && (
        <p role="alert" className="m-0 text-sm text-error-text">
          {`Couldn't change the characters: ${friendlyError(error)}`}
        </p>
      )}
    </div>
  );
};

export const MemberDrawer = ({
  data,
  member,
  newest,
  now,
  onClose,
  onReturnFocus,
}: {
  data: AdminData;
  member: MemberRow | null;
  newest: string | null;
  now: number;
  onClose: () => void;
  /** Radix only refocuses a Trigger; this panel has none, so the opener does it. */
  onReturnFocus: () => void;
}) => {
  const [confirm, setConfirm] = React.useState<'signOut' | 'remove' | null>(
    null,
  );
  // Keep the last kind while the confirmation fades out, so it doesn't
  // change into the other one on the way.
  const [lastConfirm, setLastConfirm] = React.useState<'signOut' | 'remove'>(
    'signOut',
  );
  if (confirm && confirm !== lastConfirm) setLastConfirm(confirm);
  const confirmKind = confirm ?? lastConfirm;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  // Keep the last person while the panel slides out.
  const [last, setLast] = React.useState<MemberRow | null>(member);
  if (member && member !== last) setLast(member);
  const shown = member ?? last;

  const buckets = data.perms.kind === 'ready' ? data.perms.data.buckets : [];
  const ranks = sortBuckets(
    buckets.filter((b) => shown?.buckets?.includes(b.id)),
  );

  const signOut = async () => {
    if (!shown) return;
    setBusy(true);
    const response = await call({
      action: 'signOutMember',
      discordId: shown.discordId,
    });
    setBusy(false);
    setConfirm(null);
    if (!response.ok) {
      setError(`Couldn't sign them out: ${friendlyError(response.error)}`);
      return;
    }
    setError('');
    data.loadMembers();
  };

  const remove = async () => {
    if (!shown) return;
    setBusy(true);
    const response = await call({
      action: 'removeMember',
      discordId: shown.discordId,
    });
    setBusy(false);
    setConfirm(null);
    if (!response.ok) {
      setError(`Couldn't remove them: ${friendlyError(response.error)}`);
      return;
    }
    setError('');
    onClose();
    data.loadMembers();
  };

  return (
    <>
      <DialogPrimitive.Root
        open={member !== null}
        onOpenChange={(open) => {
          if (!open) {
            setError('');
            onClose();
          }
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              onReturnFocus();
            }}
            className="fixed right-0 top-0 z-50 flex h-full w-[480px] max-w-full flex-col gap-y-4 overflow-y-auto border-l border-panel-line bg-panel p-6 font-sans shadow-[0_20px_60px_rgba(0,0,0,0.45)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
          >
            {shown && (
              <>
                <div className="flex flex-col gap-y-1.5">
                  <DialogPrimitive.Title className="m-0 font-display text-xl font-bold leading-tight text-foreground-lighter">
                    {shown.userName}
                  </DialogPrimitive.Title>
                  <div className="flex flex-wrap items-center gap-1">
                    {shown.owner && <OwnerChip />}
                    {ranks.map((b) => (
                      <RankChip key={b.id} bucket={b} />
                    ))}
                    {!shown.owner && ranks.length === 0 && (
                      <span className="text-xs text-foreground">
                        {shown.buckets ? 'No rank' : '—'}
                      </span>
                    )}
                  </div>
                  <p className="m-0 flex flex-wrap items-center gap-x-3 text-xs text-foreground">
                    <span>
                      {shown.appVersion
                        ? `App ${shown.appVersion}`
                        : 'App version unknown'}
                    </span>
                    {isOutOfDate(shown.appVersion, newest) && (
                      <WarnChip>Out of date</WarnChip>
                    )}
                    <span>{`Last seen: ${lastSeenLabel(shown, now)}`}</span>
                  </p>
                </div>
                <DialogPrimitive.Close
                  aria-label="Close"
                  className="absolute right-4 top-4 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
                >
                  <X className="h-4 w-4" />
                </DialogPrimitive.Close>
                <SectionTitle>Permissions</SectionTitle>
                <Permissions key={shown.discordId} data={data} member={shown} />
                <Characters
                  key={`c-${shown.discordId}`}
                  data={data}
                  member={shown}
                />
                {!shown.owner && (
                  <div className="flex flex-col gap-y-2 border-t border-panel-line pt-4">
                    <SectionTitle>Sign-in</SectionTitle>
                    <p className="m-0 text-sm text-foreground">
                      Signing someone out ends their sign-in on every PC.
                    </p>
                    {shown.signedOut && (
                      <p className="m-0 text-sm text-foreground">
                        Signed out, so you can take them off this list. Their
                        characters stay linked to them.
                      </p>
                    )}
                    {error && (
                      <p role="alert" className="m-0 text-sm text-error-text">
                        {error}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || shown.signedOut}
                        onClick={() => setConfirm('signOut')}
                      >
                        {shown.signedOut ? 'Already signed out' : 'Sign out'}
                      </Button>
                      {shown.signedOut && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => setConfirm('remove')}
                        >
                          <Trash2 size={13} className="mr-1" /> Remove from list
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      <Dialog
        // Closes with the panel too (the person left the list meanwhile).
        open={confirm !== null && member !== null}
        onOpenChange={(open) => !open && !busy && setConfirm(null)}
      >
        <DialogContent>
          {confirmKind === 'remove' ? (
            <DialogHeader>
              <DialogTitle>{`Remove ${shown?.userName ?? ''} from the list?`}</DialogTitle>
              <DialogDescription>
                They leave the Members list and lose any permissions you set for
                them by hand. Their characters stay linked to them, and their
                recordings and pulls aren&apos;t touched. If they still have a
                Room Forty role and sign in again, they come back, so to keep
                someone out, remove their Discord role.
              </DialogDescription>
            </DialogHeader>
          ) : (
            <DialogHeader>
              <DialogTitle>{`Sign out ${shown?.userName ?? ''}?`}</DialogTitle>
              <DialogDescription>
                They&apos;re signed out of the Toolkit on every PC right away.
                They can sign in again if they still have a Room Forty role, so
                to keep someone out, remove their Discord role first.
              </DialogDescription>
            </DialogHeader>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              onClick={confirmKind === 'remove' ? remove : signOut}
              disabled={busy}
            >
              {confirmKind === 'remove' ? 'Remove' : 'Sign out'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
