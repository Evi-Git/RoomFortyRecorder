/**
 * [RoomFortyRecorder] The Ctrl+K palette ("Search or jump to…"): one box to
 * reach any page, recordings category, settings section, boss or action.
 * Mounted once in App, inside the GoTo provider. The sidebar's search box and
 * Home open it with `openPalette()` (nav/paletteOpen.ts).
 *
 * Keys: Ctrl/Cmd+K opens and closes it from anywhere (even from a text box);
 * ↑ ↓ move, Enter opens, Ctrl+Enter opens in a new tab, Esc closes and
 * focus goes back to where it was. Nothing else is taken while it's closed.
 */
import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Search } from 'lucide-react';
import { Language } from 'localisation/phrases';
import { isStringArray, local, PREF } from '../prefs';
import { getConfigValue } from '../useSettings';
import { usePermissions } from '../usePermissions';
import { useToast } from '../components/Toast/useToast';
import { GoTo, useGoTo } from '../nav/goTo';
import {
  closePalette,
  togglePalette,
  usePaletteOpen,
} from '../nav/paletteOpen';
import { cn } from '../components/utils';
import { subscribeLive } from '../liveEvents';
import { forgetBosses, loadBosses } from './bossData';
import type { BossEntry } from './bossModel';
import { buildItems, flatten, pushRecent, ResultItem, search } from './items';
import { matchItem, Range } from './match';

