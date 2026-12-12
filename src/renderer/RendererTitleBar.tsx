import React, { ComponentProps } from 'react';
import { Copy, Minus, X } from 'lucide-react';
import { cn } from './components/utils';
import KeyholeMark from './components/Brand/KeyholeMark';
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
        'w-[46px] h-[var(--topbar-height)] inline-flex items-center justify-center align-top bg-transparent border-0 text-foreground outline-none transition-colors hover:bg-panel-raised hover:text-foreground-lighter focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand',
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
      className="absolute right-[146px] top-1/2 -translate-y-1/2 z-30 flex items-center gap-x-2 rounded-full bg-brand px-3 h-[26px] max-w-[240px] text-xs font-semibold text-background"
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

export default function RendererTitleBar() {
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
      // Layer 4 glass across the whole window (over the sidebar and the
      // pages, which pad by --topbar-height); the tab strip and the window
      // buttons sit above it.
      className="glass-chrome w-full h-[var(--topbar-height)] border-b border-panel-line flex items-center justify-start px-5 pr-0 absolute top-0 left-0 z-10"
    >
      {/* [RoomFortyRecorder] Lockup sits over the sidebar, left aligned. */}
      <KeyholeMark size={20} className="shrink-0 text-brand mr-2.5" />
      <div className="text-sm whitespace-nowrap [html[data-rail='1']_&]:hidden">
        <span className="font-display font-semibold text-foreground-lighter">
          Room Forty
        </span>{' '}
        <span className="font-sans text-foreground">Toolkit</span>
      </div>
      <ViewAsBanner />
      {/* Above the tab strip and the pages: both are positioned layers that
          start at the top of the window and would otherwise cover these. */}
      <div id="title-bar-btns" className="absolute right-0 top-0 z-30 flex">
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
  );
}
