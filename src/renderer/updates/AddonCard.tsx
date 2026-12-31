import { Dispatch, SetStateAction, useState } from 'react';
import { Download, RefreshCw, Settings, Wrench } from 'lucide-react';
import type { ConfigurationSchema } from 'config/configSchema';
import type { AddonSyncStatus } from 'main/addon/types';
import { Pages } from 'main/types';
import { addonNoticeText } from '../addon/AddonUpdateNotice';
import {
  getAddonInstallSummary,
  getPendingAddonSummary,
} from '../addon/addonStatus';
import { useAddonSync } from '../addon/useAddonSync';
import { timeOfDay } from '../clock';
import { Button } from '../components/Button/Button';
import {
  SettingRow,
  SettingsSection,
  settingsButtonClass,
} from '../components/SettingsCard/SettingsCard';
import Spinner from '../components/Spinner/Spinner';
import {
  StatusPill,
  StatusPillTone,
} from '../components/StatusPill/StatusPill';
import { toast } from '../components/Toast/useToast';
import { friendlyError } from '../friendlyError';
import { useGoTo } from '../nav/goTo';
import { compareVersions, parseVersion } from '../serverVersion';
import { installAddonsAndReport, syncAddonAndReport } from './addonActions';

type Summary = ReturnType<typeof getPendingAddonSummary>;

/** The line under the addon's name, and the pill beside the button. */
const describe = (
  status: AddonSyncStatus,
  summary: Summary,
): { text: string; tone?: StatusPillTone; pill?: string } => {
  const bundled = status.bundledVersion ? `v${status.bundledVersion}` : '';
  if (summary.needsUpdate) {
    return {
      text:
        bundled && status.bundledVersion !== status.installedVersion
          ? `${bundled} is ready to install.`
          : 'There is an update for some addon files.',
      tone: 'info',
      pill: 'Update available',
    };
  }
  if (summary.needsRepair) {
    return {
      text: 'Some addon files were changed on disk.',
      tone: 'warning',
      pill: 'Needs repair',
    };
  }
  if (summary.needsInstall) {
    return {
      text: `${bundled || 'The addon'} can be installed.`,
      tone: 'neutral',
      pill: 'Not installed',
    };
  }
  if (status.addonUpdate.needsToolkit) {
    return { text: 'A newer addon is waiting for a newer app.' };
  }
  if (!status.installedVersion) {
    return { text: 'This build of the app has no addon to install.' };
  }
  const have = parseVersion(status.installedVersion);
  const ours = parseVersion(status.bundledVersion);
  return {
    text:
      have && ours && compareVersions(have, ours) > 0
        ? `Newer than the Toolkit's (${status.bundledVersion}).`
        : 'Installed in WoW.',
    tone: 'success',
    pill: 'Up to date',
  };
};

