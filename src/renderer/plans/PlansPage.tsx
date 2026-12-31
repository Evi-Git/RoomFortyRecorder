// [RoomFortyRecorder] Cooldown plans (wave 2b, design D "WoWUtils blend"): one
// plan per boss, difficulty and raid week, edited live by everyone. This is
// the shell: boss and week pickers, sync status, undo/redo, the views. The
// views live in their own files (timeline/, grid/, MyAssignments, Versions).
import React from 'react';
import { ChevronLeft, ChevronRight, Redo2, Undo2 } from 'lucide-react';
import { Pages } from 'main/types';
import { PageHeader } from '../components/PageHeader/PageHeader';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/States/States';
import { Button } from '../components/Button/Button';
import { allows, refreshPermissions, usePermissions } from '../usePermissions';
import { useRosterMe } from '../roster/useRoster';
import { usePageTarget } from '../nav/targets';
import { local, PREF } from '../prefs';
import { TabContext } from '../tabs/tabs';
import {
  bossNameOf,
  characterKey,
  planDocId,
  removeCd,
  removeNote,
  setTimelinePull,
  weekOf,
} from './model';
import { getTimeline, listBosses, PlanBoss } from './api';
import { usePlanDoc } from './usePlanDoc';
import { onTimeline } from './layout';
import { isNoteId, lineOf } from './look';
import {
  Clipboard,
  hasModalDialog,
  isTyping,
  makeMayEditCd,
  PlanEditor,
  PlanEditorProvider,
  PlanView,
  TimelineState,
} from './editor';
import { SPELL_CATEGORIES, SpellCategory } from './spells';
import TimelineView from './timeline/TimelineView';
import GridView from './grid/GridView';
import PersonalEdits from './PersonalEdits';
import MyAssignments from './MyAssignments';
import Versions from './Versions';
import WeekPicker from './WeekPicker';
import PlanActions from './PlanActions';
import StartPlan from './StartPlan';
import SyncStatus from './SyncStatus';
import AuraSounds from './auras/AuraSounds';

export const DIFFICULTY_NAME: Record<number, string> = {
  14: 'Normal',
  15: 'Heroic',
  16: 'Mythic',
  17: 'LFR',
  233: 'Mythic', // flex Mythic (Kith'ix)
};

const VIEWS: { key: PlanView; label: string }[] = [
  { key: 'timeline', label: 'Timeline' },
  { key: 'grid', label: 'Grid' },
  { key: 'mine', label: 'My assignments' },
  { key: 'personal', label: 'My personal edits' },
  { key: 'versions', label: 'Versions' },
  { key: 'auras', label: 'Aura sounds' },
];

const isView = (v: unknown): v is PlanView =>
  v === 'timeline' ||
  v === 'grid' ||
  v === 'mine' ||
  v === 'personal' ||
  v === 'versions' ||
  v === 'auras';

const bossKey = (b: { encounterId: number; difficultyId: number }) =>
  `${b.encounterId}-${b.difficultyId}`;

