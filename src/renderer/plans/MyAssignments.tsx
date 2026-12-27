// [RoomFortyRecorder] Cooldown plans, My assignments (wave 2b): a raider's own
// sheet for this boss and week: their cooldowns by time with what each covers
// and its reminder, plus the general assignments that apply to them.
import React from 'react';
import { Clipboard } from 'lucide-react';
import type { WoWCharacterClassType } from 'main/constants';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/States/States';
import { Button } from '../components/Button/Button';
import { StatusPill } from '../components/StatusPill/StatusPill';
import { cn } from '../components/utils';
import { useAddonSync } from '../addon/useAddonSync';
import { CdIcon } from './grid/chips';
import { useItem } from './itemInfo';
import { cdName, shownItem } from './planItems';
import { getWoWClassColor } from '../rendererutils';
import { specLabel } from '../logs/format';
import { usePlanEditor, type PlanEditor } from './editor';
import { classOfRow, myNote, myRows, noteAppliesTo, whoLabel } from './export';
import {
  anchoredCast,
  clock,
  onCooldownIds,
  phaseOf,
  specIdOf,
  timerOf,
  groupedRows,
} from './layout';
import type { PlanCd, PlanNote, PlanRow, TimerMode } from './model';
import { copyNote, timelineUsable } from './PlanActions';

type Entry =
  | { kind: 'cd'; id: string; t: number; cd: PlanCd }
  | { kind: 'note'; id: string; t: number; note: PlanNote };

/** "P2 +0:20" when the timeline has phases (several), else ''. */
const phaseText = (
  editor: PlanEditor,
  item: { t: number; ph?: number; pt?: number; timer?: TimerMode },
) => {
  const tl = editor.timeline.timeline;
  // Stored phase and time for phase-timed items (what the note exports).
  const at = phaseOf(item, tl);
  if (!at) return '';
  const label = tl?.phases.find((p) => p.n === at.ph)?.label;
  return `${label && label.length <= 12 ? label : `P${at.ph}`} +${clock(at.pt)}`;
};

const Badge = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded border border-panel-line px-1.5 py-px text-xs text-foreground">
    {children}
  </span>
);

