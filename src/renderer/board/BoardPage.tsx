// [RoomFortyRecorder] Strategy board: one guide per boss and difficulty, made
// of pages with a map and a text. This is the shell: which guide and page,
// "My jobs" and the keys. The map is BoardMap.tsx; docs/StrategyBoard.md.
import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pencil,
  UserRoundCheck,
} from 'lucide-react';
import { Pages } from 'main/types';
import { Button } from '../components/Button/Button';
import { PageHeader } from '../components/PageHeader/PageHeader';
import { Segmented } from '../components/Segmented/Segmented';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/States/States';
import Switch from '../components/Switch/Switch';
import { subscribeLive } from '../liveEvents';
import { usePageTarget } from '../nav/targets';
import { listBosses } from '../plans/api';
import { hasModalDialog, isTyping } from '../plans/editor';
import SyncStatus from '../plans/SyncStatus';
import { useSharedDoc } from '../plans/usePlanDoc';
import { local, PREF } from '../prefs';
import { TabContext } from '../tabs/tabs';
import { allows, usePermissions } from '../usePermissions';
import BoardEditor from './BoardEditor';
import { BoardMap, BoardMapHandle, ZoomButtons } from './BoardMap';
import {
  BOARD_TYPE,
  BoardData,
  boardId,
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  EMPTY_BOARD,
  mineOf,
  myPages,
  parseBoardId,
  sortedPages,
} from './model';
import { setShown } from './ops';
import { mergeUndo } from './merge';
import PageList from './PageList';
import RichText from './RichText';
import StartGuide from './StartGuide';
import { useBoardList, useBoardPeople, usePicture } from './useBoards';

const OLD =
  'The guild server needs an update for strategy guides. Ask the owner to run the server update.';

/** Names of the bosses the guild has pulled, for ones outside the season's list. */
const usePulledBosses = (viewAs: string) => {
  const [names, setNames] = React.useState<ReadonlyMap<number, string>>(
    new Map(),
  );
  React.useEffect(() => {
    let live = true;
    let failed = false;
    const ask = () =>
      listBosses().then((r) => {
        if (!live) return;
        failed = !r.ok;
        if (r.ok)
          setNames(
            new Map(r.data.bosses.map((b) => [b.encounterId, b.encounterName])),
          );
      });
    ask();
    const stop = subscribeLive(({ event, data }) => {
      const open = (data as { state?: string } | null)?.state === 'open';
      if (
        failed &&
        (event === 'resync' ||
          event === 'permissions' ||
          (event === 'liveStatus' && open))
      )
        ask();
    });
    return () => {
      live = false;
      stop();
    };
  }, [viewAs]);
  return names;
};

/** The last answer: one that doesn't come must not end someone's work. */
const useKnownPermissions = () => {
  const now = usePermissions();
  const [known, setKnown] = React.useState(now);
  if (now && now !== known) setKnown(now);
  return now ?? known;
};

