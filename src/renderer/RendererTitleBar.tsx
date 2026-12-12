import React, { ComponentProps, ReactNode } from 'react';
import { Copy, Minus, X } from 'lucide-react';
import { cn } from './components/utils';
import { setViewAs, usePermissions } from './usePermissions';

const ipc = window.electron.ipcRenderer;

const TitleBarButton = ({
  children,
  className,
  ...props
}: ComponentProps<'button'>) => {
  return (
    <button
      type="button"
      className={cn(
        'w-[46px] h-full inline-flex items-center justify-center bg-transparent border-0 text-foreground outline-none transition-colors hover:bg-panel-raised/70 hover:text-foreground-lighter focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
};

// [RoomFortyRecorder] The owner's "view as role" banner (Admin page).
const ViewAsBanner = () => {
  const permissions = usePermissions();
  const viewAs = permissions?.viewAs ?? null;
  // Servers from 1.9.188 send the name with "who am I" (null for a rank
  // they don't know); only older ones need the rank list.
  const named = permissions?.viewAsName !== undefined;
  // The rank's name (the id is only a slug), asked once per rank viewed.
  const [rankName, setRankName] = React.useState<{
    id: string;
    name: string;
  } | null>(null);
  React.useEffect(() => {
    if (!viewAs || named) return undefined;
    let cancelled = false;
    (
      ipc.invoke('pullDesk', [{ action: 'permissions' }]) as Promise<{
        ok: boolean;
        data?: { buckets?: { id: string; name: string }[] };
      }>
    )
      .then((r) => {
        const hit = r.ok ? r.data?.buckets?.find((b) => b.id === viewAs) : null;

        if (!cancelled && hit) setRankName(hit);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [viewAs, named]);
  if (!permissions?.viewAs) return null;
  return (
    <div
      className="mx-2 flex shrink-0 items-center gap-x-2 rounded-full bg-brand px-3 h-[26px] max-w-[240px] text-xs font-semibold text-primary-foreground"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
    >
      <span className="truncate">
        Viewing as{' '}
        {permissions.viewAsName ||
          (rankName?.id === permissions.viewAs ? rankName.name : 'a rank')}
      </span>
      <button
        type="button"
        onClick={() => setViewAs(null)}
        className="shrink-0 underline underline-offset-2"
      >
        Exit
      </button>
    </div>
  );
};

// [RoomFortyRecorder] The main column's in-flow 48px glass top bar (spec §5):
// the sidebar owns the full left height (brand lockup at its top), so the two
// glass layers never overlap. One flex row: tab strip, view-as pill, window
// buttons. Sits in-flow above the isolated flex-1 tab panes (App.tsx), so
// scrollbars start below it and sticky table cells can't paint over or hide
// behind it.
export default function RendererTitleBar({
  children,
}: {
  children?: ReactNode;
}) {
  const clickedHide = () => {
    ipc.sendMessage('window', ['minimize']);
  };

  const clickedResize = () => {
    ipc.sendMessage('window', ['resize']);
  };

  const clickedQuit = () => {
    ipc.sendMessage('window', ['quit']);
  };

  return (
    <div
      id="title-bar"
      className="glass-chrome relative z-20 flex h-[var(--topbar-height)] shrink-0 items-center border-b border-panel-line"
    >
      {children}
      <div className="ml-auto flex h-full shrink-0 items-center">
        <ViewAsBanner />
        <div id="title-bar-btns" className="flex h-full">
          <TitleBarButton
            id="min-btn"
            aria-label="Minimize"
            title="Minimize"
            onClick={clickedHide}
          >
            <Minus size={14} />
          </TitleBarButton>
          <TitleBarButton
            id="max-btn"
            aria-label="Maximize or restore"
            title="Maximize or restore"
            onClick={clickedResize}
          >
            <Copy size={12} />
          </TitleBarButton>
          <TitleBarButton
            id="close-btn"
            aria-label="Close"
            title="Close"
            className="hover:bg-destructive hover:text-destructive-foreground"
            onClick={clickedQuit}
          >
            <X size={14} />
          </TitleBarButton>
        </div>
      </div>
    </div>
  );
}
