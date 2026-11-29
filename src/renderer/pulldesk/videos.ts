import type { RendererVideo } from 'main/types';
import { VideoCategory } from 'types/VideoCategory';
import type { BossPercentHint } from './summary/ImportTools';
import { VIDEO_MATCH_MS } from './constants';
import type { Report } from './types';

/** This raider's recording of the report's pull, if we have it. */
export const findReportVideo = (
  videoState: RendererVideo[],
  report: Report | null,
  name?: string,
) => {
  if (!report || !report.startedAt) return undefined;
  const guid = name
    ? report.roster.find((player) => player.name === name)?.guid
    : undefined;

  const candidates = videoState.filter(
    (video) =>
      video.category === VideoCategory.Raids &&
      video.encounterID === report.encounterId &&
      video.difficultyID === report.difficultyId &&
      typeof video.start === 'number' &&
      Math.abs(video.start - (report.startedAt as number)) < VIDEO_MATCH_MS &&
      (!name ||
        (guid ? video.player?._GUID === guid : video.player?._name === name)),
  );

  // Prefer a local copy (instant), then the closest start time.
  candidates.sort(
    (a, b) =>
      Number(a.cloud) - Number(b.cloud) ||
      Math.abs((a.start as number) - (report.startedAt as number)) -
        Math.abs((b.start as number) - (report.startedAt as number)),
  );
  return candidates[0];
};

// Boss % from recordings, for pulls uploaded from a saved combat log.
export const bossPercentHintsOf = (
  videoState: RendererVideo[],
): BossPercentHint[] =>
  videoState
    .filter(
      (video) =>
        video.category === VideoCategory.Raids &&
        typeof video.bossPercent === 'number' &&
        typeof video.start === 'number' &&
        typeof video.encounterID === 'number',
    )
    .map((video) => ({
      encounterId: video.encounterID as number,
      difficultyId: Number(video.difficultyID),
      start: video.start as number,
      bossPercent: video.bossPercent as number,
    }));
