// [RoomFortyRecorder] Loot settings: our own sims (the weekly run, raiders
// simming, and item levels), or how to switch them on.
import React from 'react';
import {
  SettingRow,
  SettingsSection,
  settingsFieldClass,
  useScopedIds,
} from '../../components/SettingsCard/SettingsCard';
import Switch from '../../components/Switch/Switch';
import { subscribeLive } from '../../liveEvents';
import { getSims } from '../api';
import { useLootContext } from '../context';
import { isOldSim, LootTableRaid, SimContent, SimLevels } from '../model';
import {
  isSimsV2,
  pastedBossLevels,
  SimsByCid,
  UNREACHABLE_NOTE,
} from '../sims/derive';
import { useSimQueue } from '../sims/useSimQueue';

/** Where each content's levels are kept, and what they are called. */
const LEVEL_SETS = {
  'raid-myth': { key: 'simLevels', name: 'Mythic' },
  'raid-heroic': { key: 'simLevelsHeroic', name: 'Heroic' },
} as const;

type FieldProps = {
  label: string;
  /** What the field is called for screen readers, before the label. */
  aria?: string;
  value: number | undefined;
  placeholder?: string;
  /** Said beside the label: what the pasted sims say when it isn't used. */
  note?: string;
  onSave: (value: number | undefined) => void;
};

/** An item level, saved on leaving the field. Empty removes it. */
const LevelField = ({
  label,
  aria = 'Item level',
  value,
  placeholder,
  note,
  onSave,
}: FieldProps) => {
  const [bad, setBad] = React.useState(false);
  return (
    <div>
      <label className="flex items-center justify-between gap-2 text-xs text-foreground">
        <span>{label}</span>
        <input
          // A change by someone else replaces what is shown.
          key={value ?? ''}
          aria-label={`${aria}, ${label}`}
          aria-invalid={bad}
          inputMode="numeric"
          defaultValue={value ?? ''}
          placeholder={placeholder}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e) => {
            const text = e.currentTarget.value.trim();
            const next = text === '' ? undefined : Number(text);
            const wrong =
              next !== undefined &&
              !(Number.isInteger(next) && next >= 1 && next <= 2000);
            setBad(wrong);
            if (!wrong && next !== value) onSave(next);
          }}
          className={`${settingsFieldClass} w-36 border px-2.5 text-sm text-foreground-lighter placeholder:text-foreground`}
        />
      </label>
      {bad && (
        <p role="alert" className="m-0 text-right text-xs text-error-text">
          Enter a whole number from 1 to 2000
        </p>
      )}
      {note && <p className="m-0 text-right text-xs text-foreground">{note}</p>}
    </div>
  );
};

