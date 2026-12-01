// [RoomFortyRecorder] Boss timelines for cooldown plans (WoWUtils wave 2):
// what the boss cast and when, read from one pull's full combat log.
//
// A timeline is built once per pull and kept for good at
// <storage>/pulldesk/timelines/<pullId>.json (small), so it outlives the full
// log, which the daily clean-up deletes after GUILD_CLOUD_PULLDESK_LOG_DAYS.
// Kills get theirs built as soon as their full log arrives.
//
// GET /api/guild/:guild/plans/timeline?encounterId=&difficultyId=[&pullId=]
// Without pullId: the newest kill at that difficulty that has a timeline or a
// full log.
//
// FOUNDATION STUB (wu2a/base): the `boss-timeline` worker fills this in.

/**
 * @param {object} options
 * @param {string} options.storage the server's storage folder
 * @param {() => object} options.pullDesk the pull desk (createPullDesk), read late
 */
export const createBossTimelines = ({ storage, pullDesk } = {}) => {
  void storage;
  void pullDesk;
  const handle = async (req, res, rest, { json, fail }) => {
    void req;
    void rest;
    void json;
    return fail(res, 501, 'Boss timelines are not built yet');
  };
  /** A pull's full log was just stored (pulldesk.mjs). */
  const onFullLog = (pull) => {
    void pull;
  };
  return { handle, onFullLog };
};
