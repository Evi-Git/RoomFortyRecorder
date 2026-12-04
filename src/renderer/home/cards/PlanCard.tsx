/**
 * [RoomFortyRecorder] Home: "Your cooldowns this week". For each cooldown
 * plan of this raid week where one of your linked characters has cooldowns:
 * the boss, how many, and the first few with their times. Hidden while it
 * loads and when there is nothing to show. A click opens that plan's
 * My assignments.
 */
import { Pages } from 'main/types';
import { call } from '../../pulldesk/api';
import SpellIcon from '../../logs/SpellIcon';
import { difficultyName } from '../../logs/nightCalendar';
import { getPlanDoc, listBosses, listPlans } from '../../plans/api';
import { clock } from '../../plans/layout';
import { characterKey, parsePlanId, weekOf } from '../../plans/model';
import type { PlanData } from '../../plans/model';
import { planSpell } from '../../plans/spells';
import { useCardData, type LoadResult } from '../useCardData';
import { Card, CardError, FOCUS } from './Card';
import type { CardProps } from './types';
import { cn } from '../../components/utils';

type Mine = {
  encounterId: number;
  difficultyId: number;
  week: string;
  boss: string;
  cds: { id: string; spellId: number; t: number }[];
};

const load = async (): Promise<LoadResult<Mine[]>> => {
  const me = await call<{ characters?: { name: string; realm?: string }[] }>({
    action: 'membersMe',
  });
  if (!me.ok) {
    // Signed out or an older server: nothing to show, nothing to complain about.
    return { ok: true, data: [] };
  }
  const keys = new Set(
    (me.data.characters ?? []).map((c) => characterKey(c.name, c.realm)),
  );
  if (keys.size === 0) return { ok: true, data: [] };
  const week = weekOf(Date.now());
  const plans = await listPlans();
  if (!plans.ok) {
    if (plans.status === 404) return { ok: true, data: [] };
    return plans;
  }
  const names = await listBosses();
  const out: Mine[] = [];
  for (const entry of plans.data.plans.filter(
    (p) => p.week === week && p.cds > 0,
  )) {
    const ids = parsePlanId(entry.id);
    if (!ids) continue;

    const doc = await getPlanDoc(entry.id);
    if (!doc.ok) continue;
    const plan: PlanData = doc.data.data;
    const rows = new Set(
      Object.entries(plan.rows)
        .filter(
          ([, r]) => !r.inactive && keys.has(characterKey(r.name, r.realm)),
        )
        .map(([id]) => id),
    );
    const cds = Object.entries(plan.cds)
      .filter(([, cd]) => rows.has(cd.row))
      .map(([id, cd]) => ({ id, spellId: cd.spellId, t: cd.t }))
      .sort((a, b) => a.t - b.t);
    if (cds.length === 0) continue;
    out.push({
      ...ids,
      boss:
        (names.ok
          ? names.data.bosses.find(
              (b) =>
                b.encounterId === ids.encounterId &&
                b.difficultyId === ids.difficultyId,
            )?.encounterName
          : undefined) ?? `Boss ${ids.encounterId}`,
      cds,
    });
  }
  return { ok: true, data: out };
};

const SHOWN = 5;

const PlanCard = ({
  active,
  goTo,
  permissions,
  userName,
  signInState = '',
}: CardProps) => {
  const data = useCardData<Mine[]>({
    active,
    load,
    everyMs: 5 * 60 * 1000,
    refetchKey: `${userName}:${permissions?.viewAs ?? ''}`,
    refreshKey: signInState === 'connected' ? 'connected' : '',
  });
  if (data.status === 'error') {
    return (
      <Card id="plans" title="Your cooldowns this week">
        <CardError
          error={data.error}
          what="Couldn't load your cooldowns"
          onRetry={data.reload}
        />
      </Card>
    );
  }
  if (!data.data || data.data.length === 0) return null;
  return (
    <Card id="plans" title="Your cooldowns this week">
      <ul className="m-0 flex list-none flex-col p-0">
        {data.data.map((p) => (
          <li
            key={`${p.encounterId}-${p.difficultyId}`}
            className="border-b border-panel-line last:border-b-0"
          >
            <button
              type="button"
              aria-label={`Your cooldowns on ${p.boss}`}
              onClick={(e) =>
                goTo(
                  {
                    page: Pages.Plans,
                    target: {
                      encounterId: p.encounterId,
                      difficultyId: p.difficultyId,
                      week: p.week,
                      view: 'mine',
                    },
                  },
                  { newTab: e.ctrlKey || e.metaKey },
                )
              }
              className={cn(
                'flex w-full flex-col gap-y-1.5 rounded-sm py-2 text-left hover:bg-panel-raised/60',
                FOCUS,
              )}
            >
              <span className="text-[13px] text-foreground-lighter">
                {p.boss}
                <span className="text-foreground">
                  {` · ${difficultyName(p.difficultyId)} · ${p.cds.length} ${p.cds.length === 1 ? 'cooldown' : 'cooldowns'}`}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {p.cds.slice(0, SHOWN).map((cd) => (
                  <span key={cd.id} className="flex items-center gap-x-1.5">
                    <SpellIcon
                      spellId={cd.spellId}
                      name={planSpell(cd.spellId)?.name}
                    />
                    <span className="text-xs tabular-nums text-foreground">
                      {clock(cd.t)}
                    </span>
                  </span>
                ))}
                {p.cds.length > SHOWN && (
                  <span className="text-xs text-foreground">{`+${p.cds.length - SHOWN} more`}</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
};

export default PlanCard;
