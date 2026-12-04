// [RoomFortyRecorder] Roster, Raid team: the overview card (wave 3): who the
// team can field: roles, classes, armor, raid buffs, utility, item level and
// who is under the gear floor. Folds to one line (remembered).
import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Tooltip } from '../../components/Tooltip/Tooltip';
import { cn } from '../../components/utils';
import { GameIcon } from '../../AbilityCard';
import { useSpell } from '../../logs/SpellIcon';
import { CLASS_INFO, CLASS_TOKENS, RaidBuff } from '../classData';
import { ROLES, ROLE_LABEL } from '../model';
import type { Overview as OverviewData, TeamFilter } from './overview';
import { classColor } from './look';

const tipList = (names: string[]) =>
  names.length ? names.join(', ') : 'nobody';

/** One raid buff: its spell icon, dimmed with a dot when nobody brings it. */
const BuffIcon = ({
  buff,
  from,
  size = 'md',
}: {
  buff: RaidBuff;
  from: string[];
  size?: 'sm' | 'md';
}) => {
  const icon = useSpell(buff.spellId)?.icon;
  const missing = from.length === 0;
  const text = missing
    ? `${buff.name}: nobody brings it`
    : `${buff.name}: ${tipList(from)}`;
  return (
    <Tooltip content={text} side="top">
      <span
        tabIndex={0}
        role="img"
        aria-label={text}
        data-buff={buff.id}
        data-missing={missing ? 'true' : 'false'}
        className="relative inline-flex rounded-[4px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
      >
        {icon ? (
          <span
            className={cn('inline-flex', missing && 'opacity-40 grayscale')}
          >
            <GameIcon
              icon={icon}
              className={cn(
                'rounded-[4px] border border-black/40',
                size === 'md' ? 'h-6 w-6' : 'h-[18px] w-[18px]',
              )}
            />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              'grid place-items-center rounded-[4px] border border-panel-line text-[10px] font-semibold',
              size === 'md' ? 'h-6 w-6' : 'h-[18px] w-[18px]',
              missing ? 'text-foreground' : 'text-foreground-lighter',
            )}
          >
            {buff.name.charAt(0)}
          </span>
        )}
        {missing && (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-error-text ring-1 ring-panel"
          />
        )}
      </span>
    </Tooltip>
  );
};

const Stat = ({
  label,
  value,
  muted,
}: {
  label: string;
  value: React.ReactNode;
  muted?: boolean;
}) => (
  <div className="flex min-w-[64px] flex-col">
    <span
      className={cn(
        'text-lg font-semibold leading-6 tabular-nums',
        muted ? 'text-foreground' : 'text-foreground-lighter',
      )}
    >
      {value}
    </span>
    <span className="text-xs text-foreground">{label}</span>
  </div>
);

const Group = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <div className="flex flex-col gap-1.5">
    <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-foreground">
      {title}
    </h3>
    {children}
  </div>
);

