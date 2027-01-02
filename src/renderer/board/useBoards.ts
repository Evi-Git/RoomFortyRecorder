// [RoomFortyRecorder] What the strategy board page loads besides the guide
// itself: the list of guides, the roster's names and the map pictures.
import React from 'react';
import { subscribeLive } from '../liveEvents';
import { TabContext } from '../tabs/tabs';
import {
  BoardBoss,
  BoardListEntry,
  getPicture,
  listBoards,
  listPeople,
} from './api';
import type { BoardPeople } from './model';

/** Ask for the names again this often while the page is on screen. */
export const PEOPLE_MS = 60000;
const PICTURES_KEPT = 12;

export type BoardList = {
  /** 'old': the guild server is from before the strategy board. */
  status: 'loading' | 'old' | 'failed' | 'ready';
  guides: BoardListEntry[];
  bosses: BoardBoss[];
  /** What the last ask failed with, also when an older list is still shown. */
  error: string | null;
};

const SIGNED_OUT = 'Sign in with Discord in Cloud settings.';

const LOADING: BoardList = {
  status: 'loading',
  guides: [],
  bosses: [],
  error: null,
};

/** `viewAs`: whose eyes the owner looks through; another one, another list. */
export const useBoardList = (
  viewAs = '',
): BoardList & { reload: () => void } => {
  const [list, setList] = React.useState<BoardList>(LOADING);
  // Only the newest ask counts; unmounting makes all of them old.
  const newest = React.useRef(0);
  const failed = React.useRef(false);

  const ask = React.useCallback(() => {
    newest.current += 1;
    const mine = newest.current;
    listBoards().then((r) => {
      if (mine !== newest.current) return;
      failed.current = !r.ok;
      if (r.ok) {
        const { guides, bosses } = r.data;
        setList({ status: 'ready', guides, bosses, error: null });
      } else if (r.status === 404) {
        setList({ ...LOADING, status: 'old' });
      } else {
        setList((was) =>
          // An older list is better than none, unless we may not see it.
          was.status === 'ready' && r.status !== 403
            ? { ...was, error: r.error }
            : { ...LOADING, status: 'failed', error: r.error },
        );
      }
    });
  }, []);

  React.useEffect(() => {
    ask();
    const stop = subscribeLive(({ event, data }) => {
      const state =
        event === 'liveStatus' && (data as { state?: string } | null)?.state;
      // Signed out by the server, or on this PC.
      if (event === 'signedOut' || state === 'off') {
        // Not ours to see any more, and an answer on its way is old.
        newest.current += 1;
        failed.current = true;
        setList({ ...LOADING, status: 'failed', error: SIGNED_OUT });
        return;
      }
      if (
        event === 'boards' ||
        event === 'resync' ||
        event === 'permissions' ||
        (state === 'open' && failed.current)
      )
        ask();
    });
    return () => {
      stop();
      newest.current += 1;
    };
  }, [ask, viewAs]);

  const reload = React.useCallback(() => {
    setList((was) => (was.status === 'failed' ? LOADING : was));
    ask();
  }, [ask]);

  return { ...list, reload };
};

/** `on`: false until the server is known to have strategy guides. */
export const useBoardPeople = (on = true, viewAs = '') => {
  const [state, setState] = React.useState<{
    people: BoardPeople;
    loaded: boolean;
    failed: boolean;
    error: string;
  }>({ people: {}, loaded: false, failed: false, error: '' });
  const newest = React.useRef(0);
  const failed = React.useRef(false);

  const ask = React.useCallback(() => {
    newest.current += 1;
    const mine = newest.current;
    listPeople().then((r) => {
      if (mine !== newest.current) return;
      failed.current = !r.ok;
      setState((was) =>
        r.ok
          ? { people: r.data.people, loaded: true, failed: false, error: '' }
          : { ...was, failed: true, error: r.error },
      );
    });
  }, []);

  React.useEffect(() => {
    if (!on) return undefined;
    ask();
    const stop = subscribeLive(({ event, data }) => {
      const open =
        event === 'liveStatus' &&
        (data as { state?: string } | null)?.state === 'open';
      if (
        event === 'resync' ||
        event === 'permissions' ||
        (open && failed.current)
      )
        ask();
    });
    return () => {
      stop();
      newest.current += 1;
    };
  }, [ask, on, viewAs]);

  const { active } = React.useContext(TabContext);
  const wasActive = React.useRef(active);
  React.useEffect(() => {
    const back = active && !wasActive.current;
    wasActive.current = active;
    if (!active || !on) return undefined;
    if (back) ask();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') ask();
    }, PEOPLE_MS);
    return () => clearInterval(timer);
  }, [active, ask, on]);

  const reload = React.useCallback(() => {
    setState((was) => ({ ...was, failed: false }));
    ask();
  }, [ask]);
  return { ...state, reload };
};

// The pictures shown last, oldest first. A name is the picture's hash, so a
// kept one never goes stale. Only effects read it (React Compiler).
const pictures = new Map<string, string>();

const keep = (name: string, url: string) => {
  pictures.delete(name);
  pictures.set(name, url);
  if (pictures.size > PICTURES_KEPT) {
    pictures.delete(pictures.keys().next().value as string);
  }
};

const loadPicture = async (name: string) => {
  const r = await getPicture(name);
  if (!r.ok) return null;
  keep(name, r.data);
  return r.data;
};

/** Tests only. */
export const resetPicturesForTests = () => pictures.clear();

export const usePicture = (name: string | undefined) => {
  const [attempt, setAttempt] = React.useState(0);
  const [got, setGot] = React.useState<{
    name: string;
    attempt: number;
    url: string | null;
  } | null>(null);

  // Before the browser paints: a picture we have shows with its page at once.
  React.useLayoutEffect(() => {
    if (!name) return undefined;
    const kept = pictures.get(name);
    if (kept) {
      keep(name, kept);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- once per page, and it must be there before the paint
      setGot({ name, attempt, url: kept });
      return undefined;
    }
    let live = true;
    loadPicture(name).then((url) => {
      if (live) setGot({ name, attempt, url });
    });
    return () => {
      live = false;
    };
  }, [name, attempt]);

  const retry = React.useCallback(() => setAttempt((n) => n + 1), []);
  // Never the picture of another name.
  const now = got && got.name === name ? got : null;
  return {
    url: now?.url ?? null,
    failed: now !== null && now.url === null && now.attempt === attempt,
    retry,
  };
};
