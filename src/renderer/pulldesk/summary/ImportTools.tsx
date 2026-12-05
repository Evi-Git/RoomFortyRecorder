import { dateTime, shortDate, timeOfDay, weekdayShort } from 'renderer/clock';
import { fileSize } from '../../format';
import React from 'react';
import { usePermissions } from '../../usePermissions';
import { Button } from '../../components/Button/Button';
import { SimpleSelect } from '../../components/Select/SimpleSelect';
import { call } from '../api';
import { difficultyOf } from '../format';

type ImportResult = {
  code: string;
  title?: string;
  bosses?: string[];
  added?: number;
  filled?: number;
  skipped?: number;
  error?: string;
};

/**
 * Backfill pulls the app didn't capture from Warcraft Logs report links.
 * Imported pulls get boss %, result, roster and deaths (for wipe causes and
 * early deaths); the cooldown plan, avoidable hits and defensives need the
 * app's own log.
 */
type TierZone = {
  zoneId: number;
  zoneName: string;
  codes: string[];
  first: number;
  last: number;
};
type TierJob = {
  running: boolean;
  total: number;
  done: number;
  added: number;
  skipped: number;
  errors: string[];
  finishedAt: number | null;
};
type WclGuild = { name: string; realm: string; region: string };

/**
 * Import every report the guild has on Warcraft Logs for chosen raid zones
 * (a whole tier), in the background. Pulls already here are skipped.
 */