const Overview = ({
  overview,
  filter,
  collapsed,
  onToggle,
  reportKnown,
}: {
  overview: OverviewData;
  filter: TeamFilter;
  collapsed: boolean;
  onToggle: () => void;
  /** The team report has item levels (else "—"). */
  reportKnown: boolean;
}) => {
  const o = overview;
  const filterText = { mains: 'mains', alts: 'alts', all: 'mains and alts' }[
    filter
  ];
  const ilvlText = o.ilvl ? String(o.ilvl) : '—';
  return (
    <section
      aria-label="Overview"
      data-testid="team-overview"
      data-collapsed={collapsed ? 'true' : 'false'}
      className="rounded-lg border border-panel-line bg-panel px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Show the overview' : 'Fold the overview'}
          onClick={onToggle}
          className="flex items-center gap-1 rounded-md font-display text-base font-bold text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
          Overview
        </button>
        {collapsed ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            {ROLES.map((r) => (
              <span key={r} className="text-foreground">
                {ROLE_LABEL[r]}{' '}
                <b className="font-semibold tabular-nums text-foreground-lighter">
                  {o.roles[r]}
                </b>
              </span>
            ))}
            <span className="text-foreground">
              Item level{' '}
              <b className="font-semibold tabular-nums text-foreground-lighter">
                {ilvlText}
              </b>
            </span>
            {o.gearFloor > 0 && o.ilvlKnown > 0 && (
              <span className="text-foreground">
                Under{' '}
                <b
                  className={cn(
                    'font-semibold tabular-nums',
                    o.under.length
                      ? 'text-error-text'
                      : 'text-foreground-lighter',
                  )}
                >
                  {o.under.length}
                </b>
              </span>
            )}
            <span className="flex items-center gap-1" aria-label="Raid buffs">
              {o.buffs.map((b) => (
                <BuffIcon
                  key={b.buff.id}
                  buff={b.buff}
                  from={b.from}
                  size="sm"
                />
              ))}
            </span>
          </div>
        ) : (
          <span className="text-xs text-foreground">
            Counting {filterText} · {o.counted}{' '}
            {o.counted === 1 ? 'character' : 'characters'} · inactive ones never
          </span>
        )}
      </div>

      {!collapsed && (
        <div className="mt-3 flex flex-wrap gap-x-10 gap-y-4">
          <Group title="Roles">
            <div className="flex gap-4">
              {ROLES.map((r) => (
                <Stat key={r} label={ROLE_LABEL[r]} value={o.roles[r]} />
              ))}
            </div>
          </Group>

          <Group title="Item level">
            <div className="flex gap-4">
              <Stat
                label={
                  o.ilvlKnown
                    ? `average of ${o.ilvlKnown}`
                    : reportKnown
                      ? 'none known yet'
                      : 'report not loaded'
                }
                value={ilvlText}
                muted={!o.ilvl}
              />
              <Stat
                label={o.gearFloor ? `under ${o.gearFloor}` : 'no gear floor'}
                value={
                  o.gearFloor && o.ilvlKnown ? (
                    <Tooltip
                      content={
                        o.under.length
                          ? o.under.map((u) => `${u.name} ${u.ilvl}`).join(', ')
                          : 'Nobody is under the floor'
                      }
                      side="top"
                    >
                      <span
                        tabIndex={0}
                        data-testid="under-count"
                        className={cn(
                          'rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
                          o.under.length && 'text-error-text',
                        )}
                      >
                        {o.under.length}
                      </span>
                    </Tooltip>
                  ) : (
                    '—'
                  )
                }
                muted={!o.gearFloor || !o.ilvlKnown}
              />
            </div>
          </Group>

          <Group title="Armor">
            <div className="flex gap-4">
              {(['plate', 'mail', 'leather', 'cloth'] as const).map((a) => (
                <Stat
                  key={a}
                  label={a.charAt(0).toUpperCase() + a.slice(1)}
                  value={o.armor[a]}
                  muted={o.armor[a] === 0}
                />
              ))}
            </div>
          </Group>

          <Group title="Raid buffs">
            <div className="flex flex-wrap gap-1.5" data-testid="buffs">
              {o.buffs.map((b) => (
                <BuffIcon key={b.buff.id} buff={b.buff} from={b.from} />
              ))}
            </div>
          </Group>

          <Group title="Utility">
            <div className="flex flex-wrap gap-4">
              {o.utilities.map((u) => (
                <Tooltip
                  key={u.utility.id}
                  content={`${u.utility.name}: ${tipList(u.from)}`}
                  side="top"
                >
                  <span
                    tabIndex={0}
                    role="group"
                    aria-label={`${u.utility.name}: ${u.count}`}
                    className="flex min-w-[64px] flex-col rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
                  >
                    <span
                      className={cn(
                        'text-lg font-semibold leading-6 tabular-nums',
                        u.count ? 'text-foreground-lighter' : 'text-error-text',
                      )}
                    >
                      {u.count}
                    </span>
                    <span className="text-xs text-foreground">
                      {u.utility.id === 'lust'
                        ? 'Lust'
                        : u.utility.id === 'brez'
                          ? 'B-rez'
                          : u.utility.id === 'gateway'
                            ? 'Movement'
                            : 'Immunities'}
                    </span>
                  </span>
                </Tooltip>
              ))}
            </div>
          </Group>

          <div className="w-full">
            <Group title="Classes">
              <ul
                aria-label="Classes"
                className="m-0 flex list-none flex-wrap gap-1.5 p-0"
              >
                {CLASS_TOKENS.map((t) => {
                  const n = o.classes[t];
                  return (
                    <li
                      key={t}
                      className={cn(
                        'flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs',
                        n
                          ? 'border-panel-line'
                          : 'border-dashed border-panel-line',
                      )}
                      data-class={t}
                      data-count={n}
                    >
                      <span
                        className={cn('font-semibold', !n && 'text-foreground')}
                        style={n ? { color: classColor(t) } : undefined}
                      >
                        {CLASS_INFO[t].name}
                      </span>
                      <span
                        className={cn(
                          'tabular-nums',
                          n ? 'text-foreground-lighter' : 'text-foreground',
                        )}
                      >
                        {n}
                      </span>
                    </li>
                  );
                })}
                {o.unknownClass > 0 && (
                  <li className="flex items-center gap-1.5 rounded-full border border-panel-line px-2 py-0.5 text-xs text-foreground">
                    Class unknown
                    <span className="tabular-nums text-foreground-lighter">
                      {o.unknownClass}
                    </span>
                  </li>
                )}
              </ul>
            </Group>
          </div>
        </div>
      )}
    </section>
  );
};

export default Overview;
