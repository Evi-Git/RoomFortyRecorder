import { nightLabel, timeOfDay } from 'renderer/clock';
import { bossPercent, formatDuration } from '../format';
import BossBar from '../components/BossBar/BossBar';
import { LoadingState } from '../components/States/States';
import { isReset, pullLabel } from '../resets';
import { DIFFICULTY_BADGE, DIFFICULTY_ORDER } from './constants';
import { difficultyOf, todayKey } from './format';
import type { PullSummary } from './types';

interface PullListProps {
  loading: boolean;
  pulls: PullSummary[];
  error: string;
  difficulty: string;
  showResets: boolean;
  setShowResets: (next: boolean) => void;
  selectedId: string | null;
  shownNights: string[];
  onPickDifficulty: (next: string) => void;
  onSelect: (id: string) => void;
}

/** The pulls of the shown nights, newest first, with the difficulty filter. */
const PullList = (props: PullListProps) => {
  const {
    loading,
    pulls,
    error,
    difficulty,
    showResets,
    setShowResets,
    selectedId,
    shownNights,
    onPickDifficulty,
    onSelect,
  } = props;

  if (loading) return <LoadingState label="Loading pulls…" shape="table" />;
  if (!pulls.length) {
    // A failed load is shown above the page, not as "no pulls".
    if (error) return null;
    return (
      <p data-state="empty" className="p-1 text-sm text-foreground">
        No pulls yet. Reports appear here a few seconds after each tracked raid
        pull ends.
      </p>
    );
  }

  // Difficulties in the list, Mythic first. The filter only shows when
  // there's more than one.
  const present = DIFFICULTY_ORDER.filter((d) =>
    pulls.some((pull) => difficultyOf(pull.difficultyId) === d),
  );
  pulls.forEach((pull) => {
    const d = difficultyOf(pull.difficultyId);
    if (!present.includes(d)) present.push(d);
  });
  const mixed = present.length > 1;
  const active = mixed && present.includes(difficulty) ? difficulty : 'All';
  const byDifficulty =
    active === 'All'
      ? pulls
      : pulls.filter((pull) => difficultyOf(pull.difficultyId) === active);

  // Resets (pulls under 10 s) are hidden unless "Show resets" is on. The
  // open pull always stays; if every pull is a reset they all show.
  const resets = byDifficulty.filter((pull) => isReset(pull));
  const onlyResets = resets.length === byDifficulty.length;
  const hiddenResets =
    showResets || onlyResets
      ? 0
      : resets.filter((pull) => pull.id !== selectedId).length;
  const shown =
    showResets || onlyResets
      ? byDifficulty
      : byDifficulty.filter((pull) => !isReset(pull) || pull.id === selectedId);

  const nights: string[] = [];
  shown.forEach((pull) => {
    if (!nights.includes(pull.night)) nights.push(pull.night);
  });

  // Before the nights call answers (or if it fails) there's no night to
  // name, so the header is just the count.
  const title =
    shownNights.length === 1
      ? shownNights[0] === todayKey()
        ? 'Tonight'
        : nightLabel(shownNights[0])
      : shownNights.length > 1
        ? `${shownNights.length} nights`
        : '';

  const filter = mixed && (
    <div
      role="group"
      aria-label="Difficulty"
      className="mb-2 flex flex-wrap gap-1"
    >
      {['All', ...present].map((d) => {
        const on = d === active;
        const count =
          d === 'All'
            ? pulls.length
            : pulls.filter((pull) => difficultyOf(pull.difficultyId) === d)
                .length;
        return (
          <button
            type="button"
            key={d}
            aria-pressed={on}
            onClick={() => onPickDifficulty(d)}
            className={`h-7 px-2.5 rounded-full text-xs font-semibold border transition-colors ${
              on
                ? 'bg-row-selected border-brand text-foreground-lighter'
                : 'border-panel-line text-foreground hover:bg-panel'
            }`}
          >
            {d} <span className="font-normal text-foreground">{count}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="text-[13px] font-medium text-foreground">
          {title ? `${title} · ` : ''}
          {shown.length} {shown.length === 1 ? 'pull' : 'pulls'}
        </h2>
        <label className="flex cursor-pointer items-center gap-x-1.5 text-[13px] text-foreground">
          <input
            type="checkbox"
            checked={showResets}
            onChange={(event) => setShowResets(event.target.checked)}
            className="accent-[hsl(var(--brand))]"
          />
          Show resets{hiddenResets ? ` (${hiddenResets})` : ''}
        </label>
      </div>
      {filter}
      {onlyResets && !showResets && (
        <p className="mb-2 text-xs text-foreground">
          Every pull here was a reset (under 10 s), so they are all shown.
        </p>
      )}
      {nights.map((night) => (
        <div key={night} className="mb-3 flex flex-col gap-y-1">
          {nights.length > 1 && (
            <div className="px-1 pt-1 text-[13px] font-medium text-foreground">
              {nightLabel(night)}
            </div>
          )}
          {shown
            .filter((pull) => pull.night === night)
            .map((pull) => {
              const selected = pull.id === selectedId;
              const kill = pull.result === 'kill';
              const failed = !kill && pull.status === 'failed';
              const result = kill
                ? 'Kill'
                : failed
                  ? 'Failed'
                  : bossPercent(pull.bossPercent);
              const deathText =
                pull.deaths === null
                  ? '–'
                  : `${pull.deaths} ${pull.deaths === 1 ? 'death' : 'deaths'}`;
              return (
                <button
                  type="button"
                  key={pull.id}
                  aria-current={selected ? 'true' : undefined}
                  title={
                    isReset(pull)
                      ? undefined
                      : `Pull ${pull.totalPullNumber} overall`
                  }
                  onClick={() => onSelect(pull.id)}
                  className={`w-full rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 ${
                    selected
                      ? 'bg-row-selected shadow-[inset_3px_0_0_0_hsl(var(--brand))]'
                      : 'hover:bg-panel'
                  }`}
                >
                  <div className="flex items-center gap-x-2">
                    <span className="text-[13px] tabular-nums text-foreground">
                      {pullLabel(pull, '#')}
                    </span>
                    <span className="truncate text-sm font-medium">
                      {pull.encounterName}
                    </span>
                    {mixed && active === 'All' && (
                      <span
                        title={difficultyOf(pull.difficultyId)}
                        className={`shrink-0 px-1 rounded border text-[10px] leading-4 font-bold ${
                          DIFFICULTY_BADGE[difficultyOf(pull.difficultyId)] ??
                          'border-panel-line'
                        }`}
                      >
                        {difficultyOf(pull.difficultyId).charAt(0)}
                      </span>
                    )}
                    <span
                      className={`ml-auto shrink-0 text-sm font-semibold tabular-nums ${
                        kill
                          ? 'text-green-400'
                          : failed
                            ? 'text-error-text'
                            : 'text-foreground-lighter'
                      }`}
                    >
                      {result}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground [&>span]:whitespace-nowrap">
                    {pull.startedAt ? (
                      <span className="tabular-nums">
                        {timeOfDay(pull.startedAt)} ·
                      </span>
                    ) : null}
                    <span className="tabular-nums">
                      {formatDuration(pull.duration)}
                    </span>
                    <span>{deathText}</span>
                    {typeof pull.avoidableHits === 'number' &&
                      pull.avoidableHits > 0 && (
                        <span>{pull.avoidableHits} avoidable</span>
                      )}
                    {pull.plan && pull.plan.missed > 0 && (
                      <span className="text-error-text">
                        {pull.plan.missed} missed
                      </span>
                    )}
                    <BossBar
                      bossPercent={pull.bossPercent}
                      kill={kill}
                      className="ml-1 min-w-[40px] flex-1"
                    />
                  </div>
                </button>
              );
            })}
        </div>
      ))}
    </>
  );
};

export default PullList;
