import { Settings } from 'lucide-react';
import type { ConfigurationSchema } from 'config/configSchema';
import { AppState, Pages } from 'main/types';
import { Button } from '../components/Button/Button';
import {
  SettingRow,
  SettingsSection,
  settingsButtonClass,
} from '../components/SettingsCard/SettingsCard';
import {
  StatusPill,
  StatusPillTone,
} from '../components/StatusPill/StatusPill';
import { useGoTo } from '../nav/goTo';
import { asSignedOut } from '../sidebarStatus';
import { usePermissions } from '../usePermissions';
import { useServerCheck, useSettledSignIn } from '../useSidebarStatus';

type Props = { appState: AppState; config: ConfigurationSchema };

type View = {
  text: string;
  tone?: StatusPillTone;
  pill?: string;
  version?: string;
  /** Offer the way to Settings > Cloud (to sign in). */
  toCloud?: boolean;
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

  const describe = (): View => {
    switch (signIn?.state) {
      case 'connected': {
        if (server.state === 'behind') {
          const owner = perms?.owner && !perms.viewAs;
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

  const view = describe();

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
          help={view.text}
        >
          {view.pill && (
            <StatusPill tone={view.tone} dot>
              {view.pill}
            </StatusPill>
          )}
          {view.toCloud && openCloud}
        </SettingRow>
        {signIn?.state === 'connected' && name && (
          <SettingRow label={`Signed in as ${name}`} />
        )}
      </div>
    </SettingsSection>
  );
};

export default ServerCard;
