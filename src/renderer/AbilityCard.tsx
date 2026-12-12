// Read live from module-level caches that fill in after a render, so the
// React Compiler must not memoize here: it would keep the first (empty)
// answer per spell, leaving icons blank until a row is remounted.
'use no memo';

import React from 'react';
import ReactDOM from 'react-dom';
import { Check, Copy, Plus } from 'lucide-react';

/**
 * [RoomFortyRecorder] Boss ability hover card: hover (or focus) an ability
 * name anywhere in Analysis to see its journal text, spell ID, what it
 * did to the raid, and add it to the boss's avoidable list.
 *
 * Text and icons come from Blizzard's Encounter Journal via the guild server
 * (guild-cloud-server/journal.mjs); cards are cached for the session.
 */

const ipc = window.electron.ipcRenderer;

type Response<T> = { ok: true; data: T } | { ok: false; error: string };

const call = <T,>(request: Record<string, unknown>) =>
  ipc.invoke('pullDesk', [request]) as Promise<Response<T>>;

export type AbilityCardData = {
  configured: boolean;
  spellId: number;
  name: string | null;
  icon: string | null;
  text: string;
  source: 'journal' | 'spell' | null;
  tags: string[];
  stats: {
    wipes: number;
    deaths: number;
    earlyDeaths: number;
    spellIds?: number[];
    hits?: number;
  } | null;
  avoidable: boolean;
  error: string;
};

const cache = new Map<string, AbilityCardData>();

// Icon images: the app's icon cache first (disk, then the guild server's
// cache, which can serve an HD pack), sent over IPC as a data: URL, then
// Blizzard's and Wowhead's servers.
const SPELL_CDNS = [
  (icon: string) =>
    `https://render.worldofwarcraft.com/us/icons/56/${icon}.jpg`,
  (icon: string) => `https://wow.zamimg.com/images/wow/icons/large/${icon}.jpg`,
];
// "wclboss-<encounter ID>": a boss portrait (the Logs page's boss strip).
const BOSS_CDNS = [
  (icon: string) =>
    `https://assets.rpglogs.com/img/warcraft/bosses/${icon.slice(8)}-icon.jpg`,
];
const cdnsFor = (icon: string) =>
  icon.startsWith('wclboss-') ? BOSS_CDNS : SPELL_CDNS;

// Data URLs from the app, shared by every icon. Empty/missing responses expire
// after 60 s (and IPC rejections are never cached) so a brief server outage
// does not permanently suppress icons for the rest of the session.
const ICON_MISS_TTL_MS = 60_000;
const iconData = new Map<string, string>();
const iconMissUntil = new Map<string, number>();
const iconDataFlight = new Map<string, Promise<string | null>>();
const loadIconData = (icon: string) => {
  const cached = iconData.get(icon);
  if (cached !== undefined) return Promise.resolve(cached);
  const missUntil = iconMissUntil.get(icon);
  if (missUntil !== undefined && Date.now() < missUntil) {
    return Promise.resolve(null);
  }
  let job = iconDataFlight.get(icon);
  if (!job) {
    job = (ipc.invoke('iconImage', [icon]) as Promise<string | null>)
      .then((url) => {
        const valid =
          typeof url === 'string' && url.startsWith('data:image/') ? url : null;
        if (valid) {
          iconData.set(icon, valid);
          iconMissUntil.delete(icon);
        } else {
          iconMissUntil.set(icon, Date.now() + ICON_MISS_TTL_MS);
        }
        return valid;
      })
      .catch(() => null)
      .finally(() => {
        iconDataFlight.delete(icon);
      });
    iconDataFlight.set(icon, job);
  }
  return job;
};

// A CDN image that neither loads nor fails within this counts as failed.
const ICON_SOURCE_MS = 6000;

/** A spell icon by its name (e.g. "ability_creature_poison_02"). */
// Keyed by the icon name, so an icon that mounted before its name was known
// starts fresh once it arrives (a fresh mount always loads).
export const GameIcon = (props: {
  icon: string | null | undefined;
  className: string;
}) => {
  const { icon } = props;
  return <GameIconInner key={icon ?? ''} {...props} />;
};

