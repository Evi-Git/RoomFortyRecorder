import { useEffect, useState } from 'react';
import { ServerCog, Settings } from 'lucide-react';
import type { ConfigurationSchema } from 'config/configSchema';
import { AppState, Pages } from 'main/types';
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
import { useGoTo } from '../nav/goTo';
import type { ServerCheck } from '../serverVersion';
import { asSignedOut } from '../sidebarStatus';
import { usePermissions } from '../usePermissions';
import { useServerCheck, useSettledSignIn } from '../useSidebarStatus';
import {
  loadServerUpdate,
  resumeServerUpdate,
  ServerUpdateStatus,
  startServerUpdate,
  UpdatePhase,
  useServerUpdate,
} from './serverUpdate';
import ServerUpdateDialog from './ServerUpdateDialog';

type Props = { appState: AppState; config: ConfigurationSchema };

type View = {
  text: string;
  tone?: StatusPillTone;
  pill?: string;
  version?: string;
  /** Offer the way to Settings > Cloud (to sign in). */
  toCloud?: boolean;
  /** An update is running: a spinner instead of a pill. */
  busy?: boolean;
  /** Offer the update to this release. */
  updateTo?: string;
  /** Why the last update didn't happen, under the text. */
  problem?: string;
  note?: string;
};

const RUN_CMD = 'Run update-server.cmd on the server PC';
const LOST =
  'The last update never said how it went. Check on the server with Parsec.';

/** While an update runs, and when nothing was heard: whatever else is up. */
const progressView = (phase: UpdatePhase, connected: boolean): View | null => {
  switch (phase.name) {
    case 'starting':
      return { text: 'Starting…', busy: true };
    case 'restarting':
      return { text: 'The server is restarting…', busy: true };
    case 'silent':
      return {
        text: 'No word about the update for 3 minutes. Check on the server with Parsec.',
        tone: 'warning',
        pill: 'No answer',
      };
    case 'lost':
      return connected
        ? null
        : { text: LOST, tone: 'warning', pill: 'No answer' };
    default:
      return null;
  }
};

/** What only the owner sees: the update button, or how to get one. */
const ownerView = (
  view: View,
  check: ServerCheck,
  phase: UpdatePhase,
  status: ServerUpdateStatus | null | undefined,
): View => {
  const behind = check.state === 'behind';
  if (
    phase.name === 'done' &&
    (!status?.target || status.target === phase.version)
  ) {
    return {
      version: phase.version.replace(/^v/, ''),
      text: `Updated to ${phase.version}.`,
      tone: 'success',
      pill: 'Up to date',
    };
  }
  if (!status) {
    // Null: an older server, which only the command updates. Undefined: its
    // answer is on the way, so no instruction that is gone a moment later.
    return status === undefined && behind
      ? { ...view, text: `${check.needed} changed the server.` }
      : view;
  }
  const { target, task, result } = status;
  // The rollback couldn't put the version file back either, so the server
  // calls itself the version that just failed.
  if (!target && result?.ok === false && result.to === status.current) {
    return {
      ...view,
      tone: 'error',
      pill: 'Update failed',
      problem: `The update failed. ${result.reason}`,
    };
  }
  if (!target) {
    return task === 'missing' && check.state === 'current'
      ? {
          ...view,
          text: `${view.text} ${RUN_CMD} once more to get an update button here.`,
        }
      : view;
  }
  const why = behind
    ? `${check.needed} changed the server.`
    : `${target} is out.`;
  // This app's own try, or what the server says about the last one.
  const lastFailed =
    phase.name === 'idle' &&
    result?.ok === false &&
    (!result.to || result.to === target);
  const failed =
    phase.name === 'failed' ? phase.reason : lastFailed && result.reason;
  return {
    version: view.version,
    text:
      task === 'ready'
        ? why
        : `${why} ${RUN_CMD}.${task === 'missing' ? ' That also adds an update button here.' : ''}`,
    ...(behind
      ? { tone: 'warning', pill: 'Needs an update' }
      : { tone: 'info', pill: 'Update available' }),
    ...(failed && {
      tone: 'error',
      pill: 'Update failed',
      problem: `The update failed. ${failed}`,
    }),
    note:
      phase.name === 'nothing'
        ? phase.reason
        : phase.name === 'lost'
          ? LOST
          : undefined,
    updateTo: task === 'ready' ? target : undefined,
  };
};

