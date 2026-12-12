// [RoomFortyRecorder] Roster page, Raid team: players by role, their characters, the overview (wave 3).
// Reads the shared team document and who I am from `useRosterContext()`.
// Every change is one `team.send(ops)` (undoable, live for everyone).
import React from 'react';
import { Plus } from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { Button } from '../../components/Button/Button';
import { local, PREF } from '../../prefs';
import { isTyping } from '../../plans/editor';
import { useRosterContext } from '../context';
import { useRosterReport } from '../useRoster';
import {
  canEditCard,
  CollabOp,
  playerOfMember,
  playersInOrder,
  ROLE_LABEL,
  ROLES,
  Role,
  setGearFloor,
} from '../model';
import {
  addCharOps,
  CharSeed,
  linkMemberOps,
  newCardOps,
  NewCard,
  removePlayerOps,
} from './ops';
import { computeOverview, ilvlMap, isTeamFilter, TeamFilter } from './overview';
import { opsOfPlan } from './startFromMembers';
import { useLookups } from './lookups';
import AddCharacterDialog from './AddCharacterDialog';
import AddPlayerDialog from './AddPlayerDialog';
import ConfirmDialog from './ConfirmDialog';
import LinkMemberDialog from './LinkMemberDialog';
import OverviewCard from './OverviewCard';
import PlayerCard, { CardActions } from './PlayerCard';
import StartFromMembersDialog from './StartFromMembersDialog';
import Toolbar from './Toolbar';

type Dialogs = {
  addPlayer: { role: Role | null } | null;
  addMine: boolean;
  start: boolean;
  addChar: string | null;
  removePlayer: string | null;
  link: string | null;
};
const NO_DIALOGS: Dialogs = {
  addPlayer: null,
  addMine: false,
  start: false,
  addChar: null,
  removePlayer: null,
  link: null,
};