const CdLine = ({
  editor,
  id,
  cd,
  late,
}: {
  editor: PlanEditor;
  id: string;
  cd: PlanCd;
  late: boolean;
}) => {
  const tl = editor.timeline.timeline;
  const item = useItem(shownItem(cd)).info;
  const cast = cd.anchor && tl ? anchoredCast(tl, cd.anchor) : null;
  const castName = cast
    ? (tl?.abilities[String(cast.spellId)]?.name ?? 'a boss cast')
    : null;
  const phase = phaseText(editor, cd);
  const timer = timerOf(cd, tl);
  return (
    <li>
      <button
        type="button"
        data-cd={id}
        onClick={() => {
          editor.setSelection([id]);
          editor.setView('timeline');
        }}
        className="grid w-full grid-cols-[88px_28px_minmax(0,1fr)] items-start gap-x-3 rounded-md px-2 py-2 text-left hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
      >
        <span className="flex flex-col leading-tight">
          <span className="tabular-nums text-foreground-lighter">
            {clock(cd.t)}
          </span>
          {phase && <span className="text-xs text-foreground">{phase}</span>}
        </span>
        <span className="mt-0.5">
          <CdIcon cd={cd} />
        </span>
        <span className="flex min-w-0 flex-col gap-y-1">
          <span className="font-medium text-foreground-lighter">
            {cdName(cd, item?.name)}
            {castName && cast && (
              <span className="font-normal text-foreground">
                {` · covers ${castName} at ${clock(cast.t)}`}
              </span>
            )}
          </span>
          {cd.note && (
            <span className="text-sm text-foreground-lighter">
              &ldquo;{cd.note}&rdquo;
            </span>
          )}
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge>{timer === 'phase' ? 'Phase timer' : 'Pull timer'}</Badge>
            {cd.countdown ? (
              <Badge>{`Countdown ${cd.countdown} s`}</Badge>
            ) : null}
            {late && (
              <span className="text-xs text-error-text">
                Still recharging here
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
};

const NoteLine = ({ editor, note }: { editor: PlanEditor; note: PlanNote }) => {
  const phase = phaseText(editor, note);
  return (
    <li
      data-general
      className="grid grid-cols-[88px_28px_minmax(0,1fr)] items-start gap-x-3 rounded-md border border-dashed border-brand px-2 py-2"
    >
      <span className="flex flex-col leading-tight">
        <span className="tabular-nums text-foreground-lighter">
          {clock(note.t)}
        </span>
        {phase && <span className="text-xs text-foreground">{phase}</span>}
      </span>
      <span aria-hidden="true" className="text-xs text-brand">
        Note
      </span>
      <span className="flex min-w-0 flex-col gap-y-0.5">
        <span className="text-foreground-lighter">{note.text}</span>
        <span className="text-xs text-foreground">
          {`General assignment · ${whoLabel(note.who, editor.plan.rows)}`}
        </span>
      </span>
    </li>
  );
};

const Sheet = ({
  editor,
  id,
  row,
  late,
}: {
  editor: PlanEditor;
  id: string;
  row: PlanRow;
  late: Set<string>;
}) => {
  const { plan } = editor;
  const entries: Entry[] = [
    ...Object.entries(plan.cds)
      .filter(([, cd]) => cd.row === id)
      .map(([cid, cd]): Entry => ({ kind: 'cd', id: cid, t: cd.t, cd })),
    ...Object.entries(plan.notes)
      .filter(([, note]) => noteAppliesTo(note.who, [{ id, row }]))
      .map(
        ([nid, note]): Entry => ({ kind: 'note', id: nid, t: note.t, note }),
      ),
  ].sort((a, b) => a.t - b.t || (a.kind === 'note' ? -1 : 1));
  const cls = classOfRow(row) as WoWCharacterClassType;
  const color = getWoWClassColor(cls);
  const spec = specLabel(specIdOf(row));
  const cdCount = entries.filter((e) => e.kind === 'cd').length;
  return (
    <section
      aria-label={row.name}
      className="surface-card flex flex-col gap-y-2 p-4"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2
          className="m-0 font-display text-[18px] font-bold leading-tight"
          style={color ? { color } : undefined}
        >
          {row.name}
        </h2>
        {spec && <span className="text-[13px] text-foreground">{spec}</span>}
        <span className="text-[13px] text-foreground">
          {`${cdCount} ${cdCount === 1 ? 'cooldown' : 'cooldowns'}`}
        </span>
        {row.inactive && <Badge>Marked absent · not in the note</Badge>}
      </div>
      {entries.length === 0 ? (
        <EmptyState>Nothing placed for {row.name} yet.</EmptyState>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-y-1 p-0">
          {entries.map((e) =>
            e.kind === 'cd' ? (
              <CdLine
                key={e.id}
                editor={editor}
                id={e.id}
                cd={e.cd}
                late={late.has(e.id)}
              />
            ) : (
              <NoteLine key={e.id} editor={editor} note={e.note} />
            ),
          )}
        </ul>
      )}
    </section>
  );
};

const MyAssignments = () => {
  const editor = usePlanEditor();
  const { status: addonStatus } = useAddonSync();
  const { plan } = editor;
  const [previewId, setPreviewId] = React.useState('');
  const preview =
    editor.mayEditAll && previewId && Object.hasOwn(plan.rows, previewId)
      ? previewId
      : '';
  const mine = preview
    ? [{ id: preview, row: plan.rows[preview] }]
    : myRows(plan, editor.myKeys);
  const late = React.useMemo(() => onCooldownIds(plan), [plan]);
  const raiders = groupedRows(plan).flatMap((g) => g.rows);

  const copy = () =>
    timelineUsable(editor.timeline.status) &&
    copyNote(
      myNote({
        plan,
        timeline: editor.timeline.timeline,
        encounterId: editor.encounterId,
        difficultyId: editor.difficultyId,
        bossName: editor.bossName,
        myKeys: editor.myKeys,
        rowIds: preview ? [preview] : undefined,
      }),
      preview ? `${plan.rows[preview].name}'s note` : 'your note',
    );

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      {editor.mayEditAll && raiders.length > 0 && (
        <label className="flex items-center gap-2 text-[13px] text-foreground">
          Show for
          <select
            className="h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter"
            value={preview}
            onChange={(e) => setPreviewId(e.target.value)}
          >
            <option value="">Me</option>
            {raiders.map(({ id, row }) => (
              <option key={id} value={id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {mine.length > 0 && (
        <Button
          size="xs"
          variant="outline"
          className={cn('gap-1.5')}
          disabled={editor.timeline.status === 'loading'}
          onClick={copy}
        >
          <Clipboard size={14} aria-hidden="true" />
          {preview ? 'Copy their note' : 'Copy my note'}
        </Button>
      )}
      {!preview &&
        mine.length > 0 &&
        addonStatus?.installedVersion !== null &&
        addonStatus?.state === 'synced' &&
        addonStatus.syncedPlanIds.includes(editor.docId) && (
          <StatusPill tone="success" size="sm" dot>
            Synced to RoomForty addon
          </StatusPill>
        )}
    </div>
  );

  if (mine.length === 0) {
    let empty = (
      <EmptyState>
        {`None of your characters are on this ${editor.bossName} plan.`}
      </EmptyState>
    );
    if (editor.myKeys.size === 0) {
      if (editor.meLoading) {
        empty = <LoadingState label="Checking which characters are yours…" />;
      } else if (editor.meFailed) {
        empty = (
          <ErrorState
            what="Couldn't check which characters are yours"
            error="Try again in a moment."
            onRetry={editor.reloadMe}
          />
        );
      } else {
        empty = (
          <EmptyState>
            Your character isn&apos;t linked yet. It is linked when you record a
            pull, or an officer can link it (Admin &gt; Members).
          </EmptyState>
        );
      }
    }
    return (
      <div className="flex flex-col gap-y-3">
        {controls}
        {empty}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-y-4">
      {controls}
      {mine.map(({ id, row }) => (
        <Sheet key={id} editor={editor} id={id} row={row} late={late} />
      ))}
    </div>
  );
};

export default MyAssignments;
