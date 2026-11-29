import { ChevronRight } from 'lucide-react';
import { EmptyState } from '../components/States/States';
import { formatDuration } from '../format';
import { classColor } from '../logs/format';
import ColumnHeader from './ColumnHeader';
import { KIND_LABEL, KIND_STYLE, SECTION_CARD } from './constants';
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
            className="flex w-full items-center gap-x-2 px-3 py-2 text-left hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60"
            onClick={() => toggleRow(raidKey)}
          >
            <ChevronRight
              size={14}
              className={`shrink-0 text-foreground transition-transform ${raidOpen ? 'rotate-90' : ''}`}
            />
            <span className="font-semibold">Raid cooldowns</span>
            <span className="text-foreground">({d.raid.length})</span>
          </button>
          {raidOpen && (
            <div className="mb-3 flex flex-wrap gap-1.5 pl-[34px] pr-3">
              {d.raid.length === 0 && (
                <span className="text-foreground">None used.</span>
              )}
              {d.raid.map((use) => (
                <span
                  key={`${use.t}-${use.name}-${use.ability}`}
                  className="rounded border border-panel-line bg-panel-raised px-2 py-0.5 text-[13px]"
                >
                  <span className="font-mono text-foreground">
                    {formatDuration(use.t)}
                  </span>{' '}
                  <span className="text-brand-soft">{use.ability}</span>
                  <span className="text-foreground"> · {use.name}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <ColumnHeader
          cols={[
            { label: 'Raider', className: 'w-40' },
            { label: 'Status', className: 'w-24' },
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
                className="flex w-full items-center gap-x-2 px-3 py-2 text-left hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60"
                onClick={() => toggleRow(key)}
              >
                <ChevronRight
                  size={14}
                  className={`shrink-0 text-foreground transition-transform ${open ? 'rotate-90' : ''}`}
                />
                <span
                  className="font-semibold w-40 truncate"
                  style={{ color: classColor(player.specId) }}
                  title={player.role || undefined}
                >
                  {player.name}
                </span>
                <span className="w-24 text-xs">
                  {player.diedAt !== null ? (
                    <span className="text-red-400">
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
                <div className="bg-panel-deep py-1 pr-3">
                  {player.uses.length === 0 && (
                    <div className="py-1 pl-[22px] text-foreground">
                      Nothing tracked this pull.
                    </div>
                  )}
                  {player.uses.map((use) => (
                    <div
                      key={`${use.t}-${use.ability}`}
                      className="flex items-center gap-x-2 py-1 pl-[34px] pr-2"
                    >
                      <span className="w-40 font-mono text-foreground">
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
                      <span
                        className={`flex-1 text-xs ${KIND_STYLE[use.kind]}`}
                      >
                        {KIND_LABEL[use.kind]}
                      </span>
                      <span className="w-20 text-right">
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
