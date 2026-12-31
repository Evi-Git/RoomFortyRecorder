// [RoomFortyRecorder] Loot page: the Loot settings tab (lootEdit, wave 5).
// Edits the shared `loot/settings` document: tracked contents, seasons and
// their raid journal instance IDs (with names from GET /loot/table), and the
// RCLootCouncil response -> kind map (`responseKey`).
import React from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  SettingRow,
  SettingsSection,
  settingsButtonClass,
  settingsFieldClass,
  useScopedIds,
} from '../../components/SettingsCard/SettingsCard';
import { ErrorState, LoadingState } from '../../components/States/States';
import Switch from '../../components/Switch/Switch';
import { zonedDate, zoneOf, zonedParts } from '../../calendar/model';
import { hint12 } from '../../calendar/schedule/logic';
import { useCalendarConfig } from '../../calendar/useCalendar';
import { useLootContext } from '../context';
import SyncLine from '../SyncLine';
import OwnSims from './OwnSims';
import {
  CollabOp,
  CONTENT_LABEL,
  CONTENTS,
  DEFAULT_RESPONSES,
  KIND_LABEL,
  KINDS,
  LOOT_LIMITS,
  LootContent,
  LootKind,
  LootSeason,
  responseKey,
  seasonAt,
  seasonStartAt,
} from '../model';

const SEASON_ID_RE = /^s[a-z0-9]{2,20}$/;

const parseRaidIds = (raw: string): { ids: number[]; error?: string } => {
  const tokens = raw
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length > LOOT_LIMITS.raidsPerSeason) {
    return {
      ids: [],
      error: `At most ${LOOT_LIMITS.raidsPerSeason} raids per season`,
    };
  }
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const token of tokens) {
    const n = Number(token);
    if (!Number.isInteger(n) || n < 1 || n > 99999999) {
      return {
        ids: [],
        error: `"${token}" is not a valid journal instance ID`,
      };
    }
    if (seen.has(n)) {
      return { ids: [], error: `Duplicate raid ID ${n}` };
    }
    seen.add(n);
    ids.push(n);
  }
  return { ids };
};