const TierImport = ({ onImported }: { onImported: () => void }) => {
  const [guild, setGuild] = React.useState<WclGuild | null>(null);
  const [job, setJob] = React.useState<TierJob | null>(null);
  const [zones, setZones] = React.useState<TierZone[] | null>(null);
  const [picked, setPicked] = React.useState<number[]>([]);
  const [months, setMonths] = React.useState(4);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [poll, setPoll] = React.useState(0);
  const wasRunning = React.useRef(false);
  const importedRef = React.useRef(onImported);
  React.useEffect(() => {
    importedRef.current = onImported;
  }, [onImported]);

  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    call<{ guild: WclGuild; job: TierJob }>({ action: 'importGuild' }).then(
      (response) => {
        if (cancelled || !response.ok) return;
        setGuild((current) => current ?? response.data.guild);
        setJob(response.data.job);
        if (response.data.job.running) {
          wasRunning.current = true;
          timer = setTimeout(() => setPoll((n) => n + 1), 3000);
        } else if (wasRunning.current) {
          wasRunning.current = false;
          if (response.data.job.added > 0) importedRef.current();
        }
      },
    );
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [poll]);

  const scan = async () => {
    if (!guild) return;
    setBusy(true);
    setError('');
    const response = await call<{ zones: TierZone[] }>({
      action: 'importScan',
      ...guild,
      months,
    });
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setZones(response.data.zones);
    // Pre-pick zones raided in the last 60 days: the current tier.
    const recent = Date.now() - 60 * 86400000;
    setPicked(
      response.data.zones.filter((z) => z.last >= recent).map((z) => z.zoneId),
    );
  };

  const start = async () => {
    const codes = (zones ?? [])
      .filter((z) => picked.includes(z.zoneId))
      .flatMap((z) => z.codes);
    setBusy(true);
    setError('');
    const response = await call<{ job: TierJob }>({
      action: 'importTier',
      codes,
    });
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setJob(response.data.job);
    setPoll((n) => n + 1);
  };

  const field =
    'h-8 rounded-md bg-panel-deep px-2 text-sm text-foreground-lighter border border-panel-line';
  const pickedReports = (zones ?? [])
    .filter((z) => picked.includes(z.zoneId))
    .reduce((n, z) => n + z.codes.length, 0);

  return (
    <div className="flex flex-col gap-y-2 border-t border-panel-line pt-3 mt-1">
      <h4 className="text-sm font-semibold text-foreground-lighter">
        Import a whole tier
      </h4>
      <p className="text-xs text-foreground m-0">
        Finds every report your guild posted on Warcraft Logs, grouped by raid,
        and imports the raids you pick. It runs on the server, so you can leave
        this page.
      </p>
      {guild && (
        <div className="flex items-center gap-2 flex-wrap">
          <input
            aria-label="Guild name"
            className={`${field} w-40`}
            value={guild.name}
            onChange={(e) => setGuild({ ...guild, name: e.target.value })}
            placeholder="Guild"
          />
          <input
            aria-label="Realm"
            className={`${field} w-40`}
            value={guild.realm}
            onChange={(e) => setGuild({ ...guild, realm: e.target.value })}
            placeholder="Realm"
          />
          <SimpleSelect
            aria-label="Region"
            className="w-24"
            value={guild.region}
            onChange={(v) => setGuild({ ...guild, region: v })}
            options={['us', 'eu', 'kr', 'tw'].map((r) => ({
              value: r,
              label: r.toUpperCase(),
            }))}
          />
          <SimpleSelect
            aria-label="How far back"
            value={String(months)}
            onChange={(v) => setMonths(Number(v))}
            options={[2, 4, 6, 12].map((m) => ({
              value: String(m),
              label: `Last ${m} months`,
            }))}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={scan}
            disabled={busy || !guild.name.trim() || !guild.realm.trim()}
          >
            {busy && !zones ? 'Looking…' : 'Find our reports'}
          </Button>
        </div>
      )}
      {zones && zones.length === 0 && (
        <p className="text-sm text-foreground">
          No reports in that time. Check the realm, or look further back.
        </p>
      )}
      {zones && zones.length > 0 && (
        <div className="flex flex-col gap-y-1">
          {zones.map((z) => (
            <label
              key={z.zoneId}
              className="flex items-center gap-x-2 text-sm cursor-pointer"
            >
              <input
                type="checkbox"
                checked={picked.includes(z.zoneId)}
                onChange={() =>
                  setPicked((list) =>
                    list.includes(z.zoneId)
                      ? list.filter((id) => id !== z.zoneId)
                      : [...list, z.zoneId],
                  )
                }
                className="w-4 h-4 accent-[hsl(var(--brand))]"
              />
              <span className="text-foreground-lighter">{z.zoneName}</span>
              <span className="text-xs text-foreground">
                {z.codes.length} {z.codes.length === 1 ? 'report' : 'reports'} ·{' '}
                {shortDate(z.first)} – {shortDate(z.last)}
              </span>
            </label>
          ))}
          <div>
            <Button
              size="sm"
              onClick={start}
              disabled={busy || !pickedReports || Boolean(job?.running)}
            >
              Import {pickedReports}{' '}
              {pickedReports === 1 ? 'report' : 'reports'}
            </Button>
          </div>
        </div>
      )}
      {job && (job.running || job.finishedAt) && (
        <div className="flex flex-col gap-y-1">
          <div className="h-1.5 rounded bg-panel-line overflow-hidden max-w-[420px]">
            <div
              className="h-1.5 bg-brand"
              style={{
                width: `${job.total ? (job.done / job.total) * 100 : 0}%`,
              }}
            />
          </div>
          <span className="text-xs text-foreground">
            {job.running
              ? `Importing… ${job.done} of ${job.total} reports · ${job.added} pulls added so far`
              : `Done: ${job.added} pulls added, ${job.skipped} already here, from ${job.total} reports.`}
            {job.errors.length ? ` ${job.errors.length} reports failed.` : ''}
          </span>
          {!job.running && job.errors.length > 0 && (
            <ul className="text-xs text-red-400 m-0 pl-4">
              {job.errors.slice(0, 5).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  );
};

export const ImportFromLogs = ({ onImported }: { onImported: () => void }) => {
  // The whole-tier import is the owner's (the server checks too).
  const permissions = usePermissions();
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [results, setResults] = React.useState<ImportResult[] | null>(null);

  const run = async () => {
    setBusy(true);
    setError('');
    setResults(null);
    const reports = text
      .split(/[\s,]+/)
      .map((v) => v.trim())
      .filter(Boolean);
    const response = await call<{ results: ImportResult[] }>({
      action: 'importWcl',
      reports,
    });
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setResults(response.data.results);
    if (
      response.data.results.some((r) => (r.added ?? 0) + (r.filled ?? 0) > 0)
    ) {
      onImported();
    }
  };

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Import from Warcraft Logs
      </Button>
    );
  }

  return (
    <div className="w-full rounded-lg border border-panel-line bg-panel p-4 flex flex-col gap-y-2">
      <div className="flex items-center">
        <h3 className="font-display text-base text-foreground-lighter">
          Import pulls from Warcraft Logs
        </h3>
        <Button
          size="xs"
          variant="ghost"
          className="ml-auto"
          onClick={() => setOpen(false)}
        >
          Close
        </Button>
      </div>
      <p className="text-xs text-foreground">
        For pulls the app didn&apos;t capture. Paste report links (one per line,
        up to 10). Tracked-difficulty boss pulls are added with their boss %,
        deaths and wipe causes; pulls already here are skipped. The cooldown
        plan, avoidable hits and defensives need the app&apos;s own log, so they
        stay empty for imported pulls.
      </p>
      <textarea
        className="w-full min-h-[72px] rounded-md bg-panel-deep px-2 py-1.5 text-sm text-foreground-lighter border border-panel-line"
        placeholder="https://www.warcraftlogs.com/reports/..."
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex items-center gap-x-2">
        <Button size="sm" onClick={run} disabled={busy || !text.trim()}>
          {busy ? 'Importing…' : 'Import'}
        </Button>
        {busy && (
          <span className="text-xs text-foreground">
            Can take a minute for a long night.
          </span>
        )}
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      {results && (
        <ul className="text-sm flex flex-col gap-y-1">
          {results.map((r) => (
            <li key={r.code}>
              {r.error ? (
                <span className="text-red-400">
                  {r.code}: {r.error}
                </span>
              ) : (
                <span>
                  <span className="text-foreground-lighter">
                    {r.title || r.code}
                  </span>
                  {': '}
                  {(r.added ?? 0) + (r.filled ?? 0)} pulls added
                  {r.skipped ? `, ${r.skipped} already here` : ''}
                  {r.bosses?.length
                    ? ` (${r.bosses.join(', ')})`
                    : ' (no tracked boss pulls)'}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {permissions?.owner && !permissions.viewAs && (
        <TierImport onImported={onImported} />
      )}
    </div>
  );
};

type LogFile = { name: string; size: number; modified: number };
type LogBoss = {
  encounterId: number;
  encounterName: string;
  difficultyId: number;
  pulls: number;
  kills: number;
  firstAt: number;
  lastAt: number;
};
type BackfillStatus = {
  running: boolean;
  auto?: boolean;
  lastAuto?: { at: number; uploaded: number; files: number } | null;
  file: string;
  found: number;
  uploaded: number;
  alreadyThere: number;
  skipped: number;
  failed: number;
  error: string;
  finishedAt: number | null;
};

export type BossPercentHint = {
  encounterId: number;
  difficultyId: number;
  start: number;
  bossPercent: number;
};

const DIFFICULTY_KEYS: Record<number, string> = {
  14: 'normal',
  15: 'heroic',
  16: 'mythic',
  17: 'lfr',
  233: 'mythic',
};

/**
 * Send pulls from a saved combat log: for nights nobody had "Send my pull
 * logs" on. Full reports (cooldown plan, avoidable hits, defensives), placed
 * by their real start time; pulls the server already has are skipped.
 */
export const UploadFromLog = ({
  hints,
  tracked,
  onUploaded,
}: {
  hints: BossPercentHint[];
  tracked: string[];
  onUploaded: () => void;
}) => {
  const [open, setOpen] = React.useState(false);
  const [files, setFiles] = React.useState<LogFile[] | null>(null);
  const [file, setFile] = React.useState('');
  const [bosses, setBosses] = React.useState<LogBoss[] | null>(null);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [scanning, setScanning] = React.useState(false);
  const [status, setStatus] = React.useState<BackfillStatus | null>(null);
  const [error, setError] = React.useState('');

  const isTracked = (difficultyId: number) =>
    !tracked.length || tracked.includes(DIFFICULTY_KEYS[difficultyId]);
  const key = (b: LogBoss) => `${b.encounterId}:${b.difficultyId}`;

  React.useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    call<BackfillStatus>({ action: 'backfillStatus' }).then((response) => {
      if (
        !cancelled &&
        response.ok &&
        (response.data.running || response.data.lastAuto)
      ) {
        setStatus(response.data);
      }
    });
    call<LogFile[]>({ action: 'logFiles' }).then((response) => {
      if (cancelled) return;
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setFiles(response.data);
      setFile((current) => current || response.data[0]?.name || '');
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Follow a running upload.
  React.useEffect(() => {
    if (!status?.running) return undefined;
    let cancelled = false;
    const timer = setInterval(() => {
      call<BackfillStatus>({ action: 'backfillStatus' }).then((response) => {
        if (cancelled || !response.ok) return;
        setStatus(response.data);
        if (!response.data.running) onUploaded();
      });
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [status?.running, onUploaded]);

  const scan = async () => {
    setScanning(true);
    setError('');
    setBosses(null);
    setStatus(null);
    const response = await call<LogBoss[]>({ action: 'scanLog', file });
    setScanning(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setBosses(response.data);
    setPicked(response.data.filter((b) => isTracked(b.difficultyId)).map(key));
  };

  const upload = async () => {
    setError('');
    const response = await call<BackfillStatus>({
      action: 'backfillLog',
      file,
      bosses: picked,
      hints,
    });
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setStatus(response.data);
  };

  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        Upload from combat log
      </Button>
    );
  }

  return (
    <div className="w-full rounded-lg border border-panel-line bg-panel p-4 flex flex-col gap-y-2">
      <div className="flex items-center">
        <h3 className="font-display text-base text-foreground-lighter">
          Upload pulls from your combat log
        </h3>
        <Button
          size="xs"
          variant="ghost"
          className="ml-auto"
          onClick={() => setOpen(false)}
        >
          Close
        </Button>
      </div>
      <p className="text-xs text-foreground">
        The app does this by itself: with &quot;Send my Logs&quot; on, it checks
        your finished combat logs from the last week every half hour and sends
        any pulls the server doesn&apos;t have. Use this to send a specific file
        now: pick it, scan, and upload. Each pull gets the full report at its
        real time; pulls the server already has are skipped. Boss % comes from
        your recordings where there is one.
      </p>
      {status?.lastAuto && !status.running && (
        <p className="text-xs text-foreground">
          Last automatic check {timeOfDay(status.lastAuto.at)}:{' '}
          {status.lastAuto.uploaded}{' '}
          {status.lastAuto.uploaded === 1 ? 'pull' : 'pulls'} sent.
        </p>
      )}

      {files && !files.length && (
        <p className="text-sm text-foreground">
          No combat log files in your retail Logs folder.
        </p>
      )}
      {files && files.length > 0 && (
        <div className="flex items-center gap-x-2 flex-wrap">
          <SimpleSelect
            aria-label="Combat log file"
            className="max-w-full"
            value={file}
            onChange={(v) => {
              setFile(v);
              setBosses(null);
              setStatus(null);
            }}
            options={files.map((f) => ({
              value: f.name,
              label: `${weekdayShort(f.modified)} ${dateTime(f.modified)} · ${fileSize(f.size)} · ${f.name}`,
            }))}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={scan}
            disabled={!file || scanning || Boolean(status?.running)}
          >
            {scanning ? 'Scanning…' : 'Scan'}
          </Button>
          {scanning && (
            <span className="text-xs text-foreground">
              A full raid night takes a minute or so.
            </span>
          )}
        </div>
      )}

      {bosses && !bosses.length && (
        <p className="text-sm text-foreground">No raid pulls in that log.</p>
      )}
      {bosses && bosses.length > 0 && (
        <div className="flex flex-col gap-y-1">
          {bosses.map((b) => {
            const ok = isTracked(b.difficultyId);
            return (
              <label key={key(b)} className="flex items-center gap-x-2 text-sm">
                <input
                  type="checkbox"
                  className="accent-brand"
                  disabled={!ok}
                  checked={picked.includes(key(b))}
                  onChange={(e) =>
                    setPicked((current) =>
                      e.target.checked
                        ? [...current, key(b)]
                        : current.filter((k) => k !== key(b)),
                    )
                  }
                />
                <span
                  className={ok ? 'text-foreground-lighter' : 'text-foreground'}
                >
                  {b.encounterName}
                </span>
                {!ok && (
                  <span className="text-xs text-foreground">(not tracked)</span>
                )}
                <span className="text-foreground">
                  {difficultyOf(b.difficultyId)} · {b.pulls}{' '}
                  {b.pulls === 1 ? 'pull' : 'pulls'}
                  {b.kills ? ` · ${b.kills} kill` : ''} · {timeOfDay(b.firstAt)}
                  –{timeOfDay(b.lastAt)}
                </span>
                {!ok && (
                  <span className="text-xs text-foreground">
                    (difficulty not tracked by the server)
                  </span>
                )}
              </label>
            );
          })}
          <div className="flex items-center gap-x-2 mt-1">
            <Button
              size="sm"
              onClick={upload}
              disabled={!picked.length || Boolean(status?.running)}
            >
              {status?.running ? 'Uploading…' : 'Upload'}
            </Button>
          </div>
        </div>
      )}

      {status && (
        <p className="text-sm">
          {status.running
            ? status.auto
              ? 'Sending missing pulls automatically: '
              : 'Uploading: '
            : 'Done: '}
          <span className="text-foreground-lighter">
            {status.uploaded} uploaded
          </span>
          {status.alreadyThere > 0 && `, ${status.alreadyThere} already here`}
          {status.skipped > 0 && `, ${status.skipped} not tracked`}
          {status.failed > 0 && (
            <span className="text-red-400">, {status.failed} failed</span>
          )}
          {status.running && ` (${status.found} found so far)`}
          {status.error && (
            <span className="text-red-400"> · {status.error}</span>
          )}
        </p>
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  );
};
