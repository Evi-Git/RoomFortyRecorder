import type { ReactNode } from 'react';
import { instanceEncountersById } from 'main/constants';
import { EmptyState } from '../components/States/States';
import { formatDuration } from '../format';
import ColumnHeader from './ColumnHeader';
import {
  SECTION_CARD,
  SECTION_ROW,
  SECTION_SUBROW,
  STATUS_STYLE,
  TIME_CELL,
} from './constants';
import { RowChevron, SummaryRow } from './SectionParts';
import { lines, nameColor, roleOf, signed } from './format';
import PlanSpellName from './PlanSpellName';
import type { FindVideo, PlanStatus, Report, WatchVideo } from './types';
import { WatchButton } from './WatchButtons';

// Status plus the signed offset from the assigned time.
const renderPlanStatus = (item: Report['plan']['items'][number]) => {
  const style = STATUS_STYLE[item.status];
  let detail = '';
  if (item.status === 'missed') {
    // Reports analyzed before the server update have no `nearest` field;
    // say nothing rather than claim the spell was never cast.
    if (item.nearest === null) detail = 'never cast';
    else if (item.nearest !== undefined) {
      detail = `nearest cast ${signed(item.nearest)}`;
    }
  } else if (item.delta !== null) {
    detail = signed(item.delta);
  }
  return (
    <>
      <span className={style.className}>{style.label}</span>
      {detail && (
        <span
          className={
            item.status === 'late' || item.status === 'early'
              ? 'text-warning'
              : 'text-foreground'
          }
        >
          {' '}
          {detail}
        </span>
      )}
    </>
  );
};

interface PlanProps {
  r: Report;
  openRows: string[];
  toggleRow: (key: string) => void;
  findVideo: FindVideo;
  watch: WatchVideo;
}

// One header row per player, problems first; click to see each
// assignment with how far off it was.
const PlanPlayers = (props: PlanProps & { summary: ReactNode }) => {
  const { r, openRows, toggleRow, findVideo, watch, summary } = props;
  const byPlayer = new Map<string, Report['plan']['items']>();
  r.plan.items.forEach((item) => {
    byPlayer.set(item.name, [...(byPlayer.get(item.name) || []), item]);
  });

  const players = [...byPlayer.entries()]
    .map(([name, items]) => {
      const count = (status: PlanStatus) =>
        items.filter((item) => item.status === status).length;
      return {
        name,
        items: [...items].sort((a, b) => a.t - b.t),
        missed: count('missed'),
        off: count('late') + count('early'),
        dead: count('dead'),
        ontime: count('ontime'),
      };
    })
    .sort(
      (a, b) =>
        b.missed - a.missed || b.off - a.off || a.name.localeCompare(b.name),
    );

  return (
    <div className={SECTION_CARD}>
      <SummaryRow>{summary}</SummaryRow>
      <ColumnHeader
        cols={[
          { label: 'Raider', className: 'w-40 shrink-0' },
          { label: 'Result', className: 'flex-1' },
          { label: 'Assignments', className: 'text-right' },
        ]}
      />
      {players.map((player) => {
        const key = `${r.id}:plan:${player.name}`;
        const open = openRows.includes(key);
        const clean = player.missed === 0 && player.off === 0;
        return (
          <div
            key={player.name}
            className="border-b border-panel-line last:border-b-0"
          >
            <button
              type="button"
              className={SECTION_ROW}
              onClick={() => toggleRow(key)}
            >
              <RowChevron open={open} />
              <span
                className="w-40 shrink-0 truncate font-semibold"
                style={{ color: nameColor(r.roster, player.name) }}
                title={roleOf(r.roster, player.name) || undefined}
              >
                {player.name}
              </span>
              <span className="flex-1">
                {clean && player.dead === 0 && (
                  <span className="text-success">
                    All {player.ontime} on time
                  </span>
                )}
                {clean && player.dead > 0 && player.ontime > 0 && (
                  <span className="text-success">{player.ontime} on time</span>
                )}
                {player.missed > 0 && (
                  <span className="text-error-text">
                    {player.missed} missed
                  </span>
                )}
                {player.missed > 0 && player.off > 0 && ' · '}
                {player.off > 0 && (
                  <span className="text-warning">
                    {player.off} late or early
                  </span>
                )}
                {player.dead > 0 && (
                  <span className="text-foreground">
                    {(!clean || player.ontime > 0) && ' · '}
                    {player.dead} skipped (dead)
                  </span>
                )}
              </span>
              <span className="text-[13px] text-foreground">
                {player.items.length}{' '}
                {player.items.length === 1 ? 'assignment' : 'assignments'}
              </span>
            </button>
            {open && (
              <div className="bg-panel-deep py-1">
                {player.items.map((item) => (
                  <div
                    key={`${item.t}-${item.spellId}`}
                    className={SECTION_SUBROW}
                  >
                    <span className={`w-40 shrink-0 ${TIME_CELL}`}>
                      {formatDuration(item.t)}
                    </span>
                    <span className="w-56 truncate">
                      <PlanSpellName
                        spellId={item.spellId}
                        spellName={item.spellName}
                      />
                    </span>
                    <span className="flex-1">{renderPlanStatus(item)}</span>
                    <span className="shrink-0 text-right">
                      {item.status !== 'ontime' && item.status !== 'dead' && (
                        <WatchButton
                          name={item.name}
                          seconds={item.t}
                          findVideo={findVideo}
                          watch={watch}
                        />
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

/** Cooldown plan: the note's assignments checked against what was cast. */
const PlanSection = (props: PlanProps) => {
  const { r, openRows, toggleRow, findVideo, watch } = props;
  const { plan } = r;
  const fromPlan = plan.source === 'plan';
  if (!plan.parsed) {
    return (
      <EmptyState>
        {fromPlan
          ? "This week's cooldown plan has nothing to check in this pull yet: cooldowns timed by phase are skipped."
          : "No cooldown note for this boss yet. Paste wowutils' Copy all output into Boss settings to check every assignment."}
      </EmptyState>
    );
  }

  const { summary } = plan;
  return (
    <>
      <p className="mb-2 text-[13px] text-foreground" data-testid="plan-source">
        {fromPlan
          ? "Checked against this week's cooldown plan"
          : 'Checked against the boss note'}
      </p>
      {!!plan.missingNames?.length && (
        <p className="mb-2 text-[13px] text-foreground">
          Not in this pull, so not checked: {plan.missingNames.join(', ')}
        </p>
      )}
      {!!plan.noteEncounterId && plan.noteEncounterId !== r.encounterId && (
        <p className="mb-2 text-[13px] text-warning">
          This note was exported for a different boss (
          {plan.noteEncounterName ||
            instanceEncountersById[plan.noteEncounterId] ||
            `encounter ${plan.noteEncounterId}`}
          ). Check Boss settings.
        </p>
      )}
      <PlanPlayers
        r={r}
        openRows={openRows}
        toggleRow={toggleRow}
        findVideo={findVideo}
        watch={watch}
        summary={
          <p className="m-0">
            <span className="text-success">{summary.ontime} on time</span>
            {' · '}
            <span className="text-warning">
              {summary.late + summary.early} late or early
            </span>
            {' · '}
            <span className="text-error-text">{summary.missed} missed</span>
            {summary.dead > 0 && ` · ${summary.dead} dead before their timing`}
            {plan.phaseSkipped > 0 &&
              ` · ${lines(plan.phaseSkipped)} timed by phase, not checked yet`}
          </p>
        }
      />
    </>
  );
};

export default PlanSection;
