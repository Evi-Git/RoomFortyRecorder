// [RoomFortyRecorder] Roster page, Setups: the grid (wave 3). Players down the
// side, bosses across the top. Click a name for every boss, a cell for one,
// "Everyone" under a boss for all; right-click a cell to pin it or pick the
// character; arrow keys move, Space/Enter toggles, L pins. Officers edit;
// everyone else sees the same grid read-only.
import React from 'react';
import {
  AlertTriangle,
  Lock,
  LockOpen,
  MoreHorizontal,
  Swords,
} from 'lucide-react';
import { Button } from '../../components/Button/Button';
import { Tooltip } from '../../components/Tooltip/Tooltip';
import { cn } from '../../components/utils';
import { STATUS_DOT, STATUS_TONE } from '../../calendar/StatusChip';
import { classColorOf, tint } from '../../plans/grid/rowLook';
import Floating from '../../plans/grid/Floating';
import SpellIcon from '../../logs/SpellIcon';
import { specLabel } from '../classData';
import {
  type CollabOp,
  RAID_SIZE,
  ROLE_LABEL,
  ROLES,
  type RosterData,
  type SetupData,
} from '../model';
import {
  DIFFICULTY_CONTENT,
  type LootTable,
  type SimRecord,
} from '../../loot/model';
import {
  bossTotalSimGain,
  buildLootTableIndex,
  seatBossSimGain,
} from './simGain';
import type { Badge } from './signups';
import {
  activePlayerIds,
  bossIds,
  bossesIn,
  bossStats,
  charAllOps,
  charOps,
  defaultCharId,
  pinOps,
  playedCharId,
  removeBossOps,
  seatOf,
  setBossOffOps,
  targetsFor,
  toggleBossOps,
  toggleCellOps,
  togglePlayerOps,
  usableChars,
  warningsOf,
} from './setupModel';

export type GridProps = {
  team: RosterData;
  setup: SetupData;
  difficultyId: number;
  canEdit: boolean;
  /** The player card that is mine, to highlight. */
  myPid: string | null;
  ilvlOf: (cid: string) => number | null;
  /** Boss id -> a cooldown plan exists this week; null = unknown or not allowed. */
  plans: Map<string, boolean> | null;
  send: (ops: CollabOp[]) => void;
  openPlan: (enc: string) => void;
  /** Player id -> the week's nights they are not Present on; null = no calendar access. */
  badges?: Map<string, Badge[]> | null;
  /** Wave 5 (lootEdit only): sims and loot table for display-only sim gain chips. */
  lootSims?: Record<string, Record<string, SimRecord>> | null;
  lootTable?: LootTable | null;
};

type MenuState = { pid: string; enc: string; left: number; top: number };

const shortName = (name: string) =>
  name.replace(/^(The|Lady|Lord|King|Queen)\s+/i, '');

