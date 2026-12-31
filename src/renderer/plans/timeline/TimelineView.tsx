// [RoomFortyRecorder] Cooldown plans, Timeline view (wave 2b, design D
// Blend.dc.html): the boss's casts, general assignments and every raider's
// cooldowns on one shared time axis. All edits go through doc.send (one user
// action = one send); drags are drawn without touching the plan until the drop.
import React from 'react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { hasModalDialog, isTyping, usePlanEditor } from '../editor';
import { addCd, moveCd, newId, PlanCd, removeCd, setCdSetting } from '../model';
import { clock, phaseFieldsFor } from '../layout';
import { cdSettingsOf, isNoteId } from '../look';
import CastSettings from '../CastSettings';
import LinesSettings from '../LinesSettings';
import NoteSettings from '../NoteSettings';
import Toolbar, { PullMenu } from './Toolbar';
import Footer from './Footer';
import BossTrack from './BossTrack';
import NotesLane from './NotesLane';
import PlayerRows from './PlayerRows';
import { Hairlines, NAME_COL, PhaseStrip, Ruler } from './TimeHeader';
import { RowMode, TlProvider, TlContext } from './context';
import {
  BossCast,
  clampGroupDelta,
  clampWindow,
  nearestCast,
  PasteItem,
  pasteNotice,
  planPaste,
  snapSeconds,
  tenth,
  TimeWindow,
  visibleBossCasts,
  zoomAround,
} from './geometry';
import { panelLine } from '../planItems';

const useWidth = (ref: React.RefObject<HTMLElement | null>) => {
  const [width, setWidth] = React.useState(0);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() =>
      setWidth(el.getBoundingClientRect().width),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
};