const GameIconInner = ({
  icon,
  className,
}: {
  icon: string | null | undefined;
  className: string;
}) => {
  const [data, setData] = React.useState<{
    icon: string;
    url: string | null;
  } | null>(() =>
    icon && iconData.has(icon)
      ? { icon, url: iconData.get(icon) ?? null }
      : null,
  );
  // Which CDN this icon is on, once the app had nothing (a new icon starts over).
  const [cdn, setCdn] = React.useState<{
    icon: string | null | undefined;
    n: number;
  }>({
    icon,
    n: 0,
  });
  const [loaded, setLoaded] = React.useState('');

  React.useEffect(() => {
    if (!icon) return undefined;
    let live = true;
    loadIconData(icon).then((url) => {
      if (live) setData({ icon, url });
    });
    return () => {
      live = false;
    };
  }, [icon]);

  const appData = data && data.icon === icon ? data : null;
  const cdnIndex = cdn.icon === icon ? cdn.n : 0;
  let src = '';
  if (icon && appData) {
    if (appData.url && cdnIndex === 0) src = appData.url;
    else {
      const i = appData.url ? cdnIndex - 1 : cdnIndex;
      const cdns = cdnsFor(icon);
      if (i < cdns.length) src = cdns[i](icon);
    }
  }

  const next = React.useCallback(
    () => setCdn({ icon, n: cdnIndex + 1 }),
    [icon, cdnIndex],
  );

  React.useEffect(() => {
    if (!src || src.startsWith('data:') || loaded === src) return undefined;
    const timer = setTimeout(next, ICON_SOURCE_MS);
    return () => clearTimeout(timer);
  }, [src, loaded, next]);

  if (!src) {
    return <span className={`${className} border border-card bg-card/50`} />;
  }
  return (
    <img
      key={src.length > 200 ? `data:${icon}` : src}
      src={src}
      alt=""
      draggable={false}
      onLoad={() => setLoaded(src)}
      onError={next}
      className={className}
    />
  );
};

const DIFFICULTY: Record<number, string> = {
  14: 'Normal',
  15: 'Heroic',
  16: 'Mythic',
  17: 'LFR',
  233: 'Mythic',
};

const TAG_LABEL: Record<string, string> = {
  tank: 'Tank',
  healer: 'Healer',
  damage: 'Damage',
  heroic: 'Heroic',
  mythic: 'Mythic',
  deadly: 'Deadly',
  important: 'Important',
  interruptible: 'Interruptible',
  magic: 'Magic',
  curse: 'Curse',
  poison: 'Poison',
  disease: 'Disease',
  enrage: 'Enrage',
  bleed: 'Bleed',
};

export const tagLabel = (tag: string) => TAG_LABEL[tag] ?? tag;

/** "Digestive Juices (raid-wide)" -> "Digestive Juices" */
export const abilityName = (name: string) =>
  name.replace(/ \(raid-wide\)$/, '');

const keyOf = (spellId: number, encounterId?: number, difficultyId?: number) =>
  `${spellId}:${encounterId ?? ''}:${difficultyId ?? ''}`;

/** Forget cached cards, e.g. after the avoidable list changed. */
export const clearAbilityCards = () => cache.clear();

type Props = {
  name: string;
  spellId?: number | null;
  encounterId?: number;
  difficultyId?: number;
  canEdit?: boolean;
  className?: string;
};

const CARD_WIDTH = 380;

/**
 * An ability name with a hover card. Without a spell ID it's plain text.
 */