/** `active`: the Raid team tab is showing (not another tab or a hidden app tab). */
const TeamTab = ({ active }: { active: boolean }) => {
  const { team, me } = useRosterContext();
  const { report } = useRosterReport();
  const lookups = useLookups();
  const [filter, setFilterState] = React.useState<TeamFilter>(() => {
    const saved = local.getString(PREF.rosterTeamFilter, 'mains');
    return isTeamFilter(saved) ? saved : 'mains';
  });
  const setFilter = (next: TeamFilter) => {
    setFilterState(next);
    local.setString(PREF.rosterTeamFilter, next);
  };
  const [collapsed, setCollapsedState] = React.useState(() =>
    local.getFlag(PREF.rosterTeamOverviewCollapsed, false),
  );
  const toggleOverview = () => {
    local.setFlag(PREF.rosterTeamOverviewCollapsed, !collapsed);
    setCollapsedState(!collapsed);
  };
  const [dialogs, setDialogs] = React.useState<Dialogs>(NO_DIALOGS);
  const open = (patch: Partial<Dialogs>) => {
    setDialogs({ ...NO_DIALOGS, ...patch });
    if (
      'addPlayer' in patch ||
      'addMine' in patch ||
      'start' in patch ||
      'link' in patch
    )
      lookups.load(true);
    else lookups.load();
  };
  const close = () => setDialogs(NO_DIALOGS);
  // Hidden: close every dialog (they are portaled and would show over the
  // tab that took this one's place).
  if (!active && dialogs !== NO_DIALOGS) setDialogs(NO_DIALOGS);

  const { data } = team;
  const mayManage = me.rosterEdit;
  const myPid = playerOfMember(data, me.discordId);
  const players = playersInOrder(data);

  // Officers see who a card is linked to: load the member list once.
  const { load } = lookups;
  React.useEffect(() => {
    if (mayManage && team.status === 'ready') load();
  }, [mayManage, team.status, load]);

  // Undo / redo while this tab shows (not while typing in a field).
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || isTyping(e.target)) return;
      if (e.defaultPrevented) return;
      // A dialog or panel is open: its own field handles the keys.
      if (document.querySelector('[role="dialog"]')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (ctrl && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        team.undo();
      } else if (ctrl && ((key === 'z' && e.shiftKey) || key === 'y')) {
        e.preventDefault();
        team.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const ilvlByKey = React.useMemo(() => ilvlMap(report?.characters), [report]);
  const overview = React.useMemo(
    () => computeOverview(data, filter, ilvlByKey),
    [data, filter, ilvlByKey],
  );

  const actions: CardActions = {
    send: (ops) => ops.length && team.send(ops),
    addCharacter: (pid) => open({ addChar: pid }),
    removePlayer: (pid) => setDialogs({ ...NO_DIALOGS, removePlayer: pid }),
    linkMember: (pid) => open({ link: pid }),
  };
  const linkedName = (discordId: string | null) =>
    discordId
      ? (lookups.members.find((m) => m.discordId === discordId)?.userName ??
        null)
      : null;
  const createCard = (card: NewCard) => {
    const made = newCardOps(data, card);
    team.send(made.ops);
  };

  const syncLine = (() => {
    if (team.status !== 'ready') return null;
    if (team.offline)
      return {
        text: "Can't reach the guild server · retrying",
        tone: 'warn' as const,
      };
    if (team.saving) return { text: 'Saving…', tone: 'muted' as const };
    if (team.mode === 'live')
      return { text: 'Connected · saves as you go', tone: 'ok' as const };
    return {
      text: 'Saves as you go · checking for changes every few seconds',
      tone: 'muted' as const,
    };
  })();

  if (team.status === 'loading')
    return <LoadingState label="Loading the raid team…" shape="table" />;
  if (team.status === 'failed')
    return (
      <ErrorState
        error={team.error ?? ''}
        what="Couldn't load the raid team"
        onRetry={team.reload}
      />
    );

  const empty = players.length === 0;
  const lookupsLoading =
    lookups.status === 'idle' || lookups.status === 'loading';
  const canAddMine =
    !mayManage && !myPid && Boolean(me.discordId) && me.rosterView;
  const mayEditAny = mayManage || Boolean(myPid);

  const toolbar = (
    <Toolbar
      mayManage={mayManage}
      canAddMine={canAddMine}
      filter={filter}
      onFilter={setFilter}
      gearFloor={data.settings.gearFloor ?? 0}
      onGearFloor={(floor) => team.send(setGearFloor(floor))}
      onAddPlayer={() => open({ addPlayer: { role: null } })}
      onAddMine={() => open({ addMine: true })}
      undo={{
        show: mayEditAny,
        canUndo: team.canUndo,
        canRedo: team.canRedo,
        undo: team.undo,
        redo: team.redo,
      }}
      sync={syncLine}
    />
  );

  const removing = dialogs.removePlayer
    ? data.players[dialogs.removePlayer]
    : undefined;
  const removingChars = dialogs.removePlayer
    ? Object.values(data.chars).filter((c) => c.player === dialogs.removePlayer)
        .length
    : 0;

  return (
    <div className="flex flex-col gap-4" data-testid="team-tab">
      {toolbar}
      {empty ? (
        <div
          data-state="empty"
          className="flex flex-col items-start gap-3 rounded-lg border border-panel-line bg-panel p-4"
        >
          <h2 className="m-0 font-display text-lg font-bold text-foreground-lighter">
            No raid team yet
          </h2>
          {mayManage ? (
            <>
              <p className="m-0 max-w-xl text-sm text-foreground">
                Start from the guild members who have linked characters (you see
                what it adds before anything changes), or add players one by
                one.
              </p>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => open({ start: true })}>
                  Start from members
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => open({ addPlayer: { role: null } })}
                >
                  Add player
                </Button>
              </div>
            </>
          ) : (
            <EmptyState
              action={
                canAddMine ? (
                  <Button size="sm" onClick={() => open({ addMine: true })}>
                    Add my card
                  </Button>
                ) : undefined
              }
            >
              An officer hasn&apos;t set up the team yet.
              {canAddMine ? ' You can add your own card.' : ''}
            </EmptyState>
          )}
        </div>
      ) : (
        <>
          <OverviewCard
            overview={overview}
            filter={filter}
            collapsed={collapsed}
            onToggle={toggleOverview}
            reportKnown={Boolean(report)}
          />
          {ROLES.map((role) => {
            const inRole = players.filter(([, p]) => p.role === role);
            return (
              <section
                key={role}
                aria-labelledby={`team-role-${role}`}
                data-role={role}
                className="flex flex-col gap-2"
              >
                <div className="flex items-center gap-3">
                  <h2
                    id={`team-role-${role}`}
                    className="m-0 font-display text-lg font-bold text-foreground-lighter"
                  >
                    {ROLE_LABEL[role]}{' '}
                    <span className="text-sm font-normal tabular-nums text-foreground">
                      {inRole.length}
                    </span>
                  </h2>
                  {mayManage && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="gap-1 text-foreground"
                      aria-label={`Add ${ROLE_LABEL[role].toLowerCase()} player`}
                      onClick={() => open({ addPlayer: { role } })}
                    >
                      <Plus size={14} /> Add
                    </Button>
                  )}
                </div>
                {inRole.length === 0 ? (
                  <p className="m-0 text-sm text-foreground">
                    No {ROLE_LABEL[role].toLowerCase()} yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
                    {inRole.map(([pid, player]) => (
                      <PlayerCard
                        key={pid}
                        pid={pid}
                        data={data}
                        isMe={pid === myPid}
                        mayEdit={canEditCard(player, me)}
                        mayManage={mayManage}
                        linkedName={linkedName(player.discordId)}
                        ilvlByKey={ilvlByKey}
                        gearFloor={data.settings.gearFloor ?? 0}
                        actions={actions}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </>
      )}

      <AddPlayerDialog
        open={active && (Boolean(dialogs.addPlayer) || dialogs.addMine)}
        kind={dialogs.addMine ? 'self' : 'officer'}
        role={dialogs.addPlayer?.role ?? null}
        data={data}
        members={lookups.members}
        seen={lookups.seen}
        loading={lookupsLoading}
        error={lookups.error}
        me={me}
        onCreate={createCard}
        onClose={close}
      />
      <StartFromMembersDialog
        open={active && dialogs.start}
        data={data}
        members={lookups.members}
        seen={lookups.seen}
        loading={lookupsLoading}
        error={lookups.error}
        onConfirm={(plan) => team.send(opsOfPlan(data, plan))}
        onClose={close}
      />
      <AddCharacterDialog
        open={active && Boolean(dialogs.addChar)}
        data={data}
        pid={dialogs.addChar}
        seen={lookups.seen}
        guild={lookups.guild}
        loading={!lookups.seenAnswered}
        onAdd={(pid: string, seed: CharSeed) => {
          const ops: CollabOp[] = addCharOps(data, pid, seed);
          if (ops.length) team.send(ops);
        }}
        onClose={close}
      />
      <LinkMemberDialog
        key={dialogs.link ?? 'none'}
        pid={active ? dialogs.link : null}
        data={data}
        members={lookups.members}
        loading={lookupsLoading}
        error={lookups.error}
        onLink={(pid, discordId) => team.send(linkMemberOps(pid, discordId))}
        onClose={close}
      />
      <ConfirmDialog
        open={active && Boolean(removing)}
        title={`Remove ${removing?.name ?? 'player'}?`}
        confirmLabel="Remove player"
        danger
        onConfirm={() =>
          dialogs.removePlayer &&
          team.send(removePlayerOps(data, dialogs.removePlayer))
        }
        onClose={close}
      >
        This removes the card and {removingChars}{' '}
        {removingChars === 1 ? 'character' : 'characters'} from the raid team.
        Undo (Ctrl+Z) brings them back while this page stays open.
      </ConfirmDialog>
    </div>
  );
};

export default TeamTab;