const BoardPage = () => {
  const permissions = useKnownPermissions();
  // Until we know, as for a raider: nothing of a hidden guide is asked for.
  const canEdit = permissions !== null && allows(permissions, 'planEditAll');
  const { active } = React.useContext(TabContext);
  const viewAs = permissions?.viewAs ?? '';
  const list = useBoardList(viewAs);
  const names = useBoardPeople(list.status === 'ready', viewAs);
  const { people } = names;
  const pulled = usePulledBosses(viewAs);

  // ---- Which guide ------------------------------------------------------------------
  // Read once: another tab may save another one.
  const [saved] = React.useState(() => local.getString(PREF.boardGuide, ''));
  const [picked, setPicked] = React.useState<string | null>(null);
  const guides = list.guides.filter((g) => canEdit || g.shown);
  // The season's bosses in raid order, then others with pulls or a guide.
  const bosses = new Map<number, string>(
    list.bosses.map((b) => [b.encounterId, b.name]),
  );
  pulled.forEach((name, id) => {
    if (!bosses.has(id)) bosses.set(id, name);
  });
  const [first] = bosses.keys();
  const guideId =
    picked ??
    (canEdit && parseBoardId(saved) ? saved : undefined) ??
    guides.find((g) => g.id === saved)?.id ??
    guides[0]?.id ??
    (canEdit && first ? boardId(first, 16) : null);
  // It stays open from here on, whatever else is changed or shared.
  if (picked === null && guideId && permissions && list.status === 'ready')
    setPicked(guideId);
  const guide = guides.find((g) => g.id === guideId);
  const at = guideId ? parseBoardId(guideId) : null;
  const pick = (id: string | null) => {
    if (!id) return;
    setPicked(id);
    local.setString(PREF.boardGuide, id);
  };

  [...guides, ...(at ? [at] : [])].forEach(({ encounterId }) => {
    if (!bosses.has(encounterId))
      bosses.set(encounterId, `Boss ${encounterId}`);
  });
  const hasGuide = (encounterId: number, difficultyId?: number) =>
    guides.some(
      (g) =>
        g.encounterId === encounterId &&
        (difficultyId === undefined || g.difficultyId === difficultyId),
    );
  const bossOptions = [...bosses].filter(([id]) => canEdit || hasGuide(id));
  const difficulties = DIFFICULTIES.filter((d) =>
    at && canEdit && d !== 17 ? true : at && hasGuide(at.encounterId, d),
  );
  const broken = guides
    .filter((g) => g.broken)
    .map(
      (g) =>
        `${bosses.get(g.encounterId)} (${DIFFICULTY_LABEL[g.difficultyId]})`,
    );
  const pickBoss = (encounterId: number) => {
    const same = at && boardId(encounterId, at.difficultyId);
    const other = guides.find((g) => g.encounterId === encounterId)?.id;
    const keeps =
      hasGuide(encounterId, at?.difficultyId) ||
      // An officer may start one, but LFR has no guides of its own.
      (canEdit && at?.difficultyId !== 17);
    pick(
      same && keeps
        ? same
        : (other ?? (canEdit ? boardId(encounterId, 16) : null)),
    );
  };

  // Raiders only ask for a guide they may open: the list says which.
  const openId = list.status === 'ready' && (canEdit || guide) ? guideId : null;
  const doc = useSharedDoc<BoardData>(
    BOARD_TYPE,
    openId,
    EMPTY_BOARD,
    mergeUndo,
  );
  const data = doc.data;

  // ---- Reading or writing -------------------------------------------------------------
  const [wantsEdit, setWantsEdit] = React.useState(false);
  const editing = canEdit && wantsEdit;

  // ---- Which page -------------------------------------------------------------------
  const [onlyMine, setOnlyMineState] = React.useState(() =>
    local.getFlag(PREF.boardMine, false),
  );
  const setOnlyMine = (on: boolean) => {
    setOnlyMineState(on);
    local.setFlag(PREF.boardMine, on);
  };
  const mine = React.useMemo(() => mineOf(data, people), [data, people]);
  const marked = React.useMemo(() => myPages(data, mine), [data, mine]);
  const pages = sortedPages(data);
  const filtered = onlyMine && !editing;
  const visible = pages.filter(([id]) => !filtered || marked.has(id));
  const [pagePick, setPagePick] = React.useState<{
    guide: string;
    page: string;
  } | null>(null);
  const wanted = pagePick?.guide === guideId ? pagePick.page : null;
  const current =
    visible.find(([id]) => id === wanted)?.[0] ?? visible[0]?.[0] ?? null;
  const page = current ? data.pages[current] : undefined;
  const pickPage = (id: string | null) => {
    if (guideId && id) setPagePick({ guide: guideId, page: id });
  };
  const index = visible.findIndex(([id]) => id === current);
  const step = (by: number) => {
    const next = visible[index + by];
    if (next) pickPage(next[0]);
  };
  const picture = usePicture(page?.pic);
  const map = React.useRef<BoardMapHandle>(null);
  const byMouse = React.useRef(false);

  usePageTarget(Pages.Board, (target) => {
    const id = boardId(target.encounterId, target.difficultyId);
    pick(id);
    if (id && target.pageId) setPagePick({ guide: id, page: target.pageId });
    if (target.mine !== undefined) setOnlyMine(target.mine);
  });

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || e.defaultPrevented || isTyping(e.target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || hasModalDialog()) return;
      const by = {
        ArrowLeft: -1,
        ArrowUp: -1,
        PageUp: -1,
        ArrowRight: 1,
        ArrowDown: 1,
        PageDown: 1,
      }[e.key];
      if (!by || !visible.length) return;
      e.preventDefault();
      step(by);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- Render -------------------------------------------------------------------------
  const ready = doc.status === 'ready' && openId !== null;
  const myGroups = [...mine.gids].map((gid) => `@{${gid}}`).join(' ');

  let body: React.ReactNode;
  if (list.status === 'old') body = <EmptyState>{OLD}</EmptyState>;
  else if (list.status === 'failed')
    body = (
      <ErrorState
        error={list.error ?? ''}
        what="Couldn't load the strategy guides"
        onRetry={list.reload}
      />
    );
  else if (list.status === 'loading')
    body = <LoadingState label="Loading the strategy guides…" />;
  else if (!guideId || (!canEdit && !guide))
    body = (
      <EmptyState>
        {canEdit
          ? "No bosses yet. They come from Warcraft Logs' raid list, or from a first pull."
          : guides.length
            ? "This guide isn't ready yet. Pick another boss above."
            : 'No strategy guides yet. A guide shows up here when an officer shares it.'}
      </EmptyState>
    );
  else if (doc.status === 'failed')
    body = (
      <ErrorState
        error={doc.error ?? ''}
        what="Couldn't load this guide"
        onRetry={doc.reload}
      />
    );
  else if (!names.loaded && names.failed)
    // Without them everyone would be "no longer on the roster".
    body = (
      <ErrorState
        error={names.error}
        what="Couldn't load the raiders' names"
        onRetry={names.reload}
      />
    );
  else if (!ready || !names.loaded)
    body = <LoadingState label="Loading the guide…" />;
  else if (!pages.length)
    body = canEdit ? (
      <StartGuide
        key={guideId}
        guideId={guideId}
        data={data}
        guides={guides}
        nameOf={(id) => bosses.get(id) ?? `Boss ${id}`}
        // Not undoable, nor what was before: others may be writing in it then.
        send={(ops) => doc.send(ops, { replace: true, docId: guideId })}
        undo={doc.canUndo ? doc.undo : undefined}
        onStarted={(id) => {
          pickPage(id);
          setWantsEdit(true);
        }}
      />
    ) : (
      <EmptyState>This guide has no pages yet.</EmptyState>
    );
  else if (editing && current)
    body = (
      <BoardEditor
        key={guideId}
        guideId={guideId}
        doc={doc}
        pageId={current}
        people={people}
        picture={picture.url}
        onOpen={pickPage}
      />
    );
  else
    body = (
      <div className="flex min-h-0 flex-1 gap-4">
        <div className="w-48 shrink-0 overflow-y-auto">
          <PageList
            data={data}
            current={current}
            onPick={pickPage}
            marked={marked}
            only={filtered}
          />
        </div>
        {page && current ? (
          <section
            aria-label={page.title || 'Page'}
            className="flex min-w-0 flex-1 flex-col gap-2"
          >
            <div className="flex items-center gap-2">
              <h2 className="m-0 min-w-0 flex-1 truncate font-display text-lg font-semibold text-foreground-lighter">
                {page.title ||
                  `Page ${pages.findIndex(([id]) => id === current) + 1}`}
                {page.phase && (
                  <span className="ml-2 text-sm font-normal text-foreground">
                    {page.phase}
                  </span>
                )}
              </h2>
              <ZoomButtons map={map} />
              <span aria-hidden="true" className="h-4 w-px bg-panel-line" />
              <Button
                variant="ghost"
                size="xs"
                aria-label="Previous page"
                title="Previous page (left arrow)"
                disabled={index <= 0}
                onClick={() => step(-1)}
              >
                <ChevronLeft size={16} />
              </Button>
              <span className="num text-xs text-foreground">
                {index + 1} / {visible.length}
              </span>
              <Button
                variant="ghost"
                size="xs"
                aria-label="Next page"
                title="Next page (right arrow)"
                disabled={index >= visible.length - 1}
                onClick={() => step(1)}
              >
                <ChevronRight size={16} />
              </Button>
            </div>
            {page.pic && picture.failed && (
              <p role="alert" className="m-0 text-[13px] text-warning">
                The map picture didn&apos;t load.{' '}
                <button
                  type="button"
                  className="underline"
                  onClick={picture.retry}
                >
                  Try again
                </button>
              </p>
            )}
            <div className="min-h-0 flex-1">
              <BoardMap
                ref={map}
                data={data}
                pageId={current}
                people={people}
                mine={mine}
                lit={filtered}
                picture={picture.url}
                label={`Map of ${page.title || 'this page'}`}
              />
            </div>
            {page.text && (
              <RichText
                className="max-h-[32%] shrink-0 overflow-y-auto rounded-md border border-panel-line bg-panel px-3 py-2 text-sm leading-6 text-foreground-lighter"
                text={page.text}
                people={people}
                groups={data.groups}
                mine={mine}
              />
            )}
          </section>
        ) : (
          <div className="flex-1">
            <EmptyState>
              {mine.cids.size === 0
                ? 'None of your characters are on the roster, so your jobs can’t be found. Ask an officer to add you.'
                : 'No page of this guide has a job for you.'}
            </EmptyState>
          </div>
        )}
      </div>
    );

  return (
    <main
      aria-label="Strategy"
      className="flex h-full w-full flex-col gap-y-3 overflow-hidden px-7 pb-5 pt-5 text-foreground-lighter"
    >
      <PageHeader
        title="Strategy"
        actions={
          list.status === 'ready' &&
          at &&
          bossOptions.length > 0 && (
            <>
              {((editing && pages.length > 0) || doc.offline) && (
                <SyncStatus doc={doc} testId="board-sync" />
              )}
              <select
                aria-label="Boss"
                className="h-8 max-w-56 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter"
                value={at.encounterId}
                onChange={(e) => {
                  pickBoss(Number(e.target.value));
                  // The arrow keys turn pages again, unless they picked it.
                  if (byMouse.current) e.target.blur();
                }}
                onPointerDown={() => {
                  byMouse.current = true;
                }}
                onKeyDown={() => {
                  byMouse.current = false;
                }}
              >
                {!bossOptions.some(([id]) => id === at.encounterId) && (
                  <option value={at.encounterId}>Pick a boss</option>
                )}
                {bossOptions.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                    {canEdit && hasGuide(id) ? ' •' : ''}
                  </option>
                ))}
              </select>
              {difficulties.length > 0 && (
                <Segmented
                  label="Difficulty"
                  size="sm"
                  items={difficulties.map((d) => ({
                    key: String(d),
                    label: DIFFICULTY_LABEL[d],
                  }))}
                  value={String(at.difficultyId)}
                  onChange={(d) => pick(boardId(at.encounterId, Number(d)))}
                />
              )}
              {canEdit && ready && pages.length > 0 && (
                <>
                  <label className="flex items-center gap-2 text-[13px] text-foreground">
                    <Switch
                      aria-label="Raiders can see this"
                      checked={data.shown === true}
                      onCheckedChange={(on) =>
                        doc.send(setShown(on), { undoable: false })
                      }
                    />
                    Raiders can see this
                  </label>
                  <Button
                    variant={editing ? 'default' : 'outline'}
                    size="sm"
                    aria-pressed={editing}
                    onClick={() => setWantsEdit(!editing)}
                  >
                    <Pencil size={16} className="mr-1.5" />
                    Edit
                  </Button>
                </>
              )}
              {!editing && (
                <Button
                  variant={onlyMine ? 'default' : 'outline'}
                  size="sm"
                  aria-pressed={onlyMine}
                  onClick={() => setOnlyMine(!onlyMine)}
                >
                  <UserRoundCheck size={16} className="mr-1.5" />
                  My jobs
                </Button>
              )}
            </>
          )
        }
      />
      {ready && doc.refusal && (
        <p role="alert" className="m-0 text-[13px] text-error-text">
          {doc.refusal}{' '}
          <button
            type="button"
            className="underline"
            onClick={doc.clearRefusal}
          >
            Dismiss
          </button>
        </p>
      )}
      {canEdit && broken.length > 0 && (
        <p role="alert" className="m-0 text-[13px] text-warning">
          The guild server can&apos;t read the guide for {broken.join(', ')}.
          Its file may be damaged; the owner can restore it from a backup.
        </p>
      )}
      {ready && names.loaded && filtered && myGroups && (
        <div className="flex items-center gap-2 text-[13px] text-foreground">
          You are in
          <RichText
            text={myGroups}
            people={people}
            groups={data.groups}
            mine={mine}
          />
        </div>
      )}
      {body}
    </main>
  );
};

export default BoardPage;
