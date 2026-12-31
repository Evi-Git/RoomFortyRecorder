// [RoomFortyRecorder] Roster page, Setups: who plays each boss in a raid week
// (wave 3). The week's setup is a shared document like a cooldown plan: live,
// undoable, edited by officers (rosterEdit) and read by everyone else.
// Lock comp, AutoComp and "Start from last week" are all client-side and
// send ops.
import React from 'react';
import { Pages } from 'main/types';
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Redo2,
  Undo2,
} from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../components/Popover/Popover';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { toast } from '../../components/Toast/useToast';
import { cn } from '../../components/utils';
import { monthDay, nightDate } from '../../clock';
import { useGoTo } from '../../nav/goTo';
import {
  useAwayDoc,
  useCalendarConfig,
  useSignupsDoc,
} from '../../calendar/useCalendar';
import { POSTED_DOT } from '../../calendar/StatusChip';
import { allows, usePermissions } from '../../usePermissions';
import { subscribeLive } from '../../liveEvents';
import { getLootTable, getSims } from '../../loot/api';
import type { LootTable, SimRecord } from '../../loot/model';
import { getDoc, listBosses, listPlans, type PlanBoss } from '../../plans/api';
import { isTyping } from '../../plans/editor';
import { characterKey, weekOf } from '../../plans/model';
import { local, PREF } from '../../prefs';
import { useRosterContext } from '../context';
import {
  DIFFICULTY_NAME,
  playerOfMember,
  type SetupData,
  setupDocId,
} from '../model';
import { useRosterReport, useSetupDoc } from '../useRoster';
import AutoCompDialog from './AutoCompDialog';
import SetupGrid from './SetupGrid';
import StartSetup, { startCandidates } from './StartSetup';
import {
  badgesFor,
  nightOuts,
  benchCandidates,
  benchMessage,
  benchOps,
  setupNights,
  signupsLoaded,
  summarize,
  summaryLine,
} from './signups';
import {
  activePlayerIds,
  addBossOps,
  addWeeks,
  allLocked,
  bossIds,
  canAddBoss,
  carryOps,
  clearSeatsOps,
  lockCompOps,
  startOps,
  unlockAllOps,
  weekChoices,
  type StartBoss,
  targetsFor,
} from './setupModel';

const DIFFICULTIES = [16, 15, 14] as const;

const savedDifficulty = () => {
  const n = Number(local.getString(PREF.rosterSetupDifficulty, '16'));
  return (DIFFICULTIES as readonly number[]).includes(n) ? n : 16;
};

const selectClass =
  'h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter';

