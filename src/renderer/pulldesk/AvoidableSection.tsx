import { Play } from 'lucide-react';
import { EmptyState } from '../components/States/States';
import { avoidableTotal } from '../dashboard/stats';
import { compact, formatDuration } from '../format';
import ColumnHeader from './ColumnHeader';
import {
  CHIP,
  HIT_LEAD_SECONDS,
  SECTION_CARD,
  SECTION_ROW,
  SECTION_SUBROW,
} from './constants';
import { RowChevron, SummaryRow } from './SectionParts';
import { hitsLabel, nameColor, roleOf } from './format';
import type { FindVideo, Report, WatchVideo } from './types';

/**
 * One chip per avoidable hit; click to open the raider's recording just
 * before it. Reports older than 1.9.8 have no hit times until re-run.
 */
const HitTimes = ({
  name,
  times,
  findVideo,
  watch,
}: {
  name: string;
  times?: { t: number; end?: number; hits: number; damage: number }[];
  findVideo: FindVideo;
  watch: WatchVideo;
}) => {
  if (!times) {
    return (
      <span className="flex-1 text-[13px] text-foreground">
        Re-run the report to see when each hit landed
      </span>
    );
  }
  const video = findVideo(name);
  return (
    <span className="flex-1 flex flex-wrap gap-1">
      {times.map((hit) => (
        <button
          key={hit.t}
          type="button"
          disabled={!video}
          onClick={() => video && watch(video, hit.t, HIT_LEAD_SECONDS)}
          title={
            video
              ? `Watch ${name} from ${formatDuration(Math.max(0, hit.t - HIT_LEAD_SECONDS))}: ${hitsLabel(hit.hits)}${hit.end ? ` over ${Math.round(hit.end - hit.t)} s` : ''}, ${compact(hit.damage)} damage`
              : `No recording from ${name} for this pull`
          }
          className={`${CHIP} enabled:hover:border-brand enabled:hover:text-foreground-lighter disabled:opacity-50`}
        >
          {video && <Play size={10} />}
          {formatDuration(hit.t)}
          {hit.hits > 1 && <span className="text-foreground">×{hit.hits}</span>}
        </button>
      ))}
    </span>
  );
};

interface AvoidableSectionProps {
  report: Report;
  openRows: string[];
  toggleRow: (key: string) => void;
  findVideo: FindVideo;
  watch: WatchVideo;
}

/** Avoidable hits: one expandable row per raider, one chip per hit. */
const AvoidableSection = (props: AvoidableSectionProps) => {
  const { report: r, openRows, toggleRow, findVideo, watch } = props;
  if (!r.avoidable.length) {
    return (
      <EmptyState>
        No hits from this boss&apos;s avoidable spells. Add spell IDs in Boss
        settings.
      </EmptyState>
    );
  }

  // Older reports only stored hit counts per spell.
  const spellsOf = (row: Report['avoidable'][number]) =>
    row.spells ??
    Object.entries(row.bySpell)
      .map(([spellId, hits]) => ({
        spellId: Number(spellId),
        spellName: r.spellNames?.[spellId] ?? null,
        hits,
        damage: null as number | null,
        times: undefined as
          | { t: number; end?: number; hits: number; damage: number }[]
          | undefined,
      }))
      .sort((a, b) => b.hits - a.hits);

  const hitTotal = avoidableTotal(r.avoidable);
  const raiderCount = r.avoidable.length;

  return (
    <div className={SECTION_CARD}>
      <SummaryRow>
        {hitsLabel(hitTotal)} on {raiderCount}{' '}
        {raiderCount === 1 ? 'raider' : 'raiders'}
      </SummaryRow>
      <ColumnHeader
        cols={[
          { label: 'Raider', className: 'w-40 shrink-0' },
          { label: 'Hits', className: 'w-24 shrink-0' },
          { label: 'Damage', className: 'w-32 shrink-0' },
          { label: 'Spells', className: 'flex-1' },
        ]}
      />
      {r.avoidable.map((row) => {
        const key = `${r.id}:avoid:${row.name}`;
        const open = openRows.includes(key);
        const spells = spellsOf(row);
        return (
          <div
            key={row.name}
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
                style={{ color: nameColor(r.roster, row.name) }}
                title={roleOf(r.roster, row.name) || undefined}
              >
                {row.name}
              </span>
              <span className="w-24 shrink-0 tabular-nums">
                {hitsLabel(row.hits)}
              </span>
              <span className="w-32 shrink-0 tabular-nums text-foreground">
                {compact(row.damage)} damage
              </span>
              <span className="flex-1 truncate text-[13px] text-foreground">
                {spells
                  .map((spell) => spell.spellName || `Spell ${spell.spellId}`)
                  .join(', ')}
              </span>
            </button>
            {open && (
              <div className="bg-panel-deep py-1">
                {spells.map((spell) => (
                  <div key={spell.spellId} className={SECTION_SUBROW}>
                    <span className="w-40 shrink-0 truncate text-foreground-lighter">
                      {spell.spellName || `Spell ${spell.spellId}`}
                    </span>
                    <span className="w-24 shrink-0 tabular-nums">
                      {hitsLabel(spell.hits)}
                    </span>
                    <span className="w-32 shrink-0 tabular-nums text-foreground">
                      {spell.damage !== null
                        ? `${compact(spell.damage)} damage`
                        : ''}
                    </span>
                    <HitTimes
                      name={row.name}
                      times={spell.times}
                      findVideo={findVideo}
                      watch={watch}
                    />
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

export default AvoidableSection;
