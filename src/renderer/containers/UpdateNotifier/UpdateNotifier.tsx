import { ArrowBigUpDash } from 'lucide-react';
import { Button } from 'renderer/components/Button/Button';
import { Tooltip } from 'renderer/components/Tooltip/Tooltip';
import { cn } from 'renderer/components/utils';
import { useAddonSync } from 'renderer/addon/useAddonSync';
import { updatePulse, useUpdatePulse } from 'renderer/updates/pulse';

/**
 * [RoomFortyRecorder] The update arrow in the sidebar's bottom row. Always
 * there; it opens the Updates page (it never restarts the app) and glows
 * while there is something to see (updates/pulse.ts). The tooltip says what.
 */
const UpdateNotifier = ({
  open,
  onOpen,
}: {
  /** The Updates page is the current one. */
  open: boolean;
  onOpen: (newTab: boolean) => void;
}) => {
  const pulse = useUpdatePulse();
  const { status } = useAddonSync();

  let label = 'Updates';
  if (pulse === 'app') {
    label = 'App update ready';
  } else if (pulse === 'addon' && status) {
    // With the installed notice taken as seen, what is left is one waiting.
    const notice = status.addonNotice;
    const waiting =
      updatePulse({
        appReady: false,
        addon: status,
        seenAt: notice?.at ?? null,
      }) === 'addon';
    if (waiting) label = 'Addon update waiting';
    else if (notice?.needsGameRestart) {
      label =
        notice.from === notice.to
          ? 'Sounds updated: restart WoW'
          : 'Addon updated: restart WoW';
    } else label = 'Addon updated: /reload in WoW';
  }

  return (
    <Tooltip content={label} side="top">
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-current={open ? 'page' : undefined}
        data-nav="updates"
        data-pulse={pulse ?? 'none'}
        className={cn(
          'rounded-lg border border-transparent',
          pulse && 'ag-update-glow !text-brand hover:!text-brand',
          open && 'border-brand/30 bg-brand/15 !text-brand hover:!text-brand',
        )}
        onClick={(e) => onOpen(e.ctrlKey || e.metaKey)}
        onAuxClick={(e) => {
          if (e.button === 1) onOpen(true);
        }}
      >
        <ArrowBigUpDash size={16} />
      </Button>
    </Tooltip>
  );
};

export default UpdateNotifier;
