// [RoomFortyRecorder] Add / edit a single ledger row by hand (lootEdit, wave 5).
import React from 'react';
import { Button } from '../../components/Button/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { useScopedIds } from '../../components/SettingsCard/SettingsCard';
import type { RosterData } from '../../roster/model';
import { saveLedgerEntry } from '../api';
import { KIND_LABEL, KINDS, LedgerRow, LootKind, LootTable } from '../model';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: LedgerRow | null;
  team: RosterData;
  table: LootTable | null;
  onSaved: (row: LedgerRow) => void;
};

const toDateInput = (ms: number): string => {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const fromDateInput = (value: string, originalMs: number | null): number => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return originalMs ?? Date.now();
  const y = Number(m[1]);
  const mon = Number(m[2]);
  const day = Number(m[3]);
  const base = originalMs !== null ? new Date(originalMs) : null;
  const d = base
    ? new Date(
        y,
        mon - 1,
        day,
        base.getHours(),
        base.getMinutes(),
        base.getSeconds(),
        base.getMilliseconds(),
      )
    : new Date(y, mon - 1, day, 12, 0, 0, 0);
  if (
    d.getFullYear() !== y ||
    d.getMonth() !== mon - 1 ||
    d.getDate() !== day
  ) {
    return originalMs ?? Date.now();
  }
  return d.getTime();
};