const CellMenu = ({
  team,
  setup,
  menu,
  send,
  onClose,
}: {
  team: RosterData;
  setup: SetupData;
  menu: MenuState;
  send: (ops: CollabOp[]) => void;
  onClose: () => void;
}) => {
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const seat = seatOf(setup, menu.enc, menu.pid);
  const played = playedCharId(team, menu.pid, seat);
  const chars = usableChars(team, menu.pid);
  const run = (ops: CollabOp[]) => {
    send(ops);
    onClose();
  };
  const item =
    'flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-sm text-foreground-lighter hover:bg-panel-raised focus-visible:bg-panel-raised focus-visible:outline-none';
  return (
    <Floating
      place={{ left: menu.left, top: menu.top }}
      onClose={onClose}
      label={`${team.players[menu.pid]?.name ?? ''} on ${setup.bosses[menu.enc]?.name ?? ''}`}
      className="w-56 p-1"
    >
      <div ref={box} role="menu" aria-label="Seat options">
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={() => run(pinOps(setup, menu.enc, menu.pid, 'in'))}
        >
          <Lock size={14} /> Pin in
        </button>
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={() => run(pinOps(setup, menu.enc, menu.pid, 'out'))}
        >
          <Lock size={14} /> Pin out
        </button>
        {seat.lock && (
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => run(pinOps(setup, menu.enc, menu.pid, null))}
          >
            <LockOpen size={14} /> Unpin
          </button>
        )}
        {chars.length > 1 && (
          <div className="my-1 border-t border-panel-line pt-1">
            {chars.map(([cid, c]) => (
              <button
                key={cid}
                type="button"
                role="menuitem"
                className={item}
                onClick={() =>
                  run(
                    charOps(
                      setup,
                      menu.enc,
                      menu.pid,
                      cid === defaultCharId(team, menu.pid) ? null : cid,
                    ),
                  )
                }
              >
                <span
                  className="truncate"
                  style={{ color: classColorOf(c.class) }}
                >
                  Play {c.name} here
                </span>
                {cid === played && <span className="ml-auto text-xs">now</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </Floating>
  );
};

const BossMenu = ({
  enc,
  setup,
  team,
  at,
  send,
  onClose,
}: {
  enc: string;
  setup: SetupData;
  team: RosterData;
  at: { left: number; top: number };
  send: (ops: CollabOp[]) => void;
  onClose: () => void;
}) => {
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const boss = setup.bosses[enc];
  const run = (ops: CollabOp[]) => {
    send(ops);
    onClose();
  };
  const item =
    'flex w-full items-center rounded px-2.5 py-1.5 text-left text-sm text-foreground-lighter hover:bg-panel-raised focus-visible:bg-panel-raised focus-visible:outline-none';
  return (
    <Floating
      place={at}
      onClose={onClose}
      label={`${boss?.name ?? 'Boss'} options`}
      className="w-52 p-1"
    >
      <div ref={box} role="menu" aria-label="Boss options">
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={() => run(toggleBossOps(team, setup, enc))}
        >
          Seat or clear everyone
        </button>
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={() => run(setBossOffOps(enc, !boss?.off))}
        >
          {boss?.off ? 'Count this boss again' : 'Skip this week (off)'}
        </button>
        <button
          type="button"
          role="menuitem"
          className={cn(item, 'text-error-text')}
          onClick={() => run(removeBossOps(enc))}
        >
          Remove from the setup
        </button>
      </div>
    </Floating>
  );
};

const SetupGrid = ({
  team,
  setup,
  difficultyId,
  canEdit,
  myPid,
  ilvlOf,
  plans,
  send,
  openPlan,
  badges = null,
  lootSims = null,
  lootTable = null,
}: GridProps) => {
  const bosses = bossIds(setup);
  const targets = targetsFor(difficultyId);
  const lootTableIndex = React.useMemo(
    () => buildLootTableIndex(lootTable),
    [lootTable],
  );
  const pids = activePlayerIds(team);
  const groups = ROLES.map((role) => ({
    role,
    pids: pids.filter((pid) => team.players[pid]?.role === role),
  })).filter((g) => g.pids.length);
  const [focusAt, setFocus] = React.useState({ r: 0, c: 0 });
  // Rows or columns can shrink under the saved cell: keep one cell tabbable.
  const focus = {
    r: Math.min(focusAt.r, Math.max(0, pids.length - 1)),
    c: Math.min(focusAt.c, Math.max(0, bosses.length - 1)),
  };
  const [menu, setMenu] = React.useState<MenuState | null>(null);
  const [bossMenu, setBossMenu] = React.useState<{
    enc: string;
    left: number;
    top: number;
  } | null>(null);
  const closeMenu = React.useCallback(() => setMenu(null), []);
  const closeBossMenu = React.useCallback(() => setBossMenu(null), []);

  const onGridKey = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const el = e.target as HTMLElement;
    if (el.dataset.r === undefined) return;
    const r = Number(el.dataset.r);
    const c = Number(el.dataset.c);
    const move = (dr: number, dc: number) => {
      const table = e.currentTarget;
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < pids.length && nc >= 0 && nc < bosses.length) {
        const next = table.querySelector<HTMLElement>(
          `[data-r="${nr}"][data-c="${nc}"]`,
        );
        if (next) {
          e.preventDefault();
          next.focus();
          return;
        }
        nr += dr;
        nc += dc;
      }
      e.preventDefault();
    };
    if (e.key === 'ArrowRight') move(0, 1);
    else if (e.key === 'ArrowLeft') move(0, -1);
    else if (e.key === 'ArrowDown') move(1, 0);
    else if (e.key === 'ArrowUp') move(-1, 0);
    else if (
      e.key.toLowerCase() === 'l' &&
      canEdit &&
      !e.ctrlKey &&
      !e.metaKey
    ) {
      const pid = pids[r];
      const enc = bosses[c];
      if (!pid || !enc) return;
      e.preventDefault();
      const seat = seatOf(setup, enc, pid);
      send(pinOps(setup, enc, pid, seat.lock ? null : seat.in ? 'in' : 'out'));
    }
  };

  const stats = bosses.map((enc) => bossStats(team, setup, enc, ilvlOf));
  const th = 'border-b border-panel-line bg-panel-deep';

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-lg border border-panel-line">
        <table
          role="grid"
          aria-label="Setup grid"
          className="w-full border-separate border-spacing-0 text-sm"
          onKeyDown={onGridKey}
        >
          <thead>
            <tr>
              <th
                scope="col"
                className={cn(
                  th,
                  'sticky left-0 z-20 min-w-[230px] px-3 py-2 text-left align-bottom text-xs font-normal text-foreground',
                )}
              >
                Player
              </th>
              {bosses.map((enc, c) => {
                const boss = setup.bosses[enc];
                const s = stats[c];
                const warnings = boss.off ? [] : warningsOf(s, targets);
                const size = RAID_SIZE[difficultyId] ?? 20;
                const countTone =
                  boss.off || s.seated === 0
                    ? 'text-foreground'
                    : s.seated === size
                      ? 'text-success'
                      : 'text-warning';
                return (
                  <th
                    key={enc}
                    scope="col"
                    className={cn(
                      th,
                      'min-w-[112px] px-2 py-2 text-left align-bottom font-normal',
                      boss.off && 'bg-panel',
                    )}
                    data-boss={enc}
                  >
                    <div className="flex items-start gap-1">
                      <span
                        className={cn(
                          'flex-1 truncate font-display text-sm font-bold',
                          boss.off
                            ? 'text-foreground line-through'
                            : 'text-foreground-lighter',
                        )}
                        title={boss.name}
                      >
                        {shortName(boss.name)}
                      </span>
                      {canEdit && (
                        <Button
                          variant="ghost"
                          size="xs"
                          className="h-6 px-1"
                          aria-label={`Options for ${boss.name}`}
                          onClick={(e) => {
                            const rect =
                              e.currentTarget.getBoundingClientRect();
                            setBossMenu({
                              enc,
                              left: Math.max(8, rect.right - 208),
                              top: rect.bottom + 4,
                            });
                          }}
                        >
                          <MoreHorizontal size={14} />
                        </Button>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs">
                      <span
                        className={cn('font-semibold tabular-nums', countTone)}
                        data-testid={`boss-count-${enc}`}
                      >
                        {boss.off ? 'off' : `${s.seated}/${size}`}
                      </span>
                      {!boss.off && (
                        <span className="text-foreground tabular-nums">
                          {s.tanks}T {s.healers}H {s.melee}M {s.ranged}R
                        </span>
                      )}
                      {warnings.length > 0 && (
                        <Tooltip
                          side="bottom"
                          maxWidth={300}
                          content={
                            <ul className="m-0 list-none p-0">
                              {warnings.map((w) => (
                                <li key={w}>{w}</li>
                              ))}
                            </ul>
                          }
                        >
                          <span
                            tabIndex={0}
                            role="img"
                            aria-label={`Problems: ${warnings.join('; ')}`}
                            className="inline-flex text-warning"
                            data-testid={`boss-warn-${enc}`}
                          >
                            <AlertTriangle size={14} />
                          </span>
                        </Tooltip>
                      )}
                      {plans && (
                        <button
                          type="button"
                          className={cn(
                            'ml-auto rounded px-1 text-xs font-semibold hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
                            plans.get(enc) ? 'text-brand' : 'text-foreground',
                          )}
                          title={
                            plans.get(enc)
                              ? "Open this boss's cooldown plan"
                              : 'No cooldown plan this week yet: open it to start one'
                          }
                          aria-label={`Cooldown plan: ${boss.name}`}
                          onClick={() => openPlan(enc)}
                        >
                          CD
                        </button>
                      )}
                    </div>
                  </th>
                );
              })}
              <th
                scope="col"
                className={cn(
                  th,
                  'px-2 py-2 text-right align-bottom text-xs font-normal text-foreground',
                )}
              >
                Bosses
              </th>
            </tr>
            {canEdit && (
              <tr>
                <td className="sticky left-0 z-10 border-b border-panel-line bg-panel px-3 py-0.5 text-xs text-foreground">
                  Click a name for every boss
                </td>
                {bosses.map((enc) => (
                  <td
                    key={enc}
                    className="border-b border-panel-line bg-panel px-1 py-0.5"
                  >
                    <button
                      type="button"
                      className="w-full rounded px-1 py-0.5 text-xs text-foreground hover:bg-panel-raised hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
                      aria-label={`Everyone on ${setup.bosses[enc].name}`}
                      onClick={() => send(toggleBossOps(team, setup, enc))}
                    >
                      Everyone
                    </button>
                  </td>
                ))}
                <td className="border-b border-panel-line bg-panel" />
              </tr>
            )}
          </thead>
          <tbody>
            {groups.map((g) => (
              <React.Fragment key={g.role}>
                <tr>
                  <th
                    colSpan={bosses.length + 2}
                    scope="colgroup"
                    className="sticky left-0 border-b border-panel-line bg-panel-deep px-3 py-1 text-left text-xs font-medium text-foreground"
                  >
                    {ROLE_LABEL[g.role]} ({g.pids.length})
                  </th>
                </tr>
                {g.pids.map((pid) => {
                  const r = pids.indexOf(pid);
                  const player = team.players[pid];
                  const chars = usableChars(team, pid);
                  const mine = pid === myPid;
                  const shown = bosses
                    .filter((enc) => !setup.bosses[enc].off)
                    .map((enc) =>
                      playedCharId(team, pid, seatOf(setup, enc, pid)),
                    );
                  const same =
                    shown.length > 0 && shown.every((id) => id === shown[0]);
                  const lead =
                    (same ? shown[0] : defaultCharId(team, pid)) ?? '';
                  const leadChar = team.chars[lead];
                  const summary = bossesIn(setup, pid);
                  const ilvl = lead ? ilvlOf(lead) : null;
                  return (
                    <tr
                      key={pid}
                      data-player={player.name}
                      className={mine ? 'bg-panel-raised/40' : undefined}
                    >
                      <th
                        scope="row"
                        className={cn(
                          'sticky left-0 z-10 border-b border-panel-line px-3 py-1 text-left font-normal',
                          mine
                            ? 'border-l-2 border-l-brand bg-panel-raised'
                            : 'bg-panel',
                        )}
                      >
                        <div className="flex items-center gap-2">
                          <div className="min-w-0 flex-1">
                            {canEdit ? (
                              <button
                                type="button"
                                className="block max-w-full truncate rounded font-semibold hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
                                style={{
                                  color: classColorOf(leadChar?.class ?? ''),
                                }}
                                title="In or out on every boss"
                                aria-label={`${player.name}: in or out on every boss`}
                                onClick={() =>
                                  send(togglePlayerOps(setup, pid))
                                }
                              >
                                {player.name}
                              </button>
                            ) : (
                              <span
                                className="block truncate font-semibold"
                                style={{
                                  color: classColorOf(leadChar?.class ?? ''),
                                }}
                              >
                                {player.name}
                              </span>
                            )}
                            <span className="block truncate text-xs text-foreground">
                              {leadChar
                                ? `${leadChar.name !== player.name ? `${leadChar.name} · ` : ''}${specLabel(leadChar.spec)}`
                                : ''}
                              {ilvl ? ` · ${Math.round(ilvl)}` : ''}
                            </span>
                            {badges?.get(pid) && (
                              <ul
                                aria-label={`${player.name}'s signups`}
                                className="m-0 mt-0.5 flex list-none flex-wrap gap-1 p-0"
                              >
                                {badges.get(pid)?.map((b) => (
                                  <li
                                    key={b.nightId}
                                    data-status={b.status}
                                    title={`${b.text}${b.away ? ' (time away)' : ''}${b.note ? `: ${b.note}` : ''}`}
                                    className={cn(
                                      'flex items-center gap-1 whitespace-nowrap rounded border px-1 py-px text-[11px] leading-tight',
                                      STATUS_TONE[b.status],
                                    )}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        'h-1.5 w-1.5 rounded-full',
                                        STATUS_DOT[b.status],
                                      )}
                                    />
                                    {b.text}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          {canEdit && chars.length > 1 && (
                            <select
                              aria-label={`Character for ${player.name} on every boss`}
                              className="h-7 max-w-[96px] rounded-md border border-panel-line bg-panel px-1 text-xs text-foreground-lighter"
                              value={same ? lead : ''}
                              onChange={(e) => {
                                if (!e.target.value) return;
                                send(
                                  charAllOps(
                                    setup,
                                    pid,
                                    e.target.value === defaultCharId(team, pid)
                                      ? null
                                      : e.target.value,
                                  ),
                                );
                              }}
                            >
                              {!same && <option value="">Mixed</option>}
                              {chars.map(([cid, c]) => (
                                <option key={cid} value={cid}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </th>
                      {bosses.map((enc, c) => {
                        const boss = setup.bosses[enc];
                        const seat = seatOf(setup, enc, pid);
                        const cid = playedCharId(team, pid, seat);
                        const char = cid ? team.chars[cid] : undefined;
                        const alt =
                          seat.in && cid && cid !== defaultCharId(team, pid);
                        const color = classColorOf(char?.class ?? '');
                        const label = `${player.name} on ${boss.name}: ${
                          seat.in
                            ? `in${char ? ` as ${char.name}` : ''}`
                            : 'out'
                        }${seat.lock ? `, pinned ${seat.lock}` : ''}${boss.off ? ', boss is off this week' : ''}`;
                        const seatGain =
                          lootSims && char
                            ? seatBossSimGain(
                                lootSims,
                                cid,
                                char.spec,
                                difficultyId,
                                enc,
                                lootTableIndex,
                              )
                            : null;
                        const gainTip =
                          seatGain && seatGain.items.length > 0
                            ? seatGain.items
                                .map(
                                  (it) => `${it.name}: +${it.pct.toFixed(2)}%`,
                                )
                                .join('\n')
                            : null;
                        const face = (
                          <span
                            className={cn(
                              'flex h-8 w-full items-center justify-center gap-1 rounded-md border text-xs font-semibold',
                              seat.in
                                ? 'border-transparent'
                                : 'border-dashed border-panel-line text-foreground',
                              boss.off && 'opacity-50',
                            )}
                            style={
                              seat.in
                                ? {
                                    background: tint(color, 30),
                                    color,
                                    boxShadow: `inset 0 0 0 1px ${tint(color, 55)}`,
                                  }
                                : undefined
                            }
                          >
                            {alt && char && (
                              <span title={char.name}>
                                {char.name.slice(0, 2)}
                              </span>
                            )}
                            {seat.lock && <Lock size={12} aria-hidden="true" />}
                            {seatGain && seatGain.totalPct > 0 && gainTip && (
                              <Tooltip
                                content={gainTip}
                                className="whitespace-pre-line"
                              >
                                <span
                                  className={cn(
                                    'font-mono text-[10px] font-medium tabular-nums',
                                    seat.in
                                      ? 'text-foreground-lighter'
                                      : 'text-brand',
                                  )}
                                >
                                  +{seatGain.totalPct.toFixed(1)}%
                                </span>
                              </Tooltip>
                            )}
                          </span>
                        );
                        return (
                          <td
                            key={enc}
                            role="gridcell"
                            className="border-b border-panel-line px-1 py-1"
                          >
                            {canEdit ? (
                              <button
                                type="button"
                                data-r={r}
                                data-c={c}
                                data-in={seat.in ? 'true' : 'false'}
                                data-lock={seat.lock ?? ''}
                                aria-label={label}
                                aria-pressed={seat.in}
                                tabIndex={
                                  focus.r === r && focus.c === c ? 0 : -1
                                }
                                className="block w-full rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                                onFocus={() => setFocus({ r, c })}
                                onClick={() =>
                                  send(toggleCellOps(setup, enc, pid))
                                }
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  setMenu({
                                    pid,
                                    enc,
                                    left: Math.min(
                                      e.clientX,
                                      window.innerWidth - 232,
                                    ),
                                    top: Math.min(
                                      e.clientY,
                                      window.innerHeight - 220,
                                    ),
                                  });
                                }}
                              >
                                {face}
                              </button>
                            ) : (
                              <div aria-label={label} role="img">
                                {face}
                              </div>
                            )}
                          </td>
                        );
                      })}
                      <td
                        className="border-b border-panel-line px-2 py-1 text-right text-xs tabular-nums text-foreground"
                        data-testid={`player-total-${player.name}`}
                      >
                        {summary.in}/{summary.of}
                      </td>
                    </tr>
                  );
                })}
              </React.Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th
                scope="row"
                className="sticky left-0 z-10 bg-panel-deep px-3 py-1.5 text-left text-xs font-normal text-foreground"
              >
                Seated · average item level
              </th>
              {bosses.map((enc, c) => (
                <td
                  key={enc}
                  className="bg-panel-deep px-2 py-1.5 text-xs tabular-nums text-foreground-lighter"
                  data-testid={`boss-ilvl-${enc}`}
                >
                  {setup.bosses[enc].off
                    ? ''
                    : `${stats[c].seated} · ${stats[c].ilvl ? Math.round(stats[c].ilvl) : '–'}`}
                </td>
              ))}
              <td className="bg-panel-deep" />
            </tr>
            <tr>
              <th
                scope="row"
                className="sticky left-0 z-10 bg-panel-deep px-3 py-1.5 text-left text-xs font-normal text-foreground"
              >
                Raid buffs covered
              </th>
              {bosses.map((enc, c) => (
                <td key={enc} className="bg-panel-deep px-2 py-1.5">
                  {!setup.bosses[enc].off && (
                    <span
                      className="flex flex-wrap gap-0.5"
                      aria-label={`${stats[c].covered.length} raid buffs covered`}
                    >
                      {stats[c].covered.map((b) => (
                        <span key={b.id} title={b.name}>
                          <SpellIcon spellId={b.spellId} name={b.name} />
                        </span>
                      ))}
                      {stats[c].lust && (
                        <span title="Bloodlust" className="text-brand">
                          <Swords size={14} aria-label="Bloodlust" />
                        </span>
                      )}
                    </span>
                  )}
                </td>
              ))}
              <td className="bg-panel-deep" />
            </tr>
            {lootSims && DIFFICULTY_CONTENT[difficultyId] && (
              <tr>
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-panel-deep px-3 py-1.5 text-left text-xs font-normal text-foreground"
                >
                  Sim gain (seated)
                </th>
                {bosses.map((enc) => {
                  const total = setup.bosses[enc].off
                    ? 0
                    : bossTotalSimGain(
                        setup,
                        team,
                        enc,
                        difficultyId,
                        lootSims,
                        lootTableIndex,
                      );
                  return (
                    <td
                      key={enc}
                      className="bg-panel-deep px-2 py-1.5 font-mono text-xs tabular-nums text-brand"
                      data-testid={`boss-sim-${enc}`}
                    >
                      {setup.bosses[enc].off
                        ? ''
                        : total > 0
                          ? `+${total.toFixed(1)}%`
                          : '–'}
                    </td>
                  );
                })}
                <td className="bg-panel-deep" />
              </tr>
            )}
          </tfoot>
        </table>
      </div>
      <p className="m-0 text-xs text-foreground">
        {canEdit
          ? 'Arrow keys move, Space or Enter toggles a seat, L pins it, right-click for more.'
          : 'Officers change the setup. You are highlighted.'}
      </p>
      {menu && (
        <CellMenu
          team={team}
          setup={setup}
          menu={menu}
          send={send}
          onClose={closeMenu}
        />
      )}
      {bossMenu && (
        <BossMenu
          enc={bossMenu.enc}
          setup={setup}
          team={team}
          at={bossMenu}
          send={send}
          onClose={closeBossMenu}
        />
      )}
    </div>
  );
};

export default SetupGrid;
