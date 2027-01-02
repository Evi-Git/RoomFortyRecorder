/**
 * [RoomFortyRecorder] The tab strip, in the title bar next to the sidebar.
 *
 * Click a tab to switch, middle-click or × to close, drag to reorder, + for
 * a new tab. Ctrl+Tab / Ctrl+Shift+Tab cycle, Ctrl+T opens, Ctrl+W closes,
 * Ctrl+1–9 jump.
 */
import React from 'react';
import { isPaletteOpen } from '../nav/paletteOpen';
import {
  ArrowBigUpDash,
  CalendarClock,
  CalendarDays,
  Gem,
  Users,
  Castle,
  Clapperboard,
  HardHat,
  Home,
  LayoutDashboard,
  Map as MapIcon,
  Plus,
  Radio,
  ScrollText,
  Trophy,
  Settings,
  ShieldCheck,
  Swords,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import { Pages } from 'main/types';
import { VideoCategory } from 'types/VideoCategory';
import { cn } from '../components/utils';
import { Tab, tabLabel, TabsApi } from './tabs';
import { focusFromPointer } from '../a11y';

const ICON = 14;

const tabIcon = (tab: Tab) => {
  switch (tab.nav.page) {
    case Pages.Logs:
      return <ScrollText size={ICON} />;
    case Pages.TopLogs:
      return <Trophy size={ICON} />;
    case Pages.PullDesk:
      return <LayoutDashboard size={ICON} />;
    case Pages.Live:
      return <Radio size={ICON} />;
    case Pages.InstantReplay:
      return <Video size={ICON} />;
    case Pages.Settings:
      return <Settings size={ICON} />;
    case Pages.SceneEditor:
      return <Wrench size={ICON} />;
    case Pages.Admin:
      return <ShieldCheck size={ICON} />;
    case Pages.Updates:
      return <ArrowBigUpDash size={ICON} />;
    case Pages.Home:
      return <Home size={ICON} />;
    case Pages.Plans:
      return <CalendarClock size={ICON} />;
    case Pages.Board:
      return <MapIcon size={ICON} />;
    case Pages.Roster:
      return <Users size={ICON} />;
    case Pages.Calendar:
      return <CalendarDays size={ICON} />;
    case Pages.Loot:
      return <Gem size={ICON} />;
    default:
      switch (tab.nav.category) {
        case VideoCategory.MythicPlus:
          return <Castle size={ICON} />;
        case VideoCategory.Clips:
          return <Clapperboard size={ICON} />;
        case VideoCategory.Manual:
          return <HardHat size={ICON} />;
        default:
          return <Swords size={ICON} />;
      }
  }
};

const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;

const TabStrip = ({ tabs }: { tabs: TabsApi }) => {
  const { activeId, activate, close, openTab, move } = tabs;
  const [dragId, setDragId] = React.useState<string | null>(null);

  // Keyboard shortcuts, like a browser.
  const latest = React.useRef(tabs);
  React.useLayoutEffect(() => {
    latest.current = tabs;
  });
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      const t = latest.current;
      // [RoomFortyRecorder] While the Ctrl+K palette is open the tab keys do
      // nothing (they'd close or switch the tab behind it).
      if (isPaletteOpen()) {
        if (e.key === 'Tab' || /^[tw1-9]$/i.test(e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (e.key === 'Tab') {
        t.cycle(e.shiftKey ? -1 : 1);
      } else if (e.key.toLowerCase() === 't' && !e.shiftKey) {
        t.openTab();
      } else if (e.key.toLowerCase() === 'w' && !e.shiftKey) {
        t.close(t.activeId);
      } else if (/^[1-9]$/.test(e.key) && !e.shiftKey) {
        const index = e.key === '9' ? t.tabs.length - 1 : Number(e.key) - 1;
        const tab = t.tabs[index];
        if (!tab) return;
        t.activate(tab.id);
      } else {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div
      role="tablist"
      aria-label="Open pages"
      // In the top bar's flex row (RendererTitleBar): takes the room left
      // of the view-as pill and the window buttons; the gaps stay draggable.
      className="flex h-full min-w-0 flex-1 items-center gap-x-1 overflow-hidden pl-2"
    >
      {tabs.tabs.map((tab, index) => {
        const active = tab.id === activeId;
        const label = tabLabel(tab);
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            data-tab-id={tab.id}
            // Roving tab stop: Tab lands on the open page's tab; arrows move
            // between tabs, Enter or Space opens, Delete closes.
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              // After a click on a tab, keys keep their usual meaning (Space
              // plays, arrows seek the video): only Tab-reached tabs take them.
              if (focusFromPointer()) return;
              const strip = e.currentTarget.parentElement;
              const focusTab = (id: string | undefined) =>
                requestAnimationFrame(() =>
                  strip
                    ?.querySelector<HTMLElement>(
                      id
                        ? `[data-tab-id="${id}"]`
                        : '[role="tab"][aria-selected="true"]',
                    )
                    ?.focus(),
                );
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                activate(tab.id);
              } else if (e.key === 'Delete') {
                e.preventDefault();
                e.stopPropagation();
                close(tab.id);
                // The tab is gone: focus the one that opened instead.
                focusTab(undefined);
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                // Not also a 5 s seek in the video behind.
                e.preventDefault();
                e.stopPropagation();
                const next =
                  tabs.tabs[index + (e.key === 'ArrowRight' ? 1 : -1)];
                if (!next) return;
                activate(next.id);
                focusTab(next.id);
              }
            }}
            title={label}
            draggable
            style={noDrag}
            onMouseDown={(e) => {
              if (e.button === 0) activate(tab.id);
            }}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                close(tab.id);
              }
            }}
            onDragStart={(e) => {
              setDragId(tab.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              if (dragId !== tab.id) move(dragId, index);
            }}
            onDragEnd={() => setDragId(null)}
            className={cn(
              'group relative flex items-center gap-x-1.5 h-[32px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60 min-w-[72px] max-w-[200px] flex-1 basis-[200px] pl-2.5 pr-1.5 rounded-[10px] border text-xs font-sans cursor-default select-none transition-colors',
              active
                ? 'border-brand/30 bg-brand/15 font-medium text-foreground-lighter'
                : 'border-transparent text-foreground hover:bg-panel-raised/50 hover:text-foreground-lighter',
              dragId === tab.id && 'opacity-60',
            )}
          >
            <span
              className={cn(
                'shrink-0 flex transition-colors',
                active
                  ? 'text-brand'
                  : 'text-foreground group-hover:text-foreground-lighter',
              )}
            >
              {tabIcon(tab)}
            </span>
            <span className="truncate flex-1">{label}</span>
            <button
              type="button"
              aria-label={`Close ${label}`}
              // Not a tab stop of its own (Delete closes the focused tab).
              tabIndex={-1}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                close(tab.id);
              }}
              className={cn(
                'shrink-0 w-[18px] h-[18px] flex items-center justify-center rounded-md text-foreground hover:bg-panel-raised/80 hover:text-foreground-lighter transition-colors',
                active
                  ? 'opacity-100'
                  : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
              )}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        aria-label="New tab"
        title="New tab (Ctrl+T)"
        style={noDrag}
        onClick={() => openTab()}
        className="shrink-0 ml-0.5 w-[28px] h-[28px] flex items-center justify-center rounded-lg border border-transparent text-foreground transition-colors hover:border-panel-line hover:bg-brand/15 hover:text-foreground-lighter"
      >
        <Plus size={14} />
      </button>
    </div>
  );
};

export default TabStrip;