const LedgerEntryForm = ({
  editing,
  team,
  table,
  onCancel,
  onSaved,
}: {
  editing: LedgerRow | null;
  team: RosterData;
  table: LootTable | null;
  onCancel: () => void;
  onSaved: (row: LedgerRow) => void;
}) => {
  const sid = useScopedIds();
  const [initialDateStr] = React.useState(() =>
    toDateInput(editing?.at ?? Date.now()),
  );
  // A character since removed from the roster shows as Unlinked, so send that
  // (the server refuses an unknown id). An unloaded team removes nothing.
  const [cid, setCid] = React.useState(() => {
    const was = editing?.cid ?? '';
    const chars = team.chars ?? {};
    const gone = Object.keys(chars).length > 0 && !Object.hasOwn(chars, was);
    return gone ? '' : was;
  });
  const [name, setName] = React.useState(editing?.name ?? '');
  const [realm, setRealm] = React.useState(editing?.realm ?? '');
  const [itemId, setItemId] = React.useState(
    editing ? String(editing.itemId) : '',
  );
  const [itemName, setItemName] = React.useState(editing?.itemName ?? '');
  const [ilvl, setIlvl] = React.useState(
    editing?.ilvl != null ? String(editing.ilvl) : '',
  );
  const [bossName, setBossName] = React.useState(editing?.bossName ?? '');
  const [encounterId, setEncounterId] = React.useState<number | null>(
    editing?.encounterId ?? null,
  );
  const [difficultyId, setDifficultyId] = React.useState<string>(
    editing
      ? editing.difficultyId !== null
        ? String(editing.difficultyId)
        : ''
      : '16',
  );
  const [kind, setKind] = React.useState<LootKind>(editing?.kind ?? 'upgrade');
  const [response, setResponse] = React.useState(editing?.response ?? '');
  const [dateStr, setDateStr] = React.useState(initialDateStr);
  const [note, setNote] = React.useState(editing?.note ?? '');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const rosterChars = React.useMemo(
    () =>
      Object.entries(team.chars ?? {})
        .map(([id, c]) => ({ id, ...c }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [team.chars],
  );

  const tableItems = React.useMemo(() => {
    const list: {
      id: number;
      name: string;
      bossName: string;
      encounterId: number | null;
    }[] = [];
    const seen = new Set<number>();
    (table?.raids ?? []).forEach((raid) => {
      raid.bosses.forEach((boss) => {
        (boss.items ?? []).forEach((it) => {
          if (seen.has(it.id)) return;
          seen.add(it.id);
          list.push({
            id: it.id,
            name: it.name,
            bossName: boss.name,
            encounterId: boss.encounterId,
          });
        });
      });
    });
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [table]);

  const handleCharPick = (nextCid: string) => {
    setCid(nextCid);
    const hit = rosterChars.find((c) => c.id === nextCid);
    if (hit) {
      setName(hit.name);
      setRealm(hit.realm);
    }
  };

  const handleItemPick = (val: string) => {
    const id = Number(val);
    const hit = tableItems.find((i) => i.id === id);
    if (!hit) return;
    setItemId(String(hit.id));
    setItemName(hit.name);
    setBossName(hit.bossName);
    setEncounterId(hit.encounterId);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsedItemId = Number(itemId);
    if (!Number.isInteger(parsedItemId) || parsedItemId <= 0) {
      setError('Enter a valid numeric item ID');
      return;
    }
    if (!itemName.trim()) {
      setError('Enter an item name');
      return;
    }
    if (!name.trim()) {
      setError('Pick a character or enter a player name');
      return;
    }
    setSaving(true);
    setError(null);
    const includeAt = !editing || dateStr !== initialDateStr;
    const payload: Partial<LedgerRow> = {
      ...(editing ? { id: editing.id } : {}),
      cid: cid || null,
      name: name.trim(),
      realm: realm.trim(),
      itemId: parsedItemId,
      itemName: itemName.trim(),
      ilvl: ilvl.trim() ? Number(ilvl) : null,
      bossName: bossName.trim(),
      encounterId,
      difficultyId: difficultyId ? Number(difficultyId) : null,
      kind,
      response: response.trim() || KIND_LABEL[kind],
      ...(includeAt ? { at: fromDateInput(dateStr, editing?.at ?? null) } : {}),
      note: note.trim(),
    };
    const res = await saveLedgerEntry(payload);
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onSaved(res.data.row);
  };

  const fieldCls =
    'h-9 w-full rounded-lg border border-panel-line bg-walnut px-2.5 text-sm text-foreground-lighter focus:border-brand focus:outline-none';

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2 flex flex-col gap-1">
          <label
            htmlFor={sid('char')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Roster character
          </label>
          <select
            id={sid('char')}
            value={cid}
            onChange={(e) => handleCharPick(e.target.value)}
            className={fieldCls}
          >
            <option value="">Unlinked / enter by hand</option>
            {rosterChars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.realm ? `-${c.realm}` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={sid('name')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Player name
          </label>
          <input
            id={sid('name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className={fieldCls}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={sid('realm')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Realm
          </label>
          <input
            id={sid('realm')}
            value={realm}
            onChange={(e) => setRealm(e.target.value)}
            className={fieldCls}
          />
        </div>

        {tableItems.length > 0 && (
          <div className="col-span-2 flex flex-col gap-1">
            <label
              htmlFor={sid('table-item')}
              className="text-xs font-medium text-foreground-lighter"
            >
              Pick from season loot table (optional)
            </label>
            <select
              id={sid('table-item')}
              defaultValue=""
              onChange={(e) => handleItemPick(e.target.value)}
              className={fieldCls}
            >
              <option value="">Select an item…</option>
              {tableItems.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} ({it.bossName})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label
            htmlFor={sid('item-id')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Item ID
          </label>
          <input
            id={sid('item-id')}
            type="number"
            min={1}
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
            required
            className={fieldCls}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={sid('ilvl')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Item level (optional)
          </label>
          <input
            id={sid('ilvl')}
            type="number"
            min={1}
            max={2000}
            value={ilvl}
            onChange={(e) => setIlvl(e.target.value)}
            className={fieldCls}
          />
        </div>

        <div className="col-span-2 flex flex-col gap-1">
          <label
            htmlFor={sid('item-name')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Item name
          </label>
          <input
            id={sid('item-name')}
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            required
            className={fieldCls}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={sid('boss')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Boss
          </label>
          <input
            id={sid('boss')}
            value={bossName}
            onChange={(e) => {
              setBossName(e.target.value);
              setEncounterId(null);
            }}
            className={fieldCls}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={sid('diff')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Difficulty
          </label>
          <select
            id={sid('diff')}
            value={difficultyId}
            onChange={(e) => setDifficultyId(e.target.value)}
            className={fieldCls}
          >
            <option value="16">Mythic</option>
            <option value="15">Heroic</option>
            <option value="14">Normal</option>
            <option value="17">LFR</option>
            <option value="">None / Outdoor</option>
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={sid('kind')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Kind
          </label>
          <select
            id={sid('kind')}
            value={kind}
            onChange={(e) => setKind(e.target.value as LootKind)}
            className={fieldCls}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={sid('date')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Award date
          </label>
          <input
            id={sid('date')}
            type="date"
            value={dateStr}
            onChange={(e) => setDateStr(e.target.value)}
            className={fieldCls}
          />
        </div>

        <div className="col-span-2 flex flex-col gap-1">
          <label
            htmlFor={sid('response')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Response label (optional)
          </label>
          <input
            id={sid('response')}
            value={response}
            onChange={(e) => setResponse(e.target.value)}
            placeholder={KIND_LABEL[kind]}
            className={fieldCls}
          />
        </div>

        <div className="col-span-2 flex flex-col gap-1">
          <label
            htmlFor={sid('note')}
            className="text-xs font-medium text-foreground-lighter"
          >
            Note (optional)
          </label>
          <input
            id={sid('note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            className={fieldCls}
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-error-border bg-panel-deep px-3 py-2 text-xs text-error-text"
        >
          {error}
        </div>
      )}

      <DialogFooter className="gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onCancel}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? 'Saving…' : editing ? 'Save changes' : 'Add drop'}
        </Button>
      </DialogFooter>
    </form>
  );
};

const LedgerEntryDialog = ({
  open,
  onOpenChange,
  editing,
  team,
  table,
  onSaved,
}: Props) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle className="font-display text-lg text-foreground-lighter">
          {editing ? 'Edit ledger entry' : 'Add loot drop'}
        </DialogTitle>
        <DialogDescription className="text-sm text-foreground">
          {editing
            ? 'Fix the recipient, kind, item level or note on this award.'
            : 'Record a drop by hand (season is chosen from the award date).'}
        </DialogDescription>
      </DialogHeader>
      {open && (
        <LedgerEntryForm
          key={editing?.id ?? 'new'}
          editing={editing}
          team={team}
          table={table}
          onCancel={() => onOpenChange(false)}
          onSaved={(row) => {
            onOpenChange(false);
            onSaved(row);
          }}
        />
      )}
    </DialogContent>
  </Dialog>
);

export default LedgerEntryDialog;