/** [RoomFortyRecorder] Updates page: the Room Forty WoW addon. */
const AddonCard = ({
  setConfig,
}: {
  setConfig: Dispatch<SetStateAction<ConfigurationSchema>>;
}) => {
  const { status, syncNow, installAddons, checkAddonUpdate } = useAddonSync();
  const goTo = useGoTo();
  const [working, setWorking] = useState(false);

  // Until main has looked at the addon folders there is nothing to say.
  if (!status || status.inspected === false) {
    return (
      <SettingsSection title="Addon">
        <div data-testid="updates-addon">
          <SettingRow label="Toolkit addon" help="Checking…">
            <Spinner size={14} label="Checking the addon" />
          </SettingRow>
        </div>
      </SettingsSection>
    );
  }

  const summary = getPendingAddonSummary(status);
  const { addonUpdate, addonNotice: notice, installedVersion } = status;
  const noFolder = !status.wowRetailPath;
  const busy = working || status.state === 'syncing';
  const failed = status.state === 'error';
  const line = describe(status, summary);
  const canInstall = !noFolder && summary.hasBundled && summary.actionRequired;
  // Nothing to sync into yet: the same rule as Settings' button.
  const canSync = summary.anyInstalled || status.autoSync;

  const sync = async () => {
    setWorking(true);
    try {
      await syncAddonAndReport(syncNow);
    } finally {
      setWorking(false);
    }
  };

  const install = async () => {
    setWorking(true);
    try {
      await installAddonsAndReport(
        !summary.needsInstall && !summary.needsUpdate,
        installAddons,
        setConfig,
      );
    } finally {
      setWorking(false);
    }
  };

  const check = async () => {
    const before = status.bundledVersion;
    const res = await checkAddonUpdate();
    if (!res.ok) {
      toast({
        title: "Couldn't check for addon updates",
        description: friendlyError(res.error),
        variant: 'destructive',
      });
      return;
    }
    const next = res.data.addonUpdate;
    if (next.error || next.needsToolkit) return; // shown in the card
    if (res.data.bundledVersion !== before && !res.data.addonUpToDate) {
      // Downloaded but not installed (auto-sync off or addons removed); an
      // installed update gets the app-wide toast instead (`#289 N8`).
      toast({
        title: `Downloaded Toolkit addon v${res.data.bundledVersion}`,
        description: `Click ${getAddonInstallSummary(res.data).primaryLabel} to install it.`,
      });
      return;
    }
    if (res.data.bundledVersion === before) {
      toast({
        title: before
          ? `Toolkit addon v${before} is the newest`
          : 'No addon update found',
      });
    }
  };

  return (
    <SettingsSection title="Addon">
      <div
        data-testid="updates-addon"
        className="divide-y divide-panel-line/80"
      >
        {noFolder ? (
          <SettingRow
            label="Toolkit addon"
            help="Your World of Warcraft folder wasn't found. Pick its _retail_ folder in Settings › Game."
          >
            <StatusPill tone="warning" dot>
              WoW folder not found
            </StatusPill>
          </SettingRow>
        ) : (
          <SettingRow
            label="Toolkit addon"
            aside={
              <span className="text-[13px] text-foreground num">
                {installedVersion ? `v${installedVersion}` : 'Not installed'}
              </span>
            }
            help={
              <>
                {busy ? 'Working…' : line.text}
                {failed && status.error && (
                  <p role="alert" className="m-0 mt-1 text-error-text">
                    {friendlyError(status.error)}
                  </p>
                )}
              </>
            }
          >
            {busy ? (
              <Spinner size={14} label="Updating the addon" />
            ) : (
              line.pill &&
              // No "all is well" green beside a sync that failed.
              !(failed && line.tone === 'success') && (
                <StatusPill tone={line.tone} dot>
                  {line.pill}
                </StatusPill>
              )
            )}
            {failed && (
              <Button
                variant="outline"
                size="xs"
                className={`${settingsButtonClass} gap-1.5`}
                disabled={busy || !canSync}
                onClick={sync}
              >
                <RefreshCw size={13} aria-hidden="true" />
                Sync now
              </Button>
            )}
            {canInstall && (
              <Button
                size="xs"
                className="gap-1.5"
                disabled={busy}
                onClick={install}
              >
                {summary.needsRepair ? (
                  <Wrench size={13} aria-hidden="true" />
                ) : (
                  <Download size={13} aria-hidden="true" />
                )}
                {summary.primaryLabel}
              </Button>
            )}
          </SettingRow>
        )}

        {notice && installedVersion !== null && (
          <SettingRow
            label={addonNoticeText(notice).title}
            help={
              notice.needsGameRestart
                ? 'Restart WoW to load it. /reload is not enough this time.'
                : 'If WoW was open, type /reload.'
            }
          />
        )}

        <SettingRow
          label="New versions"
          help={
            <>
              <span className="num">
                {addonUpdate.checking
                  ? 'Checking…'
                  : addonUpdate.lastCheckedAt
                    ? `Last checked ${timeOfDay(addonUpdate.lastCheckedAt)}.`
                    : 'Not checked yet.'}
              </span>{' '}
              The app checks at startup and every 30 minutes.
              {addonUpdate.needsToolkit && (
                <p className="m-0 mt-1 text-warning">
                  {`Addon v${addonUpdate.needsToolkit.version} needs Toolkit ${addonUpdate.needsToolkit.minToolkit} or newer. Update the app in the App card above.`}
                </p>
              )}
              {addonUpdate.error && (
                <p role="alert" className="m-0 mt-1 text-error-text">
                  {friendlyError(addonUpdate.error)}
                </p>
              )}
            </>
          }
        >
          <Button
            variant="outline"
            size="xs"
            className={`${settingsButtonClass} gap-1.5`}
            disabled={addonUpdate.checking}
            onClick={check}
          >
            {addonUpdate.checking ? (
              <Spinner size={14} decorative className="text-current" />
            ) : (
              <RefreshCw size={13} aria-hidden="true" />
            )}
            Check now
          </Button>
        </SettingRow>

        <SettingRow
          label="Addon settings"
          help="Auto-sync, uninstall and the WoW folder."
        >
          <Button
            variant="outline"
            size="xs"
            className={`${settingsButtonClass} gap-1.5`}
            onClick={() =>
              goTo({
                page: Pages.Settings,
                target: { tab: 'game', section: 'addon' },
              })
            }
          >
            <Settings size={13} aria-hidden="true" />
            Open Settings
          </Button>
        </SettingRow>
      </div>
    </SettingsSection>
  );
};

export default AddonCard;