const OwnSims = () => {
  const { settings, table, me, active } = useLootContext();
  const sid = useScopedIds();
  const { answer, unreachable } = useSimQueue(me.lootEdit, active);
  const [sims, setSims] = React.useState<SimsByCid | null>(null);
  const [now] = React.useState(() => Date.now());

  const on = answer?.available === true;
  React.useEffect(() => {
    if (!on) return undefined;
    const load = () =>
      getSims()
        .then((r) => r.ok && setSims(r.data.sims ?? {}))
        .catch(() => {});
    load();
    return subscribeLive(({ event }) => {
      if (event === 'lootSims' || event === 'resync') load();
    });
  }, [on]);

  if (unreachable) {
    return (
      <SettingsSection title="Our sims">
        <SettingRow label={UNREACHABLE_NOTE} />
      </SettingsSection>
    );
  }
  if (!answer) return null;
  if (!answer.available) {
    return (
      <SettingsSection title="Our sims">
        <SettingRow
          label="Our own sims are off"
          help={
            answer.old
              ? 'The guild server needs an update first. Ask the owner to run the server update.'
              : 'The guild server can run SimulationCraft itself. To switch it on, see docs/GuildCloudServer.md, "Our own sims".'
          }
        />
      </SettingsSection>
    );
  }

  const raids = table.table?.raids ?? [];
  const v2 = isSimsV2(answer);

  const levelRow = (content: SimContent) => {
    const { key, name } = LEVEL_SETS[content];
    const levels = settings.data[key] ?? {};
    const pasted = pastedBossLevels(
      sims ?? {},
      raids,
      (at) => isOldSim(settings.data, at, now),
      content,
    );
    const missing = sims
      ? raids.flatMap((raid) =>
          raid.bosses
            .filter(
              (boss) =>
                !pasted[boss.journalId] &&
                !levels[raid.id]?.bosses?.[boss.journalId] &&
                !levels[raid.id]?.ilvl,
            )
            .map((boss) => boss.name),
        )
      : [];
    // The Mythic fields keep their names.
    const aria = content === 'raid-myth' ? undefined : `${name} item level`;

    const save = (raid: LootTableRaid, next: SimLevels) => {
      const path = [key, String(raid.id)];
      const bosses = Object.keys(next.bosses ?? {}).length
        ? next.bosses
        : undefined;
      const value = {
        ...(next.ilvl ? { ilvl: next.ilvl } : {}),
        ...(bosses ? { bosses } : {}),
      };
      settings.send([
        Object.keys(value).length
          ? { op: 'set', path, value }
          : { op: 'del', path },
      ]);
    };

    return (
      <SettingRow
        label={`${name} item levels`}
        help="Pasted Raidbots sims of a raid set these by themselves. A level you enter for a boss wins over theirs; the one for the whole raid fills the gaps."
        stacked
      >
        <div className="flex w-full flex-col gap-3">
          {missing.length > 0 && (
            <p className="m-0 text-xs text-warning">
              {`No ${name} item level yet for: ${missing.join(', ')}. These are not simmed${content === 'raid-myth' ? '' : ` on ${name}`}.`}
            </p>
          )}
          {raids.map((raid) => {
            const mine: SimLevels = levels[raid.id] ?? {};
            return (
              <fieldset
                key={raid.id}
                className="m-0 grid grid-cols-1 gap-x-6 gap-y-1.5 border-0 p-0 sm:grid-cols-2"
              >
                <legend className="mb-1.5 text-sm font-medium text-foreground-lighter">
                  {raid.name}
                </legend>
                <LevelField
                  label={`All of ${raid.name}`}
                  aria={aria}
                  value={mine.ilvl}
                  onSave={(ilvl) => save(raid, { ...mine, ilvl })}
                />
                {raid.bosses.map((boss) => {
                  const bosses = { ...mine.bosses };
                  const fromSims = pasted[boss.journalId];
                  const typed = bosses[boss.journalId];
                  return (
                    <LevelField
                      key={boss.journalId}
                      label={boss.name}
                      aria={aria}
                      value={bosses[boss.journalId]}
                      placeholder={
                        fromSims && !typed ? `${fromSims} from sims` : undefined
                      }
                      note={
                        fromSims && typed
                          ? `${fromSims} from sims; your ${typed} counts`
                          : undefined
                      }
                      onSave={(ilvl) => {
                        if (ilvl === undefined) delete bosses[boss.journalId];
                        else bosses[boss.journalId] = ilvl;
                        save(raid, { ...mine, bosses });
                      }}
                    />
                  );
                })}
              </fieldset>
            );
          })}
        </div>
      </SettingRow>
    );
  };

  return (
    <SettingsSection title="Our sims">
      <SettingRow
        label="Weekly run"
        help="On Tuesdays after the reset, sim every main that has no sim or changed gear. The first run is the Tuesday after you switch it on."
        htmlFor={sid('sim-weekly')}
      >
        <Switch
          id={sid('sim-weekly')}
          checked={settings.data.sims?.weekly === true}
          onCheckedChange={(value) =>
            settings.send([{ op: 'set', path: ['sims', 'weekly'], value }])
          }
        />
      </SettingRow>
      {v2 && (
        <SettingRow
          label="Raiders can sim themselves"
          help="From My wishlist, their own characters only: 3 waiting and 6 a day, and never around raid time."
          htmlFor={sid('sim-raiders')}
        >
          <Switch
            id={sid('sim-raiders')}
            checked={settings.data.sims?.raiders === true}
            onCheckedChange={(value) =>
              settings.send([{ op: 'set', path: ['sims', 'raiders'], value }])
            }
          />
        </SettingRow>
      )}
      {levelRow('raid-myth')}
      {v2 &&
        settings.data.contents['raid-heroic'] !== false &&
        levelRow('raid-heroic')}
    </SettingsSection>
  );
};

export default OwnSims;
