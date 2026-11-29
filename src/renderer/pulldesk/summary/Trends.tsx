import { shortNight } from 'renderer/clock';
import React from 'react';
import { Segmented } from '../../logs/Segmented';
import { Ability } from '../../AbilityCard';
import MiniSwitch from '../../components/Switch/MiniSwitch';
import { Button } from '../../components/Button/Button';
import type { Progression } from './types';
import { nameStyle, OUT_NAME, ROLE_ITEMS } from './format';

/** Early deaths per pull, one column per night; darker brass = more. */
export const RaiderTrend = ({
  data,
  leftOut,
  onToggle,
}: {
  data: Progression;
  leftOut: Set<string>;
  onToggle: (name: string) => void;
}) => {
  const [role, setRole] = React.useState('all');
  const nights = data.nights.map((n) => n.night).slice(-10);
  const rows = data.trend
    .filter((r) => role === 'all' || r.role === role)
    .map((r) => {
      const totals = Object.values(r.nights).reduce(
        (acc, v) => ({
          pulls: acc.pulls + v.pulls,
          early: acc.early + v.earlyDeaths,
        }),
        { pulls: 0, early: 0 },
      );
      return {
        ...r,
        overall: totals.pulls ? totals.early / totals.pulls : 0,
        pulls: totals.pulls,
      };
    })
    .filter((r) => r.pulls > 0)
    .sort(
      (a, b) =>
        Number(leftOut.has(a.name)) - Number(leftOut.has(b.name)) ||
        b.overall - a.overall ||
        a.name.localeCompare(b.name),
    );

  const max = Math.max(
    0.25,
    ...rows
      .filter((r) => !leftOut.has(r.name))
      .flatMap((r) => Object.values(r.nights).map((v) => v.rate)),
  );

  return (
    <div>
      <div className="mb-3">
        <Segmented
          label="Show raiders by role"
          items={ROLE_ITEMS}
          value={role}
          onChange={setRole}
        />
      </div>
      <div className="overflow-x-auto">
        <table className="text-sm border-separate border-spacing-[2px]">
          <thead className="text-[13px] text-foreground">
            <tr>
              <th
                className="px-2 py-1.5 text-left font-medium"
                title="Switch a raider off to leave them out of every widget"
              >
                Counted
              </th>
              <th className="px-2 py-1.5 text-left font-medium">Raider</th>
              <th className="px-2 py-1.5 text-right font-medium">All nights</th>
              {nights.map((n) => (
                <th
                  key={n}
                  className="px-2 py-1.5 text-right font-medium whitespace-nowrap"
                >
                  {shortNight(n)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td className="px-2 py-1.5">
                  <MiniSwitch
                    checked={!leftOut.has(r.name)}
                    onChange={() => onToggle(r.name)}
                    label={
                      leftOut.has(r.name)
                        ? `Include ${r.name}`
                        : `Leave ${r.name} out of every widget`
                    }
                  />
                </td>
                <td
                  className={`px-2 py-1.5 whitespace-nowrap font-medium ${leftOut.has(r.name) ? OUT_NAME : ''}`}
                  style={leftOut.has(r.name) ? undefined : nameStyle(r.specId)}
                  title={r.role || undefined}
                >
                  {r.name}
                </td>
                <td className="px-2 py-1 text-right tabular-nums text-foreground-lighter">
                  {r.overall.toFixed(2)}
                </td>
                {nights.map((n) => {
                  const v = r.nights[n];
                  if (!v) {
                    return (
                      <td
                        key={n}
                        className="px-2 py-1 text-right text-foreground"
                      >
                        –
                      </td>
                    );
                  }
                  const strength = Math.min(1, v.rate / max);
                  return (
                    <td
                      key={n}
                      className="px-2 py-1 text-right tabular-nums rounded-[3px] min-w-[52px]"
                      style={{
                        background: v.rate
                          ? `hsl(var(--brand) / ${0.08 + strength * 0.4})`
                          : undefined,
                        color: v.rate
                          ? 'hsl(var(--foreground-lighter))'
                          : 'hsl(var(--foreground))',
                      }}
                      title={`${v.earlyDeaths} early ${
                        v.earlyDeaths === 1 ? 'death' : 'deaths'
                      } in ${v.pulls} ${v.pulls === 1 ? 'pull' : 'pulls'}`}
                    >
                      {v.rate.toFixed(2)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-foreground mt-2">
        Early deaths per pull. Lower is better; a falling row means someone is
        learning the fight. Switch someone off to leave them out of every widget
        here (raiders, avoidable damage, consumables).
        {data.nights.length > 10 && ' Showing the last 10 nights.'}
      </p>
    </div>
  );
};

/** Top causes, one row per night: how often each one ended a pull. */
export const CauseTrend = ({
  data,
  excluded,
  options,
  onToggle,
}: {
  data: Progression;
  excluded: string[];
  options: { name: string; count: number }[];
  onToggle: (cause: string) => void;
}) => {
  const [showAll, setShowAll] = React.useState(false);
  const included = data.causes.map((c) => c.name);
  const top = showAll ? included : included.slice(0, 8);
  const nights = data.nights.slice(-10);
  const pullsOf = (name: string) =>
    options.find((o) => o.name === name)?.count ?? 0;
  if (!top.length && !excluded.length) {
    return <p className="text-sm text-foreground">No wipes.</p>;
  }
  const max = Math.max(
    1,
    ...nights.flatMap((n) =>
      n.causes.filter((c) => top.includes(c.name)).map((c) => c.count),
    ),
  );

  return (
    <div className="overflow-x-auto">
      <table className="text-sm border-separate border-spacing-[2px]">
        <thead className="text-[13px] text-foreground">
          <tr>
            <th
              className="px-2 py-1.5 text-left font-medium"
              title="Switch a cause off to leave the pulls it ended out of every widget"
            >
              Counted
            </th>
            <th className="px-2 py-1.5 text-left font-medium">Cause</th>
            {nights.map((n) => (
              <th
                key={n.night}
                className="px-2 py-1.5 text-right font-medium whitespace-nowrap"
              >
                {shortNight(n.night)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {top.map((name) => (
            <tr key={name}>
              <td className="px-2 py-1">
                <MiniSwitch
                  checked
                  onChange={() => onToggle(name)}
                  label={`Leave out pulls ended by ${name}`}
                />
              </td>
              <td className="px-2 py-1 whitespace-nowrap max-w-[300px] truncate">
                <Ability name={name} />
              </td>
              {nights.map((n) => {
                const count = n.causes.find((c) => c.name === name)?.count ?? 0;
                const share = n.pulls ? Math.round((count / n.pulls) * 100) : 0;
                const strength = count / max;
                return (
                  <td
                    key={n.night}
                    className="px-2 py-1 text-right tabular-nums rounded-[3px] min-w-[52px]"
                    style={{
                      background: count
                        ? `hsl(var(--brand) / ${0.08 + strength * 0.4})`
                        : undefined,
                      color: count
                        ? 'hsl(var(--foreground-lighter))'
                        : 'hsl(var(--foreground))',
                    }}
                    title={`${count} of ${n.pulls} pulls (${share}%)`}
                  >
                    {count || '–'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {excluded.length > 0 && (
        <div className="flex flex-col gap-y-1 mt-2">
          {excluded.map((name) => (
            <div
              key={name}
              className="flex items-center gap-x-2 text-sm text-foreground px-2"
            >
              <MiniSwitch
                checked={false}
                onChange={() => onToggle(name)}
                label={`Include pulls ended by ${name}`}
              />
              <span className="line-through">{name}</span>
              <span className="text-xs text-foreground">
                left out ({pullsOf(name)}{' '}
                {pullsOf(name) === 1 ? 'pull' : 'pulls'})
              </span>
            </div>
          ))}
        </div>
      )}
      {included.length > 8 && (
        <Button
          size="xs"
          variant="ghost"
          className="mt-1"
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? 'Show the top 8' : `Show all ${included.length} causes`}
        </Button>
      )}
      <p className="text-xs text-foreground mt-2">
        Pulls ended by each cause, per night. A cause that fades out is a
        mechanic the raid has solved. Switch a cause off to leave its pulls out
        of every widget (e.g. a fluke raid wipe).
      </p>
    </div>
  );
};
