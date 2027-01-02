// [RoomFortyRecorder] Loot page: the My wishlist tab (wave 5).
// Character + spec picker (my card's characters), loot table by boss or by
// slot across the season's raids with the approximate "my spec can use"
// filter, rank buttons, note, cross off (with armory/ledger Obtained
// proposals), want-in per boss, sim gain chips (ST default, target switcher
// showing only existing buckets), "M+ covers it", "Other / tier" group, sim
// import box, sim age + re-sim hint, "Not in this season" (old ranks), and my
// ledger rows. A sim from an earlier season is shown and marked, not used.
import React from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import { Segmented } from '../../components/Segmented/Segmented';
import { useScopedIds } from '../../components/SettingsCard/SettingsCard';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { subscribeLive } from '../../liveEvents';
import { getWoWClassColor } from '../../rendererutils';
import { isClassToken, specLabel, specsOfClass } from '../../roster/classData';
import { characterKey } from '../../roster/model';
import { useRosterReport } from '../../roster/useRoster';
import { refreshPermissions } from '../../usePermissions';
import { deleteSim, getLedger, getSims } from '../api';
import { useLootContext } from '../context';
import {
  CONTENT_LABEL,
  CONTENTS,
  EMPTY_WISH_CHAR,
  isOldSim,
  KIND_LABEL,
  LOOT_LIMITS,
  LedgerRow,
  LootContent,
  LootTableItem,
  markGot,
  rankItem,
  seasonAt,
  setWant,
  simKey,
  SimRecord,
  SimTargets,
  TARGETS_LABEL,
  unrankItem,
  WishRank,
} from '../model';
import { useViewerKey, useWishlistDoc } from '../useLoot';
import {
  availableTargets,
  canSpecUseItem,
  clearWishOps,
  findMplusCover,
  formatSimAge,
  isResimSuggested,
  normalizeBlizzardSlot,
  oldWishIds,
  seasonItemIds,
  SLOT_LABEL,
  SLOT_ORDER,
  unmappedSimItems,
} from './derive';
import SyncLine from '../SyncLine';
import {
  OMNIUM_NOTE,
  ownSimTitle,
  SIM_CONTENT_CHOICES,
  SimPick,
  simSourceLabel,
} from '../sims/derive';
import SimMine from '../sims/SimMine';
import OldRanks from './OldRanks';
import SimImportBox from './SimImportBox';
import WishlistItemRow from './WishlistItemRow';

type GroupMode = 'boss' | 'slot';
type WantMode = 'heroic' | 'mythic' | 'both' | null;

const WANT_OPTIONS: { value: WantMode; label: string }[] = [
  { value: null, label: 'None' },
  { value: 'heroic', label: 'Heroic' },
  { value: 'mythic', label: 'Mythic' },
  { value: 'both', label: 'Both' },
];