const AbilityName = (props: Props) => {
  const { name, spellId, encounterId, difficultyId, canEdit, className } =
    props;
  const anchor = React.useRef<HTMLSpanElement>(null);
  const card = React.useRef<HTMLDivElement>(null);
  // Set while focus is handed back to the name after Escape, so that focus
  // doesn't open the card again.
  const returning = React.useRef(false);
  const [open, setOpen] = React.useState(false);
  const [pos, setPos] = React.useState({ left: 0, top: 0, above: false });
  const [data, setData] = React.useState<AbilityCardData | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const showTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const hideTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  // Which ask for the card is the newest.
  const loadSeq = React.useRef(0);

  React.useEffect(() => {
    const seq = loadSeq;
    return () => {
      clearTimeout(showTimer.current);
      clearTimeout(hideTimer.current);
      // Nothing lands after the card is gone.
      seq.current += 1;
    };
  }, []);

  if (!spellId) return <span className={className}>{name}</span>;

  const load = async () => {
    const key = keyOf(spellId, encounterId, difficultyId);
    // Only the newest ask may show (the spell can change while one is out).
    loadSeq.current += 1;
    const mine = loadSeq.current;
    const hit = cache.get(key);
    if (hit) {
      setData(hit);
      return;
    }
    const response = await call<AbilityCardData>({
      action: 'journalSpell',
      spellId,
      encounterId,
      difficultyId,
      name: abilityName(name),
    });
    // A newer ask (or clearAbilityCards after a change) wins: an older
    // answer neither shows nor goes back into the cache.
    if (mine !== loadSeq.current) return;
    if (response.ok) cache.set(key, response.data);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setData(response.data);
  };

  const place = () => {
    const rect = anchor.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.min(
      Math.max(8, rect.left),
      window.innerWidth - CARD_WIDTH - 8,
    );
    // Below the name, or above it near the bottom of the window.
    const below = rect.bottom + 6;
    const above = below + 300 > window.innerHeight;
    setPos({ left, top: above ? rect.top - 6 : below, above });
    setOpen(true);
    load();
  };

  const show = () => {
    clearTimeout(hideTimer.current);
    showTimer.current = setTimeout(place, 250);
  };

  // Keyboard: Enter or Space opens the card now and moves focus into it (so
  // its button can be reached); Escape closes it and gives focus back.
  const closeNow = () => {
    clearTimeout(showTimer.current);
    clearTimeout(hideTimer.current);
    setOpen(false);
  };
  const leavingTo = (e: React.FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    return !!to && (card.current?.contains(to) || anchor.current?.contains(to));
  };

  const hide = () => {
    clearTimeout(showTimer.current);
    hideTimer.current = setTimeout(() => setOpen(false), 200);
  };

  const toggleAvoidable = async () => {
    if (!data || !encounterId) return;
    setBusy(true);
    const response = await call({
      action: 'avoidableToggle',
      encounterId,
      spellId,
      name: data.name ?? abilityName(name),
      on: !data.avoidable,
    });
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    clearAbilityCards();
    setData({ ...data, avoidable: !data.avoidable });
  };

  const copyId = () => {
    navigator.clipboard?.writeText(String(spellId)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const cardEl = open
    ? ReactDOM.createPortal(
        <div
          ref={card}
          role="dialog"
          aria-label={abilityName(name)}
          tabIndex={-1}
          onMouseEnter={() => clearTimeout(hideTimer.current)}
          onMouseLeave={hide}
          onFocus={() => clearTimeout(hideTimer.current)}
          onBlur={(e) => {
            if (!leavingTo(e)) hide();
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            closeNow();
            returning.current = true;
            anchor.current?.focus();
            returning.current = false;
          }}
          className="glass-overlay ag-pop fixed z-50 rounded-2xl border border-panel-line p-3 flex flex-col gap-y-2.5 text-sm focus:outline-none"
          style={{
            left: pos.left,
            top: pos.top,
            width: CARD_WIDTH,
            transform: pos.above ? 'translateY(-100%)' : undefined,
          }}
        >
          <div className="flex items-center gap-x-3">
            <GameIcon
              icon={data?.icon}
              className="w-10 h-10 rounded-lg border border-brand/60 shrink-0"
            />
            <div className="flex flex-col min-w-0">
              <span className="font-semibold text-foreground-lighter truncate">
                {data?.name ?? abilityName(name)}
              </span>
              <span className="text-xs text-foreground">
                {difficultyId ? (
                  <span className="text-brand">
                    {DIFFICULTY[difficultyId] ?? `Difficulty ${difficultyId}`}
                  </span>
                ) : null}
                {difficultyId ? ' · ' : ''}
                Spell ID {spellId}
              </span>
            </div>
            <button
              type="button"
              aria-label="Copy spell ID"
              title="Copy spell ID"
              onClick={copyId}
              className="ml-auto w-8 h-8 rounded-lg border border-panel-line flex items-center justify-center transition-colors hover:bg-panel-raised hover:text-foreground-lighter"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>

          {data && data.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {data.tags.map((tag) => (
                <span
                  key={tag}
                  className="text-[11px] px-2 py-0.5 rounded-full border border-panel-line bg-panel-raised text-foreground-lighter"
                >
                  {tagLabel(tag)}
                </span>
              ))}
            </div>
          )}

          {!data && !error && (
            <p className="text-xs text-foreground">Loading…</p>
          )}
          {data?.text && (
            <p className="m-0 text-[13px] leading-relaxed text-foreground-lighter whitespace-pre-line max-h-48 overflow-y-auto">
              {data.text}
            </p>
          )}
          {data && !data.text && (
            <p className="text-xs text-foreground">
              No tooltip text for this spell yet.
            </p>
          )}

          {data?.stats && (
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-panel-line bg-panel-deep p-2.5">
              <div className="flex flex-col">
                <span className="text-base font-semibold num text-foreground-lighter">
                  {data.stats.wipes}
                </span>
                <span className="text-[11px] text-foreground">
                  pulls it ended
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-base font-semibold num text-foreground-lighter">
                  {data.stats.deaths}
                </span>
                <span className="text-[11px] text-foreground">
                  raiders killed
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-base font-semibold num text-foreground-lighter">
                  {data.stats.earlyDeaths}
                </span>
                <span className="text-[11px] text-foreground">
                  early deaths
                </span>
              </div>
              {(data.stats.spellIds ?? []).some((id) => id !== spellId) && (
                <span className="col-span-3 text-[11px] text-foreground">
                  Hits as{' '}
                  {(data.stats.spellIds ?? [])
                    .filter((id) => id !== spellId)
                    .slice(0, 6)
                    .join(', ')}
                </span>
              )}
              <span className="col-span-3 text-[11px] text-foreground">
                All your pulls on this boss
                {difficultyId
                  ? ` on ${DIFFICULTY[difficultyId] ?? 'this difficulty'}`
                  : ''}
              </span>
            </div>
          )}

          {canEdit && encounterId && data && (
            <button
              type="button"
              disabled={busy}
              onClick={toggleAvoidable}
              className={`h-9 rounded-md text-[13px] font-semibold flex items-center justify-center gap-x-1.5 ${
                data.avoidable
                  ? 'border border-brand text-brand'
                  : 'bg-brand text-primary-foreground'
              }`}
            >
              {data.avoidable ? <Check size={14} /> : <Plus size={14} />}
              {data.avoidable
                ? 'On the avoidable list (click to remove)'
                : 'Add to avoidable for this boss'}
            </button>
          )}
          {error && <p className="text-xs text-error-text">{error}</p>}
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      <span
        ref={anchor}
        role="button"
        tabIndex={0}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={() => {
          if (!returning.current) show();
        }}
        onBlur={(e) => {
          if (!leavingTo(e)) hide();
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            closeNow();
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            clearTimeout(showTimer.current);
            place();
            // The card mounts on the next render; then focus moves into it.
            requestAnimationFrame(() => card.current?.focus());
          }
        }}
        className={`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 rounded-sm underline decoration-dotted decoration-foreground/50 underline-offset-[3px] cursor-help ${className ?? ''}`}
      >
        {name}
      </span>
      {cardEl}
    </>
  );
};

