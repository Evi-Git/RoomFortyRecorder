import { RefreshCw, RotateCcw } from 'lucide-react';
import type { UpdateStatus } from 'main/AppUpdater';
import { timeOfDay } from '../clock';
import { Button } from '../components/Button/Button';
import { GlideBar } from '../components/Progress/Progress';
import {
  SettingRow,
  SettingsSection,
  settingsButtonClass,
} from '../components/SettingsCard/SettingsCard';
import Spinner from '../components/Spinner/Spinner';
import { StatusPill } from '../components/StatusPill/StatusPill';
import { checkForAppUpdate, restartToUpdate, useAppUpdate } from './store';
import TestVersions from './TestVersions';

const describe = (status: UpdateStatus, ready: boolean): string => {
  if (ready) {
    const version = status.state === 'ready' ? status.version : undefined;
    return `${version ? `v${version}` : 'An update'} is downloaded. Restarting installs it.`;
  }
  switch (status.state) {
    case 'checking':
      return 'Checking…';
    case 'upToDate':
      return 'You have the latest version.';
    case 'downloading':
      return `Downloading ${status.version ? `v${status.version} ` : ''}${status.percent}%`;
    case 'error':
      return status.retryAt
        ? `${status.message} Retrying at ${timeOfDay(status.retryAt)}.`
        : status.message;
    default:
      // `idle`: nothing checked yet, or an update was found while recording
      // and waits for it to end. Both are covered without claiming either.
      return 'Updates download by themselves. While you record or stream, they wait until you finish.';
  }
};

/** [RoomFortyRecorder] Updates page: the app's own version and updater. */
const AppCard = () => {
  const { version, status, ready } = useAppUpdate();
  const busy =
    !ready && (status.state === 'checking' || status.state === 'downloading');
  const failed = !ready && status.state === 'error';
  const text = describe(status, ready);
  const next =
    status.state === 'ready' && status.version ? ` to v${status.version}` : '';

  return (
    <SettingsSection title="App">
      <div data-testid="updates-app">
        <SettingRow
          label="Toolkit"
          aside={
            version && (
              <span className="text-[13px] text-foreground num">{`v${version}`}</span>
            )
          }
          help={
            <>
              {failed ? (
                <span role="alert" className="text-error-text">
                  {text}
                </span>
              ) : (
                <span role="status" className="num">
                  {text}
                </span>
              )}
              {!ready && status.state === 'downloading' && (
                <GlideBar label={text} className="mt-2 h-[3px] w-40" />
              )}
            </>
          }
        >
          {ready && (
            <StatusPill tone="brand" dot>
              Update ready
            </StatusPill>
          )}
          {!ready && status.state === 'upToDate' && (
            <StatusPill tone="success" dot>
              Up to date
            </StatusPill>
          )}
          {ready ? (
            <Button size="xs" className="gap-1.5" onClick={restartToUpdate}>
              <RotateCcw size={13} aria-hidden="true" />
              {`Restart to update${next}`}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="xs"
              className={`${settingsButtonClass} gap-1.5`}
              disabled={busy}
              onClick={checkForAppUpdate}
            >
              {busy ? (
                <Spinner size={14} decorative className="text-current" />
              ) : (
                <RefreshCw size={13} aria-hidden="true" />
              )}
              Check for updates
            </Button>
          )}
        </SettingRow>
        <TestVersions />
      </div>
    </SettingsSection>
  );
};

export default AppCard;
