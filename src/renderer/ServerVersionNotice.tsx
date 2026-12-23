import { local, PREF } from './prefs';
import React from 'react';
import { ServerCog, X } from 'lucide-react';
import { Pages } from 'main/types';
import { Button } from './components/Button/Button';
import { useGoTo } from './nav/goTo';
import { loadServerUpdate, useServerUpdate } from './updates/serverUpdate';
import { usePermissions } from './usePermissions';
import { useServerCheck } from './useSidebarStatus';

/**
 * [RoomFortyRecorder] A small card at the bottom right when the guild
 * server is older than the last release that changed it. The owner is sent to
 * the Updates page when the server can be updated from there, or else told to
 * run update-server.cmd; everyone else that some features may not work yet.
 * Dismissed per server version (it comes back for the next change). App.tsx
 * leaves it out while the Updates page is open.
 */

const dismissedFor = () => local.getString(PREF.serverNoticeDismissed, '');

const ServerVersionNotice = () => {
  const check = useServerCheck();
  const [dismissed, setDismissed] = React.useState(dismissedFor);
  const perms = usePermissions();
  const goTo = useGoTo();
  const { phase, status } = useServerUpdate();
  const behind = check.state === 'behind';
  const owner = Boolean(perms?.owner && !perms.viewAs);

  React.useEffect(() => {
    if (behind && owner) loadServerUpdate();
  }, [behind, owner]);

  if (check.state !== 'behind') return null;
  const key = `${check.server}:${check.needed}`;
  if (dismissed === key) return null;
  // Not while it is being updated, or before it said whether the app can.
  const updating = phase.name === 'starting' || phase.name === 'restarting';
  if (owner && (updating || status === undefined)) return null;
  const button = owner && status?.task === 'ready' && Boolean(status.target);

  const dismiss = () => {
    setDismissed(key);
    // If it can't be saved the notice shows again next time.
    local.setString(PREF.serverNoticeDismissed, key);
  };

  return (
    <div
      role="status"
      data-state="behind"
      className="fixed bottom-4 right-4 z-50 w-[340px] rounded-lg glass-overlay border border-brand/50 p-3 flex gap-x-3 text-sm"
    >
      <ServerCog size={18} className="text-brand shrink-0 mt-0.5" />
      <div className="flex flex-col gap-y-1 min-w-0">
        <span className="font-semibold text-foreground-lighter">
          The guild server needs an update
        </span>
        <span className="text-xs text-foreground">
          {`It's on ${check.server}; ${check.needed} changed it.`}{' '}
          {button
            ? 'Update it on the Updates page.'
            : owner
              ? 'Run update-server.cmd on the server PC.'
              : 'Some newer features may not work until the guild owner updates it.'}
        </span>
        {button && (
          <Button
            size="xs"
            className="mt-1.5 self-start"
            onClick={() => goTo({ page: Pages.Updates })}
          >
            Open Updates
          </Button>
        )}
      </div>
      <button
        type="button"
        onClick={dismiss}
        title="Hide until the next server change"
        aria-label="Hide until the next server change"
        className="ml-auto self-start rounded p-0.5 text-foreground hover:text-foreground-lighter hover:bg-card/50"
      >
        <X size={14} />
      </button>
    </div>
  );
};

export default ServerVersionNotice;