const LootSettingsTab = () => {
  const { settings, table } = useLootContext();
  const sid = useScopedIds();
  // Season dates are read and written in the guild's time zone.
  const tz = zoneOf(useCalendarConfig().data);

  // Raid name lookup from GET /loot/table.
  const raidNameById = React.useMemo(() => {
    const map = new Map<number, string>();
    (table.table?.raids ?? []).forEach((r) => {
      if (r.name && r.name !== String(r.id)) map.set(r.id, r.name);
    });
    return map;
  }, [table.table]);

  const missingRaids = React.useMemo(
    () =>
      new Set(
        (table.table?.raids ?? []).filter((r) => r.missing).map((r) => r.id),
      ),
    [table.table],
  );

  const [openedAt] = React.useState(() => Date.now());
  const currentSeason = React.useMemo(
    () => seasonAt(settings.data, openedAt),
    [settings.data, openedAt],
  );

  const seasonsList = React.useMemo(
    () =>
      Object.entries(settings.data.seasons ?? {})
        .map(([id, s]) => ({ id, ...s }))
        .sort((a, b) => b.startAt - a.startAt),
    [settings.data.seasons],
  );

  // Add / edit season form state.
  const [editingSeasonId, setEditingSeasonId] = React.useState<string | null>(
    null,
  );
  const [seasonId, setSeasonId] = React.useState('');
  const [seasonLabel, setSeasonLabel] = React.useState('');
  const [seasonDate, setSeasonDate] = React.useState(() =>
    zonedDate(openedAt, tz),
  );
  const [seasonRaids, setSeasonRaids] = React.useState('');
  const [seasonError, setSeasonError] = React.useState<string | null>(null);

  // What Save would store as the start, said in guild time under the date.
  const formStartAt = seasonStartAt(
    seasonDate,
    tz,
    settings.data.seasons?.[(editingSeasonId ?? seasonId).trim().toLowerCase()]
      ?.startAt,
    openedAt,
  );
  let startNote = '';
  if (Number.isFinite(formStartAt)) {
    const { h, mi } = zonedParts(formStartAt, tz);
    const time = `${hint12(`${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`)} guild time`;
    // 15:00 UTC is the reset; an unchanged older season may start elsewhere.
    startNote =
      new Date(formStartAt).getUTCHours() === 15
        ? `The season starts at that day's reset, ${time}.`
        : `This season starts at ${time}, as saved.`;
  }
  const [confirmDeleteSeasonId, setConfirmDeleteSeasonId] = React.useState<
    string | null
  >(null);

  // Add response mapping state.
  const [newRespText, setNewRespText] = React.useState('');
  const [newRespKind, setNewRespKind] = React.useState<LootKind>('upgrade');
  const [respError, setRespError] = React.useState<string | null>(null);

  const toggleContent = (content: LootContent, checked: boolean) => {
    settings.send([{ op: 'set', path: ['contents', content], value: checked }]);
  };

  const resetSeasonForm = () => {
    setEditingSeasonId(null);
    setSeasonId('');
    setSeasonLabel('');
    setSeasonDate(zonedDate(openedAt, tz));
    setSeasonRaids('');
    setSeasonError(null);
  };

  const loadSeasonForEdit = (s: LootSeason & { id: string }) => {
    setEditingSeasonId(s.id);
    setSeasonId(s.id);
    setSeasonLabel(s.label);
    setSeasonDate(zonedDate(s.startAt, tz));
    setSeasonRaids(s.raids.join(', '));
    setSeasonError(null);
  };

  const saveSeason = (event: React.FormEvent) => {
    event.preventDefault();
    const id = (editingSeasonId ?? seasonId).trim().toLowerCase();
    if (!SEASON_ID_RE.test(id)) {
      setSeasonError(
        'Season ID must start with "s" followed by 2 to 20 lowercase letters or digits (e.g. smid2)',
      );
      return;
    }
    const label = seasonLabel.trim();
    if (!label || label.length > LOOT_LIMITS.label) {
      setSeasonError(`Label must be 1 to ${LOOT_LIMITS.label} characters`);
      return;
    }
    const startAt = seasonStartAt(
      seasonDate,
      tz,
      settings.data.seasons?.[id]?.startAt,
    );
    if (!Number.isFinite(startAt) || startAt < 0) {
      setSeasonError('Pick a valid start date');
      return;
    }
    const parsed = parseRaidIds(seasonRaids);
    if (parsed.error) {
      setSeasonError(parsed.error);
      return;
    }
    const exists = Object.prototype.hasOwnProperty.call(
      settings.data.seasons ?? {},
      id,
    );
    if (!exists && seasonsList.length >= LOOT_LIMITS.seasons) {
      setSeasonError(`At most ${LOOT_LIMITS.seasons} seasons are allowed`);
      return;
    }
    setSeasonError(null);
    settings.send([
      {
        op: 'set',
        path: ['seasons', id],
        value: { label, startAt, raids: parsed.ids },
      },
    ]);
    resetSeasonForm();
  };

  const deleteSeason = (id: string) => {
    settings.send([{ op: 'del', path: ['seasons', id] }]);
    setConfirmDeleteSeasonId(null);
    if (editingSeasonId === id) resetSeasonForm();
  };

  const responseEntries = React.useMemo(
    () =>
      Object.entries(settings.data.responses ?? {}).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    [settings.data.responses],
  );

  const previewRespKey = responseKey(newRespText);

  const addResponse = (event: React.FormEvent) => {
    event.preventDefault();
    const key = responseKey(newRespText);
    if (!key) {
      setRespError('Enter an RCLootCouncil response label (letters or digits)');
      return;
    }
    const exists = Object.prototype.hasOwnProperty.call(
      settings.data.responses ?? {},
      key,
    );
    if (!exists && responseEntries.length >= LOOT_LIMITS.responses) {
      setRespError(`At most ${LOOT_LIMITS.responses} response mappings`);
      return;
    }
    setRespError(null);
    settings.send([
      { op: 'set', path: ['responses', key], value: newRespKind },
    ]);
    setNewRespText('');
  };

  const updateResponseKind = (key: string, kind: LootKind) => {
    settings.send([{ op: 'set', path: ['responses', key], value: kind }]);
  };

  const removeResponse = (key: string) => {
    settings.send([{ op: 'del', path: ['responses', key] }]);
  };

  const resetResponses = () => {
    const ops: CollabOp[] = [];
    Object.keys(settings.data.responses ?? {}).forEach((k) => {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_RESPONSES, k)) {
        ops.push({ op: 'del', path: ['responses', k] });
      }
    });
    Object.entries(DEFAULT_RESPONSES).forEach(([k, kind]) => {
      ops.push({ op: 'set', path: ['responses', k], value: kind });
    });
    if (ops.length > 0) settings.send(ops);
  };

  // Without the document these would be the built-in defaults, and a change
  // would go nowhere.
  if (settings.status === 'failed') {
    return (
      <ErrorState
        error={settings.error ?? ''}
        what="Couldn't load Loot settings"
        onRetry={settings.reload}
      />
    );
  }
  if (settings.status === 'loading') {
    return <LoadingState label="Loading Loot settings…" />;
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <SyncLine doc={settings} />
      <SettingsSection title="Tracked sim contents">
        {CONTENTS.map((content) => (
          <SettingRow
            key={content}
            label={CONTENT_LABEL[content]}
            help={
              content === 'mplus'
                ? 'Track Mythic+ droptimizer / QE Live dungeon sims and show "M+ covers it" badges on raid drops.'
                : `Track ${CONTENT_LABEL[content]} droptimizer sims in My wishlist and the Team overview.`
            }
            htmlFor={sid(`content-${content}`)}
          >
            <Switch
              id={sid(`content-${content}`)}
              checked={settings.data.contents[content] !== false}
              onCheckedChange={(checked) => toggleContent(content, checked)}
            />
          </SettingRow>
        ))}
      </SettingsSection>

      <OwnSims />

      <SettingsSection title="Seasons & raids">
        <SettingRow
          label="Loot table raids"
          help="The current season is the latest one whose start date has passed. Raids use Blizzard journal instance IDs in order."
          aside={
            table.table?.pending ? (
              <span className="text-xs text-brand">
                Loading {table.table.pending} pending…
              </span>
            ) : null
          }
        >
          <div className="flex flex-col items-end gap-1">
            <Button
              variant="outline"
              size="sm"
              className={settingsButtonClass}
              onClick={() => table.reload(true)}
            >
              <RotateCcw size={13} className="mr-1.5" />
              Refresh loot table
            </Button>
            {table.error && (
              <p role="alert" className="m-0 text-xs text-error-text">
                {table.table
                  ? "Couldn't refresh the loot table"
                  : "Couldn't load the loot table"}
                : {table.error}
              </p>
            )}
          </div>
        </SettingRow>

        {seasonsList.length > 0 && (
          <div className="divide-y divide-panel-line">
            {seasonsList.map((s) => {
              const isCurrent = currentSeason?.id === s.id;
              return (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground-lighter">
                        {s.label}
                      </span>
                      <code className="rounded bg-walnut px-1.5 py-0.5 text-[11px] text-foreground">
                        {s.id}
                      </code>
                      {isCurrent && (
                        <span className="rounded border border-brand/50 bg-brand/15 px-1.5 py-0.5 text-[11px] font-medium text-brand">
                          Current
                        </span>
                      )}
                      <span className="text-xs text-foreground">
                        Starts {zonedDate(s.startAt, tz)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-xs text-foreground">
                      {s.raids.length === 0 ? (
                        <span>Uses guild raid zone default</span>
                      ) : (
                        s.raids.map((rid) => (
                          <span
                            key={rid}
                            className="rounded border border-panel-line bg-panel-deep px-2 py-0.5 text-foreground-lighter"
                          >
                            {raidNameById.get(rid)
                              ? `${raidNameById.get(rid)} (${rid})`
                              : `Instance #${rid}`}
                            {missingRaids.has(rid) && (
                              <span className="text-error-text">
                                {' '}
                                not found in the journal
                              </span>
                            )}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {confirmDeleteSeasonId === s.id ? (
                      <>
                        <span className="text-xs text-foreground">Remove?</span>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => deleteSeason(s.id)}
                          className="text-error-text hover:text-error-text"
                        >
                          Yes
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setConfirmDeleteSeasonId(null)}
                        >
                          No
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => loadSeasonForEdit(s)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-label={`Remove ${s.label}`}
                          onClick={() => setConfirmDeleteSeasonId(s.id)}
                          className="text-foreground hover:text-error-text"
                        >
                          <Trash2 size={13} />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <SettingRow
          label={
            editingSeasonId
              ? `Edit season ${editingSeasonId}`
              : 'Add or update a season'
          }
          help="Enter a season ID (e.g. smid2), label, start date and comma-separated journal instance IDs (e.g. 1320, 1317, 1324)."
          stacked
        >
          <form
            onSubmit={saveSeason}
            className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-12"
          >
            <input
              aria-label="Season ID"
              id={sid('season-id')}
              value={seasonId}
              disabled={editingSeasonId !== null}
              onChange={(e) => setSeasonId(e.target.value)}
              placeholder="smid2"
              className={`${settingsFieldClass} border px-2.5 text-sm text-foreground-lighter placeholder:text-foreground disabled:text-foreground sm:col-span-2`}
            />
            <input
              aria-label="Season label"
              id={sid('season-label')}
              value={seasonLabel}
              onChange={(e) => setSeasonLabel(e.target.value)}
              placeholder="Midnight S2"
              className={`${settingsFieldClass} border px-2.5 text-sm text-foreground-lighter placeholder:text-foreground sm:col-span-3`}
            />
            <input
              aria-label="Season start date"
              id={sid('season-date')}
              type="date"
              value={seasonDate}
              onChange={(e) => setSeasonDate(e.target.value)}
              className={`${settingsFieldClass} border px-2.5 text-sm text-foreground-lighter sm:col-span-3`}
            />
            <input
              aria-label="Raid journal instance IDs"
              id={sid('season-raids')}
              value={seasonRaids}
              onChange={(e) => setSeasonRaids(e.target.value)}
              placeholder="1320, 1317, 1324"
              className={`${settingsFieldClass} border px-2.5 text-sm text-foreground-lighter placeholder:text-foreground sm:col-span-4`}
            />
            {startNote && (
              <p className="col-span-full m-0 text-xs text-foreground">
                {startNote}
              </p>
            )}
            <div className="col-span-full flex items-center gap-1.5">
              <Button type="submit" size="sm" className="h-9">
                Save
              </Button>
              {editingSeasonId !== null && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9"
                  onClick={resetSeasonForm}
                >
                  Cancel
                </Button>
              )}
            </div>
            {seasonError && (
              <p
                role="alert"
                className="col-span-full m-0 text-xs text-error-text"
              >
                {seasonError}
              </p>
            )}
          </form>
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="RCLootCouncil response map">
        <SettingRow
          label="Response button → ledger kind"
          help="System IDs (BONUSROLL, PL, PASS, AUTOPASS, NOTHING, WAIT) are always mapped automatically; custom button labels match by normalized key."
        >
          <Button
            variant="outline"
            size="sm"
            className={settingsButtonClass}
            onClick={resetResponses}
          >
            <RotateCcw size={13} className="mr-1.5" />
            Reset defaults
          </Button>
        </SettingRow>

        <SettingRow
          label="Add response mapping"
          help={
            previewRespKey
              ? `Normalized key: ${previewRespKey}`
              : 'Type an RCLC response label (e.g. "OS/M+") to preview its normalized key.'
          }
          stacked
        >
          <form
            onSubmit={addResponse}
            className="flex w-full flex-wrap items-center gap-2"
          >
            <input
              aria-label="Response label"
              id={sid('resp-text')}
              value={newRespText}
              onChange={(e) => setNewRespText(e.target.value)}
              placeholder="e.g. OS/M+"
              className={`${settingsFieldClass} min-w-[200px] flex-1 border px-2.5 text-sm text-foreground-lighter placeholder:text-foreground`}
            />
            <select
              aria-label="Mapped ledger kind"
              id={sid('resp-kind')}
              value={newRespKind}
              onChange={(e) => setNewRespKind(e.target.value as LootKind)}
              className={`${settingsFieldClass} border px-2.5 text-sm text-foreground-lighter`}
            >
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
            <Button type="submit" size="sm" className="h-9 gap-1.5">
              <Plus size={13} />
              Add
            </Button>
            {respError && (
              <p role="alert" className="m-0 w-full text-xs text-error-text">
                {respError}
              </p>
            )}
          </form>
        </SettingRow>

        <div className="divide-y divide-panel-line">
          {responseEntries.map(([key, kind]) => (
            <div
              key={key}
              className="flex items-center justify-between gap-3 px-[18px] py-2.5"
            >
              <code className="text-xs text-foreground-lighter">{key}</code>
              <div className="flex items-center gap-2">
                <select
                  aria-label={`Kind for ${key}`}
                  value={kind}
                  onChange={(e) =>
                    updateResponseKind(key, e.target.value as LootKind)
                  }
                  className="h-8 rounded-md border border-panel-line bg-walnut px-2 text-xs text-foreground-lighter focus:border-brand focus:outline-none"
                >
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={`Delete mapping ${key}`}
                  onClick={() => removeResponse(key)}
                  className="rounded p-1 text-foreground transition-colors hover:bg-panel-raised hover:text-error-text"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </SettingsSection>
    </div>
  );
};

export default LootSettingsTab;
