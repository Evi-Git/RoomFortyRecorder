import React from 'react';
import { ChevronRight } from 'lucide-react';
import AbilityName from '../AbilityCard';
import { compact, formatDuration } from '../format';
import { KIND_STYLE } from './constants';
import { nameColor, sourceText } from './format';
import type { FindVideo, Report, WatchVideo } from './types';
import { WatchButton } from './WatchButtons';

const renderAvailable = (death: Report['deaths'][number]) => {
  if (!death.available) {
    return (
      <span className="text-foreground">
        Re-run this report to see what was available.
      </span>
    );
  }
  const ready = death.available.filter((a) => a.status === 'ready');
  const cooling = death.available.filter((a) => a.status === 'cooldown');
  return (
    <>
      <div className="mb-1 font-semibold text-foreground-lighter">
        At death{' '}
        <span
          className="font-normal text-foreground"
          title="From the last use and the ability's base cooldown. Talents can shorten cooldowns."
        >
          (estimate)
        </span>
      </div>
      {ready.length === 0 && (
        <div className="text-foreground">Nothing was ready.</div>
      )}
      {ready.map((a) => (
        <div key={a.ability}>
          <span className="text-yellow-400">Ready</span>{' '}
          <span className={KIND_STYLE[a.kind]}>{a.ability}</span>
          <span className="text-foreground">
            {a.usedCount === 0
              ? ' · not used this pull'
              : ` · last used ${formatDuration(a.lastUsed ?? 0)}`}
          </span>
        </div>
      ))}
      {cooling.map((a) => (
        <div key={a.ability} className="text-foreground">
          On cooldown {a.ability} · ready in {formatDuration(a.readyIn)}
        </div>
      ))}
    </>
  );
};

// The row opens on a click anywhere; the chevron is the keyboard path
// (the row holds the ability's own hover card and a Watch button, so the
// row itself is not a button).
const renderChevron = (open: boolean, toggle: () => void, label: string) => (
  <button
    type="button"
    aria-expanded={open}
    aria-label={label}
    onClick={(event) => {
      event.stopPropagation();
      toggle();
    }}
    className="shrink-0 rounded-sm p-0.5 text-foreground hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
  >
    <ChevronRight
      size={14}
      className={`transition-transform ${open ? 'rotate-90' : ''}`}
    />
  </button>
);

interface DeathsSectionProps {
  report: Report;
  canEdit: boolean;
  expandedDeath: number | null;
  setExpandedDeath: (next: number | null) => void;
  openGroups: number[];
  setOpenGroups: React.Dispatch<React.SetStateAction<number[]>>;
  findVideo: FindVideo;
  watch: WatchVideo;
}

