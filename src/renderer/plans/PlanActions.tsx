// [RoomFortyRecorder] Cooldown plans, header actions (wave 2b): Copy boss
// note, Copy my note, Copy all bosses. The notes are NSRT reminders (export.ts).
import React from 'react';
import { Check, ChevronDown, RefreshCw } from 'lucide-react';
import { Pages } from 'main/types';
import { Button } from '../components/Button/Button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/Popover/Popover';
import { StatusPill } from '../components/StatusPill/StatusPill';
import { Tooltip } from '../components/Tooltip/Tooltip';
import { toast } from '../components/Toast/useToast';
import { describeAddonSync, isAddonActive } from '../addon/addonStatus';
import { useAddonSync } from '../addon/useAddonSync';
import { friendlyError } from '../friendlyError';
import { useGoTo } from '../nav/goTo';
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
import { bossNameOf, parsePlanId } from './model';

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

/**
 * False, and says why, when the boss timeline couldn't be loaded: without it
 * every default timer would be written as counted from the pull.
 */
export const timelineUsable = (status: PlanEditor['timeline']['status']) => {
  if (status !== 'failed') return status !== 'loading';
  toast({
    title: "Couldn't load the boss timeline",
    description: 'Nothing was copied. Try again from the Timeline view.',
    variant: 'destructive',
  });
  return false;
};

const PlanActions = ({ editor }: { editor: PlanEditor }) => {
  const { plan, timeline } = editor;
  const goTo = useGoTo();
  const { status: addonStatus, syncNow } = useAddonSync();
  const addonInfo = describeAddonSync(addonStatus, {
    planId: editor.docId,
    canPush: editor.mayEditAll,
  });
  const addonPresent =
    addonStatus !== null &&
    (addonStatus.installedVersion !== null ||
      addonStatus.bundledVersion !== null);
  const addonActive = isAddonActive(addonStatus);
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
  const loadingTimeline = timeline.status === 'loading';

  const flash = () => {
    setDone(true);
    window.setTimeout(() => setDone(false), 2500);
  };

  const copyBoss = async () => {
    setOpen(false);
    if (!timelineUsable(timeline.status)) return;
    if (await copyNote(bossNote(src), editor.bossName)) flash();
  };

  const copyMine = async () => {
    setOpen(false);
    if (!timelineUsable(timeline.status)) return;
    await copyNote(myNote({ ...src, myKeys: editor.myKeys }), 'your note');
  };

  const handleSyncAddon = async () => {
    setOpen(false);
    const res = await syncNow(true);
    if (!res.ok) {
      fail('Addon sync failed', res.error);
    } else if (res.data.state === 'synced') {
      toast({
        title: 'Addon data synced',
        description: editor.mayEditAll
          ? 'Use /reload or Ready Check in WoW to push updates.'
          : 'Use /reload in WoW to pick up updates.',
      });
    }
  };

  const difficulty = difficultyLabel(editor.difficultyId);

  const copyAll = async () => {
    setOpen(false);
    setBusy(true);
    try {
      const [plans, bosses] = await Promise.all([listPlans(), listBosses()]);
      if (!plans.ok)
        return fail("Couldn't list this week's plans", plans.error);
      const bossList = bosses.ok ? bosses.data.bosses : [];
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
        if (mine && !timelineUsable(timeline.status)) return;
        if (!mine) {
          const doc = await getPlanDoc(entry.id);
          if (!doc.ok) {
            return fail(
              `Couldn't load the ${bossNameOf(bossList, ids.encounterId, ids.difficultyId)} plan`,
              doc.error,
            );
          }
          data = doc.data.data;

          const t = await getTimeline(
            ids.encounterId,
            ids.difficultyId,
            data.timeline?.pullId ?? null,
          );
          // 404 = no kill to lay the plan on yet: that copies as it is.
          if (!t.ok && t.status !== 404) {
            return fail(
              `Couldn't load the boss timeline for ${bossNameOf(bossList, ids.encounterId, ids.difficultyId)}`,
              t.error,
            );
          }
          tl = t.ok ? t.data.timeline : null;
        }
        notes.push(
          bossNote({
            plan: data,
            timeline: tl,
            encounterId: ids.encounterId,
            difficultyId: ids.difficultyId,
            bossName: mine
              ? editor.bossName
              : bossNameOf(bossList, ids.encounterId, ids.difficultyId),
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
    <div className="flex items-center gap-1.5">
      {addonPresent &&
        addonStatus &&
        addonStatus.state !== 'serverUnsupported' &&
        addonStatus.state !== 'standby' && (
          <Tooltip content={addonInfo.detail}>
            <button
              type="button"
              data-testid="plan-addon-sync-pill"
              onClick={() =>
                goTo({ page: Pages.Settings, target: { tab: 'game' } })
              }
              className="rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
            >
              <StatusPill tone={addonInfo.planPillTone} size="sm" dot>
                {addonInfo.planPillLabel}
              </StatusPill>
            </button>
          </Tooltip>
        )}
      {!addonActive && (
        <Button
          size="xs"
          className="bg-brand text-primary-foreground hover:bg-brand/90"
          disabled={busy || loadingTimeline}
          onClick={copyBoss}
        >
          {done ? (
            <Check size={14} className="mr-1" aria-hidden="true" />
          ) : null}
          {done ? 'Copied' : 'Copy boss note'}
        </Button>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          {addonActive ? (
            <Button
              variant="outline"
              size="xs"
              className="gap-1"
              aria-label="Copy NSRT note or sync addon"
              disabled={busy}
            >
              {done ? <Check size={14} aria-hidden="true" /> : null}
              {done ? 'Copied' : 'Copy NSRT'}
              <ChevronDown size={14} aria-hidden="true" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              aria-label="More ways to copy"
              disabled={busy}
            >
              <ChevronDown size={16} />
            </Button>
          )}
        </PopoverTrigger>
        <PopoverContent align="end" className="flex w-56 flex-col gap-0.5 p-1">
          {addonActive && (
            <Button
              variant="ghost"
              size="xs"
              className="justify-start"
              disabled={loadingTimeline}
              onClick={copyBoss}
            >
              Copy boss note (NSRT)
            </Button>
          )}
          {hasMine && (
            <Button
              variant="ghost"
              size="xs"
              className="justify-start"
              disabled={loadingTimeline}
              onClick={copyMine}
            >
              Copy my note
            </Button>
          )}
          <Button
            variant="ghost"
            size="xs"
            className="justify-start"
            disabled={loadingTimeline}
            onClick={copyAll}
          >
            {`Copy all ${difficulty} bosses`}
          </Button>
          {addonPresent && addonStatus?.wowRetailPath && (
            <Button
              variant="ghost"
              size="xs"
              className="justify-start gap-1.5"
              onClick={handleSyncAddon}
            >
              <RefreshCw size={13} aria-hidden="true" />
              Sync addon now
            </Button>
          )}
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
