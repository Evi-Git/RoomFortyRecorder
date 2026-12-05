import React from 'react';
import { dateTime } from 'renderer/clock';
import { Button } from '../components/Button/Button';
import { Input } from '../components/Input/Input';
import { ErrorState, LoadingState } from '../components/States/States';
import { Textarea } from '../components/TextArea/textarea';
import { call } from './api';
import { lines } from './format';
import type { BossSettings, Report } from './types';

interface BossSettingsProps {
  encounterId: number;
  encounterName: string;
  canEdit: boolean;
  lastParse: Report['plan'] | null;
  onSaved: () => void;
}

const BossSettingsPanel = (props: BossSettingsProps) => {
  const { encounterId, encounterName, canEdit, lastParse, onSaved } = props;
  const [settings, setSettings] = React.useState<BossSettings | null>(null);
  const [note, setNote] = React.useState('');
  const [avoidable, setAvoidable] = React.useState('');
  const [channel, setChannel] = React.useState('');
  const [loadError, setLoadError] = React.useState('');
  const [loadTick, setLoadTick] = React.useState(0);
  const [message, setMessage] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    call<BossSettings>({ action: 'boss', encounterId }).then((response) => {
      if (cancelled) return;
      if (!response.ok) {
        setLoadError(response.error);
        return;
      }
      setLoadError('');
      setSettings(response.data);
      setNote(response.data.note);
      setAvoidable(response.data.avoidable.map((spell) => spell.id).join(', '));
      setChannel(response.data.channelId);
    });
    return () => {
      cancelled = true;
    };
  }, [encounterId, loadTick]);

  const save = async (request: Record<string, unknown>, done: string) => {
    setSaving(true);
    setMessage('Saving…');
    const response = await call<{
      reanalyzed?: number;
      avoidable?: BossSettings['avoidable'];
      warning?: string | null;
    }>({
      ...request,
      encounterId,
    });
    setSaving(false);
    if (!response.ok) {
      setMessage(response.error);
      return;
    }
    const redone = response.data?.reanalyzed;
    const summary = redone
      ? `${done} ${redone} pull${redone === 1 ? '' : 's'} from the last 24 h updated.`
      : done;
    setMessage(
      response.data?.warning ? `${summary} ${response.data.warning}` : summary,
    );
    if (response.data?.avoidable && settings) {
      setSettings({ ...settings, avoidable: response.data.avoidable });
    }
    onSaved();
  };

  const avoidableIds = avoidable
    .split(/[\s,]+/)
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);

  if (!settings) {
    if (loadError) {
      return (
        <ErrorState
          what="Couldn't load boss settings"
          error={loadError}
          onRetry={() => {
            setLoadError('');
            setLoadTick((tick) => tick + 1);
          }}
        />
      );
    }
    return <LoadingState label="Loading boss settings…" />;
  }

  return (
    <div className="flex flex-col gap-y-6 max-w-3xl">
      <h2 className="font-display text-xl font-bold">{encounterName}</h2>
      {!canEdit && (
        <p className="text-sm text-yellow-400">
          Your Discord role can view these settings but not change them.
        </p>
      )}

      <section className="flex flex-col gap-y-2">
        <h3 className="font-display text-lg font-bold">Cooldown note</h3>
        <p className="text-xs text-foreground">
          Paste wowutils&apos; Copy all output (the same note you Send in NSRT),
          or an MRT-style note. Every line with a time, a spell and a tagged
          raider is checked against what they cast. Text reminders and lines
          timed in later phases are skipped for now.
          {settings.noteUpdatedAt &&
            ` Last saved ${dateTime(settings.noteUpdatedAt)} by ${settings.noteUpdatedBy}.`}
        </p>
        <p className="text-xs text-foreground">
          This week&apos;s cooldown plan is used instead when it has cooldowns.
        </p>
        <Textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          disabled={!canEdit}
          className="font-mono text-xs min-h-[180px] max-h-[360px]"
          spellCheck={false}
        />
        {lastParse && lastParse.parsed > 0 && (
          <p className="text-xs text-foreground">
            On the open pull this note gave {lastParse.parsed} checkable
            assignments
            {lastParse.unmatched > 0 &&
              `, ${lines(lastParse.unmatched)} named nobody in the pull`}
            {lastParse.phaseSkipped > 0 &&
              `, ${lines(lastParse.phaseSkipped)} timed by phase skipped`}
            .
          </p>
        )}
        <div>
          <Button
            size="sm"
            disabled={!canEdit || saving}
            onClick={() => save({ action: 'setNote', note }, 'Note saved.')}
          >
            Save note
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-y-2">
        <h3 className="font-display text-lg font-bold">Avoidable spells</h3>
        <p className="text-xs text-foreground">
          Spell IDs that should never hit anyone, separated by commas. Find them
          on Wowhead or in the death recaps.
        </p>
        <Input
          value={avoidable}
          onChange={(event) => setAvoidable(event.target.value)}
          disabled={!canEdit}
          placeholder="1241932, 1243866"
        />
        {settings.avoidable.length > 0 && (
          <p className="text-xs text-foreground">
            {settings.avoidable
              .map((spell) => spell.name || `Spell ${spell.id}`)
              .join(', ')}
          </p>
        )}
        <div>
          <Button
            size="sm"
            disabled={!canEdit || saving}
            onClick={() =>
              save(
                { action: 'setAvoidable', spells: avoidableIds },
                'Avoidable spells saved.',
              )
            }
          >
            Save avoidable spells
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-y-2">
        <h3 className="font-display text-lg font-bold">Discord channel</h3>
        <p className="text-xs text-foreground">
          Channel ID for this boss&apos;s pull reports (right-click the channel
          in Discord with Developer Mode on, then Copy Channel ID). Empty uses
          the server default
          {settings.effectiveChannelName && !settings.channelId
            ? ` (#${settings.effectiveChannelName})`
            : ''}
          .
        </p>
        <Input
          value={channel}
          onChange={(event) => setChannel(event.target.value.trim())}
          disabled={!canEdit}
          placeholder="123456789012345678"
          className="max-w-xs"
        />
        <div>
          <Button
            size="sm"
            disabled={!canEdit || saving}
            onClick={() =>
              save(
                { action: 'setChannel', channelId: channel },
                'Channel saved.',
              )
            }
          >
            Save channel
          </Button>
        </div>
      </section>

      {message && <p className="text-sm">{message}</p>}
    </div>
  );
};

export default BossSettingsPanel;