const MyWishlistTab = () => {
  const { team, settings, table, me, active } = useLootContext();
  const sid = useScopedIds();
  const wishlist = useWishlistDoc(me.pid);
  const rosterReport = useRosterReport();

  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [selectedCid, setSelectedCid] = React.useState<string>('');
  const [selectedSpec, setSelectedSpec] = React.useState<number>(0);
  const [content, setContent] = React.useState<LootContent>('raid-myth');
  const [targets, setTargets] = React.useState<SimTargets>('st');
  const [groupBy, setGroupBy] = React.useState<GroupMode>('boss');
  const [specFilterOnly, setSpecFilterOnly] = React.useState(true);

  const [simsByCid, setSimsByCid] = React.useState<
    Record<string, Record<string, SimRecord>>
  >({});
  const [simsError, setSimsError] = React.useState<string | null>(null);
  const [simsLoaded, setSimsLoaded] = React.useState(false);
  // The last "Clear old ranks", while it can still be undone.
  const [cleared, setCleared] = React.useState<{
    cid: string;
    count: number;
  } | null>(null);
  const [ledgerRows, setLedgerRows] = React.useState<LedgerRow[]>([]);
  const [deletingSim, setDeletingSim] = React.useState(false);
  const [confirmDeleteSimKey, setConfirmDeleteSimKey] = React.useState<
    string | null
  >(null);

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);

  // Someone else is looking: drop the last account's sims and awards.
  const viewer = useViewerKey(me);
  const [rowsFor, setRowsFor] = React.useState(viewer);
  if (rowsFor !== viewer) {
    setRowsFor(viewer);
    setSimsByCid({});
    setSimsError(null);
    setSimsLoaded(false);
    setCleared(null);
    setLedgerRows([]);
  }

  // Only the newest answer counts.
  const simsAsked = React.useRef(0);
  const ledgerAsked = React.useRef(0);

  const loadSims = React.useCallback(() => {
    simsAsked.current += 1;
    const mine = simsAsked.current;
    getSims()
      .then((res) => {
        if (mine !== simsAsked.current) return;
        if (!res.ok) {
          if (res.status !== 501) setSimsError(res.error);
          return;
        }
        setSimsByCid(res.data.sims ?? {});
        setSimsError(null);
        setSimsLoaded(true);
      })
      .catch(() => {});
  }, []);

  const loadLedger = React.useCallback(() => {
    ledgerAsked.current += 1;
    const mine = ledgerAsked.current;
    getLedger()
      .then((res) => {
        if (mine !== ledgerAsked.current || !res.ok) return;
        setLedgerRows(res.data.rows ?? []);
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    loadSims();
    loadLedger();
    return subscribeLive(({ event }) => {
      if (event === 'lootSims' || event === 'resync') loadSims();
      if (event === 'lootLedger' || event === 'resync') loadLedger();
    });
  }, [loadSims, loadLedger, viewer]);

  // Resolve active character (default to first on my card).
  const activeCid =
    selectedCid && me.cids.includes(selectedCid)
      ? selectedCid
      : (me.cids[0] ?? null);
  const activeChar = activeCid ? team.data.chars[activeCid] : undefined;

  // Resolve spec list and active spec for the chosen character.
  const activeClass = activeChar?.class ?? '';
  const classSpecs = React.useMemo(
    () => (activeClass ? specsOfClass(activeClass) : []),
    [activeClass],
  );
  const activeSpec =
    selectedSpec && classSpecs.includes(selectedSpec)
      ? selectedSpec
      : activeChar?.spec && classSpecs.includes(activeChar.spec)
        ? activeChar.spec
        : (classSpecs[0] ?? activeChar?.spec ?? 0);

  // Enabled contents from Loot settings.
  const enabledContents = React.useMemo(
    () => CONTENTS.filter((c) => settings.data.contents[c] !== false),
    [settings.data.contents],
  );
  const activeContent: LootContent = enabledContents.includes(content)
    ? content
    : (enabledContents[0] ?? 'raid-myth');

  // Show what was just asked for, so its results are on screen when done.
  const showSim = (what: SimPick) => {
    setContent(what.content);
    setTargets(what.targets);
    setSelectedSpec(0);
  };

  const charSims = activeCid ? simsByCid[activeCid] : undefined;
  const isOld = (sim: SimRecord) =>
    isOldSim(settings.data, sim.simmedAt, nowMs);
  const currentSims = Object.fromEntries(
    Object.entries(charSims ?? {}).filter(([, sim]) => !isOld(sim)),
  );
  // A new sim wins over an old one: old target counts only show on their own.
  const newTargets = availableTargets(currentSims, activeContent, activeSpec);
  const existingTargets = newTargets.length
    ? newTargets
    : availableTargets(charSims, activeContent, activeSpec);
  const activeTargets: SimTargets = existingTargets.includes(targets)
    ? targets
    : existingTargets.includes('st')
      ? 'st'
      : (existingTargets[0] ?? 'st');

  const activeSim: SimRecord | undefined =
    charSims && activeSpec
      ? charSims[
          simKey({
            content: activeContent,
            specId: activeSpec,
            targets: activeTargets,
          })
        ]
      : undefined;

  const activeOld = activeSim !== undefined && isOld(activeSim);
  const usableSim = activeOld ? undefined : activeSim;

  // M+ sim for "M+ covers it" comparison (same spec/targets, falling back to ST).
  const mplusSim: SimRecord | undefined = activeSpec
    ? (currentSims[
        simKey({
          content: 'mplus',
          specId: activeSpec,
          targets: activeTargets,
        })
      ] ??
      currentSims[
        simKey({ content: 'mplus', specId: activeSpec, targets: 'st' })
      ])
    : undefined;

  // Match armory report for re-sim hint and "Equipped" obtained proposals.
  const reportChar = React.useMemo(() => {
    if (!activeChar || !rosterReport.report) return null;
    const key = characterKey(activeChar.name, activeChar.realm);
    return rosterReport.report.characters.find((c) => c.key === key) ?? null;
  }, [activeChar, rosterReport.report]);

  const equippedIds = React.useMemo(() => {
    const set = new Set<number>();
    (reportChar?.gear ?? []).forEach((g) => {
      if (g.itemId) set.add(g.itemId);
    });
    return set;
  }, [reportChar]);

  const myCharLedger = React.useMemo(
    () => (activeCid ? ledgerRows.filter((r) => r.cid === activeCid) : []),
    [ledgerRows, activeCid],
  );

  const awardedIds = React.useMemo(() => {
    const set = new Set<number>();
    myCharLedger.forEach((r) => set.add(r.itemId));
    return set;
  }, [myCharLedger]);

  const wishChar =
    (activeCid ? wishlist.data.chars[activeCid] : undefined) ?? EMPTY_WISH_CHAR;
  const wishlistReady = wishlist.status === 'ready';

  const resimHint = isResimSuggested(
    usableSim?.charIlvl ?? null,
    reportChar?.ilvl ?? null,
  );
  const staleSim =
    activeSim !== undefined && nowMs - activeSim.simmedAt > 14 * 86400000;

  // Without a configured season nothing is old.
  const season =
    settings.status === 'ready' ? seasonAt(settings.data, nowMs) : null;
  const tableIds = season ? seasonItemIds(table, season) : null;
  const oldIds =
    season && tableIds && simsLoaded && !simsError && wishlistReady
      ? oldWishIds(
          wishChar,
          tableIds,
          Object.values(currentSims),
          season.startAt,
          Object.values(charSims ?? {}),
          table.table?.raids.map((raid) => raid.id) ?? [],
        )
      : [];
  // Old entries are part of the 80 that a refused rank ran into.
  const oldFillLimit =
    wishlist.refusal?.startsWith(`At most ${LOOT_LIMITS.itemsPerChar} items`) &&
    (['items', 'got'] as const).some(
      (part) =>
        Object.keys(wishChar[part]).length >= LOOT_LIMITS.itemsPerChar &&
        oldIds.some((id) => wishChar[part][String(id)] !== undefined),
    );

  const activeCharSpec = activeChar?.spec ?? 0;

  /** Any further change ends the offer to undo the last clear. */
  const send = React.useCallback<typeof wishlist.send>(
    (ops) => {
      setCleared(null);
      wishlist.send(ops);
    },
    [wishlist],
  );

  const handleClearOld = () => {
    if (!activeCid || !oldIds.length) return;
    send(clearWishOps(wishChar, activeCid, oldIds));
    setCleared({ cid: activeCid, count: oldIds.length });
  };

  const handleRank = React.useCallback(
    (itemId: number, rank: WishRank | null) => {
      if (!activeCid || !wishlistReady) return;
      if (rank === null) {
        send(unrankItem(activeCid, itemId));
        return;
      }
      const prev = wishChar.items[String(itemId)];
      const isOffSpec =
        activeCharSpec > 0 && activeSpec > 0 && activeSpec !== activeCharSpec;
      send(
        rankItem(wishlist.data, activeCid, itemId, {
          rank,
          note: prev?.note ?? '',
          ...(isOffSpec ? { spec: activeSpec } : {}),
          at: Date.now(),
        }),
      );
    },
    [
      activeCid,
      activeCharSpec,
      activeSpec,
      wishChar.items,
      wishlist,
      send,
      wishlistReady,
    ],
  );

  const handleNote = React.useCallback(
    (itemId: number, note: string) => {
      if (!activeCid || !wishlistReady) return;
      const prev = wishChar.items[String(itemId)];
      if (!prev) return;
      send(
        rankItem(wishlist.data, activeCid, itemId, {
          ...prev,
          note,
          at: Date.now(),
        }),
      );
    },
    [activeCid, wishChar.items, wishlist, send, wishlistReady],
  );

  const handleToggleGot = React.useCallback(
    (itemId: number) => {
      if (!activeCid || !wishlistReady) return;
      const isGot = wishChar.got[String(itemId)] !== undefined;
      send(
        markGot(wishlist.data, activeCid, itemId, isGot ? null : Date.now()),
      );
    },
    [activeCid, wishChar.got, wishlist, send, wishlistReady],
  );

  const handleWant = (journalEncounterId: number, next: WantMode) => {
    if (!activeCid || !wishlistReady) return;
    send(setWant(wishlist.data, activeCid, journalEncounterId, next));
  };

  const handleDeleteSim = async () => {
    if (!activeCid || !activeSim) return;
    setConfirmDeleteSimKey(null);
    setDeletingSim(true);
    const res = await deleteSim(activeCid, activeSim.key);
    setDeletingSim(false);
    if (!res.ok) {
      setSimsError(res.error);
      return;
    }
    loadSims();
  };

  const unmapped = unmappedSimItems(usableSim, table.table);

  // Build By-slot grouping across all raids in the loot table.
  const bySlot = React.useMemo(() => {
    const groups = new Map<
      string,
      { item: LootTableItem; bossName: string; raidName: string }[]
    >();
    const seen = new Set<number>();
    (table.table?.raids ?? []).forEach((raid) => {
      raid.bosses.forEach((boss) => {
        (boss.items ?? []).forEach((it) => {
          if (seen.has(it.id)) return;
          if (
            specFilterOnly &&
            activeChar &&
            !canSpecUseItem(it, activeSpec, activeChar.class)
          ) {
            return;
          }
          seen.add(it.id);
          const normSlot = normalizeBlizzardSlot(it.slot);
          const groupKey = SLOT_ORDER.includes(
            normSlot as (typeof SLOT_ORDER)[number],
          )
            ? normSlot
            : 'other';
          const list = groups.get(groupKey) ?? [];
          list.push({ item: it, bossName: boss.name, raidName: raid.name });
          groups.set(groupKey, list);
        });
      });
    });
    return SLOT_ORDER.filter((s) => (groups.get(s)?.length ?? 0) > 0).map(
      (slot) => ({
        slot,
        label: SLOT_LABEL[slot] ?? slot,
        entries: groups.get(slot) ?? [],
      }),
    );
  }, [table.table, specFilterOnly, activeChar, activeSpec]);

  if (!me.pid || me.cids.length === 0) {
    let notice = (
      <EmptyState>
        Claim a Roster card and add your character on the Roster page first to
        build your wishlist and import sims.
      </EmptyState>
    );
    // Only say that once the team and who I am are both known.
    if (team.status === 'failed') {
      notice = (
        <ErrorState
          error={team.error ?? ''}
          what="Couldn't load the raid team"
          onRetry={() => {
            team.reload();
            refreshPermissions(); // asks who I am again too
          }}
        />
      );
    } else if (team.status === 'loading' || !me.discordId) {
      notice = <LoadingState label="Loading your characters…" />;
    }
    return (
      <div className="flex flex-col gap-4">
        {notice}
        <SimImportBox
          selectedCid={null}
          onImported={() => {
            loadSims();
          }}
        />
      </div>
    );
  }

  const charColor =
    activeChar?.class && isClassToken(activeChar.class)
      ? getWoWClassColor(activeChar.class)
      : undefined;

  const proposedReasonOf = (itemId: number): 'equipped' | 'awarded' | null => {
    if (equippedIds.has(itemId)) return 'equipped';
    if (awardedIds.has(itemId)) return 'awarded';
    return null;
  };

  const controlCls =
    'h-8 rounded-md border border-panel-line bg-walnut px-2.5 text-xs text-foreground-lighter focus:border-brand focus:outline-none';

  return (
    <div className="flex flex-col gap-4">
      {wishlist.refusal && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-md border border-error-border bg-panel px-3 py-2 text-xs"
        >
          <span className="text-error-text">
            {wishlist.refusal}
            {oldFillLimit ? '. Clearing old ranks frees space.' : ''}
          </span>
          <Button variant="ghost" size="xs" onClick={wishlist.clearRefusal}>
            Dismiss
          </Button>
        </div>
      )}

      <SyncLine doc={wishlist} />

      {/* Character, spec, content, target bucket & filter bar */}
      <div className="surface-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={sid('char')} className="sr-only">
            Character
          </label>
          <select
            id={sid('char')}
            value={activeCid ?? ''}
            onChange={(e) => {
              setSelectedCid(e.target.value);
              setSelectedSpec(0);
            }}
            className={controlCls}
            style={charColor ? { color: charColor } : undefined}
          >
            {me.cids.map((cid) => {
              const c = team.data.chars[cid];
              if (!c) return null;
              return (
                <option key={cid} value={cid}>
                  {c.name}
                  {c.realm ? `-${c.realm}` : ''}
                </option>
              );
            })}
          </select>

          {classSpecs.length > 0 && (
            <>
              <label htmlFor={sid('spec')} className="sr-only">
                Specialization
              </label>
              <select
                id={sid('spec')}
                value={activeSpec}
                onChange={(e) => setSelectedSpec(Number(e.target.value))}
                className={controlCls}
              >
                {classSpecs.map((sp) => (
                  <option key={sp} value={sp}>
                    {specLabel(sp) || `Spec ${sp}`}
                    {activeChar?.spec === sp ? ' (Main)' : ''}
                  </option>
                ))}
              </select>
            </>
          )}

          <Segmented
            size="sm"
            label="Sim content"
            value={activeContent}
            onChange={setContent}
            items={enabledContents.map((c) => ({
              key: c,
              label: CONTENT_LABEL[c],
            }))}
          />

          {existingTargets.length > 1 && (
            <Segmented
              size="sm"
              label="Target count"
              value={activeTargets}
              onChange={setTargets}
              items={existingTargets.map((t) => ({
                key: t,
                label: t.toUpperCase(),
              }))}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            size="sm"
            label="Group drops"
            value={groupBy}
            onChange={setGroupBy}
            items={[
              { key: 'boss', label: 'By boss' },
              { key: 'slot', label: 'By slot' },
            ]}
          />

          <label
            htmlFor={sid('spec-filter')}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-foreground"
          >
            <input
              id={sid('spec-filter')}
              type="checkbox"
              checked={specFilterOnly}
              onChange={(e) => setSpecFilterOnly(e.target.checked)}
              className="accent-brand"
            />
            My spec can use
          </label>
        </div>
      </div>

      {/* Our own sims of this character, when the server lets me ask */}
      {activeCid && activeChar && (
        <SimMine
          key={viewer}
          cid={activeCid}
          name={activeChar.name}
          spec={activeChar.spec}
          nameOf={(id) => team.data.chars[id]?.name ?? 'Unknown'}
          contents={SIM_CONTENT_CHOICES.filter((c) =>
            enabledContents.includes(c.key),
          )}
          viewContent={activeContent}
          officer={me.lootEdit}
          enabled={me.lootView}
          active={active}
          raiders={settings.data.sims?.raiders === true}
          onSent={showSim}
        />
      )}

      {/* Active sim status + age + re-sim hint */}
      {activeSim && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-panel-line bg-panel-deep px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className="font-medium text-foreground-lighter"
              title={
                activeSim.source === 'simc' ? ownSimTitle(activeSim) : undefined
              }
            >
              {simSourceLabel(activeSim.source)} ·{' '}
              {CONTENT_LABEL[activeSim.content]} (
              {TARGETS_LABEL[activeSim.targets]})
            </span>
            <span
              className={
                staleSim || activeOld ? 'text-brand' : 'text-foreground'
              }
            >
              Simmed {formatSimAge(activeSim.simmedAt, nowMs)}
              {activeOld ? ', from last season, sim again' : ''}
            </span>
            {activeSim.charIlvl !== null && (
              <span className="text-foreground">
                Sim ilvl {activeSim.charIlvl}
              </span>
            )}
            {activeSim.source === 'simc' && (
              <span className="text-foreground">{OMNIUM_NOTE}</span>
            )}
            {activeSim.stage !== null && activeSim.source !== 'simc' && (
              <span className="text-foreground">Stage {activeSim.stage}</span>
            )}
            {resimHint && (
              <span className="inline-flex items-center gap-1 rounded border border-brand/50 bg-brand/15 px-2 py-0.5 text-brand">
                <AlertTriangle size={12} />
                Armory ilvl moved ({activeSim.charIlvl} → {reportChar?.ilvl}) —
                re-sim suggested
              </span>
            )}
          </div>
          {confirmDeleteSimKey === `${activeCid}:${activeSim.key}` ? (
            <div className="inline-flex items-center gap-1.5">
              <span className="text-foreground">Remove?</span>
              <Button
                variant="ghost"
                size="xs"
                disabled={deletingSim}
                onClick={handleDeleteSim}
                className="text-error-text hover:text-error-text"
              >
                Yes
              </Button>
              <Button
                variant="ghost"
                size="xs"
                disabled={deletingSim}
                onClick={() => setConfirmDeleteSimKey(null)}
              >
                No
              </Button>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              disabled={deletingSim}
              onClick={() =>
                setConfirmDeleteSimKey(`${activeCid}:${activeSim.key}`)
              }
              className="gap-1 text-foreground hover:text-error-text"
            >
              <Trash2 size={12} />
              Remove sim
            </Button>
          )}
        </div>
      )}

      {simsError && <ErrorState error={simsError} what="Sim status" compact />}

      {wishlist.status === 'loading' && (
        <LoadingState label="Loading your wishlist…" />
      )}
      {wishlist.status === 'failed' && (
        <ErrorState
          error={wishlist.error ?? 'Could not load your wishlist'}
          what="Wishlist"
          onRetry={wishlist.reload}
          compact
        />
      )}

      {/* Import box */}
      <SimImportBox
        selectedCid={activeCid}
        onImported={(cid) => {
          if (me.cids.includes(cid)) setSelectedCid(cid);
          loadSims();
        }}
      />

      {/* Loot table */}
      {table.status === 'loading' && (
        <LoadingState label="Loading season loot table…" />
      )}
      {table.status === 'failed' && table.error && (
        <ErrorState
          error={table.error}
          what="Couldn't load the loot table"
          onRetry={() => table.reload()}
        />
      )}

      {table.status === 'ready' &&
        table.table &&
        table.table.raids.length === 0 && (
          <EmptyState>
            No raids are configured for this season yet. An officer can set them
            in Loot settings.
          </EmptyState>
        )}

      {table.status === 'ready' &&
        table.table &&
        groupBy === 'boss' &&
        table.table.raids.map((raid) => (
          <div key={raid.id} className="flex flex-col gap-3">
            <h2 className="font-display text-lg font-bold text-foreground-lighter">
              {raid.name}
            </h2>
            {raid.bosses.map((boss) => {
              const items = (boss.items ?? []).filter((it) =>
                specFilterOnly && activeChar
                  ? canSpecUseItem(it, activeSpec, activeChar.class)
                  : true,
              );
              const wantVal: WantMode =
                wishChar.want[String(boss.journalId)] ?? null;
              return (
                <section
                  key={boss.journalId}
                  className="surface-card overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-panel-line bg-panel-deep px-4 py-2.5">
                    <h3 className="font-display text-sm font-bold text-foreground-lighter">
                      {boss.name}
                    </h3>
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-foreground">Want in:</span>
                      <Segmented
                        size="xs"
                        label={`Want in for ${boss.name}`}
                        disabled={!wishlistReady}
                        value={wantVal ?? 'none'}
                        onChange={(k) =>
                          handleWant(
                            boss.journalId,
                            k === 'none'
                              ? null
                              : (k as Exclude<WantMode, null>),
                          )
                        }
                        items={WANT_OPTIONS.map((opt) => ({
                          key: opt.value ?? 'none',
                          label: opt.label,
                        }))}
                      />
                    </div>
                  </div>

                  {boss.items === null ? (
                    <div className="px-4 py-3 text-xs text-foreground">
                      {table.table?.pending
                        ? 'Loading drops from Blizzard journal…'
                        : 'No drops in the journal yet'}
                    </div>
                  ) : items.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-foreground">
                      No matching drops for this spec.
                    </div>
                  ) : (
                    <div className="divide-y divide-panel-line">
                      {items.map((it) => {
                        const simItem = activeSim?.items[String(it.id)];
                        const cover = findMplusCover(
                          it.slot,
                          usableSim?.items[String(it.id)],
                          mplusSim,
                          activeContent,
                        );
                        return (
                          <WishlistItemRow
                            key={it.id}
                            itemId={it.id}
                            name={it.name}
                            slot={normalizeBlizzardSlot(it.slot)}
                            wish={wishChar.items[String(it.id)]}
                            gotAt={wishChar.got[String(it.id)]}
                            proposedReason={proposedReasonOf(it.id)}
                            simItem={simItem}
                            mplusCover={cover}
                            disabled={!wishlistReady}
                            onRank={(r) => handleRank(it.id, r)}
                            onNote={(n) => handleNote(it.id, n)}
                            onToggleGot={() => handleToggleGot(it.id)}
                          />
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ))}

      {table.status === 'ready' && table.table && groupBy === 'slot' && (
        <div className="flex flex-col gap-3">
          {bySlot.map((group) => (
            <section key={group.slot} className="surface-card overflow-hidden">
              <div className="border-b border-panel-line bg-panel-deep px-4 py-2.5">
                <h3 className="font-display text-sm font-bold text-foreground-lighter">
                  {group.label}
                </h3>
              </div>
              <div className="divide-y divide-panel-line">
                {group.entries.map(({ item, bossName }) => {
                  const simItem = activeSim?.items[String(item.id)];
                  const cover = findMplusCover(
                    item.slot,
                    usableSim?.items[String(item.id)],
                    mplusSim,
                    activeContent,
                  );
                  return (
                    <WishlistItemRow
                      key={item.id}
                      itemId={item.id}
                      name={item.name}
                      slot={group.slot}
                      subtitle={bossName}
                      wish={wishChar.items[String(item.id)]}
                      gotAt={wishChar.got[String(item.id)]}
                      proposedReason={proposedReasonOf(item.id)}
                      simItem={simItem}
                      mplusCover={cover}
                      disabled={!wishlistReady}
                      onRank={(r) => handleRank(item.id, r)}
                      onNote={(n) => handleNote(item.id, n)}
                      onToggleGot={() => handleToggleGot(item.id)}
                    />
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Other / tier group for unmapped sim items (never dropped) */}
      {unmapped.length > 0 && (
        <section className="surface-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-panel-line bg-panel-deep px-4 py-2.5">
            <h3 className="font-display text-sm font-bold text-foreground-lighter">
              Other / tier
            </h3>
            <span className="text-xs text-foreground">
              {unmapped.length} sim item{unmapped.length === 1 ? '' : 's'} not
              listed under a raid boss
            </span>
          </div>
          <div className="divide-y divide-panel-line">
            {unmapped.map(({ itemId, simItem }) => (
              <WishlistItemRow
                key={itemId}
                itemId={itemId}
                name={`Item #${itemId}`}
                slot={normalizeBlizzardSlot(simItem.slot)}
                wish={wishChar.items[String(itemId)]}
                gotAt={wishChar.got[String(itemId)]}
                proposedReason={proposedReasonOf(itemId)}
                simItem={simItem}
                mplusCover={findMplusCover(
                  simItem.slot,
                  simItem,
                  mplusSim,
                  activeContent,
                )}
                disabled={!wishlistReady}
                onRank={(r) => handleRank(itemId, r)}
                onNote={(n) => handleNote(itemId, n)}
                onToggleGot={() => handleToggleGot(itemId)}
              />
            ))}
          </div>
        </section>
      )}

      {cleared && cleared.cid === activeCid && !wishlist.refusal && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-panel-line bg-panel-deep px-4 py-2 text-xs"
        >
          <span className="text-foreground">
            Cleared {cleared.count} old item{cleared.count === 1 ? '' : 's'}.
          </span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              wishlist.undo();
              setCleared(null);
            }}
          >
            Undo
          </Button>
        </div>
      )}

      <OldRanks
        key={activeCid}
        ids={oldIds}
        wish={wishChar}
        onClear={handleClearOld}
      />

      {/* My ledger rows for this character */}
      <section className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-panel-line bg-panel-deep px-4 py-2.5">
          <h3 className="font-display text-sm font-bold text-foreground-lighter">
            My loot this season
          </h3>
          <span className="text-xs text-foreground">
            {myCharLedger.length} row{myCharLedger.length === 1 ? '' : 's'}
          </span>
        </div>
        {myCharLedger.length === 0 ? (
          <div className="px-4 py-3 text-xs text-foreground">
            No loot awarded to {activeChar?.name ?? 'this character'} this
            season yet.
          </div>
        ) : (
          <ul className="divide-y divide-panel-line text-xs">
            {myCharLedger.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
              >
                <div className="flex items-center gap-2">
                  <span className="font-medium text-foreground-lighter">
                    {r.itemName}
                  </span>
                  {r.bossName && (
                    <span className="text-foreground">· {r.bossName}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded border border-panel-line bg-panel-deep px-1.5 py-0.5 text-[11px] text-foreground">
                    {KIND_LABEL[r.kind]}
                  </span>
                  <span className="text-foreground">
                    {new Date(r.at).toLocaleDateString()}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default MyWishlistTab;
