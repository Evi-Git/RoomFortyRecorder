// [RoomFortyRecorder] One item row in My wishlist (wave 5):
// rank buttons (5 fixed names), note, cross off (Obtained + armory/ledger
// proposal), sim gain chip (plus Vault / Catalyst / noise), and "M+ covers it".
import React from 'react';
import { Check, Sparkles } from 'lucide-react';
import {
  LOOT_LIMITS,
  RANK_LABEL,
  RANKS,
  SimItem,
  WishItem,
  WishRank,
} from '../model';
import { formatGain, MplusCover, SLOT_LABEL } from './derive';

type Props = {
  itemId: number;
  name: string;
  slot: string;
  subtitle?: string;
  wish: WishItem | undefined;
  gotAt: number | undefined;
  proposedReason: 'equipped' | 'awarded' | null;
  simItem: SimItem | undefined;
  mplusCover: MplusCover | null;
  disabled?: boolean;
  onRank: (rank: WishRank | null) => void;
  onNote: (note: string) => void;
  onToggleGot: () => void;
};

const SHORT_RANK: Record<WishRank, string> = {
  1: 'BiS',
  2: 'Major',
  3: 'Side',
  4: 'Catalyst',
  5: 'DNW',
};

const rankButtonClass = (rank: WishRank, active: boolean): string => {
  if (!active) {
    return 'border-panel-line bg-walnut text-foreground hover:border-foreground/50 hover:text-foreground-lighter';
  }
  if (rank === 1) return 'border-brand bg-brand/20 text-brand font-semibold';
  if (rank === 2) {
    return 'border-foreground-lighter/60 bg-panel-raised text-foreground-lighter font-semibold';
  }
  if (rank === 5) {
    return 'border-error-border bg-panel-deep text-error-text';
  }
  return 'border-brand/50 bg-panel-raised text-foreground-lighter';
};

