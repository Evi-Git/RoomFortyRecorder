// [RoomFortyRecorder] Loot's calls to the guild server (wave 5), through the
// main process (PullDesk.ts action 'loot', paths checked by LOOT_PATH).
// Every call answers `{ ok, data }` or `{ ok: false, error, status? }` and
// never throws. Wishlists and Loot settings are shared documents: see
// useLoot.ts. A 404 means the guild server is older than wave 5; a 501 means
// that part isn't built on the server yet.
import type { Answer } from '../plans/api';
import type {
  LedgerAnswer,
  LedgerRow,
  LootTable,
  SimPreview,
  SimQueueAnswer,
  SimContent,
  SimsAnswer,
  SimStartAnswer,
  SimTargets,
} from './model';

export type { Answer };

const ipc = window.electron.ipcRenderer;

const call = async <T>(
  method: 'get' | 'post' | 'delete',
  path: string,
  body?: unknown,
): Promise<Answer<T>> => {
  try {
    return (await ipc.invoke('pullDesk', [
      { action: 'loot', method, path, ...(body === undefined ? {} : { body }) },
    ])) as Answer<T>;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/** The season's raids, bosses and drops. `refresh` (lootEdit) rebuilds it. */
export const getLootTable = (refresh = false) =>
  call<LootTable>('get', refresh ? '/table?refresh=1' : '/table');

// ---- Sims (loot-sims.mjs) ------------------------------------------------------------

/** My sims, or everyone's with lootEdit. */
export const getSims = () => call<SimsAnswer>('get', '/sims');

/** Fetch and parse a pasted report link or id; nothing is saved. */
export const previewSim = (text: string) =>
  call<SimPreview>('post', '/sims/preview', { text });

/** Save a report for one character (the preview's pick). */
export const importSim = (text: string, cid: string) =>
  call<{ saved: string[] }>('post', '/sims/import', { text, cid });

export const deleteSim = (cid: string, key: string) =>
  call<{ deleted: boolean }>('delete', `/sims/${cid}/${key}`);

// ---- Our own sims (simc-queue.mjs): lootEdit, or a raider's own characters -----------

export const getSimQueue = () => call<SimQueueAnswer>('get', '/simc');

/** Queue our own sims; `replace` sims over pasted ones. */
export const startSims = (
  cids: string[] | 'raid',
  replace: boolean,
  content: SimContent,
  targets: SimTargets,
) =>
  call<SimStartAnswer>('post', '/simc', {
    cids,
    content,
    // None means one target, as older servers always sim.
    ...(targets === 'st' ? {} : { targets }),
    ...(replace ? { replace: true } : {}),
  });

/** Take a sim out of the queue (or stop it), or dismiss a failed one. */
export const cancelSim = (job: string) =>
  call<{ deleted: boolean }>('delete', `/simc/${job}`);

/** Every waiting sim; the running one goes on. */
export const clearSimQueue = () => call<{ deleted: number }>('delete', '/simc');

// ---- Ledger (loot-ledger.mjs) --------------------------------------------------------

/** My rows, or everyone's with lootEdit. No season: the current one. */
export const getLedger = (season?: string) =>
  call<LedgerAnswer>('get', season ? `/ledger?season=${season}` : '/ledger');

/** Officers: parse an RCLootCouncil JSON export; nothing is saved. */
export const previewLedger = (text: string) =>
  call<unknown>('post', '/ledger/preview', { text });

/** Officers: import an RCLootCouncil JSON export (deduped on its ids). */
export const importLedger = (text: string) =>
  call<unknown>('post', '/ledger/import', { text });

/** Officers: add a row by hand, or fix one (same id). */
export const saveLedgerEntry = (row: Partial<LedgerRow>) =>
  call<{ row: LedgerRow }>('post', '/ledger/entry', row);

export const deleteLedgerEntry = (id: string) =>
  call<{ deleted: boolean }>('delete', `/ledger/entry/${id}`);

// ---- Overview (loot-overview.mjs) ----------------------------------------------------

/** Officers' Team view. The shape is loot-overview.mjs's (docs/Loot.md). */
export const getLootOverview = () => call<unknown>('get', '/overview');
