import { useEffect, useState } from 'react';
import { CloudDownload, CloudUpload } from 'lucide-react';
import Progress, { ProgressRing } from 'renderer/components/Progress/Progress';
import { Tooltip } from 'renderer/components/Tooltip/Tooltip';

export type CloudTransferState = {
  uploadProgress: number;
  downloadProgress: number;
  queuedUploads: number;
  queuedDownloads: number;
};

const EMPTY_TRANSFERS: CloudTransferState = {
  uploadProgress: 0,
  downloadProgress: 0,
  queuedUploads: 0,
  queuedDownloads: 0,
};

/**
 * [RoomFortyRecorder] Subscribes to cloud video upload/download progress IPC
 * channels. Held in ApplicationStatusCard so progress survives folding and
 * unfolding the sidebar rail without resetting to 0%.
 */
export const useCloudTransfers = (): CloudTransferState => {
  const [transfers, setTransfers] =
    useState<CloudTransferState>(EMPTY_TRANSFERS);

  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return undefined;
    const unsubs = [
      ipc.on('updateUploadProgress', (progress) => {
        setTransfers((prev) => ({
          ...prev,
          uploadProgress: progress as number,
        }));
      }),
      ipc.on('updateDownloadProgress', (progress) => {
        setTransfers((prev) => ({
          ...prev,
          downloadProgress: progress as number,
        }));
      }),
      ipc.on('updateDownloadQueueLength', (queued) => {
        setTransfers((prev) => ({
          ...prev,
          queuedDownloads: queued as number,
        }));
      }),
      ipc.on('updateUploadQueueLength', (queued) => {
        setTransfers((prev) => ({
          ...prev,
          queuedUploads: queued as number,
        }));
      }),
    ];

    return () => {
      unsubs.forEach((off) => off?.());
    };
  }, []);

  return transfers;
};

const clampPct = (progress: number) =>
  Math.round(
    Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0)),
  );

const describeTransfer = (
  kind: 'upload' | 'download',
  progress: number,
  queued: number,
) => {
  const pct = clampPct(progress);
  const verb = kind === 'upload' ? 'Uploading' : 'Downloading';
  const more = queued > 1 ? ` (+${queued - 1} queued)` : '';
  return `${verb} ${pct}%${more}`;
};

/**
 * [RoomFortyRecorder] Spec §6 Sidebar Upload Widget: morphs between a 232px
 * determinate progress bar with specular sheen and a 64px synced SVG ring.
 */
const SidebarUploadWidget = ({
  transfers,
  compact = false,
}: {
  transfers: CloudTransferState;
  compact?: boolean;
}) => {
  const hasUpload = transfers.queuedUploads > 0;
  const hasDownload = transfers.queuedDownloads > 0;
  if (!hasUpload && !hasDownload) return null;

  const uploadPct = clampPct(transfers.uploadProgress);
  const downloadPct = clampPct(transfers.downloadProgress);

  if (compact) {
    const primaryKind = hasUpload ? 'upload' : 'download';
    const primaryPct = hasUpload ? uploadPct : downloadPct;
    const lines = [
      hasUpload
        ? describeTransfer(
            'upload',
            transfers.uploadProgress,
            transfers.queuedUploads,
          )
        : null,
      hasDownload
        ? describeTransfer(
            'download',
            transfers.downloadProgress,
            transfers.queuedDownloads,
          )
        : null,
    ].filter(Boolean);
    const label = lines.join(' · ');

    return (
      <div
        data-status="sidebar-upload"
        data-mode="ring"
        className="mb-2 flex w-full justify-center py-0.5"
      >
        <Tooltip content={label} side="right">
          <div className="inline-flex">
            <ProgressRing
              value={primaryPct}
              size={36}
              stroke={2.5}
              label={label}
            >
              {primaryKind === 'upload' ? (
                <CloudUpload size={13} aria-hidden="true" />
              ) : (
                <CloudDownload size={13} aria-hidden="true" />
              )}
            </ProgressRing>
          </div>
        </Tooltip>
      </div>
    );
  }

  return (
    <div
      data-status="sidebar-upload"
      data-mode="bar"
      className="flex flex-col gap-y-2 border-t border-panel-line pt-2"
    >
      {hasUpload && (
        <div className="flex flex-col gap-y-1">
          <div className="flex items-center justify-between gap-x-2 text-[11.5px]">
            <span className="inline-flex min-w-0 items-center gap-x-1.5 font-medium text-foreground-lighter">
              <CloudUpload
                size={13}
                className="shrink-0 text-brand"
                aria-hidden="true"
              />
              <span className="truncate">Uploading</span>
              {transfers.queuedUploads > 1 && (
                <span className="font-mono text-[10.5px] text-foreground">
                  +{transfers.queuedUploads - 1}
                </span>
              )}
            </span>
            <span className="font-mono num text-[11px] font-semibold text-brand">
              {uploadPct}%
            </span>
          </div>
          <Progress
            value={uploadPct}
            sheen
            className="h-[5px]"
            aria-label={describeTransfer(
              'upload',
              transfers.uploadProgress,
              transfers.queuedUploads,
            )}
          />
        </div>
      )}
      {hasDownload && (
        <div className="flex flex-col gap-y-1">
          <div className="flex items-center justify-between gap-x-2 text-[11.5px]">
            <span className="inline-flex min-w-0 items-center gap-x-1.5 font-medium text-foreground-lighter">
              <CloudDownload
                size={13}
                className="shrink-0 text-brand"
                aria-hidden="true"
              />
              <span className="truncate">Downloading</span>
              {transfers.queuedDownloads > 1 && (
                <span className="font-mono text-[10.5px] text-foreground">
                  +{transfers.queuedDownloads - 1}
                </span>
              )}
            </span>
            <span className="font-mono num text-[11px] font-semibold text-brand">
              {downloadPct}%
            </span>
          </div>
          <Progress
            value={downloadPct}
            sheen
            className="h-[5px]"
            aria-label={describeTransfer(
              'download',
              transfers.downloadProgress,
              transfers.queuedDownloads,
            )}
          />
        </div>
      )}
    </div>
  );
};

export default SidebarUploadWidget;
