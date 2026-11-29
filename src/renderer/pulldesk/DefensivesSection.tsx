import { EmptyState } from '../components/States/States';
import { formatDuration } from '../format';
import { classColor } from '../logs/format';
import ColumnHeader from './ColumnHeader';
import {
  CHIP,
  KIND_LABEL,
  SECTION_CARD,
  SECTION_ROW,
  SECTION_SUBROW,
  TIME_CELL,
} from './constants';
import { RowChevron } from './SectionParts';
import type { FindVideo, Report, WatchVideo } from './types';
import { WatchButton } from './WatchButtons';

interface DefensivesSectionProps {
  report: Report;
  openRows: string[];
  toggleRow: (key: string) => void;
  findVideo: FindVideo;
  watch: WatchVideo;
}

/** Defensives: raid cooldowns used, then one expandable row per raider. */
const DefensivesSection = (props: DefensivesSectionProps) => {
  const { report: r, openRows, toggleRow, findVideo, watch } = props;
  const d = r.defensives;
  if (!d) {
    return (
      <EmptyState>
        Re-run this report to see defensives, potions and healthstones.
      </EmptyState>
    );
  }

  // Raiders who died first, in death order, then everyone else by name.
  const players = [...d.players].sort((a, b) => {
    if (a.diedAt !== null && b.diedAt !== null) return a.diedAt - b.diedAt;
    if (a.diedAt !== null) return -1;
    if (b.diedAt !== null) return 1;
    return a.name.localeCompare(b.name);
  });
  const raidKey = `${r.id}:raidcds`;
  const raidOpen = !openRows.includes(raidKey);

  const count = (n: number, one: string, many: string) =>
    n ? `${n} ${n === 1 ? one : many}` : '';

  return (
    <div>
      <div className={SECTION_CARD}>
        <div className="border-b border-panel-line">
          <button
            type="button"
            className={`${SECTION_ROW} min-h-9 py-1.5 text-[13px]`}
            onClick={() => toggleRow(raidKey)}
          >
            <RowChevron open={raidOpen} />
            <span className="font-medium text-foreground-lighter">
              Raid cooldowns
            </span>
            <span className="text-foreground">({d.raid.length})</span>
          </button>
          {raidOpen && (
            <div className="mb-3 flex flex-wrap gap-1.5 pl-[38px] pr-3">
              {d.raid.length === 0 && (
                <span className="text-foreground">None used.</span>
              )}
              {d.raid.map((use) => (
                <span
                  key={`${use.t}-${use.name}-${use.ability}`}
                  className={CHIP}
                >
                  <span>{formatDuration(use.t)}</span>
                  <span className="text-foreground-lighter">{use.ability}</span>
                  <span>· {use.name}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <ColumnHeader
          cols={[
            { label: 'Raider', className: 'w-40 shrink-0' },
            { label: 'Status', className: 'w-24 shrink-0' },
            { label: 'Used', className: 'flex-1' },
          ]}
        />
        {players.map((player) => {
          const key = `${r.id}:def:${player.name}`;
          const open = openRows.includes(key);
          const own = player.personal;
          const parts = [
            count(own, 'defensive', 'defensives'),
            count(player.external, 'external', 'externals'),
            count(player.raid, 'raid cooldown', 'raid cooldowns'),
            count(player.potions, 'potion', 'potions'),
            count(player.healthstones, 'healthstone', 'healthstones'),
          ].filter(Boolean);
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
                  style={{ color: classColor(player.specId) }}
                  title={player.role || undefined}
                >
                  {player.name}
                </span>
                <span className="w-24 shrink-0 text-[13px] tabular-nums">
                  {player.diedAt !== null ? (
                    <span className="text-error-text">
                      died {formatDuration(player.diedAt)}
                    </span>
                  ) : (
                    <span className="text-foreground">alive</span>
                  )}
                </span>
                <span className="flex-1 truncate">
                  {parts.length ? (
                    parts.join(' · ')
                  ) : (
                    <span className="text-foreground">
                      no defensives or consumables
                    </span>
                  )}
                </span>
              </button>
              {open && (
                <div className="bg-panel-deep py-1">
                  {player.uses.length === 0 && (
                    <div className="py-1 pl-[38px] text-foreground">
                      Nothing tracked this pull.
                    </div>
                  )}
                  {player.uses.map((use) => (
                    <div
                      key={`${use.t}-${use.ability}`}
                      className={SECTION_SUBROW}
                    >
                      <span className={`w-40 shrink-0 ${TIME_CELL}`}>
                        {formatDuration(use.t)}
                      </span>
                      <span className="w-56 truncate">
                        {use.ability}
                        {use.target && (
                          <span className="text-foreground">
                            {' '}
                            on {use.target}
                          </span>
                        )}
                      </span>
                      <span className="flex-1">
                        <span className={CHIP}>{KIND_LABEL[use.kind]}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        {use.t >= 0 && (
                          <WatchButton
                            name={player.name}
                            seconds={use.t}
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
      <p className="mt-2 text-[13px] text-foreground">
        Tracked by ability name: personal and external defensives, raid
        cooldowns, health potions and healthstones
        {d.warlockInRaid
          ? ''
          : ' (no warlock in this pull, so no healthstones)'}
        .
      </p>
    </div>
  );
};

export default DefensivesSection;