/** [RoomFortyRecorder] Updates page: the guild server's version. */
const ServerCard = ({ appState, config }: Props) => {
  const goTo = useGoTo();
  const perms = usePermissions();
  const raw = appState.cloudStatus.signIn;
  const server = useServerCheck(raw.state);
  const settled = useSettledSignIn(raw);
  const name = config.cloudDiscordName;
  // Sign out leaves `off` with no name (that reads as signed out); `off` with
  // a name kept means it was switched off on purpose.
  const signIn = asSignedOut(settled, name);

  const { phase, status } = useServerUpdate();
  const [asking, setAsking] = useState(false);
  const [confirming, setConfirming] = useState<ServerUpdateStatus | null>(null);
  const owner = Boolean(perms?.owner && !perms.viewAs);
  // While the server restarts it can't say who we are (`perms` is null); an
  // update this PC started is still the owner's.
  const maybeOwner = owner || perms === null;
  const connected = signIn?.state === 'connected';

  useEffect(() => {
    if (maybeOwner) resumeServerUpdate();
  }, [maybeOwner]);
  useEffect(() => {
    if (owner && connected) loadServerUpdate();
  }, [owner, connected]);

  const askToUpdate = async () => {
    setAsking(true);
    const fresh = await loadServerUpdate();
    setAsking(false);
    if (!fresh) {
      toast({
        title: "Couldn't ask the guild server",
        description: 'Nothing was changed. Try again in a minute.',
        variant: 'destructive',
      });
    } else if (fresh.target && fresh.task === 'ready' && !fresh.running) {
      setConfirming(fresh);
    }
  };

  const describe = (): View => {
    switch (signIn?.state) {
      case 'connected': {
        if (server.state === 'behind') {
          return {
            version: server.server,
            text: `${server.needed} changed the server. ${
              owner
                ? 'Run update-server.cmd on the server PC.'
                : 'Some newer features may not work until the guild owner updates it.'
            }`,
            tone: 'warning',
            pill: 'Needs an update',
          };
        }
        return server.state === 'current'
          ? {
              version: server.server,
              text: 'Ready for this version of the app.',
              tone: 'success',
              pill: 'Up to date',
            }
          : { text: "Its version isn't known yet." };
      }
      case 'offline':
        return {
          text: "The guild server can't be reached. The app keeps trying.",
          tone: 'error',
          pill: 'Not reachable',
        };
      case 'expired':
      case 'refused':
      case 'signedOut':
        return {
          text:
            signIn.state === 'expired'
              ? signIn.reason || 'Your sign-in expired.'
              : signIn.state === 'refused'
                ? signIn.reason
                : "Sign in with Discord to see the server's version.",
          tone: 'neutral',
          pill: 'Not signed in',
          toCloud: true,
        };
      default:
        return { text: 'Connecting…' };
    }
  };

  const openCloud = (
    <Button
      variant="outline"
      size="xs"
      className={`${settingsButtonClass} gap-1.5`}
      onClick={() => goTo({ page: Pages.Settings, target: { tab: 'pro' } })}
    >
      <Settings size={13} aria-hidden="true" />
      Open Settings
    </Button>
  );

  if (signIn?.state === 'off') {
    return (
      <SettingsSection title="Guild server">
        <div data-testid="updates-server">
          <SettingRow
            label="Guild server"
            help="The guild server is switched off in Settings."
          >
            {openCloud}
          </SettingRow>
        </div>
      </SettingsSection>
    );
  }

  // The one busy state that outlives a lost connection.
  const progress =
    maybeOwner && (connected || !signIn || signIn.state === 'offline')
      ? progressView(phase, connected)
      : null;
  let view = describe();
  if (progress) view = { version: view.version, ...progress };
  else if (owner && connected) view = ownerView(view, server, phase, status);

  return (
    <SettingsSection title="Guild server">
      <div
        data-testid="updates-server"
        className="divide-y divide-panel-line/80"
      >
        <SettingRow
          label="Guild server"
          aside={
            view.version && (
              <span className="text-[13px] text-foreground num">{`v${view.version}`}</span>
            )
          }
          help={
            <>
              <span role={progress ? 'status' : undefined}>{view.text}</span>
              {view.note && <p className="m-0 mt-1">{view.note}</p>}
              {view.problem && (
                <p role="alert" className="m-0 mt-1 text-error-text">
                  {view.problem}
                </p>
              )}
            </>
          }
        >
          {view.busy && <Spinner size={14} label="Updating the server" />}
          {view.pill && (
            <StatusPill tone={view.tone} dot>
              {view.pill}
            </StatusPill>
          )}
          {view.updateTo && (
            <Button
              size="xs"
              className="gap-1.5"
              disabled={asking}
              onClick={askToUpdate}
            >
              {asking ? (
                <Spinner size={14} decorative className="text-current" />
              ) : (
                <ServerCog size={13} aria-hidden="true" />
              )}
              {`Update server to ${view.updateTo}`}
            </Button>
          )}
          {view.toCloud && openCloud}
        </SettingRow>
        {signIn?.state === 'connected' && name && (
          <SettingRow label={`Signed in as ${name}`} />
        )}
      </div>
      {confirming?.target && owner && (
        <ServerUpdateDialog
          target={confirming.target}
          work={confirming.work}
          onConfirm={startServerUpdate}
          onClose={() => setConfirming(null)}
        />
      )}
    </SettingsSection>
  );
};

export default ServerCard;
