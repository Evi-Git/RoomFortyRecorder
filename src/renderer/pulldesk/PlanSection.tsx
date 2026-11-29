import { ChevronRight } from 'lucide-react';
import { EmptyState } from '../components/States/States';
import { formatDuration } from '../format';
import ColumnHeader from './ColumnHeader';
import { SECTION_CARD, STATUS_STYLE } from './constants';
import { lines, nameColor, roleOf, signed } from './format';
import { ipc } from './api';
import type { FindVideo, PlanStatus, Report, WatchVideo } from './types';
import { WatchButton } from './WatchButtons';

const renderSpell = (item: Report['plan']['items'][number]) =>
  item.spellName || (
    <button
      type="button"
      className="underline decoration-dotted"
      title="Nobody cast this spell in the pull, so its name isn't in the log. Open it on Wowhead."
      onClick={() =>
        ipc.sendMessage('openURL', [
          `https://www.wowhead.com/spell=${item.spellId}`,
        ])
      }
    >
      Spell {item.spellId}
    </button>
  );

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
              ? 'text-yellow-400'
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
const PlanPlayers = (props: PlanProps) => {
  const { r, openRows, toggleRow, findVideo, watch } = props;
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
      <ColumnHeader
        cols={[
          { label: 'Raider', className: 'w-40' },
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
              className="flex w-full items-center gap-x-2 px-3 py-2 text-left hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60"
              onClick={() => toggleRow(key)}
            >
              <ChevronRight
                size={14}
                className={`shrink-0 text-foreground transition-transform ${open ? 'rotate-90' : ''}`}
              />
              <span
                className="font-semibold w-40 truncate"
                style={{ color: nameColor(r.roster, player.name) }}
                title={roleOf(r.roster, player.name) || undefined}
              >
                {player.name}
              </span>
              <span className="flex-1">
                {clean && player.dead === 0 && (
                  <span className="text-green-400">
                    All {player.ontime} on time
                  </span>
                )}
                {player.missed > 0 && (
                  <span className="text-red-400">{player.missed} missed</span>
                )}
                {player.missed > 0 && player.off > 0 && ' · '}
                {player.off > 0 && (
                  <span className="text-yellow-400">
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
              <span className="text-xs text-foreground">
                {player.items.length}{' '}
                {player.items.length === 1 ? 'assignment' : 'assignments'}
              </span>
            </button>
            {open && (
              <div className="bg-panel-deep py-1 pr-3">
                {player.items.map((item) => (
                  <div
                    key={`${item.t}-${item.spellId}`}
                    className="flex items-center gap-x-2 py-1 pl-[34px] pr-2"
                  >
                    <span className="w-40 font-mono text-foreground">
                      {formatDuration(item.t)}
                    </span>
                    <span className="w-56 truncate">{renderSpell(item)}</span>
                    <span className="flex-1">{renderPlanStatus(item)}</span>
                    <span className="w-20 text-right">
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
  if (!plan.parsed) {
    return (
      <EmptyState>
        No cooldown note for this boss yet. Paste wowutils&apos; Copy all output
        into Boss settings to check every assignment.
      </EmptyState>
    );
  }

  const { summary } = plan;
  return (
    <>
      <p className="text-sm mb-2">
        <span className="text-green-400">{summary.ontime} on time</span>
        {' · '}
        <span className="text-yellow-400">
          {summary.late + summary.early} late or early
        </span>
        {' · '}
        <span className="text-red-400">{summary.missed} missed</span>
        {summary.dead > 0 && ` · ${summary.dead} dead before their timing`}
        {plan.phaseSkipped > 0 && (
          <span className="text-foreground">
            {' '}
            · {lines(plan.phaseSkipped)} timed by phase, not checked yet
          </span>
        )}
      </p>
      {!!plan.missingNames?.length && (
        <p className="text-xs text-foreground mb-2">
          Not in this pull, so not checked: {plan.missingNames.join(', ')}
        </p>
      )}
      {!!plan.noteEncounterId && plan.noteEncounterId !== r.encounterId && (
        <p className="text-xs text-yellow-400 mb-2">
          This note was exported for a different boss (encounter{' '}
          {plan.noteEncounterId}). Check Boss settings.
        </p>
      )}
      <PlanPlayers
        r={r}
        openRows={openRows}
        toggleRow={toggleRow}
        findVideo={findVideo}
        watch={watch}
      />
    </>
  );
};

export default PlanSection;