/** Deaths: one row per death, raid-wide mechanics folded into one row. */
const DeathsSection = (props: DeathsSectionProps) => {
  const {
    report: r,
    canEdit,
    expandedDeath,
    setExpandedDeath,
    openGroups,
    setOpenGroups,
    findVideo,
    watch,
  } = props;

  const renderDeathRow = (death: Report['deaths'][number], index: number) => {
    const kb = death.killingBlow;
    const open = expandedDeath === index;
    const ready = (death.available || []).filter((a) => a.status === 'ready');
    const readyText = ready.map((a) => a.ability).join(', ');
    return (
      <div
        key={`${death.name}-${death.t}`}
        className="border-b border-panel-line last:border-b-0"
      >
        <div className="flex items-center gap-x-3 px-3 hover:bg-panel-raised">
          <div
            onClick={() => setExpandedDeath(open ? null : index)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-x-3 py-2 text-sm"
          >
            {renderChevron(
              open,
              () => setExpandedDeath(open ? null : index),
              `Details of ${death.name}'s death at ${formatDuration(death.t)}`,
            )}
            <span className="w-11 shrink-0 tabular-nums text-foreground">
              {formatDuration(death.t)}
            </span>
            <span
              className="w-32 shrink-0 truncate font-semibold"
              style={{ color: nameColor(r.roster, death.name) }}
              title={death.role || undefined}
            >
              {death.name}
            </span>
            <span className="min-w-0 flex-1 truncate">
              {kb ? (
                <>
                  <AbilityName
                    name={kb.spellName}
                    spellId={kb.spellId}
                    encounterId={r.encounterId}
                    difficultyId={r.difficultyId}
                    canEdit={canEdit}
                  />
                  <span className="text-foreground">
                    {sourceText(kb.source)}
                    {kb.amount > 0 && ` · ${compact(kb.amount)}`}
                    {kb.overkill > 0 && ` (overkill ${compact(kb.overkill)})`}
                  </span>
                </>
              ) : (
                <span className="text-foreground">Unknown</span>
              )}
            </span>
            {death.available && (
              <span
                className="max-w-[40%] shrink truncate text-right text-xs text-foreground"
                title={
                  ready.length ? `Still available: ${readyText}` : undefined
                }
              >
                {ready.length
                  ? `Defensives ready: ${readyText}`
                  : 'No defensives ready'}
              </span>
            )}
          </div>
          <div className="shrink-0">
            {
              <WatchButton
                name={death.name}
                seconds={death.t}
                findVideo={findVideo}
                watch={watch}
              />
            }
          </div>
        </div>
        {open && (
          <div className="bg-panel-deep px-3 py-2 pl-[90px] text-xs text-foreground">
            <div className="grid grid-cols-2 gap-x-6">
              <div>
                <div className="mb-1 font-semibold text-foreground-lighter">
                  Last hits
                </div>
                {death.lastHits.length === 0
                  ? 'No damage recorded in the last 10 s.'
                  : death.lastHits.map((hit) => (
                      <div key={`${hit.t}-${hit.spellId}`}>
                        <span className="tabular-nums">
                          {formatDuration(hit.t)}
                        </span>{' '}
                        {hit.spellName}
                        {sourceText(hit.source)} · {compact(hit.amount)}
                        {hit.overkill > 0 &&
                          ` (overkill ${compact(hit.overkill)})`}
                      </div>
                    ))}
              </div>
              <div>{renderAvailable(death)}</div>
            </div>
          </div>
        )}
      </div>
    );
  };

  if (!r.deaths.length) {
    return (
      <div data-state="empty" className="text-sm text-foreground">
        No deaths.
      </div>
    );
  }

  // Fold a raid-wide mechanic (4+ deaths to one ability inside 2 s) into
  // one row, so the deaths that started the wipe stay readable.
  const segments: number[][] = [];
  const grouped = new Set<number>();
  r.deaths.forEach((death, index) => {
    if (grouped.has(index)) return;
    const spell = death.killingBlow?.spellName;
    const same = r.deaths
      .map((other, i) => ({ other, i }))
      .filter(
        ({ other, i }) =>
          i >= index &&
          !grouped.has(i) &&
          spell &&
          other.killingBlow?.spellName === spell &&
          other.t - death.t <= 2,
      )
      .map(({ i }) => i);

    if (same.length >= 4) {
      same.forEach((i) => grouped.add(i));
      segments.push(same);
    } else {
      segments.push([index]);
    }
  });

  const rows: React.ReactNode[] = [];
  segments.forEach((segment) => {
    if (segment.length < 4) {
      segment.forEach((index) =>
        rows.push(renderDeathRow(r.deaths[index], index)),
      );
      return;
    }

    const first = r.deaths[segment[0]];
    const key = segment[0];
    const open = openGroups.includes(key);
    const toggleGroup = () =>
      setOpenGroups((groups) =>
        open ? groups.filter((g) => g !== key) : [...groups, key],
      );
    const withReady = segment.filter((i) =>
      (r.deaths[i].available || []).some(
        (a) => a.status === 'ready' && a.kind !== 'potion',
      ),
    ).length;
    rows.push(
      <div
        key={`group-${key}`}
        onClick={toggleGroup}
        className="flex cursor-pointer items-center gap-x-3 border-b border-panel-line px-3 py-2 text-sm hover:bg-panel-raised"
      >
        {renderChevron(
          open,
          toggleGroup,
          `${segment.length} deaths at ${formatDuration(first.t)}`,
        )}
        <span className="w-11 shrink-0 tabular-nums text-foreground">
          {formatDuration(first.t)}
        </span>
        <span className="w-32 shrink-0 truncate font-semibold text-error-text">
          {segment.length} raiders
        </span>
        <span className="min-w-0 flex-1 truncate">
          {first.killingBlow && (
            <AbilityName
              name={first.killingBlow.spellName}
              spellId={first.killingBlow.spellId}
              encounterId={r.encounterId}
              difficultyId={r.difficultyId}
              canEdit={canEdit}
            />
          )}
          <span className="text-foreground">
            {sourceText(first.killingBlow?.source)}
          </span>
        </span>
        <span className="max-w-[40%] shrink truncate text-right text-xs text-foreground">
          {first.available && withReady
            ? `${withReady} had a defensive ready`
            : ''}
        </span>
        <span className="w-12 shrink-0 text-right text-xs font-medium text-brand">
          {open ? 'Hide' : 'Show'}
        </span>
      </div>,
    );
    if (open) {
      segment.forEach((index) =>
        rows.push(renderDeathRow(r.deaths[index], index)),
      );
    }
  });

  return (
    <div className="overflow-hidden rounded-lg border border-panel-line bg-panel">
      {rows}
    </div>
  );
};

export default DeathsSection;