const TimelineBody = () => {
  const ed = usePlanEditor();
  const {
    plan,
    doc,
    selection,
    setSelection,
    mayEditCd,
    grants,
    clipboard,
    setClipboard,
    timeline: tlState,
  } = ed;
  const timeline = tlState.timeline!;
  const duration = Math.max(1, timeline.duration);
  const canEdit = grants.planEditAll || grants.planEditOwn;

  // ---- View state ---------------------------------------------------------------
  const [mode, setMode] = React.useState<RowMode>('default');
  const [onlyRow, setOnlyRow] = React.useState<string | null>(null);
  const [panelCd, setPanelCd] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState('');
  const [zoom, setZoom] = React.useState<{
    key: string;
    a: number;
    b: number;
  } | null>(null);
  const key = `${timeline.pullId}`;
  const full: TimeWindow = { a: 0, b: duration };
  const win: TimeWindow =
    zoom && zoom.key === key
      ? clampWindow({ a: zoom.a, b: zoom.b }, duration)
      : full;
  const isFull = win.a <= 0 && win.b >= duration;
  const setWin = (w: TimeWindow) => setZoom({ key, a: w.a, b: w.b });

  const timeRef = React.useRef<HTMLDivElement | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const labelRef = React.useRef<HTMLDivElement>(null);
  const marqueeRef = React.useRef<HTMLDivElement>(null);
  const width = useWidth(timeRef);
  const pxPerSec = width > 0 ? width / (win.b - win.a) : 0;
  const bossCasts = React.useMemo(
    () => visibleBossCasts(timeline, plan.abilities),
    [timeline, plan.abilities],
  );
  const snapSec = snapSeconds(pxPerSec);

  const timeAt = (clientX: number) => {
    const rect = timeRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return win.a;
    return win.a + ((clientX - rect.left) / rect.width) * (win.b - win.a);
  };

  const flash = (text: string) => {
    setNotice(text);
    if (text) setTimeout(() => setNotice((n) => (n === text ? '' : n)), 6000);
  };

  const anchorFor = (t: number, within: number) => {
    const c = nearestCast(bossCasts, t, within);
    return c ? { spellId: c.spellId, n: c.n } : null;
  };
  const sameAnchor = (a: PlanCd['anchor'], b: PlanCd['anchor'] | null) =>
    (!a && !b) || (!!a && !!b && a.spellId === b.spellId && a.n === b.n);

  /** Ops to put cooldown `id` at `t` (phase fields and anchor kept right). */
  const moveOps = (id: string, t: number, within: number) => {
    const cd = plan.cds[id];
    const anchor = anchorFor(t, within);
    const ops = moveCd(id, t, phaseFieldsFor(timeline, t));
    if (!sameAnchor(cd.anchor, anchor))
      ops.push(...setCdSetting(id, 'anchor', anchor));
    return ops;
  };

  const editableSelected = () =>
    [...selection].filter(
      (id) => Object.hasOwn(plan.cds, id) && mayEditCd(plan.cds[id]),
    );

  // ---- Chips ----------------------------------------------------------------------
  const justDragged = React.useRef(false);

  const chipPointerDown = (e: React.PointerEvent, cdId: string) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    const cd = plan.cds[cdId];
    if (!cd || !mayEditCd(cd)) return;
    const ids = selection.has(cdId) ? editableSelected() : [cdId];
    const times = ids.map((id) => plan.cds[id].t);
    const lead = plan.cds[cdId].t;
    const x0 = e.clientX;
    const rect = timeRef.current?.getBoundingClientRect();
    const pps = rect && rect.width > 0 ? rect.width / (win.b - win.a) : 0;
    if (!pps) return;
    const els = () =>
      ids.flatMap((id) => [
        ...(rootRef.current?.querySelectorAll<HTMLElement>(
          `[data-cd-el="${id}"]`,
        ) ?? []),
      ]);
    let moved = false;
    let dt = 0;
    const reset = () => {
      els().forEach((el) => {
        el.style.transform = '';
        el.style.opacity = '';
      });
      if (labelRef.current) labelRef.current.style.display = 'none';
    };
    const move = (m: PointerEvent) => {
      if (!moved && Math.abs(m.clientX - x0) < 4) return;
      // A dragged selection stays whole: only its cooldowns move.
      if (!moved && !selection.has(cdId)) setSelection(ids);
      moved = true;
      dt = clampGroupDelta(times, Math.round((m.clientX - x0) / pps), duration);
      if (ids.length === 1) {
        const c = nearestCast(bossCasts, lead + dt, snapSec);
        if (c) dt = clampGroupDelta(times, c.t - lead, duration);
      }
      els().forEach((el) => {
        el.style.transform = `translateX(${dt * pps}px)`;
        el.style.opacity = '0.8';
      });
      const label = labelRef.current;
      if (label) {
        label.style.display = 'block';
        label.style.left = `${m.clientX + 12}px`;
        label.style.top = `${m.clientY - 28}px`;
        const t = Math.max(0, tenth(lead + dt));
        label.textContent = clock(t);
      }
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key2, true);
    };
    function cancel() {
      stop();
      reset();
    }
    function up() {
      stop();
      reset();
      if (!moved) return;
      justDragged.current = true;
      setTimeout(() => {
        justDragged.current = false;
      }, 0);
      if (!dt) return;
      doc.send(
        ids.flatMap((id) => moveOps(id, tenth(plan.cds[id].t + dt), snapSec)),
      );
    }
    function key2(k: KeyboardEvent) {
      if (k.key !== 'Escape') return;
      k.stopPropagation();
      cancel();
      justDragged.current = true;
      setTimeout(() => {
        justDragged.current = false;
      }, 0);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key2, true);
  };

  const chipClick = (e: React.MouseEvent, cdId: string) => {
    e.stopPropagation();
    if (justDragged.current) return;
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selection);
      if (next.has(cdId)) next.delete(cdId);
      else next.add(cdId);
      setSelection(next);
      if (next.has(cdId)) setPanelCd(cdId);
      // The panel stays open while the selection still has other lines.
      else if (panelCd === cdId) setPanelCd([...next].pop() ?? null);
      return;
    }
    setSelection([cdId]);
    setPanelCd(cdId);
  };

  const chipDoubleClick = (e: React.MouseEvent, cdId: string) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const cd = plan.cds[cdId];
    if (!cd) return;
    setSelection(
      Object.entries(plan.cds)
        .filter(([, c]) => c.row === cd.row && c.spellId === cd.spellId)
        .map(([id]) => id),
    );
    setPanelCd(cdId);
  };

  const openLine = (id: string) => {
    setSelection([id]);
    setPanelCd(id);
  };

  const chipContext = (e: React.MouseEvent, cdId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const cd = plan.cds[cdId];
    // A note only opens (Alt+right-click); a plain right-click leaves it.
    if (!cd && !(isNoteId(cdId) && ed.mayEditAll)) return;
    if (e.altKey) {
      if (selection.has(cdId)) setPanelCd(cdId);
      else openLine(cdId);
    } else if (cd && mayEditCd(cd)) {
      doc.send(removeCd(cdId));
    }
  };

  // ---- Empty space: place, box select ----------------------------------------------
  const rowPointerDown = (e: React.PointerEvent, rowId: string) => {
    void rowId;
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return;
    if ((e.target as HTMLElement).closest('[data-chip]')) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    const box = marqueeRef.current;
    const move = (m: PointerEvent) => {
      if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 4) return;
      moved = true;
      if (box) {
        box.style.display = 'block';
        box.style.left = `${Math.min(x0, m.clientX)}px`;
        box.style.top = `${Math.min(y0, m.clientY)}px`;
        box.style.width = `${Math.abs(m.clientX - x0)}px`;
        box.style.height = `${Math.abs(m.clientY - y0)}px`;
      }
    };
    const up = (u: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (box) box.style.display = 'none';
      if (!moved) return;
      justDragged.current = true;
      setTimeout(() => {
        justDragged.current = false;
      }, 0);
      const l = Math.min(x0, u.clientX);
      const r = Math.max(x0, u.clientX);
      const tp = Math.min(y0, u.clientY);
      const b = Math.max(y0, u.clientY);
      const hit: string[] = [];
      rootRef.current
        ?.querySelectorAll<HTMLElement>('[data-chip]')
        .forEach((el) => {
          const q = el.getBoundingClientRect();
          if (
            q.right >= l &&
            q.left <= r &&
            q.bottom >= tp &&
            q.top <= b &&
            el.dataset.cd
          )
            hit.push(el.dataset.cd);
        });
      setSelection([...new Set([...selection, ...hit])]);
      if (hit.length) setPanelCd(hit[hit.length - 1]);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const rowClick = (
    e: React.MouseEvent,
    rowId: string,
    spellId: number,
    itemId?: number,
  ) => {
    if (justDragged.current || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('[data-chip]')) return;
    if (!mayEditCd(null, rowId)) return;
    const t = Math.min(duration, Math.max(0, Math.round(timeAt(e.clientX))));
    const anchor = anchorFor(t, snapSec);
    const at = anchor
      ? (bossCasts.find((c) => c.spellId === anchor.spellId && c.n === anchor.n)
          ?.t ?? t)
      : t;
    const cd: PlanCd = {
      row: rowId,
      spellId,
      t: tenth(at),
      ...phaseFieldsFor(timeline, at),
    };
    if (anchor) cd.anchor = anchor;
    if (itemId) cd.itemId = itemId;
    const id = newId('c');
    doc.send(addCd(id, cd));
    openLine(id);
  };

  // ---- Keyboard --------------------------------------------------------------------
  const pointer = React.useRef<{ t: number; rowId: string | null } | null>(
    null,
  );

  const copySelection = () => {
    const cds = [...selection]
      .filter((id) => Object.hasOwn(plan.cds, id))
      .map((id) => plan.cds[id]);
    if (!cds.length) return;
    const t0 = Math.min(...cds.map((c) => c.t));
    setClipboard({
      items: cds
        .sort((a, b) => a.t - b.t)
        .map((c) => ({
          row: c.row,
          spellId: c.spellId,
          dt: tenth(c.t - t0),
          settings: cdSettingsOf(c),
        })),
    });
    flash(
      `Copied ${cds.length} ${cds.length === 1 ? 'cooldown' : 'cooldowns'}`,
    );
  };

  const paste = () => {
    if (!clipboard?.items.length) return;
    const at = Math.round(pointer.current?.t ?? win.a);
    const result = planPaste(
      clipboard,
      at,
      pointer.current?.rowId ?? null,
      plan.rows,
      duration,
      (rowId) => mayEditCd(null, rowId),
    );
    flash(pasteNotice(result, clipboard.items.length));
    if (!result.items.length) return;
    const ids: string[] = [];
    const ops = result.items.flatMap((item: PasteItem) => {
      const id = newId('c');
      ids.push(id);
      const cd: PlanCd = {
        row: item.row,
        spellId: item.spellId,
        t: item.t,
        ...phaseFieldsFor(timeline, item.t),
        ...item.settings,
      };
      return addCd(id, cd);
    });
    doc.send(ops);
    setSelection(ids);
    setPanelCd(ids[0]);
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!ed.active || isTyping(e.target) || hasModalDialog()) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (k === 'z' && e.shiftKey && !ctrl) {
        setZoom(null);
      } else if (e.key === 'Escape') {
        if (onlyRow) setOnlyRow(null);
      } else if (
        ctrl &&
        k === 'c' &&
        selection.size &&
        !window.getSelection()?.toString()
      ) {
        e.preventDefault();
        copySelection();
      } else if (ctrl && k === 'v' && canEdit) {
        e.preventDefault();
        paste();
      } else if (
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        !ctrl &&
        !e.altKey
      ) {
        const ids = editableSelected();
        if (!ids.length) return;
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowLeft' ? -1 : 1);
        const dt = clampGroupDelta(
          ids.map((id) => plan.cds[id].t),
          step,
          duration,
        );
        if (dt)
          doc.send(
            ids.flatMap((id) =>
              moveOps(id, tenth(plan.cds[id].t + dt), snapSec),
            ),
          );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Ctrl+wheel zooms around the pointer (a non-passive listener, to stop the page zoom).
  React.useEffect(() => {
    const el = rootRef.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      if (!ed.active || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setWin(
        zoomAround(win, duration, e.deltaY > 0 ? 1.25 : 0.8, timeAt(e.clientX)),
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const onMove = (e: React.PointerEvent) => {
    const lane = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-lane-row]',
    );
    pointer.current = {
      t: timeAt(e.clientX),
      rowId: lane?.dataset.laneRow ?? null,
    };
  };

  // ---- Render ----------------------------------------------------------------------
  const selectedTimes = [
    ...new Set(
      [...selection].filter((id) => plan.cds[id]).map((id) => plan.cds[id].t),
    ),
  ];
  const activeOnlyRow =
    onlyRow && Object.hasOwn(plan.rows, onlyRow) ? onlyRow : null;
  const ctx: TlContext = {
    timeline,
    win,
    mode,
    pxPerSec,
    bossCasts: bossCasts as BossCast[],
    panelCd,
    canEdit,
    onlyRow: activeOnlyRow,
    setOnlyRow,
    timeAt,
    chipPointerDown,
    chipClick,
    chipDoubleClick,
    chipContext,
    rowPointerDown,
    rowClick,
  };
  const onlyName = activeOnlyRow ? plan.rows[activeOnlyRow].name : null;
  const target = panelLine(panelCd, selection, plan);
  const open = target && selection.has(target) ? target : null;
  const closePanel = () => setPanelCd(null);
  const panel = () => {
    if (!open) return null;
    if (selection.size > 1)
      return <LinesSettings ids={[...selection]} onClose={closePanel} />;
    if (isNoteId(open))
      return <NoteSettings key={open} noteId={open} onClose={closePanel} />;
    return <CastSettings key={open} cdId={open} onClose={closePanel} />;
  };

  return (
    <TlProvider value={ctx}>
      <div
        className="isolate flex flex-wrap items-stretch gap-0"
        data-testid="tl-view"
      >
        <div className="flex min-w-0 flex-[999_1_640px] flex-col gap-3">
          <Toolbar
            mode={mode}
            setMode={setMode}
            win={win}
            full={full}
            isFull={isFull}
            zoomFull={() => setZoom(null)}
            zoomPhase={(a, b) => setWin({ a, b })}
            zoomStep={(f) =>
              setWin(zoomAround(win, duration, f, (win.a + win.b) / 2))
            }
            onlyName={onlyName}
            clearOnly={() => setOnlyRow(null)}
          />
          <div className="overflow-x-auto" onPointerMove={onMove}>
            <div
              ref={rootRef}
              className="relative min-w-[900px] select-none pb-3"
            >
              <Hairlines
                win={win}
                phaseTimes={timeline.phases.slice(1).map((p) => p.t)}
                selectedTimes={selectedTimes}
              />
              <section
                aria-label="Boss timeline"
                className="mb-3 overflow-clip rounded-xl border border-panel-line bg-panel-deep px-0 pb-1 pt-2"
              >
                <div
                  className="grid"
                  style={{ gridTemplateColumns: `${NAME_COL}px minmax(0,1fr)` }}
                >
                  <span />
                  <Ruler
                    win={win}
                    timeAt={timeAt}
                    timeRef={timeRef}
                    onZoomRange={(a, b) =>
                      b - a >= 3 && setWin(clampWindow({ a, b }, duration))
                    }
                  />
                  {timeline.phases.length > 1 && (
                    <>
                      <span className="text-xs text-foreground">Phases</span>
                      <PhaseStrip
                        win={win}
                        phases={timeline.phases}
                        duration={duration}
                      />
                    </>
                  )}
                </div>
                <BossTrack />
                <NotesLane onAdded={openLine} />
              </section>
              <PlayerRows />
            </div>
          </div>
          <Footer canEdit={canEdit} notice={notice} />
        </div>
        {open && (
          <aside
            aria-label="Cast settings"
            className="relative min-w-[280px] max-w-[350px] flex-[1_1_300px] border-l border-panel-line bg-panel"
          >
            {/* The form is taller than the window: it stays in view and scrolls by itself. */}
            <div
              data-testid="tl-panel"
              className="sticky top-0 max-h-[calc(100vh-7rem)] overflow-y-auto p-5"
            >
              {panel()}
            </div>
          </aside>
        )}
      </div>
      <div
        ref={labelRef}
        aria-hidden="true"
        className="glass-overlay pointer-events-none fixed z-50 hidden rounded-md border border-panel-line px-2 py-0.5 text-xs num text-foreground-lighter"
      />
      <div
        ref={marqueeRef}
        aria-hidden="true"
        className="pointer-events-none fixed z-50 hidden rounded-sm border border-brand bg-brand/10"
      />
    </TlProvider>
  );
};

const NoTimeline = ({ failed }: { failed: boolean }) => {
  const ed = usePlanEditor();
  const { timeline, bossName, plan } = ed;
  const pinned = (plan.timeline?.pullId ?? null) !== null;
  return (
    <div className="flex flex-col gap-3" data-testid="tl-no-timeline">
      {pinned && <PullMenu />}
      {failed ? (
        <ErrorState
          error={timeline.error ?? ''}
          what={
            pinned
              ? "Couldn't load that pull's timeline"
              : "Couldn't load the boss timeline"
          }
          onRetry={ed.reloadTimeline}
        />
      ) : (
        <EmptyState>
          {pinned
            ? "This plan is laid out on a pull whose timeline isn't available. Officers can pick another pull, or the newest kill."
            : `No kill with a full log for ${bossName} yet, so there is no boss timeline to lay the plan on.`}
        </EmptyState>
      )}
    </div>
  );
};

const TimelineView = () => {
  const { timeline } = usePlanEditor();
  if (timeline.status === 'loading')
    return <LoadingState label="Loading the boss timeline…" shape="timeline" />;
  if (
    timeline.status === 'failed' ||
    timeline.status === 'none' ||
    !timeline.timeline
  )
    return <NoTimeline failed={timeline.status === 'failed'} />;
  return <TimelineBody />;
};

export default TimelineView;
