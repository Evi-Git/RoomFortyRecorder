// [RoomFortyRecorder] Cooldown plans, header actions (wave 2b): Copy boss
// note, Copy my note, Copy all bosses. The notes are NSRT reminders (export.ts).
import React from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Button } from '../components/Button/Button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/Popover/Popover';
import { toast } from '../components/Toast/useToast';
import { friendlyError } from '../friendlyError';
import type { PlanEditor } from './editor';
import {
  allNotes,
  bossNote,
  difficultyLabel,
  myNote,
  myRows,
  reminderCount,
  type NsrtNote,
} from './export';
import { getPlanDoc, getTimeline, listBosses, listPlans } from './api';
import { parsePlanId } from './model';

/** Put a note on the clipboard and say so; says why when it can't. */
export const copyNote = async (note: NsrtNote, what: string) => {
  if (note.reminders === 0) {
    toast({
      title: `Nothing to copy for ${what}`,
      description: 'No cooldowns or general assignments are placed yet.',
    });
    return false;
  }
  try {
    await navigator.clipboard.writeText(note.text);
  } catch (error) {
    toast({
      title: "Couldn't copy to the clipboard",
      description: error instanceof Error ? error.message : String(error),
      variant: 'destructive',
    });
    return false;
  }
  toast({
    title: `Copied ${reminderCount(note.reminders)}`,
    description: what,
  });
  return true;
};

const fail = (title: string, error: string) =>
  toast({
    title,
    description: friendlyError(error),
    variant: 'destructive',
  });

const PlanActions = ({ editor }: { editor: PlanEditor }) => {
  const { plan, timeline } = editor;
  const [busy, setBusy] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const src = {
    plan,
    timeline: timeline.timeline,
    encounterId: editor.encounterId,
    difficultyId: editor.difficultyId,
    bossName: editor.bossName,
  };
  const hasMine = myRows(plan, editor.myKeys).length > 0;

  const flash = () => {
    setDone(true);
    window.setTimeout(() => setDone(false), 2500);
  };

  const copyBoss = async () => {
    if (await copyNote(bossNote(src), editor.bossName)) flash();
  };

  const copyMine = async () => {
    setOpen(false);
    await copyNote(myNote({ ...src, myKeys: editor.myKeys }), 'your note');
  };

  const difficulty = difficultyLabel(editor.difficultyId);

  const copyAll = async () => {
    setOpen(false);
    setBusy(true);
    try {
      const [plans, bosses] = await Promise.all([listPlans(), listBosses()]);
      if (!plans.ok)
        return fail("Couldn't list this week's plans", plans.error);
      const names = new Map(
        bosses.ok
          ? bosses.data.bosses.map((b) => [
              `${b.encounterId}-${b.difficultyId}`,
              b.encounterName,
            ])
          : [],
      );
      const week = plans.data.plans
        .filter(
          (p) =>
            p.week === editor.week &&
            p.version > 0 &&
            p.difficultyId === editor.difficultyId,
        )
        .sort(
          (a, b) =>
            a.encounterId - b.encounterId || a.difficultyId - b.difficultyId,
        );
      const notes: NsrtNote[] = [];
      for (const entry of week) {
        const ids = parsePlanId(entry.id);
        if (!ids) continue;
        const mine = entry.id === editor.docId;
        let data = plan;
        let tl = timeline.timeline;
        if (!mine) {
          const doc = await getPlanDoc(entry.id);
          if (!doc.ok) return fail(`Couldn't load ${entry.id}`, doc.error);
          data = doc.data.data;

          const t = await getTimeline(
            ids.encounterId,
            ids.difficultyId,
            data.timeline?.pullId ?? null,
          );
          tl = t.ok ? t.data.timeline : null;
        }
        notes.push(
          bossNote({
            plan: data,
            timeline: tl,
            encounterId: ids.encounterId,
            difficultyId: ids.difficultyId,
            bossName:
              (mine
                ? editor.bossName
                : names.get(`${ids.encounterId}-${ids.difficultyId}`)) ??
              `Boss ${ids.encounterId}`,
          }),
        );
      }
      const used = notes.filter((n) => n.reminders > 0).length;
      const all = allNotes(notes);
      if (
        await copyNote(
          all,
          `${used} ${difficulty} boss${used === 1 ? '' : 'es'} this week`,
        )
      )
        flash();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-1">
      <Button
        size="xs"
        className="bg-brand text-walnut hover:bg-brand/90"
        disabled={busy}
        onClick={copyBoss}
      >
        {done ? <Check size={14} className="mr-1" aria-hidden="true" /> : null}
        {done ? 'Copied' : 'Copy boss note'}
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            aria-label="More ways to copy"
            disabled={busy}
          >
            <ChevronDown size={16} />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="flex w-52 flex-col gap-0.5 border-panel-line bg-panel p-1"
        >
          {hasMine && (
            <Button
              variant="ghost"
              size="xs"
              className="justify-start"
              onClick={copyMine}
            >
              Copy my note
            </Button>
          )}
          <Button
            variant="ghost"
            size="xs"
            className="justify-start"
            onClick={copyAll}
          >
            {`Copy all ${difficulty} bosses`}
          </Button>
        </PopoverContent>
      </Popover>
      {busy && (
        <span role="status" className="text-xs text-foreground">
          Collecting notes…
        </span>
      )}
    </div>
  );
};

export default PlanActions;
