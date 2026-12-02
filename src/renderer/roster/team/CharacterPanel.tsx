// [RoomFortyRecorder] Roster, Raid team: what you can do with one character
// (wave 3): its status, class and spec, and removing it. Shown in a popover
// from the character's row.
import React from 'react';
import { specializationById } from 'main/constants';
import { Button } from '../../components/Button/Button';
import { CLASS_INFO, CLASS_TOKENS, specsOfClass } from '../classData';
import type { CharStatus, CollabOp, RosterChar, RosterData } from '../model';
import { CHAR_STATUSES } from '../model';
import { removeCharOps, setClassOps, setSpecOps, setStatusOps } from './ops';
import { classColor, fieldClass, statusLabel } from './look';
import { cn } from '../../components/utils';

const CharacterPanel = ({
  cid,
  char,
  data,
  ilvl,
  send,
  onClose,
}: {
  cid: string;
  char: RosterChar;
  data: RosterData;
  ilvl: number | null;
  send: (ops: CollabOp[]) => void;
  onClose: () => void;
}) => {
  const [confirm, setConfirm] = React.useState(false);
  const specs = char.class ? specsOfClass(char.class) : [];
  const setStatus = (status: CharStatus) =>
    send(setStatusOps(data, cid, status));
  return (
    <div className="grid gap-3" data-testid="character-panel">
      <div>
        <div className="flex items-baseline gap-2">
          <span
            className="font-semibold"
            style={{ color: classColor(char.class) }}
          >
            {char.name}
          </span>
          <span className="text-xs text-foreground">{char.realm}</span>
        </div>
        <div className="text-xs text-foreground">
          {ilvl ? `Item level ${ilvl}` : 'Item level not known yet'}
        </div>
      </div>

      <div className="grid gap-1">
        <div className="text-xs text-foreground" id={`status-${cid}`}>
          Status
        </div>
        <div
          className="flex gap-1"
          role="group"
          aria-labelledby={`status-${cid}`}
        >
          {CHAR_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={char.status === s}
              onClick={() => setStatus(s)}
              className={cn(
                'h-8 flex-1 rounded-md border px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
                char.status === s
                  ? 'border-brand bg-panel-line text-foreground-lighter'
                  : 'border-panel-line text-foreground hover:text-foreground-lighter',
              )}
            >
              {statusLabel(s)}
            </button>
          ))}
        </div>
        {char.status === 'inactive' ? (
          <div className="flex items-center justify-between gap-2 text-xs text-foreground">
            <span>Hidden and not counted.</span>
            <Button
              variant="outline"
              size="xs"
              onClick={() => setStatus('alt')}
            >
              Mark active
            </Button>
          </div>
        ) : (
          <div className="text-xs text-foreground">
            {char.status === 'main'
              ? 'One main per player: making another one the main turns this one into an alt.'
              : 'Pick Main to make this the main (the old main becomes an alt).'}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs text-foreground">
          Class
          <select
            className={fieldClass}
            value={char.class}
            onChange={(e) => send(setClassOps(data, cid, e.target.value))}
          >
            <option value="">Unknown</option>
            {CLASS_TOKENS.map((t) => (
              <option key={t} value={t}>
                {CLASS_INFO[t].name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-foreground">
          Spec
          <select
            className={fieldClass}
            value={char.spec}
            disabled={!char.class}
            onChange={(e) =>
              send(setSpecOps(data, cid, Number(e.target.value)))
            }
          >
            <option value={0}>Unknown</option>
            {specs.map((id) => (
              <option key={id} value={id}>
                {specializationById[id]?.name ?? id}
              </option>
            ))}
          </select>
        </label>
      </div>

      {confirm ? (
        <div
          role="alert"
          className="grid gap-2 rounded-md border border-error-border p-2 text-sm"
        >
          <span>Remove {char.name} from the card?</span>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="xs" onClick={() => setConfirm(false)}>
              Keep
            </Button>
            <Button
              variant="destructive"
              size="xs"
              autoFocus
              onClick={() => {
                send(removeCharOps(data, cid));
                onClose();
              }}
            >
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="ghost"
          size="xs"
          className="justify-self-start text-error-text"
          onClick={() => setConfirm(true)}
        >
          Remove character
        </Button>
      )}
    </div>
  );
};

export default CharacterPanel;
