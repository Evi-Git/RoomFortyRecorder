/**
 * [RoomFortyRecorder] The sign-in part of the status strip's details: what is
 * wrong with the guild server sign-in and the way out (sign in, cancel while
 * waiting for Discord, try now with the retry countdown).
 *
 * The sign-in in progress and its error are held by `useDiscordSignIn`, which
 * the strip calls, so closing the details doesn't lose them.
 */
import { Dispatch, SetStateAction, useEffect, useState } from 'react';
import { Phrase } from 'localisation/phrases';
import { getLocalePhrase } from 'localisation/translations';
import type { ConfigurationSchema } from 'config/configSchema';
import type { AppState } from 'main/types';
import { Button } from 'renderer/components/Button/Button';
import { cn } from 'renderer/components/utils';
import type { SignIn } from 'renderer/sidebarStatus';

export type DiscordSignIn = {
  signingIn: boolean;
  error: string;
  start: () => void;
  cancel: () => void;
};

export const useDiscordSignIn = (
  setConfig: Dispatch<SetStateAction<ConfigurationSchema>>,
  language: AppState['language'],
  connected: boolean,
): DiscordSignIn => {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState('');
  // Signed in by another route: an old failure no longer says anything.
  if (connected && error) setError('');

  const start = async () => {
    const ipc = window.electron.ipcRenderer;
    setError('');
    setSigningIn(true);
    try {
      const result = await ipc.signInWithDiscord();
      if (result.ok) {
        // Same as the Cloud settings tab, so a later settings change doesn't
        // write back a stale name.
        setConfig((prev) => ({
          ...prev,
          cloudStorage: true,
          cloudDiscordName: result.userName,
        }));
      } else if (result.reason !== 'cancelled') {
        setError(result.message);
      }
    } catch (failure) {
      console.error('[CloudStatus] Discord sign-in failed', failure);
      setError(getLocalePhrase(language, Phrase.StatusSignInFailed));
    } finally {
      setSigningIn(false);
    }
  };

  return {
    signingIn,
    error,
    start,
    cancel: () => window.electron.ipcRenderer.cancelDiscordSignIn(),
  };
};

/** Seconds left until `at`, ticking once a second (0 when there is none). */
const useSecondsUntil = (at: number) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!at) return undefined;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [at]);
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : 0;
};

const CloudStatus = ({
  signIn,
  retrying,
  language,
  discord,
}: {
  /** The settled state shown (never `connecting`). */
  signIn: SignIn;
  /** A retry is being made right now. */
  retrying: boolean;
  language: AppState['language'];
  discord: DiscordSignIn;
}) => {
  const phrase = (p: Phrase) => getLocalePhrase(language, p);
  const seconds = useSecondsUntil(
    signIn.state === 'offline' && !retrying ? signIn.nextRetryAt : 0,
  );

  let title = phrase(Phrase.StatusTitleSignedOut);
  let text = phrase(Phrase.StatusDescrSignedOut);
  let action = {
    label: phrase(Phrase.StatusButtonSignIn),
    run: discord.start,
  };
  if (signIn.state === 'offline') {
    title = phrase(Phrase.StatusTitleOffline);
    text = retrying
      ? phrase(Phrase.StatusTitleConnecting)
      : phrase(Phrase.StatusDescrOffline).replace('{seconds}', `${seconds} s`);
    action = {
      label: phrase(Phrase.StatusButtonTryNow),
      run: () => window.electron.ipcRenderer.reconfigureCloud(),
    };
  } else if (signIn.state === 'expired' || signIn.state === 'refused') {
    const expired = signIn.state === 'expired';
    title = phrase(
      expired ? Phrase.StatusTitleExpired : Phrase.StatusTitleRefused,
    );
    // The heading already says it expired; add only the server's reason.
    text =
      signIn.reason || (expired ? phrase(Phrase.StatusDescrExpired) : title);
    action = {
      label: phrase(Phrase.StatusButtonSignInAgain),
      run: discord.start,
    };
  }

  // Only a Discord sign-in can be waited for and cancelled.
  const waiting = discord.signingIn && signIn.state !== 'offline';

  return (
    <div className="flex flex-col gap-y-2">
      <h2 className="text-sm font-semibold">{title}</h2>
      <p
        className={cn(
          'text-xs',
          signIn.state === 'expired' || signIn.state === 'refused'
            ? 'text-popover-foreground'
            : 'text-foreground',
        )}
      >
        {text}
      </p>
      {discord.error && (
        <p className="text-xs text-error-text">{discord.error}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          className="w-fit h-7 px-3"
          disabled={waiting || (signIn.state === 'offline' && retrying)}
          onClick={action.run}
        >
          {waiting
            ? phrase(Phrase.StatusButtonWaitingForDiscord)
            : action.label}
        </Button>
        {waiting && (
          <Button
            size="sm"
            variant="outline"
            className="w-fit h-7 px-3"
            onClick={discord.cancel}
          >
            {phrase(Phrase.Cancel)}
          </Button>
        )}
      </div>
    </div>
  );
};

export default CloudStatus;
