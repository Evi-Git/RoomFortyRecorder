// [RoomFortyRecorder] Sim import box (wave 5): paste a Raidbots or QE Live
// link or report ID -> Preview -> pick character -> Import.
import React from 'react';
import { Download } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import { useScopedIds } from '../../components/SettingsCard/SettingsCard';
import { specLabel } from '../../roster/classData';
import { importSim, previewSim } from '../api';
import { CONTENT_LABEL, SimPreview, TARGETS_LABEL } from '../model';

type Props = {
  selectedCid: string | null;
  onImported: (cid: string, savedKeys: string[]) => void;
};

const SimImportBox = ({ selectedCid, onImported }: Props) => {
  const sid = useScopedIds();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState<'preview' | 'import' | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<SimPreview | null>(null);
  const [previewText, setPreviewText] = React.useState<string>('');
  const [pickCid, setPickCid] = React.useState<string>('');
  const [success, setSuccess] = React.useState<string | null>(null);
  const previewGenRef = React.useRef(0);

  const runPreview = async (event: React.FormEvent) => {
    event.preventDefault();
    const submitted = text.trim();
    if (!submitted) return;
    previewGenRef.current += 1;
    const myGen = previewGenRef.current;
    setBusy('preview');
    setError(null);
    setSuccess(null);
    setPreview(null);
    setPreviewText('');
    const res = await previewSim(submitted);
    if (myGen !== previewGenRef.current) return;
    setBusy(null);
    if (!res.ok) {
      setError(
        res.status === 501
          ? 'Sim imports are not enabled on this guild server yet.'
          : res.error,
      );
      return;
    }
    setPreview(res.data);
    setPreviewText(submitted);
    const matched = res.data.candidates.find((c) => c.match);
    const selectedMatch = selectedCid
      ? res.data.candidates.find((c) => c.cid === selectedCid)
      : undefined;
    setPickCid(matched?.cid ?? selectedMatch?.cid ?? '');
  };

  const runImport = async () => {
    if (!preview || !pickCid || !previewText) return;
    setBusy('import');
    setError(null);
    const res = await importSim(previewText, pickCid);
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setSuccess(
      `Imported ${res.data.saved.length} sim${res.data.saved.length === 1 ? '' : 's'} (${res.data.saved.join(', ')}).`,
    );
    setText('');
    setPreview(null);
    setPreviewText('');
    setPickCid('');
    onImported(pickCid, res.data.saved);
  };

  const canImport =
    Boolean(preview) &&
    Boolean(pickCid) &&
    (preview?.records.length ?? 0) > 0 &&
    busy === null;

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-panel-line bg-panel p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-base font-bold text-foreground-lighter">
          Import Droptimizer / QE Live sim
        </h2>
        <span className="text-xs text-foreground">
          Paste a Raidbots or Questionably Epic Live report link or ID
        </span>
      </div>

      <form onSubmit={runPreview} className="flex flex-wrap items-center gap-2">
        <label htmlFor={sid('sim-url')} className="sr-only">
          Sim report link or ID
        </label>
        <input
          id={sid('sim-url')}
          value={text}
          onChange={(e) => {
            previewGenRef.current += 1;
            setText(e.target.value);
            setPreview(null);
            setPreviewText('');
            setPickCid('');
            if (busy === 'preview') setBusy(null);
            setError(null);
          }}
          placeholder="https://www.raidbots.com/simbot/report/... or https://questionablyepic.com/live/upgradereport/..."
          className="h-9 min-w-[260px] flex-1 rounded-lg border border-panel-line bg-walnut px-3 text-xs text-foreground-lighter placeholder:text-foreground focus:border-brand focus:outline-none"
        />
        <Button
          type="submit"
          size="sm"
          disabled={!text.trim() || busy !== null}
          className="h-9 gap-1.5"
        >
          <Download size={13} />
          {busy === 'preview' ? 'Fetching…' : 'Preview'}
        </Button>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-error-border bg-panel-deep px-3 py-2 text-xs text-error-text"
        >
          {error}
        </div>
      )}

      {success && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-brand/40 bg-panel-deep px-3 py-2 text-xs text-foreground-lighter">
          <span>{success}</span>
          <Button variant="ghost" size="xs" onClick={() => setSuccess(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {preview && (
        <div className="flex flex-col gap-3 rounded-lg border border-panel-line bg-panel-deep p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-foreground-lighter">
              <span className="rounded border border-panel-line bg-panel px-2 py-0.5 font-medium uppercase">
                {preview.provider === 'raidbots' ? 'Raidbots' : 'QE Live'}
              </span>
              <code className="text-foreground">{preview.reportId}</code>
              <span>
                {preview.records.length} record
                {preview.records.length === 1 ? '' : 's'}
              </span>
            </div>

            {preview.candidates.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor={sid('sim-char')} className="text-foreground">
                  Character
                </label>
                <select
                  id={sid('sim-char')}
                  value={pickCid}
                  onChange={(e) => setPickCid(e.target.value)}
                  className="h-8 rounded-md border border-panel-line bg-walnut px-2 text-xs text-foreground-lighter focus:border-brand focus:outline-none"
                >
                  {!pickCid && <option value="">Choose a character…</option>}
                  {preview.candidates.map((c) => (
                    <option key={c.cid} value={c.cid}>
                      {c.name}
                      {c.realm ? `-${c.realm}` : ''}
                      {c.match ? ' (matched)' : ''}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="xs"
                  onClick={runImport}
                  disabled={!canImport}
                >
                  {busy === 'import' ? 'Importing…' : 'Import'}
                </Button>
              </div>
            )}
          </div>

          {preview.problems.length > 0 && (
            <ul
              role="alert"
              className="list-disc space-y-1 pl-4 text-error-text"
            >
              {preview.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}

          {preview.records.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {preview.records.map((rec) => (
                <div
                  key={rec.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-panel-line bg-panel px-2.5 py-1.5"
                >
                  <div className="flex flex-wrap items-center gap-2 text-foreground-lighter">
                    <span className="font-medium">
                      {CONTENT_LABEL[rec.content]}
                    </span>
                    <span className="text-foreground">
                      {specLabel(rec.specId) || `Spec ${rec.specId}`}
                    </span>
                    <span className="rounded bg-walnut px-1.5 py-0.5 text-[11px] text-foreground">
                      {TARGETS_LABEL[rec.targets]}
                    </span>
                    <span className="text-foreground">
                      {Object.keys(rec.items).length} items
                    </span>
                    {rec.charIlvl !== null && (
                      <span className="text-foreground">
                        ilvl {rec.charIlvl}
                      </span>
                    )}
                  </div>
                  {rec.warnings.length > 0 && (
                    <div className="w-full text-[11px] text-foreground">
                      {rec.warnings.join(' · ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default SimImportBox;
