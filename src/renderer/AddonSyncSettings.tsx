/**
 * [RoomFortyRecorder] Wave 6: Settings > Game > WoW Addon Manager & Sync section.
 * Provides one-click Install / Update / Repair / Uninstall for bundled Room Forty
 * WoW addons, per-addon integrity status, automatic `RoomForty_Data/Data.lua`
 * sync controls, and optional manual `_retail_` folder override.
 */
import React from 'react';
import {
  Download,
  FolderOpen,
  RefreshCw,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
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
import {
  describeAddonSync,
  describeManagedAddon,
  getAddonInstallSummary,
  wowPathSourceLabel,
} from './addon/addonStatus';
import { useAddonSync } from './addon/useAddonSync';

type Props = {
  config: ConfigurationSchema;
  setConfig: React.Dispatch<React.SetStateAction<ConfigurationSchema>>;
};

const AddonSyncSettings: React.FC<Props> = ({ config, setConfig }) => {
  const sid = useScopedIds();
  const {
    status,
    syncNow,
    installAddons,
    uninstallAddons,
    removeProbe,
    setAutoSync,
    setWowRetailPath,
    openAddonsDir,
    checkAddonUpdate,
  } = useAddonSync();
  const [busyOp, setBusyOp] = React.useState<
    null | 'sync' | 'install' | 'uninstall' | 'probe'
  >(null);
  const addonUpdate = status?.addonUpdate ?? null;
  const [confirmUninstall, setConfirmUninstall] = React.useState(false);

  const info = describeAddonSync(status);
  const installSummary = getAddonInstallSummary(status);
  const autoSync = status ? status.autoSync : Boolean(config.addonAutoSync);
  const override = status
    ? status.wowRetailPathOverride
    : String(config.wowRetailPath ?? '');
  const resolvedPath = status?.wowRetailPath ?? '';
  const busy = busyOp !== null || status?.state === 'syncing';
  const managedAddons = status?.addons ?? [];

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

  const handleInstallOrRepair = async (repair: boolean) => {
    setConfirmUninstall(false);
    setBusyOp('install');
    const startedAt = Date.now();
    try {
      const res = await installAddons(repair);
      if (!res.ok) {
        toast({
          title: repair ? 'Addon repair failed' : 'Addon install failed',
          description: friendlyError(res.error),
          variant: 'destructive',
        });
      } else {
        setConfig((prev) => ({ ...prev, addonAutoSync: res.data.autoSync }));
        const ver = res.data.installedVersion
          ? ` v${res.data.installedVersion}`
          : '';
        // A version change already got the app-wide toast with the right
        // /reload-or-restart advice (`AddonUpdateNotice`); only add what it
        // doesn't say (`#289 N4`).
        const notice = res.data.addonNotice;
        if (notice && notice.at >= startedAt) {
          const extra =
            res.data.state === 'signedOut'
              ? 'Sign in with Discord to sync raid plans.'
              : !res.data.autoSync && !res.data.bundleHash
                ? 'Turn Auto-sync on to load raid plans.'
                : null;
          if (extra) {
            toast({ title: 'Raid plans not loaded yet', description: extra });
          }
          return;
        }
        const description =
          res.data.state === 'synced'
            ? 'Raid data synced. Run /reload in WoW if the game is already open.'
            : res.data.state === 'signedOut'
              ? 'Sign in with Discord to sync raid plans, then run /reload in WoW.'
              : !res.data.autoSync && !res.data.bundleHash
                ? 'Turn Auto-sync on to load raid plans, then run /reload in WoW.'
                : 'Run /reload in WoW if the game is already open.';
        toast({
          title: repair
            ? `Repaired Room Forty addons${ver}`
            : `Installed Room Forty addons${ver}`,
          description,
        });
      }
    } finally {
      setBusyOp(null);
    }
  };

  const handleUninstall = async () => {
    setBusyOp('uninstall');
    try {
      const res = await uninstallAddons();
      if (!res.ok) {
        toast({
          title: "Couldn't remove addons",
          description: friendlyError(res.error),
          variant: 'destructive',
        });
      } else {
        setConfig((prev) => ({ ...prev, addonAutoSync: false }));
        setConfirmUninstall(false);
        toast({
          title: 'Room Forty addons removed',
          description:
            'Auto-sync was paused. Your SavedVariables settings were kept.',
        });
      }
    } finally {
      setBusyOp(null);
    }
  };

  const handleRemoveProbe = async () => {
    setBusyOp('probe');
    try {
      const res = await removeProbe();
      toast(
        res.ok
          ? {
              title: 'Removed the Room Forty Probe addon',
              description: 'Run /reload in WoW if the game is already open.',
            }
          : {
              title: "Couldn't remove the probe addon",
              description: friendlyError(res.error),
              variant: 'destructive',
            },
      );
    } finally {
      setBusyOp(null);
    }
  };

  const handleSyncNow = async () => {
    setBusyOp('sync');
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
      setBusyOp(null);
    }
  };

  const handleCheckAddonUpdate = async () => {
    const before = status?.bundledVersion ?? null;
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
    if (next.error || next.needsToolkit) return; // shown in the row
    if (res.data.bundledVersion !== before && !res.data.addonUpToDate) {
      // Downloaded but not installed (auto-sync off or addons removed); an
      // installed update gets the app-wide toast instead (`#289 N8`).
      toast({
        title: `Downloaded Room Forty addon v${res.data.bundledVersion}`,
        description: `Click ${getAddonInstallSummary(res.data).primaryLabel} to install it.`,
      });
      return;
    }
    if (res.data.bundledVersion === before) {
      toast({
        title: before
          ? `Room Forty addon v${before} is the newest`
          : 'No addon update found',
      });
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
    <SettingsSection title="WoW Addon Manager & Sync">
      <SettingRow
        label="Status"
        labelId={sid('addon-status')}
        help={info.detail}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={info.tone} dot data-testid="addon-sync-pill">
            {busy ? (
              <Spinner
                size={14}
                label={
                  busyOp === 'install'
                    ? 'Installing addons'
                    : busyOp === 'uninstall' || busyOp === 'probe'
                      ? 'Removing addons'
                      : 'Syncing addon'
                }
              />
            ) : null}
            {info.label}
          </StatusPill>
          {installSummary.hasBundled && (
            <Button
              variant={installSummary.actionRequired ? 'default' : 'outline'}
              size="xs"
              className={
                installSummary.actionRequired
                  ? 'gap-1.5'
                  : `${settingsButtonClass} gap-1.5`
              }
              disabled={busy || !resolvedPath}
              data-testid="addon-install-btn"
              onClick={() =>
                handleInstallOrRepair(
                  !installSummary.needsInstall && !installSummary.needsUpdate,
                )
              }
            >
              {installSummary.needsRepair || !installSummary.actionRequired ? (
                <Wrench size={13} aria-hidden="true" />
              ) : (
                <Download size={13} aria-hidden="true" />
              )}
              {installSummary.primaryLabel}
            </Button>
          )}
          <Button
            variant="outline"
            size="xs"
            className={settingsButtonClass}
            disabled={
              busy ||
              !resolvedPath ||
              (!installSummary.anyInstalled && !autoSync)
            }
            title={
              !installSummary.anyInstalled && !autoSync
                ? 'Install the addons first to sync raid data'
                : undefined
            }
            onClick={handleSyncNow}
          >
            <RefreshCw size={13} className="mr-1.5" aria-hidden="true" />
            Sync raid data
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

      {managedAddons.length > 0 && (
        <SettingRow
          label="Toolkit addons"
          labelId={sid('addon-manager-list')}
          help="Bundled addons update automatically with the Toolkit or on demand above. Run /reload in WoW after installing or updating."
          stacked
        >
          <div className="w-full rounded-lg border border-panel-line bg-panel-deep divide-y divide-panel-line">
            {managedAddons.map((addon) => {
              const badge = describeManagedAddon(addon);
              const verLabel =
                addon.state === 'updateAvailable' &&
                addon.installedVersion &&
                addon.bundledVersion &&
                addon.installedVersion !== addon.bundledVersion
                  ? `v${addon.installedVersion} → v${addon.bundledVersion}`
                  : addon.installedVersion
                    ? `v${addon.installedVersion}`
                    : addon.bundledVersion
                      ? `v${addon.bundledVersion}`
                      : '—';

              return (
                <div
                  key={addon.id}
                  data-testid={`managed-addon-${addon.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-sm font-medium text-foreground-lighter">
                        {addon.title}
                      </span>
                      <span className="font-mono text-[11px] text-foreground">
                        {addon.id}
                      </span>
                    </div>
                    {addon.description && (
                      <p className="mt-0.5 text-xs text-foreground">
                        {addon.description}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    {addon.kind !== 'probe' && (
                      <span className="text-xs text-foreground num">
                        {verLabel}
                      </span>
                    )}
                    <StatusPill tone={badge.tone} dot>
                      {badge.label}
                    </StatusPill>
                    {addon.kind === 'probe' && (
                      <Button
                        variant="outline"
                        size="xs"
                        className={`${settingsButtonClass} gap-1.5`}
                        disabled={busy}
                        data-testid="addon-remove-probe-btn"
                        aria-label="Remove the Room Forty Probe addon"
                        onClick={handleRemoveProbe}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {installSummary.anyInstalled && resolvedPath && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-foreground">
                Removing addons deletes only RoomForty folders and keeps your
                SavedVariables settings.
              </span>
              {confirmUninstall ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="destructive"
                    size="xs"
                    disabled={busy}
                    data-testid="addon-confirm-uninstall-btn"
                    onClick={handleUninstall}
                  >
                    Confirm remove
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={busy}
                    onClick={() => setConfirmUninstall(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={busy}
                  data-testid="addon-uninstall-btn"
                  className="gap-1.5 text-foreground hover:text-error-text"
                  onClick={() => setConfirmUninstall(true)}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  Uninstall addons
                </Button>
              )}
            </div>
          )}
        </SettingRow>
      )}

      <SettingRow
        label="Auto-sync addon & raid data"
        labelId={sid('addon-auto')}
        help="Automatically install bundled updates and refresh RoomForty_Data/Data.lua when plans, roster, or loot change."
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

      {addonUpdate && (
        <SettingRow
          label="Addon updates"
          labelId={sid('addon-updates')}
          help="New addon versions come straight from GitHub, without a Toolkit update. The Toolkit checks at startup and every 30 minutes, installs them, and tells you to /reload."
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground num">
            <span>
              Addon:{' '}
              <strong className="font-medium text-foreground-lighter">
                {status?.bundledVersion ? `v${status.bundledVersion}` : '—'}
              </strong>{' '}
              {addonUpdate.source === 'download'
                ? '(downloaded update)'
                : '(built into the app)'}
            </span>
            {addonUpdate.checking ? (
              <span className="inline-flex items-center gap-1.5">
                <Spinner size={14} />
                Checking…
              </span>
            ) : (
              addonUpdate.lastCheckedAt && (
                <span>
                  Checked:{' '}
                  <strong className="font-medium text-foreground-lighter">
                    {timeOfDay(addonUpdate.lastCheckedAt)}
                  </strong>
                </span>
              )
            )}
            <Button
              variant="outline"
              size="xs"
              className={settingsButtonClass}
              disabled={addonUpdate.checking}
              onClick={handleCheckAddonUpdate}
            >
              <RefreshCw size={13} className="mr-1.5" aria-hidden="true" />
              Check now
            </Button>
          </div>
          {addonUpdate.needsToolkit && (
            <p className="mt-1 text-xs text-foreground">
              Addon v{addonUpdate.needsToolkit.version} needs Toolkit{' '}
              {addonUpdate.needsToolkit.minToolkit} or newer. Update the Toolkit
              to get it.
            </p>
          )}
          {addonUpdate.error && (
            <p role="alert" className="mt-1 text-xs text-error-text">
              {friendlyError(addonUpdate.error)}
            </p>
          )}
        </SettingRow>
      )}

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
              Bundle:{' '}
              <strong className="font-medium text-foreground-lighter">
                {status.installedVersion
                  ? `v${status.installedVersion}`
                  : status.bundledVersion
                    ? `Available v${status.bundledVersion}`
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