const SetupsTab = () => {
  const { team, me, active, showTab, setupTarget, takeSetupTarget } =
    useRosterContext();
  const goTo = useGoTo();
  // Ticks once a minute so "This week" rolls over at reset with the tab open.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const current = weekOf(now);

  const [difficulty, setDifficultyState] = React.useState<number>(
    () => setupTarget?.difficultyId ?? savedDifficulty(),
  );
  // null = follow the current week.
  const [weekPick, setWeekPick] = React.useState<string | null>(
    () => setupTarget?.week ?? null,
  );
  const week = weekPick ?? current;
  const setWeek = (w: string) => setWeekPick(w === current ? null : w);
  // A page target that arrives while the tab is open: adjust during render.
  const [seenTarget, setSeenTarget] = React.useState(setupTarget);
  if (setupTarget && setupTarget !== seenTarget) {
    setSeenTarget(setupTarget);
    if (setupTarget.difficultyId) setDifficultyState(setupTarget.difficultyId);
    if (setupTarget.week) setWeek(setupTarget.week);
  }
  React.useEffect(() => {
    if (setupTarget) takeSetupTarget();
  }, [setupTarget, takeSetupTarget]);

  const setDifficulty = (id: number) => {
    setDifficultyState(id);
    local.setString(PREF.rosterSetupDifficulty, String(id));
  };

  const docId = setupDocId(difficulty, week);
  const setup = useSetupDoc(docId);
  const report = useRosterReport();

  // Who signed up for this week's nights (only with calendar access).
  const permissions = usePermissions();
  const calendarView = allows(permissions, 'calendarView');
  const lootEdit = allows(permissions, 'lootEdit');
  const calendar = useCalendarConfig(calendarView);
  const awayDoc = useAwayDoc(calendarView);
  const signups = useSignupsDoc(calendarView ? week : null);

  // Wave 5 (D7, lootEdit only): display-only sim gain chips per seat + boss total.
  const [lootSims, setLootSims] = React.useState<Record<
    string,
    Record<string, SimRecord>
  > | null>(null);
  const [lootTable, setLootTable] = React.useState<LootTable | null>(null);
  React.useEffect(() => {
    if (!active || !lootEdit) return undefined;
    let live = true;
    const loadLoot = () => {
      Promise.all([getSims(), getLootTable()])
        .then(([sRes, tRes]) => {
          if (!live) return;
          if (sRes.ok) setLootSims(sRes.data.sims ?? {});
          if (tRes.ok) setLootTable(tRes.data);
        })
        .catch(() => {});
    };
    loadLoot();
    const unsub = subscribeLive(({ event }) => {
      if (event === 'lootSims' || event === 'resync') loadLoot();
    });
    return () => {
      live = false;
      unsub();
    };
  }, [active, lootEdit]);

  // The bosses the guild has pulled (for Start and Add boss).
  const [bosses, setBosses] = React.useState<
    | { status: 'loading' }
    | { status: 'failed'; error: string }
    | { status: 'ready'; list: PlanBoss[] }
  >({ status: 'loading' });
  const [bossTry, setBossTry] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    listBosses().then((r) => {
      if (!live) return;
      setBosses(
        r.ok
          ? { status: 'ready', list: r.data.bosses }
          : { status: 'failed', error: r.error },
      );
    });
    return () => {
      live = false;
    };
  }, [bossTry]);

  // Which bosses have a cooldown plan this week (the CD links).
  const [plans, setPlans] = React.useState<Map<string, boolean> | null>(null);
  React.useEffect(() => {
    if (!active || !me.planView) return undefined;
    let live = true;
    listPlans().then((r) => {
      if (!live || !r.ok) return;
      setPlans(
        new Map(
          r.data.plans
            .filter(
              (p) =>
                p.week === week &&
                p.difficultyId === difficulty &&
                p.version > 0,
            )
            .map((p) => [String(p.encounterId), true] as const),
        ),
      );
    });
    return () => {
      live = false;
    };
  }, [active, me.planView, week, difficulty]);

  // The doc each dialog was opened for: it closes when the setup changes or
  // the tab is hidden, and its writes carry that doc id (the #236 guard).
  const [autoDoc, setAutoDoc] = React.useState<string | null>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [confirm, setConfirm] = React.useState<{
    from: SetupData;
    fromWeek: string;
    docId: string;
  } | null>(null);
  const [copying, setCopying] = React.useState(false);
  const autoOpen = active && docId !== null && autoDoc === docId;
  const confirmOpen = active && confirm !== null && confirm.docId === docId;
  const docIdRef = React.useRef(docId);
  const dataRef = React.useRef(setup.data);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    docIdRef.current = docId;
    dataRef.current = setup.data;
  });
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // Another setup, or the tab hidden: close the dialogs (adjust during render).
  const [seenView, setSeenView] = React.useState({ docId, active });
  if (seenView.docId !== docId || seenView.active !== active) {
    setSeenView({ docId, active });
    setAutoDoc(null);
    setConfirm(null);
  }

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || isTyping(e.target) || autoOpen || confirmOpen) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (ctrl && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        setup.undo();
      } else if (ctrl && ((key === 'z' && e.shiftKey) || key === 'y')) {
        e.preventDefault();
        setup.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const teamData = team.data;
  const players = activePlayerIds(teamData);
  const levels = new Map(
    (report.report?.characters ?? []).map((c) => [c.key, c.ilvl] as const),
  );
  const ilvlOf = (cid: string) => {
    const c = teamData.chars[cid];
    return c ? (levels.get(characterKey(c.name, c.realm)) ?? null) : null;
  };

  const canEdit = me.rosterEdit;
  const data = setup.data;
  const hasBosses = bossIds(data).length > 0;
  const choices = weekChoices(current);
  const weeks = choices.includes(week)
    ? choices
    : [week, ...choices].sort().reverse();
  const at = weeks.indexOf(week);

  const label = (w: string) =>
    `${w === current ? 'This week' : w > current ? (w === addWeeks(current, 1) ? 'Next week' : 'Ahead') : 'Week'} · ${monthDay(nightDate(w))}`;

  const syncLine = (() => {
    if (setup.status !== 'ready') return null;
    if (setup.offline)
      return { text: "Can't reach the guild server · retrying", tone: 'warn' };
    if (setup.saving) return { text: 'Saving…', tone: 'muted' };
    if (setup.mode === 'live')
      return { text: 'Connected · saves as you go', tone: 'ok' };
    return {
      text: 'Saves as you go · checking for changes every few seconds',
      tone: 'muted',
    };
  })();

  /** Probe the eight weeks before this one for the newest setup. */
  const copyLast = async () => {
    const targetDocId = docId;
    if (targetDocId === null) return;
    setCopying(true);
    const answers = await Promise.all(
      Array.from({ length: 8 }, (_, i) => addWeeks(week, -(i + 1))).map(
        async (w) => {
          const id = setupDocId(difficulty, w);
          const r = id ? await getDoc<SetupData>('setup', id) : null;
          return { w, r };
        },
      ),
    );
    // The tab went away, or another week or difficulty was picked meanwhile.
    if (!mountedRef.current) return;
    setCopying(false);
    if (docIdRef.current !== targetDocId) return;
    const found = answers.find(
      (a) =>
        a.r?.ok &&
        a.r.data.version > 0 &&
        Object.keys(a.r.data.data?.bosses ?? {}).length > 0,
    );
    if (!found?.r?.ok) {
      toast({
        title: 'No earlier setup found',
        description: `There is no ${DIFFICULTY_NAME[difficulty]} setup in the last eight weeks to copy.`,
      });
      return;
    }
    const from = found.r.data.data;
    const now = dataRef.current;
    if (bossIds(now).length > 0)
      setConfirm({ from, fromWeek: found.w, docId: targetDocId });
    else {
      setup.send(carryOps(teamData, from, now), {
        docId: targetDocId,
        replace: true,
      });
    }
  };

  const lockAll = allLocked(teamData, data);
  const addable = (
    bosses.status === 'ready' ? startCandidates(bosses.list, difficulty) : []
  ).filter((b) => !Object.hasOwn(data.bosses ?? {}, String(b.encounterId)));

  // Post outs for this week's nights at this difficulty (hidden until loaded).
  const signupsReady = signupsLoaded(calendarView, {
    calendar: calendar.status,
    signups: signups.status,
    away: awayDoc.status,
  });
  const outsFailed = calendarView
    ? [calendar, signups, awayDoc].filter((d) => d.status === 'failed')
    : [];
  const nights = signupsReady
    ? setupNights(calendar.data, week, difficulty)
    : [];
  const gridPids = players;
  const badges = signupsReady
    ? badgesFor(nights, gridPids, signups.data, awayDoc.data)
    : null;
  const summary = signupsReady
    ? summarize(nights, gridPids, signups.data, awayDoc.data)
    : null;
  const benchPids = signupsReady
    ? benchCandidates(teamData, nights, signups.data, awayDoc.data)
    : [];
  const benchAbsent = () => {
    const plan = benchOps(data, benchPids);
    if (plan.ops.length) setup.send(plan.ops, { docId: docId ?? undefined });
    const msg = benchMessage(plan);
    toast({ title: msg.title, description: msg.note || undefined });
  };
  const weekWords =
    week === current ? 'this week' : `the week of ${monthDay(nightDate(week))}`;

  const openNight = (nightId: string | undefined, e: React.MouseEvent) =>
    goTo(
      {
        page: Pages.Calendar,
        target: { tab: 'calendar', ...(nightId ? { nightId } : {}) },
      },
      { newTab: e.ctrlKey || e.metaKey },
    );
  const linkClass =
    'rounded-sm text-brand hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand';

  const signupsBar =
    signupsReady && summary ? (
      <div
        data-testid="setup-signups"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]"
      >
        {nights.length > 0 ? (
          <span className="text-foreground-lighter">
            <span className="text-foreground">{`Post outs for ${weekWords}: `}</span>
            {summaryLine(summary)}
          </span>
        ) : (
          <span className="text-foreground">
            {`No ${DIFFICULTY_NAME[difficulty]} raid nights on the calendar ${weekWords}.`}
          </span>
        )}
        <button
          type="button"
          className={linkClass}
          onClick={(e) => openNight(nights[0]?.id, e)}
        >
          Open calendar
        </button>
        <span className="flex-1" />
        {canEdit && nights.length > 0 && (
          <Button
            variant="outline"
            size="xs"
            disabled={benchPids.length === 0}
            title={
              benchPids.length === 0
                ? 'Nobody is out on every raid night this week'
                : `Seats everyone who is out on all ${nights.length} raid ${nights.length === 1 ? 'night' : 'nights'} ${weekWords} (posted or on time away) out on every boss that is on (switched-off bosses are left alone). Pinned-in seats stay. Nobody is put back in if they say they can make it. Undo brings them back.`
            }
            onClick={benchAbsent}
          >
            {`Bench everyone who's out${benchPids.length ? ` (${benchPids.length})` : ''}`}
          </Button>
        )}
        {badges && badges.size > 0 && (
          <ul
            aria-label={`Who's out ${weekWords}`}
            data-testid="setup-nights-out"
            className="m-0 flex w-full list-none flex-col gap-y-1 p-0"
          >
            {nightOuts(
              nights,
              badges,
              (pid) => teamData.players[pid]?.name ?? 'Unknown player',
            ).map((n) => (
              <li
                key={n.nightId}
                className="flex flex-wrap items-center gap-x-3 gap-y-0.5"
              >
                <button
                  type="button"
                  className={cn(linkClass, 'w-24 shrink-0 text-left')}
                  title="Open this night on the calendar"
                  onClick={(e) => openNight(n.nightId, e)}
                >
                  {n.label}
                </button>
                {n.people.length === 0 && (
                  <span className="text-foreground">Everyone is in</span>
                )}
                {n.people.map((p) => (
                  <span
                    key={p.pid}
                    title={p.title}
                    className="flex items-center gap-x-1.5 whitespace-nowrap text-foreground-lighter"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        POSTED_DOT[p.status],
                      )}
                    />
                    {p.name}
                    <span className="sr-only">{`, ${p.title}`}</span>
                    {p.status === 'late' && (
                      <span aria-hidden="true" className="text-foreground">
                        late
                      </span>
                    )}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>
    ) : outsFailed.length > 0 ? (
      <ErrorState
        compact
        what="Couldn't load who's out"
        error={outsFailed[0].error ?? 'Could not load'}
        onRetry={() => outsFailed.forEach((d) => d.reload())}
      />
    ) : null;

  const toolbar = (
    <div
      className="flex flex-wrap items-center gap-2"
      role="toolbar"
      aria-label="Setup"
    >
      <select
        aria-label="Difficulty"
        className={selectClass}
        value={difficulty}
        onChange={(e) => setDifficulty(Number(e.target.value))}
      >
        {DIFFICULTIES.map((d) => (
          <option key={d} value={d}>
            {DIFFICULTY_NAME[d]}
          </option>
        ))}
      </select>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="xs"
          aria-label="Earlier week"
          disabled={at >= weeks.length - 1}
          onClick={() => setWeek(weeks[at + 1])}
        >
          <ChevronLeft size={16} />
        </Button>
        <select
          aria-label="Raid week"
          className={selectClass}
          value={week}
          onChange={(e) => setWeek(e.target.value)}
        >
          {weeks.map((w) => (
            <option key={w} value={w}>
              {label(w)}
            </option>
          ))}
        </select>
        <Button
          variant="ghost"
          size="xs"
          aria-label="Later week"
          disabled={at <= 0}
          onClick={() => setWeek(weeks[at - 1])}
        >
          <ChevronRight size={16} />
        </Button>
      </div>
      {syncLine && (
        <span
          className={cn(
            'text-xs',
            syncLine.tone === 'ok' && 'text-foreground-lighter',
            syncLine.tone === 'muted' && 'text-foreground',
            syncLine.tone === 'warn' && 'text-warning',
          )}
          data-testid="setup-sync"
        >
          {syncLine.text}
        </span>
      )}
      <div className="flex-1" />
      {canEdit && hasBosses && (
        <>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Undo (Ctrl+Z)"
            title="Undo (Ctrl+Z)"
            disabled={!setup.canUndo}
            onClick={setup.undo}
          >
            <Undo2 size={16} />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Redo (Ctrl+Shift+Z)"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!setup.canRedo}
            onClick={setup.redo}
          >
            <Redo2 size={16} />
          </Button>
          <Button
            variant="outline"
            size="xs"
            title={
              lockAll
                ? 'Drop every pin'
                : 'Pin everyone seated in and everyone else out, on every boss'
            }
            onClick={() =>
              setup.send(
                lockAll ? unlockAllOps(data) : lockCompOps(teamData, data),
              )
            }
          >
            {lockAll ? 'Unlock all' : 'Lock comp'}
          </Button>
          <Button size="xs" onClick={() => setAutoDoc(docId)}>
            AutoComp
          </Button>
          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="xs" aria-label="More setup actions">
                <MoreHorizontal size={16} />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="flex w-60 flex-col gap-1 p-1"
            >
              <button
                type="button"
                className="rounded px-2.5 py-1.5 text-left text-sm hover:bg-panel-raised"
                disabled={copying}
                onClick={() => {
                  setMenuOpen(false);
                  copyLast();
                }}
              >
                Start from last week
              </button>
              <button
                type="button"
                className="rounded px-2.5 py-1.5 text-left text-sm hover:bg-panel-raised"
                onClick={() => {
                  setMenuOpen(false);
                  setup.send(clearSeatsOps(data));
                }}
              >
                Clear seats
              </button>
              {canAddBoss(data) && addable.length > 0 && (
                <div className="border-t border-panel-line pt-1">
                  <p className="m-0 px-2.5 py-1 text-xs text-foreground">
                    Add a boss
                  </p>
                  {addable.map((b) => (
                    <button
                      key={b.encounterId}
                      type="button"
                      className="block w-full rounded px-2.5 py-1.5 text-left text-sm hover:bg-panel-raised"
                      onClick={() => {
                        setMenuOpen(false);
                        setup.send(
                          addBossOps(data, b.encounterId, b.encounterName),
                        );
                      }}
                    >
                      {b.encounterName}
                    </button>
                  ))}
                </div>
              )}
            </PopoverContent>
          </Popover>
        </>
      )}
    </div>
  );

  let body: React.ReactNode;
  if (team.status === 'loading' || bosses.status === 'loading') {
    body = <LoadingState label="Loading the setup…" />;
  } else if (team.status === 'failed') {
    body = (
      <ErrorState
        error={team.error ?? ''}
        what="Couldn't load the raid team"
        onRetry={team.reload}
      />
    );
  } else if (!players.length) {
    body = (
      <EmptyState
        action={
          <Button size="sm" variant="outline" onClick={() => showTab('team')}>
            Go to Raid team
          </Button>
        }
      >
        Add players on the Raid team tab first.
      </EmptyState>
    );
  } else if (!docId || setup.status === 'loading') {
    body = <LoadingState label="Loading the setup…" />;
  } else if (setup.status === 'failed') {
    body = (
      <ErrorState
        error={setup.error ?? ''}
        what="Couldn't load this setup"
        onRetry={setup.reload}
      />
    );
  } else if (!hasBosses) {
    body =
      bosses.status === 'failed' ? (
        <ErrorState
          error={bosses.error}
          what="Couldn't load the bosses"
          onRetry={() => {
            setBosses({ status: 'loading' });
            setBossTry((n) => n + 1);
          }}
        />
      ) : (
        <StartSetup
          key={docId}
          copying={copying}
          bosses={bosses.list}
          difficultyId={difficulty}
          week={week}
          canEdit={canEdit}
          // Not undoable (as starting a plan): an undo much later would
          // delete the bosses and seats others have filled in since.
          onStart={(picked: StartBoss[]) =>
            setup.send(
              startOps(teamData, picked, targetsFor(difficulty).size),
              { undoable: false },
            )
          }
          onCopyLast={copyLast}
        />
      );
  } else {
    body = (
      <SetupGrid
        badges={badges}
        team={teamData}
        setup={data}
        difficultyId={difficulty}
        canEdit={canEdit}
        myPid={playerOfMember(teamData, me.discordId)}
        ilvlOf={ilvlOf}
        plans={me.planView ? (plans ?? new Map()) : null}
        lootSims={lootEdit ? lootSims : null}
        lootTable={lootEdit ? lootTable : null}
        send={(ops) => setup.send(ops)}
        openPlan={(enc) =>
          goTo({
            page: Pages.Plans,
            target: {
              encounterId: Number(enc),
              difficultyId: difficulty,
              week,
            },
          })
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="setups-tab">
      {toolbar}
      {setup.refusal && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-error-border bg-panel px-3 py-2 text-sm"
        >
          <span className="text-error-text">{setup.refusal}</span>
          <Button variant="ghost" size="xs" onClick={setup.clearRefusal}>
            Dismiss
          </Button>
        </div>
      )}
      {hasBosses &&
        setup.status === 'ready' &&
        team.status === 'ready' &&
        players.length > 0 &&
        signupsBar}
      {body}
      {autoOpen && (
        <AutoCompDialog
          team={teamData}
          setup={data}
          difficultyId={difficulty}
          onApply={(ops) => setup.send(ops, { docId })}
          onClose={() => setAutoDoc(null)}
        />
      )}
      {confirm && confirmOpen && (
        <Dialog open onOpenChange={(open) => !open && setConfirm(null)}>
          <DialogContent className="max-w-md">
            <DialogTitle>Replace this week&apos;s setup?</DialogTitle>
            <DialogDescription>
              This copies the week of {monthDay(nightDate(confirm.fromWeek))}:
              its bosses and seats, without pins. What this week holds now is
              removed for everyone. This can&apos;t be undone.
            </DialogDescription>
            <div className="flex gap-3">
              <Button
                size="sm"
                onClick={() => {
                  setup.send(carryOps(teamData, confirm.from, data), {
                    docId: confirm.docId,
                    replace: true,
                  });
                  setConfirm(null);
                }}
              >
                Replace
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setConfirm(null)}
              >
                Keep this week
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};

export default SetupsTab;