export default AbilityName;

type Scope = {
  encounterId?: number;
  difficultyId?: number;
  spellIds?: Record<string, number>;
  canEdit?: boolean;
};

const AbilityContext = React.createContext<Scope>({});

/** Which boss and difficulty the ability names inside belong to. */
export const AbilityScope = ({
  children,
  ...scope
}: Scope & { children: React.ReactNode }) => {
  const { encounterId, difficultyId, spellIds, canEdit } = scope;
  const value = React.useMemo(
    () => ({ encounterId, difficultyId, spellIds, canEdit }),
    [encounterId, difficultyId, spellIds, canEdit],
  );
  return (
    <AbilityContext.Provider value={value}>{children}</AbilityContext.Provider>
  );
};

/**
 * An ability name inside an AbilityScope: finds its spell ID by name and
 * shows the hover card. `spellId` overrides the lookup.
 */
export const Ability = ({
  name,
  spellId,
  className,
}: {
  name: string;
  spellId?: number | null;
  className?: string;
}) => {
  const scope = React.useContext(AbilityContext);
  const id = spellId ?? scope.spellIds?.[abilityName(name)] ?? null;
  return (
    <AbilityName
      name={name}
      spellId={id}
      encounterId={scope.encounterId}
      difficultyId={scope.difficultyId}
      canEdit={scope.canEdit}
      className={className}
    />
  );
};
