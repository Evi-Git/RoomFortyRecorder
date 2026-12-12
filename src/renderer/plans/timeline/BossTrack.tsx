// [RoomFortyRecorder] Cooldown plans, Timeline view: one lane per boss
// ability, its dot in the kind's colour, casts as ringed icon chips.
import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../components/Popover/Popover';
import { MECH_COLORS } from '../../brand';
import {
  ABILITY_KINDS,
  AbilityKind,
  PlanAbility,
  setAbility,
  Timeline,
} from '../model';
import { clock, castNumber } from '../layout';
import { usePlanEditor } from '../editor';
import ChipIcon from './ChipIcon';
import { inWindow, pct, phaseTag, withAlpha } from './geometry';
import { useTl } from './context';
import { NAME_COL } from './TimeHeader';

export const KIND_LABEL: Record<AbilityKind, string> = {
  raid: 'Raid damage',
  tank: 'Tank hit',
  soak: 'Soak / adds',
  debuff: 'Debuff',
  move: 'Movement',
  other: 'Other',
};

const kindOf = (a: PlanAbility | undefined): AbilityKind => a?.kind ?? 'other';

type Lane = { spellId: number; name: string; first: number; indices: number[] };

const lanesOf = (timeline: Timeline): Lane[] => {
  const by = new Map<number, Lane>();
  timeline.casts.forEach((c, i) => {
    let lane = by.get(c.spellId);
    if (!lane) {
      lane = {
        spellId: c.spellId,
        name:
          timeline.abilities[String(c.spellId)]?.name ?? `Spell ${c.spellId}`,
        first: c.t,
        indices: [],
      };
      by.set(c.spellId, lane);
    }
    lane.indices.push(i);
  });
  return [...by.values()].sort((a, b) => a.first - b.first);
};

const LaneRow = ({
  lane,
  abilities,
}: {
  lane: Lane;
  abilities: Record<string, PlanAbility>;
}) => {
  const { timeline, win } = useTl();
  const { mayEditAll, doc } = usePlanEditor();
  const ab = abilities[String(lane.spellId)];
  const kind = kindOf(ab);
  const color = MECH_COLORS[kind];
  const [open, setOpen] = React.useState(false);
  const set = (next: PlanAbility | null) => {
    doc.send(setAbility(lane.spellId, next));
    setOpen(false);
  };
  const nameEl = (
    <span className="flex min-w-0 items-center gap-2 text-[13px]">
      <span
        aria-hidden="true"
        data-kind={kind}
        className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
        style={{ background: color }}
      />
      <span className="truncate">{lane.name}</span>
    </span>
  );
  return (
    <div
      className="grid border-t border-panel-line"
      style={{ gridTemplateColumns: `${NAME_COL}px minmax(0,1fr)` }}
      data-testid="tl-boss-lane"
    >
      <div className="sticky left-0 z-10 flex h-[34px] items-center bg-panel-deep pl-1 pr-2">
        {mayEditAll ? (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              aria-label={`${lane.name}: set kind`}
              className="flex min-w-0 items-center rounded px-1 py-0.5 text-left hover:bg-panel-raised"
            >
              {nameEl}
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="w-48 border-panel-line p-1"
            >
              {ABILITY_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={k === kind}
                  onClick={() => set({ ...ab, kind: k })}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-panel-raised ${k === kind ? 'text-brand font-medium' : 'text-foreground-lighter'}`}
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-[3px]"
                    style={{ background: MECH_COLORS[k] }}
                  />
                  {KIND_LABEL[k]}
                </button>
              ))}
              <button
                type="button"
                onClick={() => set({ kind, hidden: true })}
                className="mt-1 w-full rounded-md border-t border-panel-line px-2 py-1.5 text-left text-[13px] text-foreground-lighter transition-colors hover:bg-panel-raised"
              >
                Hide this ability
              </button>
            </PopoverContent>
          </Popover>
        ) : (
          <span className="pl-1">{nameEl}</span>
        )}
      </div>
      <div className="relative h-[34px]">
        {lane.indices.map((i) => {
          const c = timeline.casts[i];
          if (!inWindow(win, c.t)) return null;
          const n = castNumber(timeline, i);
          const phase = phaseTag(timeline.phases, c.t);
          return (
            <span
              key={i}
              data-testid="tl-boss-cast"
              title={`${lane.name} · ${clock(c.t)}${phase ? ` (${phase})` : ''} · cast ${n}`}
              className="absolute top-1.5 flex items-center gap-1"
              style={{ left: pct(win, c.t) }}
            >
              <ChipIcon
                spellId={c.spellId}
                size={22}
                mark={kind[0].toUpperCase()}
                className="rounded-[5px]"
                style={{
                  background: withAlpha(color, 0.2),
                  boxShadow: `0 0 0 2px ${color}`,
                }}
              />
              <span className="rounded-[3px] bg-panel-deep px-[3px] text-xs tabular-nums text-foreground">
                {clock(c.t)}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
};

const BossTrack = () => {
  const { timeline } = useTl();
  const { plan, mayEditAll, doc } = usePlanEditor();
  const abilities = plan.abilities ?? {};
  const [showHidden, setShowHidden] = React.useState(false);
  const lanes = React.useMemo(() => lanesOf(timeline), [timeline]);
  const hidden = lanes.filter((l) => abilities[String(l.spellId)]?.hidden);
  const shown = lanes.filter((l) => !abilities[String(l.spellId)]?.hidden);
  return (
    <div data-testid="tl-boss-track">
      {shown.map((l) => (
        <LaneRow key={l.spellId} lane={l} abilities={abilities} />
      ))}
      {hidden.length > 0 && (
        <div className="border-t border-panel-line">
          <button
            type="button"
            aria-expanded={showHidden}
            onClick={() => setShowHidden(!showHidden)}
            className="flex h-8 items-center gap-1 pl-1 text-xs text-foreground hover:text-foreground-lighter"
          >
            {showHidden ? (
              <ChevronDown size={14} />
            ) : (
              <ChevronRight size={14} />
            )}
            {hidden.length} hidden
          </button>
          {showHidden &&
            hidden.map((l) => (
              <div
                key={l.spellId}
                className="flex items-center gap-2 pl-6 text-[13px] text-foreground"
              >
                <span className="truncate">{l.name}</span>
                {mayEditAll && (
                  <button
                    type="button"
                    onClick={() =>
                      doc.send(
                        setAbility(l.spellId, {
                          kind: kindOf(abilities[String(l.spellId)]),
                        }),
                      )
                    }
                    className="rounded border border-input px-2 py-0.5 text-xs text-foreground-lighter hover:bg-panel-raised"
                  >
                    Show
                  </button>
                )}
              </div>
            ))}
        </div>
      )}
    </div>
  );
};

export default BossTrack;