/** Title text with the matched parts in brass. */
const Highlight = ({ text, ranges }: { text: string; ranges: Range[] }) => {
  if (!ranges.length) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  let at = 0;
  ranges.forEach(([s, e], i) => {
    if (s > at) parts.push(text.slice(at, s));
    parts.push(
      <mark key={i} className="bg-transparent font-semibold text-brand">
        {text.slice(s, e)}
      </mark>,
    );
    at = e;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
};

const KeyCap = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded border border-panel-line px-1.5 py-px text-xs text-foreground">
    {children}
  </span>
);

const PaletteDialog = () => {
  const goTo: GoTo = useGoTo();
  const permissions = usePermissions();
  const { toast } = useToast();
  const [language] = React.useState(
    () => getConfigValue<string>('language') as Language,
  );
  const [bosses, setBosses] = React.useState<BossEntry[]>([]);
  const [query, setQuery] = React.useState('');
  // The highlighted item by id, so rows shifting (bosses arriving) don't move it.
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [recent, setRecent] = React.useState(() =>
    local.getJson<string[]>(PREF.paletteRecent, [], isStringArray),
  );
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  // Where focus was when the palette opened: it goes back there on cancel.
  const [returnTo] = React.useState(
    () => document.activeElement as HTMLElement | null,
  );
  const picked = React.useRef(false);
  React.useEffect(
    () => () => {
      if (!picked.current) {
        window.setTimeout(() => returnTo?.focus?.(), 0);
      }
    },
    [returnTo],
  );
  const baseId = React.useId();
  const listId = `${baseId}-list`;

  React.useEffect(() => {
    let live = true;
    loadBosses().then((list) => live && setBosses(list));
    return () => {
      live = false;
    };
  }, []);

  const items = React.useMemo(
    () => buildItems({ permissions, language, bosses }),
    [permissions, language, bosses],
  );
  const groups = React.useMemo(
    () => search(items, query, recent),
    [items, query, recent],
  );
  const rows = React.useMemo(() => flatten(groups), [groups]);
  // Where each group starts in the flat list (for option ids and arrows).
  const starts = React.useMemo(
    () =>
      groups.map((_, g) =>
        groups.slice(0, g).reduce((n, prev) => n + prev.rows.length, 0),
      ),
    [groups],
  );
  const found = rows.findIndex((r) => r.item.id === activeId);
  const current = found < 0 ? 0 : found;
  const optionId = (i: number) => `${baseId}-opt-${i}`;

  React.useEffect(() => {
    listRef.current
      ?.querySelector(`[id="${baseId}-opt-${current}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [current, baseId, rows]);

  const open = (row: ResultItem | undefined, newTab: boolean) => {
    if (!row) return;
    picked.current = true;
    const next = pushRecent(recent, row.item.id);
    setRecent(next);
    local.setJson(PREF.paletteRecent, next);
    closePalette();
    row.item.run(goTo, {
      newTab,
      notify: (title, description) => toast({ title, description }),
    });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    // Keys the palette uses stay here: the page under it has its own
    // document-level key handlers (the recordings table).
    const mine =
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Enter' ||
      event.key === 'Tab' ||
      (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey));
    if (mine) event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!rows.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveId(rows[(current + step + rows.length) % rows.length].item.id);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      open(rows[current], event.ctrlKey || event.metaKey);
    } else if (event.key === 'Tab') {
      // The box is the only stop; the list is driven from it.
      event.preventDefault();
    }
  };

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(next) => {
        if (!next) closePalette();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          className="fixed left-1/2 top-24 z-50 flex w-[min(640px,calc(100%-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-lg border border-panel-line bg-panel font-sans text-foreground-lighter shadow-[0_20px_60px_rgba(0,0,0,0.45)]"
        >
          <DialogPrimitive.Title className="sr-only">
            Search or jump to
          </DialogPrimitive.Title>
          <div className="flex h-[52px] items-center gap-x-2.5 border-b border-panel-line px-4">
            <Search
              size={18}
              className="shrink-0 text-foreground"
              aria-hidden
            />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-label="Search or jump to"
              aria-expanded={rows.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                rows.length ? optionId(current) : undefined
              }
              autoComplete="off"
              spellCheck={false}
              placeholder="Search or jump to…"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveId(null);
              }}
              onKeyDown={onKeyDown}
              className="h-10 min-w-0 flex-1 border-0 bg-transparent text-base text-foreground-lighter outline-none placeholder:text-foreground"
            />
            <KeyCap>Esc</KeyCap>
          </div>

          <div
            ref={listRef}
            className="max-h-[min(470px,calc(100svh-250px))] overflow-y-auto p-1.5"
          >
            <div
              id={listId}
              role="listbox"
              aria-label="Results"
              className="flex flex-col"
            >
              {groups.map((group, g) => (
                <div
                  key={group.key}
                  role="group"
                  aria-labelledby={`${baseId}-g-${group.key}`}
                >
                  <div
                    id={`${baseId}-g-${group.key}`}
                    className="px-2.5 pb-1 pt-3 text-xs font-medium text-foreground first:pt-2"
                  >
                    {group.label}
                  </div>
                  {group.rows.map((row, r) => {
                    const i = starts[g] + r;
                    const selected = i === current;
                    const Icon = row.item.icon;
                    const kw = row.keyword
                      ? matchItem(query, row.keyword)
                      : null;
                    return (
                      <div
                        key={row.item.id}
                        id={optionId(i)}
                        role="option"
                        aria-selected={selected}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseMove={() =>
                          i !== current && setActiveId(row.item.id)
                        }
                        onClick={(event) =>
                          open(row, event.ctrlKey || event.metaKey)
                        }
                        onAuxClick={(event) => {
                          if (event.button === 1) {
                            event.preventDefault();
                            open(row, true);
                          }
                        }}
                        className={cn(
                          'flex h-11 cursor-pointer items-center gap-x-3 rounded-lg px-2.5 text-sm',
                          selected && 'bg-panel-raised',
                        )}
                      >
                        {Icon && (
                          <Icon
                            size={16}
                            className="shrink-0 text-foreground"
                            aria-hidden
                          />
                        )}
                        <span className="min-w-0 flex-1 truncate">
                          <Highlight
                            text={row.item.title}
                            ranges={row.ranges}
                          />
                          {row.keyword && (
                            <span className="text-foreground">
                              {' · '}
                              <Highlight
                                text={row.keyword}
                                ranges={kw?.ranges ?? []}
                              />
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-xs text-foreground">
                          {row.item.hint}
                        </span>
                        {selected && <KeyCap>Enter</KeyCap>}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            {!rows.length && (
              <p
                role="status"
                className="px-3 py-6 text-center text-sm text-foreground"
              >
                No matches for &ldquo;{query.trim()}&rdquo;
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-panel-line px-4 py-2.5 text-xs text-foreground">
            <span>↑ ↓ to move</span>
            <span>Enter to open</span>
            <span>Ctrl+Enter in a new tab</span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

const CommandPalette = () => {
  const open = usePaletteOpen();
  const openRef = React.useRef(open);
  React.useEffect(() => {
    openRef.current = open;
  }, [open]);

  // Ctrl+K (Cmd+K on a Mac) from anywhere, text boxes included. Capture, so
  // a page's own key handler can't swallow it. Nothing else is taken here.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // By key position, so non-Latin layouts work too.
      if (
        event.code !== 'KeyK' ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey
      )
        return;
      // Don't stack over an open modal dialog (e.g. MemberDrawer, RosterDialog).
      if (
        !openRef.current &&
        document.querySelector('[role="dialog"], [aria-modal="true"]')
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      togglePalette();
    };
    // The boss list is stale after a sign-out or a permissions change.
    const unsubscribe = subscribeLive(({ event }) => {
      if (event === 'signedOut' || event === 'permissions') forgetBosses();
    });
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      unsubscribe();
    };
  }, []);

  return open ? <PaletteDialog /> : null;
};

export default CommandPalette;