const WishlistItemRow = ({
  itemId,
  name,
  slot,
  subtitle,
  wish,
  gotAt,
  proposedReason,
  simItem,
  mplusCover,
  disabled = false,
  onRank,
  onNote,
  onToggleGot,
}: Props) => {
  const [noteDraft, setNoteDraft] = React.useState(wish?.note ?? '');
  const [editingNote, setEditingNote] = React.useState(false);
  const noteDoneRef = React.useRef(false);

  const isGot = gotAt !== undefined;
  const noisy =
    simItem?.meanError !== undefined &&
    simItem.meanError !== null &&
    Math.abs(simItem.gain) < simItem.meanError;

  const commitNote = () => {
    if (noteDoneRef.current) return;
    noteDoneRef.current = true;
    setEditingNote(false);
    const trimmed = noteDraft.trim().slice(0, LOOT_LIMITS.note);
    if (trimmed !== (wish?.note ?? '')) {
      onNote(trimmed);
    }
  };

  const slotLabel = SLOT_LABEL[slot] ?? (slot || '');

  return (
    <div
      className={`flex flex-col gap-2 px-4 py-2.5 text-xs ${isGot ? 'bg-panel-deep/60' : 'hover:bg-panel-raised/40'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            aria-label={
              isGot ? `Unmark ${name} obtained` : `Mark ${name} obtained`
            }
            aria-pressed={isGot}
            title={isGot ? 'Obtained (click to undo)' : 'Cross off as obtained'}
            onClick={onToggleGot}
            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors disabled:opacity-50 ${
              isGot
                ? 'border-brand bg-brand/20 text-brand'
                : 'border-panel-line bg-walnut text-transparent hover:border-foreground'
            }`}
          >
            <Check size={12} />
          </button>

          <span
            className={`font-medium ${
              isGot ? 'text-foreground line-through' : 'text-foreground-lighter'
            }`}
          >
            {name}
          </span>
          {slotLabel && (
            <span className="rounded bg-walnut px-1.5 py-0.5 text-[11px] text-foreground">
              {slotLabel}
            </span>
          )}
          {subtitle && (
            <span className="text-[11px] text-foreground">{subtitle}</span>
          )}
          {wish?.spec && (
            <span className="rounded border border-panel-line bg-panel-deep px-1.5 py-0.5 text-[11px] text-foreground">
              Off-spec
            </span>
          )}

          {!isGot && proposedReason && (
            <button
              type="button"
              disabled={disabled}
              onClick={onToggleGot}
              className="rounded border border-brand/50 bg-brand/10 px-1.5 py-0.5 text-[11px] text-brand hover:bg-brand/20 disabled:opacity-50"
            >
              {proposedReason === 'equipped'
                ? 'Equipped — mark obtained?'
                : 'Awarded — mark obtained?'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {simItem && (
            <span
              title={
                noisy
                  ? `Within sim noise (±${simItem.meanError})`
                  : simItem.track
                    ? `${simItem.track}${simItem.ilvl ? ` · ilvl ${simItem.ilvl}` : ''}`
                    : undefined
              }
              className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                simItem.gain > 0
                  ? 'border-brand/50 bg-brand/15 text-brand'
                  : 'border-panel-line bg-panel-deep text-foreground'
              }`}
            >
              {formatGain(simItem.gain, simItem.pct)}
              {noisy ? ' ~' : ''}
            </span>
          )}

          {simItem?.levels?.vault &&
            simItem.levels.vault.gain !== simItem.gain && (
              <span
                title={`Great Vault ilvl ${simItem.levels.vault.ilvl ?? '?'}`}
                className="rounded border border-panel-line bg-panel-raised px-1.5 py-0.5 font-mono text-[11px] text-foreground-lighter"
              >
                Vault{' '}
                {formatGain(
                  simItem.levels.vault.gain,
                  simItem.levels.vault.pct,
                )}
              </span>
            )}

          {simItem?.catalyst && (
            <span
              title={`Catalyzed (${simItem.catalyst.source})`}
              className="inline-flex items-center gap-1 rounded border border-panel-line bg-panel-deep px-1.5 py-0.5 font-mono text-[11px] text-foreground"
            >
              <Sparkles size={10} />
              Cat {formatGain(simItem.catalyst.gain, simItem.catalyst.pct)}
            </span>
          )}

          {mplusCover && (
            <span
              title={`Covered by M+ item #${mplusCover.itemId} (${mplusCover.level}: ${formatGain(mplusCover.gain, mplusCover.pct)})`}
              className="rounded border border-panel-line bg-panel-deep px-1.5 py-0.5 text-[11px] text-foreground"
            >
              M+ covers it
            </span>
          )}

          <div
            role="group"
            aria-label={`Rank for ${name}`}
            className="inline-flex items-center gap-1"
          >
            {RANKS.map((r) => {
              const active = wish?.rank === r;
              return (
                <button
                  key={r}
                  type="button"
                  disabled={disabled}
                  title={RANK_LABEL[r]}
                  aria-label={`${RANK_LABEL[r]} for ${name}`}
                  aria-pressed={active}
                  onClick={() => onRank(active ? null : r)}
                  className={`rounded border px-1.5 py-0.5 text-[11px] transition-colors disabled:opacity-50 ${rankButtonClass(r, active)}`}
                >
                  {SHORT_RANK[r]}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {wish && (
        <div className="flex items-center gap-2 pl-7">
          {editingNote ? (
            <input
              aria-label={`Note for ${name}`}
              value={noteDraft}
              disabled={disabled}
              maxLength={LOOT_LIMITS.note}
              onChange={(e) => setNoteDraft(e.target.value)}
              onBlur={commitNote}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitNote();
                if (e.key === 'Escape') {
                  noteDoneRef.current = true;
                  setNoteDraft(wish.note);
                  setEditingNote(false);
                }
              }}
              placeholder="Add a note (e.g. only if 4pc)…"
              className="h-7 w-full max-w-md rounded border border-panel-line bg-walnut px-2 text-xs text-foreground-lighter placeholder:text-foreground focus:border-brand focus:outline-none"
            />
          ) : (
            <button
              type="button"
              disabled={disabled}
              data-item-note={itemId}
              onClick={() => {
                noteDoneRef.current = false;
                setNoteDraft(wish.note);
                setEditingNote(true);
              }}
              className="text-left text-[11px] text-foreground hover:text-foreground-lighter disabled:opacity-50"
            >
              {wish.note ? `Note: ${wish.note}` : '+ Add note'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default WishlistItemRow;
