/**
 * [RoomFortyRecorder] Wave 6: Settings > Game > WoW Addon Sync section.
 * Controls auto-syncing the RoomForty addon bundle and RoomForty_Data/Data.lua,
 * optional manual `_retail_` path override, and manual sync / folder actions.
 */
import React from 'react';
import { FolderOpen, RefreshCw, X } from 'lucide-react';
import { ConfigurationSchema } from 'config/configSchema';
import { Button } from './components/Button/Button';
import { Input } from './components/Input/Input';
import {
  SettingRow,
  SettingsSection,
  settingsButtonClass,
  settingsFieldClass,
  useScopedIds,
} from './components/SettingsCard/SettingsCard';
import Spinner from './components/Spinner/Spinner';
import { StatusPill } from './components/StatusPill/StatusPill';
import Switch from './components/Switch/Switch';
import { toast } from './components/Toast/useToast';
import { timeOfDay } from './clock';
import { friendlyError } from './friendlyError';
import { pathSelect } from './rendererutils';
import { describeAddonSync, wowPathSourceLabel } from './addon/addonStatus';
import { useAddonSync } from './addon/useAddonSync';

type Props = {
  config: ConfigurationSchema;
  setConfig: React.Dispatch<React.SetStateAction<ConfigurationSchema>>;
};

const AddonSyncSettings: React.FC<Props> = ({ config, setConfig }) => {
  const sid = useScopedIds();
  const { status, syncNow, setAutoSync, setWowRetailPath, openAddonsDir } =
    useAddonSync();
  const [busy, setBusy] = React.useState(false);

  const info = describeAddonSync(status);
  const autoSync = status ? status.autoSync : Boolean(config.addonAutoSync);
  const override = status
    ? status.wowRetailPathOverride
    : String(config.wowRetailPath ?? '');
  const resolvedPath = status?.wowRetailPath ?? '';
  const syncing = busy || status?.state === 'syncing';

  const handleToggleAutoSync = async (checked: boolean) => {
    setConfig((prev) => ({ ...prev, addonAutoSync: checked }));
    const res = await setAutoSync(checked);
    if (!res.ok) {
      toast({
        title: "Couldn't update addon sync",
        description: friendlyError(res.error),
        variant: 'destructive',
      });
    }
  };

  const handleChooseFolder = async () => {
    const picked = await pathSelect();
    if (!picked) return;
    setConfig((prev) => ({ ...prev, wowRetailPath: picked }));
    const res = await setWowRetailPath(picked);
    if (!res.ok) {
      toast({
        title: "Couldn't save WoW folder",
        description: friendlyError(res.error),
        variant: 'destructive',
      });
    }
  };

  const handleClearOverride = async () => {
    setConfig((prev) => ({ ...prev, wowRetailPath: '' }));
    await setWowRetailPath('');
  };

  const handleSyncNow = async () => {
    setBusy(true);
    try {
      const res = await syncNow(true);
      if (!res.ok) {
        toast({
          title: 'Addon sync failed',
          description: friendlyError(res.error),
          variant: 'destructive',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenAddons = async () => {
    const res = await openAddonsDir();
    if (!res.ok) {
      toast({
        title: "Couldn't open AddOns folder",
        description: friendlyError(res.error),
        variant: 'destructive',
      });
    }
  };

  return (
    <SettingsSection title="WoW Addon Sync">
      <SettingRow
        label="Status"
        labelId={sid('addon-status')}
        help={info.detail}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={info.tone} dot data-testid="addon-sync-pill">
            {syncing ? <Spinner size={14} label="Syncing addon" /> : null}
            {info.label}
          </StatusPill>
          <Button
            variant="outline"
            size="xs"
            className={settingsButtonClass}
            disabled={syncing || !resolvedPath}
            onClick={handleSyncNow}
          >
            <RefreshCw size={13} className="mr-1.5" aria-hidden="true" />
            Sync now
          </Button>
          {resolvedPath && (
            <Button
              variant="ghost"
              size="xs"
              className="gap-1.5 text-foreground hover:text-foreground-lighter"
              onClick={handleOpenAddons}
            >
              <FolderOpen size={13} aria-hidden="true" />
              Open AddOns
            </Button>
          )}
        </div>
      </SettingRow>

      <SettingRow
        label="Auto-sync addon & raid data"
        labelId={sid('addon-auto')}
        help="Automatically refresh RoomForty_Data/Data.lua when plans, roster, or loot change."
      >
        <Switch
          checked={autoSync}
          name="addonAutoSync"
          aria-labelledby={sid('addon-auto')}
          onCheckedChange={handleToggleAutoSync}
        />
      </SettingRow>

      <SettingRow
        label="WoW _retail_ folder"
        labelId={sid('addon-wow-path')}
        help={
          status?.wowRetailPathOverrideInvalid ? (
            <span className="text-error-text">
              That folder isn&apos;t a WoW _retail_ folder
              {status.wowRetailPath
                ? ` — using ${wowPathSourceLabel(status.wowPathSource).toLowerCase()} instead.`
                : '.'}
            </span>
          ) : status ? (
            wowPathSourceLabel(status.wowPathSource)
          ) : (
            'Uses your Retail combat logs folder automatically.'
          )
        }
        stacked
      >
        <div className="flex w-full items-center gap-2">
          <Input
            id={sid('addon-wow-path')}
            aria-labelledby={sid('addon-wow-path')}
            readOnly
            value={
              resolvedPath ||
              override ||
              'Auto-detect (set Retail logs path or pick _retail_ folder)'
            }
            className={`${settingsFieldClass} flex-1 font-mono text-xs`}
          />
          <Button
            variant="outline"
            size="xs"
            className={settingsButtonClass}
            onClick={handleChooseFolder}
          >
            <FolderOpen size={13} className="mr-1.5" aria-hidden="true" />
            Choose…
          </Button>
          {override && (
            <Button
              variant="ghost"
              size="xs"
              aria-label="Clear folder override"
              title="Use auto-detected folder"
              onClick={handleClearOverride}
            >
              <X size={14} aria-hidden="true" />
            </Button>
          )}
        </div>
      </SettingRow>

      {status && (
        <SettingRow
          label="Sync details"
          labelId={sid('addon-details')}
          help={
            status.accountsCount > 0
              ? `Watching ${status.accountsCount} WoW account ${status.accountsCount === 1 ? 'folder' : 'folders'} (read-only) for loot awards.`
              : 'No WTF/Account SavedVariables folders detected yet.'
          }
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground num">
            <span>
              Addon:{' '}
              <strong className="font-medium text-foreground-lighter">
                {status.installedVersion
                  ? `v${status.installedVersion}`
                  : status.bundledVersion
                    ? `Pending v${status.bundledVersion}`
                    : 'Data bridge ready'}
              </strong>
            </span>
            <span>
              Active plans:{' '}
              <strong className="font-medium text-foreground-lighter">
                {status.planCount}
              </strong>
            </span>
            {status.lastSyncedAt && (
              <span>
                Last synced:{' '}
                <strong className="font-medium text-foreground-lighter">
                  {timeOfDay(status.lastSyncedAt)}
                </strong>
              </span>
            )}
            {status.importedAwardsCount > 0 && (
              <span>
                Awards imported:{' '}
                <strong className="font-medium text-foreground-lighter">
                  {status.importedAwardsCount}
                </strong>
              </span>
            )}
          </div>
        </SettingRow>
      )}

      {status?.state === 'error' && status.error && (
        <p role="alert" className="text-xs text-error-text">
          {friendlyError(status.error)}
        </p>
      )}
    </SettingsSection>
  );
};

export default AddonSyncSettings;