const PlansPage = () => {
  const permissions = usePermissions();
  const grants = {
    planEditAll: allows(permissions, 'planEditAll'),
    planEditOwn: allows(permissions, 'planEditOwn'),
  };
  // My linked characters, asked again on sign-in, permission changes and the
  // server's live events, so one failed request doesn't stick.
  const {
    characters,
    failed: meFailed,
    loading: meLoading,
    reload: reloadMe,
  } = useRosterMe();
  const myKeys = React.useMemo(
    () => new Set(characters.map((c) => characterKey(c.name, c.realm))),
    [characters],
  );
  // Hidden tabs stay mounted: their shortcuts must stay quiet.
  const { active } = React.useContext(TabContext);

  // ---- Which boss --------------------------------------------------------------
  const [bosses, setBosses] = React.useState<PlanBoss[] | null>(null);
  const [lookSupported, setLookSupported] = React.useState(false);
  const [bossError, setBossError] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState<{
    encounterId: number;
    difficultyId: number;
  } | null>(null);
  // Ticks once a minute so "This week" rolls over at reset with the tab open.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const current = weekOf(now);
  // null = follow the current week.
  const [weekPick, setWeekPick] = React.useState<string | null>(null);
  const week = weekPick ?? current;
  const setWeek = (w: string) => setWeekPick(w === current ? null : w);
  const [view, setViewState] = React.useState<PlanView>(() => {
    const saved = local.getString(PREF.plansView, 'timeline');
    return isView(saved) ? saved : 'timeline';
  });
  const setView = React.useCallback((next: PlanView) => {
    setViewState(next);
    local.setString(PREF.plansView, next);
  }, []);

  const [bossTry, setBossTry] = React.useState(0);
  const loadBosses = () => {
    setBossError(null);
    setBosses(null);
    refreshPermissions(); // and with them, who I am
    setBossTry((n) => n + 1);
  };
  React.useEffect(() => {
    let live = true;
    listBosses().then((r) => {
      if (!live) return;
      if (r.ok) {
        setBosses(r.data.bosses);
        setLookSupported(r.data.planLook === true);
      }
      // An older guild server has no planner routes yet.
      else if (r.status === 404)
        setBossError(
          'The guild server needs an update for cooldown plans. Ask the owner to run the server update.',
        );
      else setBossError(r.error);
    });
    return () => {
      live = false;
    };
  }, [bossTry]);

  // Aura sounds: the planner's boss (undefined), the list for every boss
  // (null), or a boss the planner doesn't have (sounds but no pulls).
  const [aurasPick, setAurasPick] = React.useState<number | null>();

  usePageTarget(Pages.Plans, (target) => {
    if (target.encounterId && target.difficultyId) {
      setPicked({
        encounterId: target.encounterId,
        difficultyId: target.difficultyId,
      });
      // A link to a boss's plan shows that boss, not the sounds.
      setAurasPick(undefined);
      if (!target.view && view === 'auras') setView('timeline');
    }
    if (target.week) setWeek(target.week);
    if (target.view) setView(target.view);
  });

  // The boss shown: picked, else the last one opened, else the newest with a kill.
  const boss = React.useMemo(() => {
    if (picked) return picked;
    if (!bosses?.length) return null;
    const saved = local.getString(PREF.plansBoss, '');
    return (
      bosses.find((b) => bossKey(b) === saved) ??
      [...bosses]
        .sort((a, b) => b.lastPullAt - a.lastPullAt)
        .find((b) => b.hasTimeline) ??
      bosses[0]
    );
  }, [picked, bosses]);
  const pickBoss = (b: { encounterId: number; difficultyId: number }) => {
    setPicked({ encounterId: b.encounterId, difficultyId: b.difficultyId });
    local.setString(PREF.plansBoss, bossKey(b));
    setAurasPick((pick) => (pick === null ? null : undefined));
  };
  const bossInfo = boss
    ? bosses?.find(
        (b) =>
          b.encounterId === boss.encounterId &&
          b.difficultyId === boss.difficultyId,
      )
    : undefined;
  const bossName = boss
    ? bossNameOf(bosses, boss.encounterId, boss.difficultyId)
    : '';

  const docId = boss
    ? planDocId(boss.encounterId, boss.difficultyId, week)
    : null;
  const doc = usePlanDoc(docId);

  // ---- The boss timeline ---------------------------------------------------------
  const timelinePullId = doc.plan.timeline?.pullId ?? null;
  const bossEncounterId = boss?.encounterId ?? 0;
  const bossDifficultyId = boss?.difficultyId ?? 0;
  const timelineKey = `${bossEncounterId}:${bossDifficultyId}:${timelinePullId ?? ''}`;
  const [timelineBox, setTimelineBox] = React.useState<{
    key: string;
    state: TimelineState;
  }>({
    key: '',
    state: {
      status: 'loading',
      timeline: null,
      pull: null,
      pulls: [],
      error: null,
    },
  });
  const [timelineTry, setTimelineTry] = React.useState(0);
  React.useEffect(() => {
    if (!bossEncounterId || !bossDifficultyId || doc.status !== 'ready')
      return undefined;
    let live = true;
    const key = timelineKey;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shows "loading" while another boss's or pull's timeline is fetched
    setTimelineBox((prev) =>
      prev.key === key
        ? { key, state: { ...prev.state, status: 'loading', error: null } }
        : {
            key,
            state: {
              status: 'loading',
              timeline: null,
              pull: null,
              pulls: [],
              error: null,
            },
          },
    );
    getTimeline(bossEncounterId, bossDifficultyId, timelinePullId).then((r) => {
      if (!live) return;
      if (r.ok) {
        setTimelineBox({
          key,
          state: {
            status: 'ready',
            timeline: r.data.timeline,
            pull: r.data.pull,
            pulls: r.data.pulls,
            error: null,
          },
        });
      } else {
        setTimelineBox({
          key,
          state: {
            status: r.status === 404 ? 'none' : 'failed',
            timeline: null,
            pull: null,
            pulls: [],
            error: r.error,
          },
        });
      }
    });
    return () => {
      live = false;
    };
  }, [
    bossEncounterId,
    bossDifficultyId,
    timelinePullId,
    timelineKey,
    doc.status,
    timelineTry,
  ]);
  const timeline: TimelineState =
    timelineBox.key === timelineKey
      ? timelineBox.state
      : {
          status: 'loading',
          timeline: null,
          pull: null,
          pulls: [],
          error: null,
        };
  // The plan as laid on this timeline: phase-timed casts sit at their phase's
  // start plus their seconds into it (layout.ts `onTimeline`).
  const plan = React.useMemo(
    () => onTimeline(doc.plan, timeline.timeline),
    [doc.plan, timeline.timeline],
  );

  // ---- Selection, clipboard, filters ----------------------------------------------
  // Kept with the plan it belongs to, so opening another plan clears it.
  const [picks, setPicks] = React.useState<{
    docId: string | null;
    ids: string[];
  }>({
    docId: null,
    ids: [],
  });
  const setSelection = React.useCallback(
    (ids: Iterable<string>) => setPicks({ docId, ids: [...ids] }),
    [docId],
  );
  // Selected cooldowns and notes that are gone (someone removed them) drop out.
  const selection: ReadonlySet<string> = React.useMemo(
    () =>
      new Set(
        picks.docId === docId ? picks.ids.filter((id) => lineOf(plan, id)) : [],
      ),
    [picks, docId, plan],
  );
  const [clipboard, setClipboard] = React.useState<Clipboard | null>(null);
  const [hiddenCategories, setHiddenState] = React.useState<
    ReadonlySet<SpellCategory>
  >(
    () =>
      new Set(
        local
          .getJson<
            string[]
          >(PREF.plansHiddenCategories, [], (v): v is string[] => Array.isArray(v))
          .filter((c): c is SpellCategory =>
            (SPELL_CATEGORIES as readonly string[]).includes(c),
          ),
      ),
  );
  const setHiddenCategories = React.useCallback(
    (cats: Iterable<SpellCategory>) => {
      const next = new Set(cats);
      setHiddenState(next);
      local.setJson(PREF.plansHiddenCategories, [...next]);
    },
    [],
  );

  const mayEditCd = makeMayEditCd(grants, myKeys, plan);

  // ---- Page shortcuts: undo/redo, Delete, Esc (views add C/V and the rest) ----
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Aura sounds has its own document and undo.
      if (!active || view === 'auras') return;
      if (isTyping(e.target) || hasModalDialog()) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (ctrl && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        doc.undo();
      } else if (ctrl && ((key === 'z' && e.shiftKey) || key === 'y')) {
        e.preventDefault();
        doc.redo();
      } else if (e.key === 'Escape' && selection.size) {
        setSelection([]);
      } else if (e.key === 'Delete' && selection.size) {
        const ids = [...selection].filter((id) =>
          isNoteId(id)
            ? grants.planEditAll
            : Object.hasOwn(plan.cds, id) && mayEditCd(plan.cds[id]),
        );
        if (ids.length) {
          e.preventDefault();
          doc.send(
            ids.flatMap((id) => (isNoteId(id) ? removeNote(id) : removeCd(id))),
          );
          setSelection([]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- Render --------------------------------------------------------------------
  const sortedBosses = React.useMemo(
    () =>
      [...(bosses ?? [])].sort(
        (a, b) =>
          a.encounterName.localeCompare(b.encounterName) ||
          b.difficultyId - a.difficultyId,
      ),
    [bosses],
  );
  const bossIndex = boss
    ? sortedBosses.findIndex((b) => bossKey(b) === bossKey(boss))
    : -1;
  const stepBoss = (by: number) => {
    if (!sortedBosses.length) return;
    const next =
      sortedBosses[
        (Math.max(0, bossIndex) + by + sortedBosses.length) %
          sortedBosses.length
      ];
    pickBoss(next);
  };

  const editor: PlanEditor | null =
    boss && docId
      ? {
          encounterId: boss.encounterId,
          difficultyId: boss.difficultyId,
          week,
          docId,
          bossName,
          doc,
          plan,
          timeline,
          pickTimelinePull: (pullId) => doc.send(setTimelinePull(pullId)),
          reloadTimeline: () => setTimelineTry((n) => n + 1),
          grants,
          myKeys,
          meFailed,
          meLoading,
          reloadMe,
          mayEditCd,
          mayEditAll: grants.planEditAll,
          lookSupported,
          selection,
          setSelection,
          clipboard,
          setClipboard,
          hiddenCategories,
          setHiddenCategories,
          setView,
          active,
        }
      : null;

  const header = (
    <PageHeader
      title="Cooldown plans"
      tabs={VIEWS}
      tab={view}
      onTab={setView}
      actions={
        view !== 'auras' && (
          <>
            {boss && (
              <div className="flex items-center gap-1" aria-label="Boss">
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label="Previous boss"
                  onClick={() => stepBoss(-1)}
                >
                  <ChevronLeft size={16} />
                </Button>
                <select
                  aria-label="Boss and difficulty"
                  className="h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter"
                  value={bossKey(boss)}
                  onChange={(e) => {
                    const b = sortedBosses.find(
                      (x) => bossKey(x) === e.target.value,
                    );
                    if (b) pickBoss(b);
                  }}
                >
                  {!bossInfo && (
                    <option value={bossKey(boss)}>
                      {bossName} ·{' '}
                      {DIFFICULTY_NAME[boss.difficultyId] ?? boss.difficultyId}
                    </option>
                  )}
                  {sortedBosses.map((b) => (
                    <option key={bossKey(b)} value={bossKey(b)}>
                      {bossNameOf(bosses, b.encounterId, b.difficultyId)} ·{' '}
                      {DIFFICULTY_NAME[b.difficultyId] ?? b.difficultyId}
                    </option>
                  ))}
                </select>
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label="Next boss"
                  onClick={() => stepBoss(1)}
                >
                  <ChevronRight size={16} />
                </Button>
              </div>
            )}
            {editor && (
              <WeekPicker editor={editor} now={now} onWeek={setWeek} />
            )}
            <SyncStatus doc={doc} testId="plan-sync" />
            {editor && doc.exists && (
              <>
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label="Undo (Ctrl+Z)"
                  title="Undo (Ctrl+Z)"
                  disabled={!doc.canUndo}
                  onClick={doc.undo}
                >
                  <Undo2 size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label="Redo (Ctrl+Shift+Z)"
                  title="Redo (Ctrl+Shift+Z)"
                  disabled={!doc.canRedo}
                  onClick={doc.redo}
                >
                  <Redo2 size={16} />
                </Button>
                <PlanActions editor={editor} />
              </>
            )}
          </>
        )
      }
    />
  );

  let body: React.ReactNode;
  if (bossError) {
    body = (
      <ErrorState
        error={bossError}
        what="Couldn't load the bosses"
        onRetry={loadBosses}
      />
    );
  } else if (!bosses) {
    body = <LoadingState label="Loading bosses…" />;
  } else if (view === 'personal') {
    // Personal edits don't need a plan doc or the editor.
    body = (
      <PersonalEdits
        bosses={bosses}
        selectedKey={boss ? bossKey(boss) : undefined}
      />
    );
  } else if (view === 'auras') {
    body = (
      <AuraSounds
        bosses={bosses}
        encounterId={
          aurasPick === undefined ? (boss?.encounterId ?? null) : aurasPick
        }
        onPick={(encounterId) => {
          // The planner follows, at the same difficulty when it has it.
          const same = sortedBosses.filter(
            (b) => b.encounterId === encounterId,
          );
          const next =
            same.find((b) => b.difficultyId === boss?.difficultyId) ?? same[0];
          if (next) pickBoss(next);
          setAurasPick(next ? undefined : encounterId);
        }}
      />
    );
  } else if (!editor) {
    body = (
      <EmptyState>
        No boss pulls yet. A plan is laid out on a kill&apos;s timeline, so
        record a pull with Send my Logs on first.
      </EmptyState>
    );
  } else if (doc.status === 'loading') {
    body = <LoadingState label="Loading the plan…" />;
  } else if (doc.status === 'failed') {
    body = (
      <ErrorState
        error={doc.error ?? ''}
        what="Couldn't load this plan"
        onRetry={doc.reload}
      />
    );
  } else if (!doc.exists) {
    body = <StartPlan editor={editor} />;
  } else if (view === 'timeline') {
    body = <TimelineView />;
  } else if (view === 'grid') {
    body = <GridView />;
  } else if (view === 'mine') {
    body = <MyAssignments />;
  } else {
    body = <Versions />;
  }

  return (
    <main
      aria-label="Cooldown plans"
      className="flex h-full w-full flex-col gap-y-4 overflow-y-auto px-7 pb-8 pt-5 text-foreground-lighter"
    >
      {header}
      {doc.refusal && view !== 'auras' && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-error-border bg-panel px-3 py-2 text-sm"
        >
          <span className="text-error-text">{doc.refusal}</span>
          <Button variant="ghost" size="xs" onClick={doc.clearRefusal}>
            Dismiss
          </Button>
        </div>
      )}
      {editor ? (
        <PlanEditorProvider value={editor}>{body}</PlanEditorProvider>
      ) : (
        body
      )}
    </main>
  );
};

export default PlansPage;
