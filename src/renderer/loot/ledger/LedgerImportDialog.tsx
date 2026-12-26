// [RoomFortyRecorder] RCLootCouncil JSON import dialog (lootEdit, wave 5):
// paste or load a JSON file -> preview (counts, unmatched players, unknown
// responses) -> import (deduped on RCLC id).
import React from 'react';
import { Upload } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { useScopedIds } from '../../components/SettingsCard/SettingsCard';
import { importLedger, previewLedger } from '../api';
import type { LedgerImportResult, LedgerPreview } from './derive';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (result: LedgerImportResult) => void;
};

const LedgerImportDialog = ({ open, onOpenChange, onImported }: Props) => {
  const sid = useScopedIds();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState<'preview' | 'import' | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<LedgerPreview | null>(null);
  const previewGenRef = React.useRef(0);

  // The box changed or closed: a preview still on its way is for other text.
  const dropPreview = () => {
    previewGenRef.current += 1;
    setBusy((b) => (b === 'preview' ? null : b));
    setPreview(null);
    setError(null);
  };

  const reset = () => {
    previewGenRef.current += 1;
    setText('');
    setBusy(null);
    setError(null);
    setPreview(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    file
      .text()
      .then((content) => {
        setText(content);
        dropPreview();
      })
      .catch(() => setError('Could not read that file'));
  };

  const runPreview = async () => {
    setBusy('preview');
    setError(null);
    setPreview(null);
    previewGenRef.current += 1;
    const myGen = previewGenRef.current;
    const res = await previewLedger(text);
    if (myGen !== previewGenRef.current) return;
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setPreview(res.data as LedgerPreview);
  };

  const runImport = async () => {
    setBusy('import');
    setError(null);
    const res = await importLedger(text);
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    const result = res.data as LedgerImportResult;
    reset();
    onOpenChange(false);
    onImported(result);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display text-lg text-foreground-lighter">
            Import RCLootCouncil export
          </DialogTitle>
          <DialogDescription className="text-sm text-foreground">
            Paste JSON from RCLootCouncil&apos;s History Export or pick a saved
            .json file. Duplicate IDs are skipped automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={sid('rclc-json')}
              className="text-xs font-medium text-foreground-lighter"
            >
              RCLootCouncil JSON
            </label>
            <label
              htmlFor={sid('rclc-file')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-panel-line bg-panel-raised px-2.5 py-1 text-xs text-foreground-lighter transition-colors hover:bg-card"
            >
              <Upload size={13} />
              Load .json file
              <input
                id={sid('rclc-file')}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={handleFile}
              />
            </label>
          </div>
          <textarea
            id={sid('rclc-json')}
            rows={7}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              dropPreview();
            }}
            placeholder='[{"player":"Name-Realm","id":"1793158514-1","itemID":268202,...}]'
            className="w-full rounded-lg border border-panel-line bg-walnut px-3 py-2 font-mono text-xs text-foreground-lighter placeholder:text-foreground focus:border-brand focus:outline-none"
          />

          {error && (
            <div
              role="alert"
              className="rounded-md border border-error-border bg-panel-deep px-3 py-2 text-xs text-error-text"
            >
              {error}
            </div>
          )}

          {preview && (
            <div className="flex flex-col gap-2 rounded-lg border border-panel-line bg-panel-deep p-3 text-xs">
              <div className="flex flex-wrap gap-4 text-foreground-lighter">
                <span>
                  <strong className="font-semibold">{preview.total}</strong>{' '}
                  rows parsed
                </span>
                <span className="text-brand">
                  <strong className="font-semibold">{preview.newCount}</strong>{' '}
                  new
                </span>
                <span className="text-foreground">
                  <strong className="font-semibold">
                    {preview.duplicateCount}
                  </strong>{' '}
                  already in ledger
                </span>
                <span>
                  <strong className="font-semibold">
                    {preview.matchedCount}
                  </strong>{' '}
                  matched to roster
                </span>
              </div>
              {preview.warnings.length > 0 && (
                <ul className="list-disc space-y-1 pl-4 text-foreground">
                  {preview.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleOpenChange(false)}
            disabled={busy !== null}
          >
            Cancel
          </Button>
          {!preview ? (
            <Button
              size="sm"
              onClick={runPreview}
              disabled={!text.trim() || busy !== null}
            >
              {busy === 'preview' ? 'Checking…' : 'Preview'}
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={runImport}
              disabled={busy !== null || preview.newCount === 0}
            >
              {busy === 'import'
                ? 'Importing…'
                : `Import ${preview.newCount} new row${preview.newCount === 1 ? '' : 's'}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default LedgerImportDialog;
