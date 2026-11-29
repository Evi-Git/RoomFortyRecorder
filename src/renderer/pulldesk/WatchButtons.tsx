import { Play } from 'lucide-react';
import { formatDuration } from '../format';
import { WATCH_LEAD_SECONDS, WATCH_LINK } from './constants';
import type { FindVideo, WatchVideo } from './types';

interface WatchButtonProps {
  name: string;
  seconds: number;
  findVideo: FindVideo;
  watch: WatchVideo;
}

/** Opens this raider's recording of the pull a few seconds before `seconds`. */
export const WatchButton = ({
  name,
  seconds,
  findVideo,
  watch,
}: WatchButtonProps) => {
  const video = findVideo(name);
  return (
    <button
      type="button"
      disabled={!video}
      title={
        video
          ? `Open ${name}'s recording at ${formatDuration(Math.max(0, seconds - WATCH_LEAD_SECONDS))}`
          : `No recording from ${name} for this pull`
      }
      onClick={() => video && watch(video, seconds)}
      className={WATCH_LINK}
    >
      <Play size={12} /> Watch
    </button>
  );
};

interface FlagWatchButtonProps {
  streamer: string;
  seconds: number;
  flagVideo: (streamer: string) => ReturnType<FindVideo>;
  watch: WatchVideo;
}

/** Same, for a flag raised on Watch live: the streamer's recording first. */
export const FlagWatchButton = ({
  streamer,
  seconds,
  flagVideo,
  watch,
}: FlagWatchButtonProps) => {
  const video = flagVideo(streamer);
  return (
    <button
      type="button"
      disabled={!video}
      title={
        video
          ? `Open ${video.player?._name ? `${video.player._name}'s` : 'a'} recording at ${formatDuration(Math.max(0, seconds - WATCH_LEAD_SECONDS))}`
          : 'No recording of this pull'
      }
      onClick={() => video && watch(video, seconds)}
      className={WATCH_LINK}
    >
      <Play size={12} /> Watch
    </button>
  );
};
