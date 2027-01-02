import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createPullDesk } from './pulldesk.mjs';
import { loadEnvFile } from './env-file.mjs';
import { createWclClient } from './recruit-clients.mjs';
import { createCoach } from './coach.mjs';
import { createWatcher } from './watcher.mjs';
import { createRecruit, SESSION_COOKIE } from './recruit.mjs';
import { createPermissions, unmatchedRoleWarnings } from './permissions.mjs';
import { createMembers } from './members.mjs';
import { createDiscordRoles } from './discord-roles.mjs';
import { matchRoute, deniedMessage } from './routes.mjs';
import { createBugReport } from './bug-report.mjs';
import { createLiveHub } from './live.mjs';
import { createCollab } from './collab.mjs';
import { createAudit } from './audit.mjs';
import { registerPlanType, createPlans, createPlanLookup } from './plans.mjs';
import { createPlanInfo } from './plan-info.mjs';
import { createPlanItems } from './plan-items.mjs';
import { registerRosterTypes, createRoster } from './roster.mjs';
import { registerCalendarTypes } from './calendar.mjs';
import { createAttendance } from './attendance.mjs';
import { registerLootTypes, createLoot } from './loot.mjs';
import { createSimQueue } from './simc-queue.mjs';
import { createBossTimelines } from './boss-timeline.mjs';
import { createBossDebuffs } from './boss-debuffs.mjs';
import { createAddonSync } from './addon-sync.mjs';
import { registerAuraType, createAuraRules } from './aura-rules.mjs';
import { createBoards } from './boards.mjs';
import { createPersonal } from './personal.mjs';
import { createTimerLengths } from './timer-lengths.mjs';
import { createPace } from './pace.mjs';
import {
  logUnhandledRejections,
  secretProblem,
  secretWarning,
  sendFile,
} from './startup.mjs';
import { readJsonSafe, writeFileAtomic, writeJsonSafe } from './safe-json.mjs';
import { installServerLog, logUncaughtExceptions } from './server-log.mjs';
import { createHealth } from './health.mjs';
import {
  backfillChatOwners,
  canDeleteMessage,
  createChangeCheck,
  roleRecheck,
  splitByAccess,
  stampVideo,
} from './video-access.mjs';
import {
  expired as expiredReservations,
  heldByOther,
  ownReservation,
  release as releaseReservation,
  reserve as reserveUpload,
  uploadingNow,
} from './upload-reservations.mjs';
import { addressKey, clientAddress, createRateLimits, createSeenOnce } from './rate-limit.mjs';
import { createServerUpdate } from './server-update.mjs';

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
// [RoomFortyRecorder] Release tag written by update-server.ps1, shown on
// /health so you can see which version is running.
const SERVER_VERSION = (() => {
  try {
    return fs.readFileSync(path.join(SERVER_DIR, 'SERVER_VERSION'), 'utf8').trim() || null;
  } catch {
    return null;
  }
})();

loadEnvFile(SERVER_DIR);

const HOST = process.env.GUILD_CLOUD_HOST || '127.0.0.1';
const PORT = Number.parseInt(process.env.GUILD_CLOUD_PORT || '8787', 10);
const GUILD = process.env.GUILD_CLOUD_GUILD || 'Room Forty';
// Per-address request limits (rate-limit.mjs); GUILD_CLOUD_RATE_LIMIT=off
// turns them off.
const RATE_LIMIT_ON = (process.env.GUILD_CLOUD_RATE_LIMIT || '').trim().toLowerCase() !== 'off';
const DISCORD_CLIENT_ID = process.env.GUILD_CLOUD_DISCORD_CLIENT_ID || '';
const DISCORD_CLIENT_SECRET =
  process.env.GUILD_CLOUD_DISCORD_CLIENT_SECRET || '';
const DISCORD_GUILD_ID = process.env.GUILD_CLOUD_DISCORD_GUILD_ID || '';
const DISCORD_BOT_TOKEN =
  process.env.GUILD_CLOUD_DISCORD_BOT_TOKEN || '';
const DISCORD_ALLOWED_ROLES = (process.env.GUILD_CLOUD_DISCORD_ALLOWED_ROLES || '')
  .split(',')
  .map((role) => role.trim().toLowerCase())
  .filter(Boolean);
const DISCORD_REDIRECT_URI =
  process.env.GUILD_CLOUD_DISCORD_REDIRECT_URI || '';
const DISCORD_API = 'https://discord.com/api/v10';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const OAUTH_STATE_TTL_SECONDS = 10 * 60;

// Only chat/links/metadata live on local disk now -- videos live entirely in
// R2. This directory holds just state.json.
const STORAGE = path.resolve(
  process.env.GUILD_CLOUD_STORAGE_PATH || path.join(SERVER_DIR, 'data'),
);
const STATE_FILE = path.join(STORAGE, 'state.json');
// [RoomFortyRecorder] Under Task Scheduler the console is lost, so everything
// the server prints is also written to <storage>/logs/server-YYYY-MM-DD.log.
// Installed this early so even a start-up failure leaves a line. Secret
// values are kept out of the file.
const serverLog = installServerLog({
  dir: process.env.GUILD_CLOUD_LOG_DIR
    ? path.resolve(process.env.GUILD_CLOUD_LOG_DIR)
    : path.join(STORAGE, 'logs'),
  keepDays: Number.parseInt(process.env.GUILD_CLOUD_LOG_DAYS || '', 10) || undefined,
  maxBytes: (Number.parseFloat(process.env.GUILD_CLOUD_LOG_MAX_MB || '') || 50) * 1024 * 1024,
  // Every setting that looks like a secret (the bug-report webhook has its
  // token in the URL path), whatever its name.
  secrets: Object.entries(process.env)
    .filter(([name]) => /SECRET|TOKEN|PASSWORD|KEY|WEBHOOK/i.test(name))
    .map(([, value]) => value),
});
logUncaughtExceptions();
// Spell timelines (one small JSON file per video). Kept here rather than in
// state.json because every client polls the full video list every 30s.
const TIMELINE_DIR = path.join(STORAGE, 'timelines');
const timelineFile = (key) => path.join(TIMELINE_DIR, `${key}.json`);
const MAX_TIMELINE_BYTES = 4 * 1024 * 1024;

const LIMIT_GB = Number.parseFloat(process.env.GUILD_CLOUD_LIMIT_GB || '1000');
// Signs app sessions and video links. There is no fallback: the old one
// (guild name + Discord client ID) could be worked out by anyone, who could
// then sign a session as any raider, the owner included.
// Used exactly as given (not trimmed), so an existing value keeps signing
// the same way.
const SECRET = process.env.GUILD_CLOUD_SECRET || '';
const SECRET_PROBLEM = secretProblem(SECRET, [`${GUILD}:${DISCORD_CLIENT_ID}`]);
const ADMIN_SECRET = process.env.GUILD_CLOUD_ADMIN_SECRET || '';

// Public HTTPS hostname for THIS server's own API (auth, chat, admin,
// metadata). No video bytes are served from here anymore.
const PUBLIC_URL = process.env.GUILD_CLOUD_PUBLIC_URL?.replace(/\/+$/, '');

// Live streaming (MediaMTX). Raiders publish to <LIVE_URL>/rf/<name>/whip
// using their normal Discord session; MediaMTX asks this server to check it
// (POST /internal/mediamtx-auth). Defaults to live.<public host>.
const LIVE_URL = (
  process.env.GUILD_CLOUD_LIVE_URL ||
  (PUBLIC_URL ? PUBLIC_URL.replace('://', '://live.') : '')
).replace(/\/+$/, '');
// Optional: lets someone stream from plain OBS (Bearer token raider:<password>).
const LIVE_RAIDER_PASSWORD = process.env.GUILD_CLOUD_LIVE_RAIDER_PASSWORD || '';
// Optional: lets someone outside the house watch (browser login viewer/<password>).
const LIVE_VIEWER_PASSWORD = process.env.GUILD_CLOUD_LIVE_VIEWER_PASSWORD || '';
// Viewers on the home network (private LAN addresses as MediaMTX reports them)
// may watch without logging in. "off" turns that shortcut off entirely.
const LIVE_HOME_NETWORK = !/^(off|false|0|no)$/i.test(
  String(process.env.GUILD_CLOUD_LIVE_HOME_NETWORK || '').trim(),
);
// Discord roles allowed to watch live streams in the app (comma-separated
// role names, any case). Everyone else can still go live, but not watch.
const LIVE_VIEWER_ROLE_LABELS = (
  process.env.GUILD_CLOUD_LIVE_VIEWER_ROLES ?? 'Raider+,Officer'
)
  .split(',')
  .map((role) => role.trim())
  .filter(Boolean);
// MediaMTX's local API, used to list who is live.
const MEDIAMTX_API = (
  process.env.GUILD_CLOUD_MEDIAMTX_API || 'http://127.0.0.1:9997'
).replace(/\/+$/, '');

// The deployed Cloudflare Worker that verifies download tokens and streams
// from R2 -- e.g. https://roomforty-r2-download.<subdomain>.workers.dev, or
// a custom domain routed to it. This is where every signed download URL
// points; this server no longer serves video bytes itself.
const WORKER_URL = process.env.GUILD_CLOUD_WORKER_URL?.replace(/\/+$/, '') || '';

// R2 (S3-compatible) config -- used for presigning uploads and for
// housekeeping/deletion. Playback never goes through this SDK; it's Worker
// + the R2 binding for that.
const R2_ACCOUNT_ID = process.env.GUILD_CLOUD_R2_ACCOUNT_ID || '';
const R2_ACCESS_KEY_ID = process.env.GUILD_CLOUD_R2_ACCESS_KEY_ID || '';
const R2_SECRET_ACCESS_KEY = process.env.GUILD_CLOUD_R2_SECRET_ACCESS_KEY || '';
const R2_BUCKET = process.env.GUILD_CLOUD_R2_BUCKET || '';

const TOKEN_TTL_SECONDS = 60 * 60;
const MAX_UPLOAD_BYTES = 5 * 1024 ** 3;
const SIGN_UPLOAD_SIZE = String(process.env.GUILD_CLOUD_SIGN_UPLOAD_SIZE || 'on').trim().toLowerCase() !== 'off';
const UPLOAD_TAKEN_MESSAGE = 'Another member is uploading a file with this name.';
// Download tokens live longer than a typical API token. The URL is handed to
// a <video> element and the app polls metadata every 30 seconds; the cache
// below returns the same URL until 5 minutes before it expires, so the player
// isn't remounted and an in-flight HTTP range isn't cancelled mid-scrub all
// day. But it is a day, not a month: the R2 Worker only checks the signature
// (it can't check revocation without a redeploy), so a short life is what
// makes a URL from a removed member or a stopped share stop working soon.
const DOWNLOAD_TOKEN_TTL_SECONDS = 60 * 60 * 24; // 1 day
// The app's player keeps the URL it was given while a video stays open (later
// polls don't replace it), so a cached URL is only handed out while it still
// has this long to live; past that a new one is signed. Nobody gets a URL
// that dies within 8 hours, and the cached one changes every 16.
const DOWNLOAD_MIN_LIFE_SECONDS = 60 * 60 * 8;
// A public share link signs a fresh URL per visit, good for the length of a
// long recording; "Stop sharing" is then final within this time.
const SHARE_REDIRECT_TTL_SECONDS = 60 * 60 * 2; // 2 hours

if (
  !DISCORD_CLIENT_ID ||
  !DISCORD_CLIENT_SECRET ||
  !DISCORD_GUILD_ID ||
  !DISCORD_BOT_TOKEN ||
  DISCORD_ALLOWED_ROLES.length === 0 ||
  !DISCORD_REDIRECT_URI
) {
  console.warn(
    '[guild-cloud] Discord OAuth is not configured; set the Discord values before starting the client',
  );
}

if (!WORKER_URL) {
  console.warn(
    '[guild-cloud] GUILD_CLOUD_WORKER_URL is not set; signed download URLs will be broken',
  );
}

if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) {
  console.warn(
    '[guild-cloud] R2 is not fully configured; uploads and housekeeping will fail',
  );
}

const s3 = new S3Client({
  region: 'auto',
  endpoint: R2_ACCOUNT_ID
    ? `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
    : undefined,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
  // Recent @aws-sdk/client-s3 versions default to attaching checksum
  // headers/trailers to more requests than before ("WHEN_SUPPORTED").
  // R2's S3-compatible layer doesn't reliably support this on every
  // operation, which can cause specific calls (notably DeleteObjects) to
  // fail against R2 even though the same code works fine against real S3.
  // Reverting to the older, narrower default avoids that.
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

let state = {
  videos: [],
  chats: [],
  links: [],
  nextMessageId: 1,
  // Discord users seen at least once, so the host can identify who to revoke.
  knownUsers: {},
  // discordId -> epoch seconds; any session issued before this is rejected,
  // forcing a fresh Discord sign-in (and therefore a fresh role check).
  revokedUsers: {},
  // Epoch seconds; any session issued before this, for anyone, is rejected.
  revokedAllBefore: 0,
};
let saveQueue = Promise.resolve();
// Set when this run started from a backup of state.json: videos uploaded
// after that copy are in R2 but not in the list.
let stateRestoredAt = null;
// For /health: state.json was read at start, and the last save worked.
let stateLoaded = false;
// When the first of the failed saves in a row happened (null: the last save worked).
let stateSaveFailedAt = null;

const json = (res, status, body, headers = {}) => {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    ...headers,
  });
  res.end(data);
};

const text = (res, status, body, headers = {}) => {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
};

const fail = (res, status, message) => json(res, status, { error: message });

const withCors = (headers = {}) => ({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range, X-View-As-Role, X-App-Version, X-Addon-Version',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  ...headers,
});

const constantTimeEqual = (left, right) => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const oauthStates = new Map();
const loginCodes = new Map();

// Returns the session for a valid, unrevoked Discord session token, else null.
const sessionFromToken = (token) => {
  try {
    const session = decodeToken(token, 'session');
    if (session.guild !== GUILD || !session.userName) return null;
    const revokedAt = state.revokedUsers[session.discordId];
    if (
      session.iat < state.revokedAllBefore ||
      (revokedAt && session.iat < revokedAt)
    ) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
};

// True when the sessions from this person's last sign-in no longer work.
const sessionsRevoked = (discordId, info) =>
  Boolean(
    (state.revokedUsers[discordId] &&
      state.revokedUsers[discordId] > (info?.lastLogin || 0)) ||
      state.revokedAllBefore > (info?.lastLogin || 0),
  );

// Roles are otherwise only checked at sign-in and sessions last 30 days.
// memberRoleNames is cached for 5 minutes. Who may sign in is the role map
// (permissions.mjs); until the owner saves one it is
// GUILD_CLOUD_DISCORD_ALLOWED_ROLES, and a change applies on the next request.
const rolesStillAllowed = async (discordId) => {
  if (!DISCORD_BOT_TOKEN || !DISCORD_GUILD_ID) return { ok: true };
  await permissions.ready();
  const owner = permissions.isOwner(discordId);
  return roleRecheck({
    isOwner: owner,
    roleNames: owner ? null : await memberRoleNames(discordId),
    allowedRoles: permissions.signInRoles(),
  });
};

const authorized = async (req, res) => {
  const match = /^Bearer\s+(.+)$/.exec(req.headers.authorization || '');

  if (!match) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="Guild Cloud"');
    fail(res, 401, 'Discord sign-in required');
    return false;
  }

  const session = sessionFromToken(match[1]);
  if (!session) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="Guild Cloud"');
    fail(res, 401, 'Invalid or expired Discord session');
    return false;
  }

  const check = await rolesStillAllowed(session.discordId);
  if (!check.ok) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="Guild Cloud"');
    fail(res, 401, check.message);
    return false;
  }

  req.cloudUserName = session.userName;
  req.cloudUserId = session.discordId;
  const appVersion = req.headers['x-app-version'];
  const addonVersion = req.headers['x-addon-version'];
  members.touch(session.discordId, session.userName, typeof appVersion === 'string' ? appVersion : null, typeof addonVersion === 'string' ? addonVersion : null);
  return true;
};

// Stream path name for a raider: their Discord name, made URL-safe. Falls
// back to part of their Discord ID if the name has no usable characters.
const liveStreamName = (userName, discordId) => {
  const slug = String(userName || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug || `raider-${String(discordId || '').slice(-6) || 'unknown'}`;
};

// Loopback is never "home network": a reverse proxy (Caddy) on this PC in
// front of MediaMTX makes every remote viewer look like 127.0.0.1 unless
// MediaMTX trusts the proxy's X-Forwarded-For. Only private LAN ranges count.
const isLoopbackIp = (ip = '') => {
  const v4 = String(ip).replace(/^::ffff:/, '');
  return v4 === '127.0.0.1' || v4 === '::1' || /^127\./.test(v4);
};

const isHomeNetworkIp = (ip = '') => {
  const v4 = String(ip).replace(/^::ffff:/, '');
  if (!LIVE_HOME_NETWORK || isLoopbackIp(v4)) return false;
  return (
    /^10\./.test(v4) ||
    /^192\.168\./.test(v4) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(v4)
  );
};

// Discord role names for a member, cached for 5 minutes (discord-roles.mjs:
// one lookup queue that waits out Discord's rate limits, and one member-list
// request when many people are needed at once). memberRoleNames returns null
// if Discord can't be reached and nothing is cached.
// GUILD_CLOUD_ROLE_CACHE_MS exists only for tests (default 5 minutes).
const ROLE_CACHE_TEST = Number.parseInt(process.env.GUILD_CLOUD_ROLE_CACHE_MS ?? '', 10);
const discordRoles = createDiscordRoles({
  ...(Number.isInteger(ROLE_CACHE_TEST) && ROLE_CACHE_TEST > 0 ? { cacheMs: ROLE_CACHE_TEST } : {}),
  api: DISCORD_API,
  guildId: DISCORD_GUILD_ID,
  botToken: DISCORD_BOT_TOKEN,
});
const { memberRoleNames, warmMemberRoles } = discordRoles;

// [RoomFortyRecorder] The people (characters, per-person overrides, app
// version, last seen). See members.mjs. It needs permissions for its routes,
// and permissions needs its overrides: each reaches the other when called.
// Changes to people and permissions reach open apps through the live stream
// (hub, below): a person's own app refetches its permissions, owners' Admin
// pages refetch the member list, and doc subscriptions a person can no longer
// view are dropped. Function declaration: hub and collab are made further down.
function liveChanged(change) {
  try {
    const id = change?.discordId ? String(change.discordId) : null;
    if (change?.kind === 'permissions') {
      if (id) hub.sendTo(id, 'permissions', {});
      else hub.broadcast('permissions', {});
      // Their Data.lua bundle is built from these permissions (addon-sync.mjs).
      addonSync.invalidate('permissions', id ? [id] : null);
      const recheck = (who) => {
        collab.revalidate(who).catch(() => {});
        rolesStillAllowed(who)
          .then((check) => {
            if (!check.ok) hub.closePerson(who);
          })
          .catch(() => {});
      };
      if (id) recheck(id);
      else {
        // Everyone online. Those whose roles are cached are checked at once;
        // the rest after one Discord request for all of them (at most 5 s).
        const everyone = hub.onlineIds();
        const unknown = everyone.filter((who) => !discordRoles.rolesKnown(who));
        everyone.filter((who) => !unknown.includes(who)).forEach(recheck);
        warmMemberRoles(unknown)
          .catch(() => {})
          .then(() => unknown.forEach(recheck));
      }
    } else if (change?.kind === 'characters') {
      // /members (names, ranks, characters) is open to every member.
      hub.broadcast('members', {});
    } else if (change?.kind === 'members') {
      hub.sendToOwners('members', {});
    }
  } catch (error) {
    console.warn('[live] Could not send a change', error?.message || error);
  }
}

const members = createMembers({
  storage: STORAGE,
  onChange: liveChanged,
  audit: { append: (entry) => audit.append(entry) },
  isOnline: (discordId) => hub.isOnline(discordId),
  knownUsers: () =>
    Object.entries(state.knownUsers).map(([discordId, info]) => ({ discordId, userName: info.userName })),
  accessOf: (discordId) => permissions.accessOf(discordId),
  warmMemberRoles,
  can: (req, key) => permissions.can(req, key),
});

// [RoomFortyRecorder] Who can do what: Discord roles sign people in and put
// them in buckets (Admin page in the app). See permissions.mjs. Until the
// owner saves, the buckets are derived from the .env role lists.
const permissions = createPermissions({
  storage: STORAGE,
  env: process.env,
  memberRoleNames,
  warmMemberRoles,
  overridesOf: members.overridesOf,
  setOverrides: members.setOverrides,
  memberExtras: (discordId) => members.get(discordId) ?? {},
  onChange: liveChanged,
  audit: { append: (entry) => audit.append(entry) },
  isOnline: (discordId) => hub.isOnline(discordId),
  listMembers: () => ({
    now: Math.floor(Date.now() / 1000),
    members: Object.entries(state.knownUsers).map(([discordId, info]) => ({
      discordId,
      userName: info.userName,
      lastLogin: info.lastLogin || 0,
      signedOut: sessionsRevoked(discordId, info),
    })),
  }),
  // Same effect as the secret-protected /admin/revoke.
  signOutMember: async (discordId) => {
    if (!Object.hasOwn(state.knownUsers, discordId)) return false;
    state.revokedUsers[discordId] = Math.floor(Date.now() / 1000);
    await persist();
    // Their open apps hear `signedOut` and their streams close now.
    hub.closePerson(discordId);
    return true;
  },
  // Off the members list: the sign-in record goes, the revocation stays (so
  // old sessions never work again), and so do their characters. Signing in
  // again with a role that allows it brings them back.
  removeMember: async (discordId) => {
    if (!Object.hasOwn(state.knownUsers, discordId)) return 'unknown';
    if (!sessionsRevoked(discordId, state.knownUsers[discordId])) return 'signed-in';
    // Overrides first: that save can fail, and then nothing has changed.
    await members.clearOverrides(discordId);
    // They may have signed in again while that was saved: then they stay.
    if (!Object.hasOwn(state.knownUsers, discordId)) return 'unknown';
    if (!sessionsRevoked(discordId, state.knownUsers[discordId])) return 'signed-in';
    delete state.knownUsers[discordId];
    await persist();
    hub.closePerson(discordId);
    return 'removed';
  },
  guildRoles: async () => {
    const roles = await discordJson(
      `${DISCORD_API}/guilds/${encodeURIComponent(DISCORD_GUILD_ID)}/roles`,
      { headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` } },
    );
    return (Array.isArray(roles) ? roles : [])
      .filter((role) => role.name !== '@everyone' && !role.managed)
      .sort((a, b) => b.position - a.position)
      .map((role) => ({ id: role.id, name: role.name, position: role.position, color: role.color || 0 }));
  },
});

// ---- Live updates, shared documents, audit log (live.mjs, collab.mjs, audit.mjs)
// The event stream is a long-lived GET: requestTimeout only covers receiving
// the request, and live.mjs clears the socket timeout, so no server timeout
// cuts it. Streams are re-checked against Discord roles every 5 minutes.
const audit = createAudit({ storage: STORAGE });
// GUILD_CLOUD_LIVE_HEARTBEAT_MS (20 s) and GUILD_CLOUD_LIVE_RECHECK_MS (5 min)
// exist only for tests.
const LIVE_HEARTBEAT_TEST = Number.parseInt(process.env.GUILD_CLOUD_LIVE_HEARTBEAT_MS ?? '', 10);
const LIVE_RECHECK_TEST = Number.parseInt(process.env.GUILD_CLOUD_LIVE_RECHECK_MS ?? '', 10);
const hub = createLiveHub({
  ...(Number.isInteger(LIVE_RECHECK_TEST) && LIVE_RECHECK_TEST > 0 ? { recheckMs: LIVE_RECHECK_TEST } : {}),
  ...(Number.isInteger(LIVE_HEARTBEAT_TEST) && LIVE_HEARTBEAT_TEST > 0 ? { heartbeatMs: LIVE_HEARTBEAT_TEST } : {}),
  stillAllowed: async (discordId) => {
    if (sessionsRevoked(discordId, state.knownUsers[discordId]) || !(await rolesStillAllowed(discordId)).ok) return false;
    // Still signed in, but maybe demoted: drop the documents they may no longer open.
    if ((await collab.revalidate(discordId)) > 0) {
      hub.sendTo(discordId, 'permissions', {});
      addonSync.invalidate('permissions', [discordId]);
    }
    return true;
  },
});
const collab = createCollab({
  storage: STORAGE,
  hub,
  audit,
  can: (person, key) => permissions.canUser(person.discordId, key),
  charactersOf: (discordId) => members.charactersOf(discordId),
});
// Cooldown plans (plans.mjs): the `plan` document type and the plan list.
registerPlanType(collab);
// The roster (roster.mjs): the `roster` and `setup` document types.
registerRosterTypes(collab);
// The calendar (calendar.mjs): the `calendar` and `signups` document types.
registerCalendarTypes(collab);
// Loot (loot.mjs): the `wishlist` and `loot` document types.
registerLootTypes(collab);
// Guild aura sounds (aura-rules.mjs): the `auras` document type and the boss list.
registerAuraType(collab);
const auraRules = createAuraRules({ collab });
const plans = createPlans({ storage: STORAGE, collab });
// Strategy guides (boards.mjs): the `boards` document type, their list and map pictures.
const boards = createBoards({ storage: STORAGE, collab, hub, members, seasonBosses: () => pullDesk.raidBosses() });
// Someone's app opened or closed its stream: owners' member lists show it.
hub.onPresence(() => hub.sendToOwners('members', {}));
const personOf = (req) => ({
  discordId: req.cloudUserId,
  userName: req.cloudUserName,
  owner: permissions.isOwner(req.cloudUserId),
});
// No signal handlers: on the server PC the updater and the scheduled task stop
// the process with Stop-Process -Force, so they would never run, and in tests
// they race the storage clean-up. Docs are written within a second of an edit.
// The updater asks for POST /internal/flush just before it stops the server
// (handleFlush below); a plain Stop-Process without that still loses up to the
// last minute of coalesced audit lines and presence.

// `req` (an app request) honors the owner's "view as role".
const canWatchLive = async (session, req = null) => {
  if (!session || !DISCORD_BOT_TOKEN || !DISCORD_GUILD_ID) return false;
  if (req) return permissions.can(req, 'liveWatch');
  return permissions.canUser(session.discordId, 'liveWatch');
};

// Online streams from MediaMTX, cached for 2 seconds.
let liveListCache = { at: 0, streams: [] };
const listLiveStreams = async () => {
  if (Date.now() - liveListCache.at < 2000) return liveListCache.streams;
  const response = await fetch(`${MEDIAMTX_API}/v3/paths/list?itemsPerPage=200`, {
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error(`MediaMTX API ${response.status}`);
  const body = await response.json();
  const streams = (Array.isArray(body.items) ? body.items : [])
    .filter((item) => item.ready && /^rf\/[A-Za-z0-9_-]+$/.test(item.name || ''))
    .map((item) => ({
      name: item.name.slice(3),
      since: item.readyTime || null,
      viewers: Array.isArray(item.readers) ? item.readers.length : 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  liveListCache = { at: Date.now(), streams };
  return streams;
};

const passwordMatches = (given, expected) =>
  Boolean(expected) && constantTimeEqual(String(given || ''), expected);

// POST /internal/flush: update-server.ps1 asks the server to write what it
// holds in memory (documents, audit lines, presence) before stopping it.
// Only from this PC itself, never through Caddy.
const FLUSH_LIMIT_MS = 10 * 1000;
const handleFlush = async (req, res) => {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  if (!local || req.headers['x-forwarded-for']) return text(res, 404, 'Not found');
  const started = Date.now();
  // Each part is bounded to 10 seconds; a part that fails
  // or runs out of time is named in the answer and the others still finish.
  const failed = [];
  const part = (name, work) => {
    let timer;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timed out')), FLUSH_LIMIT_MS);
    });
    return Promise.race([Promise.resolve().then(work), limit])
      .then((result) => {
        if (result === false) throw new Error('the write failed');
      })
      .catch((error) => {
        failed.push(name);
        console.warn(`[guild-cloud] Flush: ${name} did not save (${error?.message || error})`);
      })
      .finally(() => clearTimeout(timer));
  };
  await Promise.all([
    part('documents', () => collab.flush()),
    part('audit', () => audit.flush()),
    part('members', () => members.flush()),
    part('coach', () => coach.flush()),
    part('state', async () => {
      await flushLikes();
      await saveQueue;
      if (stateSaveFailedAt) throw new Error('state.json could not be written');
    }),
    part('pulldesk', () => pullDesk.flush()),
    part('roster', () => roster.flush()),
    part('attendance', () => attendance.flush()),
    part('loot', () => loot.flush()),
    // Stops a running sim: it runs again after the restart.
    part('sims', () => simQueue.flush()),
  ]);
  const ms = Date.now() - started;
  return json(res, 200, failed.length ? { ok: false, failed: failed.sort(), ms } : { ok: true, ms });
};

// MediaMTX calls this for every publish/read. 2xx = allowed.
const handleMediamtxAuth = async (req, res) => {
  // Only MediaMTX on this PC may ask. Requests that came through Caddy carry
  // X-Forwarded-For and are refused.
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  if (!local || req.headers['x-forwarded-for']) return text(res, 404, 'Not found');

  const body = await readBody(req, 16 * 1024);
  const { action, path: streamPath = '', ip, user, password, token } = body || {};
  const deny = (why) => {
    console.info(`[live] Denied ${action} ${streamPath} from ${ip}: ${why}`);
    return text(res, 401, 'Unauthorized');
  };
  // One line per allowed read, saying which rule let it in (never the token
  // or password), so the owner can see in the log what is happening.
  const allowRead = (rule) => {
    console.info(`[live] Allowed ${action} ${streamPath} from ${ip}: ${rule}`);
    return text(res, 200, 'OK');
  };

  if (!/^rf\/[A-Za-z0-9_-]+$/.test(streamPath)) return deny('bad path');

  const session = token ? sessionFromToken(token) : null;

  if (action === 'publish') {
    if (session) {
      const expected = `rf/${liveStreamName(session.userName, session.discordId)}`;
      if (streamPath !== expected) return deny(`${session.userName} may only publish to ${expected}`);
      const check = await rolesStillAllowed(session.discordId);
      if (!check.ok) return deny(`${session.userName}: ${check.message}`);
      return text(res, 200, 'OK');
    }
    if (user === 'raider' && passwordMatches(password, LIVE_RAIDER_PASSWORD)) {
      return text(res, 200, 'OK');
    }
    return deny('no valid session or raider password');
  }

  if (action === 'read' || action === 'playback') {
    if (isHomeNetworkIp(ip)) return allowRead('home network');
    if (session) {
      if (await canWatchLive(session)) return allowRead('Discord session with a live viewer role');
      return deny(`${session.userName} doesn't have a live viewer role`);
    }
    if (user === 'viewer' && passwordMatches(password, LIVE_VIEWER_PASSWORD)) {
      return allowRead('viewer password');
    }
    return deny(
      isLoopbackIp(ip)
        ? 'no login (the viewer shows as this PC; behind a proxy, see MediaMTX webrtcTrustedProxies in docs/GuildCloudServer.md)'
        : 'remote viewer without login',
    );
  }

  return deny(`action ${action} not allowed`);
};

const encodeToken = (payload) => {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SECRET)
    .update(body)
    .digest('base64url');
  return `${body}.${signature}`;
};

const decodeToken = (token, action) => {
  const [body, signature] = String(token).split('.');
  if (!body || !signature) throw new Error('Invalid token');

  const expected = crypto
    .createHmac('sha256', SECRET)
    .update(body)
    .digest('base64url');
  if (!constantTimeEqual(signature, expected)) throw new Error('Invalid token');

  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (payload.action !== action || payload.exp < Math.floor(Date.now() / 1000)) {
    throw new Error('Expired token');
  }

  return payload;
};

const discordConfigured = () =>
  Boolean(
    DISCORD_CLIENT_ID &&
      DISCORD_CLIENT_SECRET &&
      DISCORD_GUILD_ID &&
      DISCORD_BOT_TOKEN &&
      DISCORD_ALLOWED_ROLES.length > 0 &&
      DISCORD_REDIRECT_URI,
  );

const pruneOAuth = () => {
  const now = Math.floor(Date.now() / 1000);
  for (const [key, value] of oauthStates) {
    if (value.expires < now) oauthStates.delete(key);
  }
  for (const [key, value] of loginCodes) {
    if (value.expires < now) loginCodes.delete(key);
  }
};

const redirect = (res, target, headers = {}) => {
  res.writeHead(302, { Location: target, ...headers });
  res.end();
};

const localCallback = (value) => {
  const callback = new URL(value);
  if (
    callback.protocol !== 'http:' ||
    callback.hostname !== '127.0.0.1' ||
    callback.pathname !== '/callback' ||
    callback.username ||
    callback.password
  ) {
    throw new Error('Invalid callback');
  }
  return callback;
};

const callbackResult = (callback, values) => {
  const result = new URL(callback);
  Object.entries(values).forEach(([key, value]) => {
    result.searchParams.set(key, value);
  });
  return result.toString();
};

const discordJson = async (url, options) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Discord request failed: ${response.status}`);
  return data;
};

const handleDiscordAuth = async (req, res, url, parts) => {
  if (parts[2] === 'start') {
    if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');

    // [RoomFortyRecorder] Browser sign-in for the web pages (recruiting):
    // the session ends up in a cookie instead of being handed to the app.
    const web = url.searchParams.get('web') === '1';
    let callback;
    let next = '/recruit';
    if (web) {
      const wanted = url.searchParams.get('next') || '/recruit';
      if (/^\/[a-z0-9/_-]*$/i.test(wanted) && !wanted.startsWith('//')) next = wanted;
    } else {
      try {
        callback = localCallback(url.searchParams.get('callback') || '');
      } catch {
        return fail(res, 400, 'Invalid OAuth callback');
      }
    }

    if (!discordConfigured()) {
      if (web) return text(res, 503, 'Discord sign-in is not configured on this server.');
      return redirect(
        res,
        callbackResult(callback, { error: 'discord_not_configured' }),
      );
    }

    pruneOAuth();
    const state_ = crypto.randomBytes(24).toString('base64url');
    oauthStates.set(state_, {
      callback: web ? null : callback.toString(),
      web,
      next,
      expires: Math.floor(Date.now() / 1000) + OAUTH_STATE_TTL_SECONDS,
    });

    const authorize = new URL('https://discord.com/oauth2/authorize');
    authorize.search = new URLSearchParams({
      client_id: DISCORD_CLIENT_ID,
      response_type: 'code',
      redirect_uri: DISCORD_REDIRECT_URI,
      scope: 'identify',
      state: state_,
    }).toString();
    return redirect(res, authorize.toString());
  }

  if (parts[2] === 'callback') {
    if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
    const stateParam = url.searchParams.get('state');
    const pending = stateParam && oauthStates.get(stateParam);
    if (!pending) return fail(res, 400, 'Invalid or expired OAuth state');
    oauthStates.delete(stateParam);

    // Web sign-ins have no app callback: show the problem as a page.
    const webError = (message) => text(res, 403, message);

    if (url.searchParams.get('error') || !url.searchParams.get('code')) {
      if (pending.web) return webError('Discord sign-in was cancelled.');
      return redirect(
        res,
        callbackResult(pending.callback, { error: 'discord_denied' }),
      );
    }

    try {
      const token = await discordJson(`${DISCORD_API}/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: DISCORD_CLIENT_ID,
          client_secret: DISCORD_CLIENT_SECRET,
          grant_type: 'authorization_code',
          code: url.searchParams.get('code'),
          redirect_uri: DISCORD_REDIRECT_URI,
        }),
      });
      const accessToken = token.access_token;
      if (typeof accessToken !== 'string') throw new Error('Missing Discord token');

      const headers = { Authorization: `Bearer ${accessToken}` };
      const user = await discordJson(`${DISCORD_API}/users/@me`, { headers });
      const userName = user.global_name || user.username;
      if (typeof user.id !== 'string' || typeof userName !== 'string') {
        throw new Error('Invalid Discord user');
      }

      const botHeaders = {
        Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
      };
      const memberResponse = await fetch(
        `${DISCORD_API}/guilds/${encodeURIComponent(DISCORD_GUILD_ID)}/members/${encodeURIComponent(user.id)}`,
        { headers: botHeaders, signal: AbortSignal.timeout(10000) },
      );
      if (memberResponse.status === 404) {
        if (pending.web) return webError('You need to be in the Room Forty Discord.');
        return redirect(
          res,
          callbackResult(pending.callback, { error: 'not_room_forty_member' }),
        );
      }
      if (!memberResponse.ok) {
        throw new Error(`Discord member request failed: ${memberResponse.status}`);
      }

      const member = await memberResponse.json();
      const roles = await discordJson(
        `${DISCORD_API}/guilds/${encodeURIComponent(DISCORD_GUILD_ID)}/roles`,
        { headers: botHeaders },
      );
      const roleNames = new Map(
        Array.isArray(roles)
          ? roles.map((role) => [
              role.id,
              String(role.name || '').trim().toLowerCase(),
            ])
          : [],
      );
      // The role map decides (permissions.mjs); the owner always gets in.
      await permissions.ready();
      const hasAllowedRole =
        permissions.isOwner(user.id) ||
        (Array.isArray(member.roles) &&
          permissions.signInAllowed(
            member.roles.map((roleId) => roleNames.get(roleId)).filter(Boolean),
          ));
      if (!hasAllowedRole) {
        if (pending.web) return webError('Your Discord account does not have a Room Forty role.');
        return redirect(
          res,
          callbackResult(pending.callback, { error: 'missing_room_forty_role' }),
        );
      }

      if (pending.web) {
        const now = Math.floor(Date.now() / 1000);
        state.knownUsers[user.id] = { userName, lastLogin: now };
        await persist();
        const token = encodeToken({
          action: 'session',
          guild: GUILD,
          discordId: user.id,
          userName,
          iat: now,
          exp: now + SESSION_TTL_SECONDS,
        });
        res.writeHead(302, {
          'Set-Cookie': `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
          Location: pending.next || '/recruit',
        });
        return res.end();
      }

      pruneOAuth();
      const loginCode = crypto.randomBytes(32).toString('base64url');
      loginCodes.set(loginCode, {
        discordId: user.id,
        userName,
        expires: Math.floor(Date.now() / 1000) + OAUTH_STATE_TTL_SECONDS,
      });
      return redirect(
        res,
        callbackResult(pending.callback, { code: loginCode }),
      );
    } catch (error) {
      console.error('[guild-cloud] Discord OAuth failed', error.message);
      if (pending.web) return webError('Discord sign-in failed. Try again in a minute.');
      return redirect(
        res,
        callbackResult(pending.callback, { error: 'discord_auth_failed' }),
      );
    }
  }

  return fail(res, 404, 'Unknown Discord route');
};

const isSafeKey = (key) =>
  typeof key === 'string' &&
  key.length > 0 &&
  key.length <= 255 &&
  key.endsWith('.mp4') &&
  path.basename(key) === key &&
  !key.includes('\0');

const requireGuild = (value) => {
  if (value !== GUILD) throw new Error('Unknown guild');
};

// ---- R2 helpers -----------------------------------------------------------
// These are the only places server.mjs touches R2 directly. Playback never
// comes through here -- that's the Worker, reading R2 straight from
// Cloudflare's own network. This server only presigns uploads and manages
// housekeeping/deletion.

const R2_TIMEOUT_MS = 60 * 1000;

const r2HeadObject = async (key) => {
  try {
    return await s3.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }), {
      abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS),
    });
  } catch (error) {
    if (error.$metadata?.httpStatusCode === 404 || error.name === 'NotFound') {
      return null;
    }
    throw error;
  }
};

const r2Exists = async (key) => Boolean(await r2HeadObject(key));

// The declared size goes into the signature (X-Amz-SignedHeaders gets
// content-length), so the URL only takes a body of exactly that many bytes:
// the app already sends that Content-Length. Without it the URL would take
// any size, and again and again for its whole hour, whatever was checked
// when the recording was registered. GUILD_CLOUD_SIGN_UPLOAD_SIZE=off goes
// back to an unsigned size if R2 ever refuses these uploads.
const r2PresignedPutUrl = async (key, bytes, expiresInSeconds = 60 * 60) =>
  getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: R2_BUCKET,
      Key: key,
      ...(SIGN_UPLOAD_SIZE && Number.isInteger(bytes) && bytes > 0 ? { ContentLength: bytes } : {}),
    }),
    { expiresIn: expiresInSeconds },
  );

const r2DeleteObject = async (key) => {
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }), {
      abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS),
    });
  } catch (error) {
    console.error(`[guild-cloud] R2 delete failed for ${key}`, error.message);
  }
};

const r2DeleteObjects = async (keys) => {
  if (keys.length === 0) return [];
  const failed = [];
  // DeleteObjects accepts at most 1000 keys per call.
  for (let i = 0; i < keys.length; i += 1000) {
    const batch = keys.slice(i, i + 1000);
    try {
      const result = await s3.send(
        new DeleteObjectsCommand({
          Bucket: R2_BUCKET,
          Delete: { Objects: batch.map((Key) => ({ Key })) },
        }),
        { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) },
      );
      // A 200 response can still contain per-object failures here -- this
      // was previously never checked, so a partial failure looked
      // identical to full success.
      for (const error of result.Errors || []) {
        console.error(
          `[guild-cloud] R2 delete failed for ${error.Key}: ${error.Code} ${error.Message}`,
        );
        failed.push(error.Key);
      }
    } catch (error) {
      console.error('[guild-cloud] R2 bulk delete request failed', error.message);
      failed.push(...batch);
    }
  }
  return failed;
};

// Lists every object actually sitting in the bucket, with real sizes --
// this is the source of truth for usage/quota, never the client-declared
// size at upload time.
const r2ListAllObjects = async () => {
  const objects = [];
  let continuationToken;
  do {
    const response = await s3.send(
      new ListObjectsV2Command({
        Bucket: R2_BUCKET,
        ContinuationToken: continuationToken,
      }),
      { abortSignal: AbortSignal.timeout(R2_TIMEOUT_MS) },
    );
    for (const item of response.Contents || []) {
      objects.push({ key: item.Key, size: item.Size, lastModified: item.LastModified });
    }
    continuationToken = response.IsTruncated
      ? response.NextContinuationToken
      : undefined;
  } while (continuationToken);
  return objects;
};

// ---- Bucket listing cache -------------------------------------------------
// Every video-list / usage poll from every open app used to list the whole
// bucket (a billable Class A operation each time). Read-only polling paths
// now share one listing for up to LISTING_CACHE_MS. Paths that DECIDE things
// from the listing (housekeeping/eviction, the upload quota check, the orphan
// scanner) always pass { fresh: true } and never trust a cached snapshot.
// Anything this server does that changes the bucket calls
// invalidateListingCache() so polls never show stale results afterward.
// Set GUILD_CLOUD_LISTING_CACHE_SECONDS=0 to disable caching entirely.
const LISTING_CACHE_MS =
  Math.max(0, Number.parseFloat(process.env.GUILD_CLOUD_LISTING_CACHE_SECONDS || '60')) * 1000;
let listingCache = { objects: null, fetchedAt: 0 };
let listingInFlight = null;
let listingGeneration = 0;

const invalidateListingCache = () => {
  listingGeneration += 1;
  listingCache = { objects: null, fetchedAt: 0 };
  listingInFlight = null;
};

const r2ListAllObjectsCached = async ({ fresh = false } = {}) => {
  const useCache = !fresh && LISTING_CACHE_MS > 0;
  if (useCache) {
    if (listingCache.objects && Date.now() - listingCache.fetchedAt < LISTING_CACHE_MS) {
      return listingCache.objects;
    }
    // Concurrent cache misses share one request instead of each listing.
    if (listingInFlight) return listingInFlight;
  }

  const generation = listingGeneration;
  const promise = r2ListAllObjects()
    .then((objects) => {
      // If something invalidated the cache while this listing was in flight,
      // its snapshot may already be stale -- return it to the caller but
      // don't let it become the shared cached copy.
      if (generation === listingGeneration && LISTING_CACHE_MS > 0) {
        listingCache = { objects, fetchedAt: Date.now() };
      }
      return objects;
    })
    .finally(() => {
      if (listingInFlight === promise) listingInFlight = null;
    });
  if (LISTING_CACHE_MS > 0) listingInFlight = promise;
  return promise;
};

// An upload lands in R2 (via the presigned PUT) BEFORE the app registers it
// with POST /video -- so a video mid-upload is briefly a legitimate "orphan"
// with no state.videos entry yet. Excluding anything younger than this
// avoids ever deleting something still in that narrow in-between window.
const ORPHAN_MIN_AGE_MS = 60 * 60 * 1000; // 1 hour

const findOrphanedR2Objects = async () => {
  const objects = await r2ListAllObjectsCached({ fresh: true });
  const knownKeys = new Set(state.videos.map((video) => video.videoKey));
  const cutoff = Date.now() - ORPHAN_MIN_AGE_MS;
  return objects.filter(
    (object) =>
      !knownKeys.has(object.key) &&
      (!object.lastModified || object.lastModified.getTime() < cutoff),
  );
};

const readBody = async (req, maxBytes = 2 * 1024 * 1024) => {
  const chunks = [];
  let length = 0;

  for await (const chunk of req) {
    length += chunk.length;
    if (length > maxBytes) {
      throw Object.assign(new Error('Request body too large'), { status: 413, expose: true });
    }
    chunks.push(chunk);
  }

  if (length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON body'), { status: 400, expose: true });
  }
};

const persist = () => {
  const snapshot = JSON.stringify(state, null, 2);
  saveQueue = saveQueue
    .then(() => writeJsonSafe(STATE_FILE, snapshot, { backup: true }))
    .then(() => {
      stateSaveFailedAt = null;
    })
    .catch((error) => {
      stateSaveFailedAt ??= Date.now();
      console.error('[guild-cloud] Failed to save state', error);
    });
  return saveQueue;
};

const loadState = async () => {
  await fsp.mkdir(STORAGE, { recursive: true });

  // A damaged or missing state.json comes back from its newest backup
  // (safe-json.mjs); with no backup that reads, the server stops here.
  const read = await readJsonSafe(STATE_FILE);
  if (read.from === 'none') await persist();
  else state = read.value;
  if (read.from === 'backup') stateRestoredAt = read.at;

  state.videos = Array.isArray(state.videos) ? state.videos : [];
  state.chats = Array.isArray(state.chats) ? state.chats : [];
  state.links = Array.isArray(state.links) ? state.links : [];
  state.nextMessageId = Number.isInteger(state.nextMessageId)
    ? state.nextMessageId
    : 1;
  state.knownUsers =
    state.knownUsers && typeof state.knownUsers === 'object'
      ? state.knownUsers
      : {};
  state.revokedUsers =
    state.revokedUsers && typeof state.revokedUsers === 'object'
      ? state.revokedUsers
      : {};
  state.revokedAllBefore = Number.isFinite(state.revokedAllBefore)
    ? state.revokedAllBefore
    : 0;
  state.uploadReservations =
    state.uploadReservations &&
    typeof state.uploadReservations === 'object' &&
    !Array.isArray(state.uploadReservations)
      ? state.uploadReservations
      : {};
  // A backup's reservations are older than the bucket: a file uploaded and
  // registered since would look abandoned once they expire. Drop them and
  // save now, so no later run (or restart) can delete on their strength.
  if (read.from === 'backup') {
    state.uploadReservations = {};
    await persist();
  }
  if (backfillChatOwners(state)) await persist();
  stateLoaded = true;
};

const health = createHealth({
  storage: STORAGE,
  getState: () => ({ loaded: stateLoaded, restoredAt: stateRestoredAt, saveFailedAt: stateSaveFailedAt }),
  logStatus: () => serverLog.status(),
  version: SERVER_VERSION,
  // Only tests change this.
  cacheMs: process.env.GUILD_CLOUD_HEALTH_CACHE_MS ? Number(process.env.GUILD_CLOUD_HEALTH_CACHE_MS) : undefined,
});

const limitBytes = () =>
  LIMIT_GB > 0 ? LIMIT_GB * 1024 ** 3 : Number.MAX_SAFE_INTEGER;

// Cross-references state.videos against what's REALLY in R2 right now.
// Sizes always come from R2 itself, never from a client-declared value.
const videoEntriesFrom = (objects) => {
  const bySize = new Map(objects.map((object) => [object.key, object]));
  const entries = [];
  for (const video of state.videos) {
    const object = bySize.get(video.videoKey);
    if (object) entries.push({ video, size: object.size, lastModified: object.lastModified });
  }
  return entries;
};

const videoEntries = async ({ fresh = false } = {}) =>
  videoEntriesFrom(await r2ListAllObjectsCached({ fresh }));

const usageBytes = async (options) => {
  const entries = await videoEntries(options);
  return entries.reduce((total, entry) => total + entry.size, 0);
};

// Is this R2 key still wanted by the library? Only a registered video's
// `videoKey` or a share link's key count. Names are the client's to choose
// (a member could name a small recording "evil" to shield a big evil.mp4),
// and the server only hands out `.mp4` upload URLs (isSafeKey), so there
// are no companion files to protect.
const keyInUse = (key) =>
  state.links.some((link) => link.key === key) ||
  state.videos.some((video) => video.videoKey === key);

// An upload URL was handed out, nothing was ever registered, and the
// reservation has run out: the file is paid-for storage nobody can reach.
// Takes the reservations that are past their grace period out of the state
// and returns which of their files to delete. Deletes nothing when state.json
// came back from a backup (a newer registered video would look abandoned, as
// with the orphan route; loadState also empties the reservations then, so a
// restart can't revive one), nor anything keyInUse. A key someone reserved
// again is not a case: reserve() overwrites the entry, so it is not here.
// Synchronous on purpose: `state` must not change between the checks and the
// caller's delete.
const abandonedUploadKeys = (objects) => {
  const lapsed = expiredReservations(state.uploadReservations, Date.now());
  if (lapsed.length === 0) return { keys: [], entries: [], changed: false };
  if (stateRestoredAt) return { keys: [], entries: [], changed: true };
  const inBucket = new Set(objects.map((object) => object.key));
  const entries = lapsed.filter(
    (entry) => inBucket.has(entry.key) && !keyInUse(entry.key),
  );
  return { keys: entries.map((entry) => entry.key), entries, changed: true };
};

const runHousekeep = async () => {
  // Only videos already tracked BEFORE the bucket listing starts may be
  // dropped for "missing from R2". The listing is a snapshot from the moment
  // it was requested; a video uploaded and registered while it was in flight
  // is not in that snapshot, and dropping it would leave its file orphaned in
  // R2 with no library entry (this happened on busy raid nights).
  const trackedBeforeListing = new Set(state.videos.map((video) => video.videoKey));
  const objects = await r2ListAllObjectsCached({ fresh: true });
  let entries = videoEntriesFrom(objects);
  let usage = entries.reduce((total, entry) => total + entry.size, 0);
  let changed = false;

  // Drop metadata for anything that no longer actually exists in R2.
  const videosBefore = state.videos.length;
  state.videos = state.videos.filter(
    (video) =>
      !trackedBeforeListing.has(video.videoKey) ||
      entries.some((entry) => entry.video.videoKey === video.videoKey),
  );
  if (state.videos.length !== videosBefore) changed = true;

  // Uploads that were asked for but never registered (see
  // abandonedUploadKeys). Decided now, against the state as it is after the
  // listing came back, and deleted below with the evictions.
  const abandoned = abandonedUploadKeys(objects);
  if (abandoned.changed) changed = true;

  // Oldest first by when the file reached R2 (the server's own clock); the
  // client's `start` is only a fallback, as a client can set it to anything.
  const uploadedAt = (entry) =>
    entry.lastModified?.getTime() || Number(entry.video.start) || 0;
  entries = entries
    .filter((entry) => !entry.video.protected)
    .sort((left, right) => uploadedAt(left) - uploadedAt(right));

  const toDelete = [];
  let projectedUsage = usage;
  for (const entry of entries) {
    if (projectedUsage <= limitBytes()) break;
    toDelete.push(entry);
    projectedUsage -= entry.size;
  }
  if (toDelete.length > 0 || abandoned.keys.length > 0) {
    const failed = new Set(
      await r2DeleteObjects([...toDelete.map((e) => e.video.videoKey), ...abandoned.keys]),
    );
    invalidateListingCache();
    // Only remove videos that R2 actually deleted: a failed eviction stays in
    // state.videos (and keeps counting toward usage) so the next run retries
    // instead of leaving an unaccounted R2 orphan.
    const deletedKeys = new Set(
      toDelete.map((e) => e.video.videoKey).filter((key) => !failed.has(key)),
    );
    if (deletedKeys.size > 0) {
      state.videos = state.videos.filter((video) => !deletedKeys.has(video.videoKey));
      for (const entry of toDelete) {
        if (deletedKeys.has(entry.video.videoKey)) usage -= entry.size;
      }
      for (const key of deletedKeys) evictDownloadUrl(key);
      changed = true;
    }
    // A file that would not delete keeps its (expired) reservation so the
    // next run tries again, instead of becoming an unaccounted orphan.
    // (Unless the key was reserved again meanwhile: that newer one stays.)
    for (const entry of abandoned.entries) {
      if (failed.has(entry.key) && !Object.hasOwn(state.uploadReservations, entry.key)) {
        const { key, ...rest } = entry;
        state.uploadReservations[key] = rest;
        changed = true;
      }
    }
  }

  if (changed) await persist();
  await pruneTimelines();
  return usage;
};

let housekeepFlight = null;
let housekeepNext = null;
// No outer timeout: every R2 call is bounded (R2_TIMEOUT_MS), and a run must
// stay in flight until it has really finished, so two runs never overlap and
// both evict.
const startHousekeep = () => {
  const flight = runHousekeep().finally(() => {
    if (housekeepFlight === flight) housekeepFlight = null;
  });
  housekeepFlight = flight;
  return flight;
};
const housekeep = () => {
  if (!housekeepFlight) return startHousekeep();
  // A run is already in flight whose R2 listing predates this caller: queue one
  // trailing rerun so every caller gets a listing taken after it asked while
  // runs remain strictly serialized.
  if (!housekeepNext) {
    const after = housekeepFlight;
    const next = after
      .catch(() => {})
      .then(() => {
        if (housekeepNext === next) housekeepNext = null;
        return startHousekeep();
      });
    housekeepNext = next;
  }
  return housekeepNext;
};

// The app asks for a run after every upload, but the server already runs
// one after each registration and before each upload. So the route runs it
// at most once a minute (one at a time) and otherwise answers with the last
// result: a member, or a looping app, can't make it list the bucket on
// every call. GUILD_CLOUD_HOUSEKEEPER_GAP_MS exists only for tests.
const HOUSEKEEPER_GAP_MS = (() => {
  const ms = Number.parseInt(process.env.GUILD_CLOUD_HOUSEKEEPER_GAP_MS ?? '', 10);
  return Number.isFinite(ms) && ms >= 0 ? ms : 60000;
})();
const housekeeperRoute = { at: 0, bytes: null, running: null };
const housekeepFromRoute = async () => {
  if (housekeeperRoute.running) return housekeeperRoute.running;
  if (housekeeperRoute.bytes !== null && Date.now() - housekeeperRoute.at < HOUSEKEEPER_GAP_MS) {
    return housekeeperRoute.bytes;
  }
  housekeeperRoute.running = housekeep()
    .then((bytes) => {
      housekeeperRoute.at = Date.now();
      housekeeperRoute.bytes = bytes;
      return bytes;
    })
    .finally(() => {
      housekeeperRoute.running = null;
    });
  return housekeeperRoute.running;
};

// Remove timeline files whose video is gone (deleted, evicted or missing).
const pruneTimelines = async () => {
  let files;
  try {
    files = await fsp.readdir(TIMELINE_DIR);
  } catch {
    return; // No timelines yet.
  }

  const keys = new Set(state.videos.map((video) => video.videoKey));
  await Promise.all(
    files
      .filter((file) => file.endsWith('.json') && !keys.has(file.slice(0, -5)))
      .map((file) => fsp.unlink(path.join(TIMELINE_DIR, file)).catch(() => {})),
  );
};

const chatFor = (correlator) => {
  let chat = state.chats.find((entry) => entry.correlator === correlator);
  if (!chat) {
    chat = { correlator, messages: [] };
    state.chats.push(chat);
  }
  return chat;
};

const createCorrelator = (value) =>
  `guild-${crypto.createHash('sha256').update(value).digest('hex').slice(0, 24)}`;

const parseParts = (pathname) =>
  pathname
    .split('/')
    .filter(Boolean)
    .map((part) => decodeURIComponent(part));

// ---- Download URLs (served entirely by the Worker + R2) -------------------

const MAX_DOWNLOAD_URL_CACHE = 2000;
const downloadUrlCache = new Map();
const evictDownloadUrl = (key) => {
  const needle = `\0${key}\0`;
  for (const cacheKey of downloadUrlCache.keys()) {
    if (cacheKey.includes(needle)) downloadUrlCache.delete(cacheKey);
  }
};
const signedDownloadUrl = (guild, key, ttlSeconds = DOWNLOAD_TOKEN_TTL_SECONDS) => {
  const cacheKey = `${guild}\0${key}\0${ttlSeconds}`;
  const now = Math.floor(Date.now() / 1000);
  // Only the default (the app's player) is kept; share URLs are signed fresh
  // for each visit so each one gets its full two hours.
  const cached = ttlSeconds === DOWNLOAD_TOKEN_TTL_SECONDS ? downloadUrlCache.get(cacheKey) : null;

  // See DOWNLOAD_TOKEN_TTL_SECONDS above for why this stays stable for a
  // while rather than being reissued on every metadata poll.
  if (cached && cached.expires > now + DOWNLOAD_MIN_LIFE_SECONDS) {
    downloadUrlCache.delete(cacheKey);
    downloadUrlCache.set(cacheKey, cached);
    return cached.url;
  }

  const expires = now + ttlSeconds;
  const token = encodeToken({ action: 'download', guild, key, exp: expires });
  const url = `${WORKER_URL}/download/${token}`;
  if (ttlSeconds === DOWNLOAD_TOKEN_TTL_SECONDS) {
    downloadUrlCache.delete(cacheKey);
    if (downloadUrlCache.size >= MAX_DOWNLOAD_URL_CACHE) {
      for (const [k, entry] of downloadUrlCache) {
        if (entry.expires <= now + DOWNLOAD_MIN_LIFE_SECONDS) downloadUrlCache.delete(k);
      }
      while (downloadUrlCache.size >= MAX_DOWNLOAD_URL_CACHE) {
        downloadUrlCache.delete(downloadUrlCache.keys().next().value);
      }
    }
    downloadUrlCache.set(cacheKey, { expires, url });
  }
  return url;
};

// Links from before 1.9.161 have no kind: they were all recording links.
const linkKind = (link) => link.kind || 'video';
const videoLinkFor = (key) => state.links.find((link) => link.key === key && linkKind(link) === 'video');

const metadataFor = (video) => ({
  ...video,
  signedVideoKey: signedDownloadUrl(GUILD, video.videoKey),
  // Whether a public link is live; the link's id is only handed to the app
  // that asks for it (POST .../link), not to everyone.
  shared: Boolean(videoLinkFor(video.videoKey)),
});

// Which public links to a recording this caller may stop. A recording link
// goes if the caller made it or may change the recording (uploader or
// videoManage); a clip link goes if the caller sent it or may change the
// recording. "May change" (own recording, else a Discord role lookup cached
// per request) is only asked when the recording has a link.
const stoppableLinksFor = async (video, userId, mayChange, links = linksByKey().get(video.videoKey) ?? []) => {
  const videoLinks = links.filter((link) => linkKind(link) === 'video');
  const clips = links.filter((link) => linkKind(link) === 'clip');
  const mine = (link) => Boolean(link.createdBy) && link.createdBy === userId;
  const manage = links.length > 0 && (await mayChange(video));
  return {
    exist: links.length,
    videoLinks: manage || videoLinks.some(mine) ? videoLinks : [],
    clips: manage ? clips : clips.filter(mine),
  };
};

// state.links grouped by recording key, built once per call.
const linksByKey = () => {
  const map = new Map();
  for (const link of state.links) {
    if (!map.has(link.key)) map.set(link.key, []);
    map.get(link.key).push(link);
  }
  return map;
};

// One Warcraft Logs client for the whole server: one sign-in and one view of
// the hour's points. Each feature below takes its own handle from it.
const wcl = createWclClient({
  clientId: process.env.GUILD_CLOUD_WCL_CLIENT_ID || '',
  clientSecret: process.env.GUILD_CLOUD_WCL_CLIENT_SECRET || '',
  baseUrl: process.env.GUILD_CLOUD_WCL_URL || undefined,
  log: (message) => console.log(`[wcl] ${message}`),
});

// Pull desk: per-pull wipe reports from raiders' combat logs. See pulldesk.mjs.
const pullDesk = createPullDesk({
  onClaim: (member) => simQueue.claimed(member),
  wcl,
  storage: STORAGE,
  readBody,
  json,
  fail,
  memberRoleNames,
  botToken: DISCORD_BOT_TOKEN,
  env: process.env,
  can: permissions.can,
  isOwner: permissions.isOwner,
  plans: createPlanLookup(collab),
  onFullLog: (pull, info) => {
    // One failing must not keep the other from hearing of the log.
    for (const reader of [bossTimelines, bossDebuffs]) {
      try {
        reader.onFullLog(pull, info);
      } catch (error) {
        console.warn(`[pulldesk] Full log hook for ${pull.id} failed: ${error?.message || error}`);
      }
    }
  },
  onReport: (pull, report) => attendance.onReport(pull, report),
  runsOf: (pulls) => attendance.runsOf(pulls),
  onPace: () => pace.changed(),
  // All are waited for, so no log is deleted while one still reads it.
  onHousekeep: async () => {
    const done = await Promise.allSettled([bossTimelines.backfill(), bossDebuffs.backfill(), pace.catchUp()]);
    for (const { reason } of done) if (reason) console.warn(`[pulldesk] Clean-up hook failed: ${reason?.message || reason}`);
  },
  // Boss settings name the default Discord channel (coach is set up below).
  channelName: (id) => coach.channelName(id),
});
// Boss timelines for cooldown plans (boss-timeline.mjs), kept per pull.
const bossTimelines = createBossTimelines({ storage: STORAGE, pullDesk: () => pullDesk });
// The debuffs each boss put on raiders (boss-debuffs.mjs), read from full logs.
const bossDebuffs = createBossDebuffs({ storage: STORAGE, pullDesk: () => pullDesk });
// What the planner knows of bosses and raiders (plan-info.mjs).
const planInfo = createPlanInfo({ pullDesk: () => pullDesk, members, savedIds: () => bossTimelines.savedIds() });
// Item names, icons and use spells for plan lines (plan-items.mjs).
const planItems = createPlanItems({ journal: () => pullDesk.lootJournal?.journal });
// The roster's report, refresh and characters routes (roster.mjs).
const roster = createRoster({ collab, pullDesk: () => pullDesk, members, hub, env: process.env, storage: STORAGE, simsReady: () => simQueue.available() });
// Raid attendance from our logs (attendance.mjs).
const attendance = createAttendance({ storage: STORAGE, collab, pullDesk: () => pullDesk, members });
// Loot: wishlists, sims, the ledger and the loot table (loot.mjs).
const loot = createLoot({
  storage: STORAGE,
  collab,
  hub,
  audit,
  canUser: (discordId, key) => permissions.canUser(discordId, key),
  pullDesk: () => pullDesk,
  members,
  onNotify: (event, recipients) => addonSync.onLootNotify(event, recipients),
});
// Our own sims (simc-queue.mjs): off unless GUILD_CLOUD_SIMC_PATH is set.
const simQueue = createSimQueue({
  env: process.env,
  loot,
  collab,
  profiles: () => roster.profiles,
  pullDesk: () => pullDesk,
});
// Boss timer lengths the addon saw, and which spell each one is (timer-lengths.mjs).
const timerLengths = createTimerLengths({
  storage: STORAGE,
  pullDesk: () => pullDesk,
  timelines: bossTimelines,
  onChange: () => addonSync.invalidate('timers'),
});
// How much health the boss had in our last kill and best pull (pace.mjs).
const pace = createPace({ pullDesk: () => pullDesk, onChange: () => addonSync.invalidate('pace') });
// The in-game addon's data (addon-sync.mjs): one bundle per caller and the
// `addonBundle` hint that tells Toolkits to rewrite RoomForty_Data/Data.lua.
const addonSync = createAddonSync({
  collab,
  loot,
  bossTimelines,
  hub,
  personal: createPersonal({ storage: STORAGE }),
  timerLengths,
  pace,
  canUser: (discordId, key) => permissions.canUser(discordId, key),
  // For the loot council list: "no" and "Discord can't say" are told apart.
  checkUser: (discordId, key) => permissions.checkUser(discordId, key),
  warmMemberRoles,
});

// A public /link/<id> page for a video (Discord embeds it as a player).
// A recording has one 'video' link, so the app's link button hands out the
// same address every time and "Stop sharing" has one thing to stop. Clips
// (coaching) are separate links, one per send.
const createShareLink = async (guild, video, { kind = 'video', createdBy = null } = {}) => {
  if (kind === 'video') {
    const existing = videoLinkFor(video.videoKey);
    if (existing) return { id: existing.id };
  }
  const id = crypto.randomBytes(9).toString('base64url');
  state.links.push({ id, guild, key: video.videoKey, likes: 0, kind, createdBy, createdAt: Date.now() });
  await persist();
  return { id };
};

// [RoomFortyRecorder] Flag this moment and send clips to Discord channels.
// Bug reports from the app's bug button go to one Discord channel.
const bugReport = createBugReport({ env: process.env, botToken: DISCORD_BOT_TOKEN });

const coach = createCoach({
  storage: STORAGE,
  readBody,
  json,
  fail,
  memberRoleNames,
  botToken: DISCORD_BOT_TOKEN,
  discordGuildId: DISCORD_GUILD_ID,
  publicUrl: PUBLIC_URL,
  createShareLink: async (videoName, createdBy = null) => {
    const video = state.videos.find(
      (entry) => entry.videoName === videoName || entry.videoKey === videoName,
    );
    return video ? createShareLink(GUILD, video, { kind: 'clip', createdBy }) : null;
  },
  // A clip whose Discord post was refused: nobody got the link.
  removeShareLink: async (id) => {
    const before = state.links.length;
    state.links = state.links.filter((link) => link.id !== id);
    if (state.links.length !== before) await persist();
  },
  env: process.env,
  can: permissions.can,
});

// [RoomFortyRecorder] Top-guild watcher for the Progression view.
const watcher = createWatcher({
  wcl,
  storage: STORAGE,
  readBody,
  json,
  fail,
  memberRoleNames,
  env: process.env,
  can: permissions.can,
});

// [RoomFortyRecorder] Officer-only recruiting page (/recruit).
const recruit = createRecruit({
  wcl,
  storage: STORAGE,
  readBody,
  json,
  fail,
  sessionFromToken,
  memberRoleNames,
  env: process.env,
  canUser: permissions.canUser,
});

// The owner's "Update server" button (server-update.mjs).
const serverUpdate = createServerUpdate({
  serverDir: SERVER_DIR,
  storage: STORAGE,
  version: SERVER_VERSION,
  audit,
  isOwner: permissions.isOwner,
  activeWork: async () => {
    const pulls = pullDesk.activeWork();
    // MediaMTX not running: nobody can be live. Any other failure: null (unknown).
    const live = LIVE_URL ? await listLiveStreams().catch((error) => (error?.cause?.code === 'ECONNREFUSED' ? [] : null)) : [];
    return {
      live: live && live.map((stream) => stream.name),
      uploads: [...uploadingNow(state.uploadReservations, Date.now()), ...pulls.uploads],
      analyses: pulls.analyses,
    };
  },
});

// The access gate for /api (routes.mjs): a route that isn't listed can't be
// reached, and the access rule runs before any handler. The handlers keep
// their own checks too. Answers the request itself and returns false when
// the request may not go on. `authorized` runs here, once per request.
const gateApi = async (req, res, parts) => {
  if (parts[1] === 'admin' && !ADMIN_SECRET) {
    fail(res, 404, 'Admin API is not configured');
    return false;
  }
  const match = matchRoute(req.method, parts);
  if (!match) {
    fail(res, 404, 'Unknown API route');
    return false;
  }
  if (match.methodNotAllowed) {
    fail(res, 405, 'Method not allowed');
    return false;
  }

  const { route } = match;
  switch (route.access) {
    case 'public':
      return true;
    case 'adminSecret': {
      const provided = req.headers['x-admin-secret'] || '';
      if (!constantTimeEqual(String(provided), ADMIN_SECRET)) {
        fail(res, 401, 'Invalid admin secret');
        return false;
      }
      return true;
    }
    case 'member':
      return authorized(req, res);
    case 'owner':
    case 'ownerAlways': {
      if (!(await authorized(req, res))) return false;
      const viewingAs = route.access === 'owner' && req.headers['x-view-as-role'];
      if (permissions.isOwner(req.cloudUserId) && !viewingAs) return true;
      fail(res, 403, deniedMessage(route));
      return false;
    }
    case 'other':
      // Served before handleApi; reaching it here means a route is mislisted.
      fail(res, 404, 'Unknown API route');
      return false;
    default: {
      // A capability key, or a list of them (any one is enough). One that
      // permissions doesn't know is refused.
      if (!(await authorized(req, res))) return false;
      const keys = Array.isArray(route.access) ? route.access : [route.access];
      for (const key of keys) {
        if (await permissions.can(req, key)) return true;
      }
      fail(res, 403, deniedMessage(route));
      return false;
    }
  }
};

const handleApi = async (req, res, url, parts) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, withCors());
    return res.end();
  }

  if (!(await gateApi(req, res, parts))) return undefined;

  if (
    parts[1] === 'auth' &&
    parts[2] === 'discord' &&
    parts[3] === 'exchange'
  ) {
    if (req.method !== 'POST') return fail(res, 405, 'Method not allowed');

    pruneOAuth();
    const body = await readBody(req, 64 * 1024);
    const login = typeof body.code === 'string' ? loginCodes.get(body.code) : null;
    if (!login) return fail(res, 401, 'Invalid or expired Discord login');
    loginCodes.delete(body.code);

    const now = Math.floor(Date.now() / 1000);
    state.knownUsers[login.discordId] = {
      userName: login.userName,
      lastLogin: now,
    };
    await persist();

    const token = encodeToken({
      action: 'session',
      guild: GUILD,
      discordId: login.discordId,
      userName: login.userName,
      iat: now,
      exp: now + SESSION_TTL_SECONDS,
    });
    return json(res, 200, {
      token,
      userName: login.userName,
      guildName: GUILD,
    });
  }

  if (parts[1] === 'admin') {
    if (!ADMIN_SECRET) return fail(res, 404, 'Admin API is not configured');

    const provided = req.headers['x-admin-secret'] || '';
    if (!constantTimeEqual(String(provided), ADMIN_SECRET)) {
      return fail(res, 401, 'Invalid admin secret');
    }

    if (parts[2] === 'users' && req.method === 'GET') {
      const now = Math.floor(Date.now() / 1000);
      const users = Object.entries(state.knownUsers).map(([discordId, info]) => ({
        discordId,
        userName: info.userName,
        lastLogin: info.lastLogin,
        revoked: sessionsRevoked(discordId, info),
      }));
      return json(res, 200, { now, users });
    }

    if (parts[2] === 'revoke' && req.method === 'POST') {
      const body = await readBody(req, 4 * 1024);
      if (typeof body.discordId !== 'string' || !body.discordId) {
        return fail(res, 400, 'discordId is required');
      }
      state.revokedUsers[body.discordId] = Math.floor(Date.now() / 1000);
      await persist();
      hub.closePerson(body.discordId); // their live streams end now, not at the next re-check
      return json(res, 200, {});
    }

    if (parts[2] === 'revoke-all' && req.method === 'POST') {
      state.revokedAllBefore = Math.floor(Date.now() / 1000);
      await persist();
      for (const id of new Set(hub.connections().map((c) => c.discordId))) hub.closePerson(id);
      return json(res, 200, {});
    }

    // Preview only -- lists what a delete pass would remove, without
    // touching anything. Run this first and actually look at it.
    if (parts[2] === 'orphans' && parts.length === 3 && req.method === 'GET') {
      const orphans = await findOrphanedR2Objects();
      return json(res, 200, {
        count: orphans.length,
        totalBytes: orphans.reduce((total, o) => total + o.size, 0),
        orphans: orphans.map((o) => ({
          key: o.key,
          size: o.size,
          lastModified: o.lastModified,
        })),
      });
    }

    // Re-scans (rather than trusting a client-supplied list) and actually
    // deletes whatever is still orphaned and still older than
    // ORPHAN_MIN_AGE_MS at the moment this runs.
    if (parts[2] === 'orphans' && parts[3] === 'delete' && req.method === 'POST') {
      // After a restore the list is older than R2: every video uploaded
      // since the backup would count as an orphan and be deleted for good.
      if (stateRestoredAt && url.searchParams.get('afterRestore') !== 'yes') {
        return fail(
          res,
          409,
          `state.json was restored from a backup made ${new Date(stateRestoredAt).toISOString()}. Videos uploaded after that are not in the list and would be deleted. Check the orphans list first; add ?afterRestore=yes to delete anyway.`,
        );
      }
      const orphans = await findOrphanedR2Objects();
      const keys = orphans.map((o) => o.key);
      const failedKeys = new Set(await r2DeleteObjects(keys));
      invalidateListingCache();
      const deletedBytes = orphans
        .filter((o) => !failedKeys.has(o.key))
        .reduce((total, o) => total + o.size, 0);
      return json(res, 200, {
        deletedCount: keys.length - failedKeys.size,
        deletedBytes,
        failedCount: failedKeys.size,
        failedKeys: [...failedKeys],
      });
    }

    return fail(res, 404, 'Unknown admin route');
  }

  // The gate signed this request in; a route listed as 'public' that reaches
  // here has no session and must not go on.
  if (!req.cloudUserId) return fail(res, 401, 'Discord sign-in required');

  // Own recordings and messages are always allowed; the officer capability
  // is only looked up (Discord) when one isn't, and once per request.
  const mayChangeVideo = createChangeCheck(req.cloudUserId, () => permissions.can(req, 'videoManage'));

  // The app's bug button: one short report to the bug channel in Discord.
  if (parts[1] === 'bug-report' && req.method === 'POST') {
    const body = await readBody(req, 16 * 1024);
    const result = await bugReport.send({
      discordId: req.cloudUserId,
      userName: req.cloudUserName,
      text: body?.text,
      version: body?.version,
      page: body?.page,
    });
    if (result.status !== 200) return fail(res, result.status, result.error);
    return json(res, 200, {});
  }

  // Where this raider's app should send its live stream.
  if (parts[1] === 'live' && parts[2] === 'publish' && req.method === 'GET') {
    if (!LIVE_URL) return fail(res, 404, 'Live streaming is not configured');
    const streamName = liveStreamName(req.cloudUserName, req.cloudUserId);
    return json(res, 200, {
      streamName,
      whipUrl: `${LIVE_URL}/rf/${streamName}/whip`,
    });
  }

  // Who is live right now, for the app's Live page (viewer roles only).
  if (parts[1] === 'live' && parts[2] === 'streams' && req.method === 'GET') {
    if (!LIVE_URL) return fail(res, 404, 'Live streaming is not configured');
    const session = { discordId: req.cloudUserId, userName: req.cloudUserName };
    const roles = LIVE_VIEWER_ROLE_LABELS.join(' or ');

    if (!(await canWatchLive(session, req))) {
      return json(res, 200, { allowed: false, roles, streams: [] });
    }

    try {
      const streams = (await listLiveStreams()).map((stream) => ({
        ...stream,
        whepUrl: `${LIVE_URL}/rf/${stream.name}/whep`,
      }));
      return json(res, 200, { allowed: true, roles, streams });
    } catch (error) {
      console.warn('[live] Listing streams failed', error.message);
      return json(res, 200, {
        allowed: true,
        roles,
        streams: [],
        error: 'The live server (MediaMTX) is not running.',
      });
    }
  }

  if (parts[1] === 'user' && parts[2] === 'affiliations') {
    return json(res, 200, [
      {
        id: 1,
        userName: req.cloudUserName,
        guildName: GUILD,
        read: true,
        write: true,
        del: true,
        admin: true,
      },
    ]);
  }

  if (parts[1] !== 'guild' || parts[2] === undefined) {
    return fail(res, 404, 'Unknown API route');
  }

  try {
    requireGuild(parts[2]);
  } catch {
    return fail(res, 404, 'Unknown guild');
  }

  const guild = parts[2];

  if (parts[3] === 'permissions') {
    return permissions.handle(req, res, parts.slice(4), { readBody, json, fail });
  }

  if (parts[3] === 'events' && parts.length === 4) {
    hub.handle(req, res, personOf(req));
    return undefined;
  }
  if (parts[3] === 'docs') {
    return collab.handle(req, res, parts.slice(4), {
      readBody,
      json,
      fail,
      person: personOf(req),
      can: (_person, key) => permissions.can(req, key),
    });
  }
  if (parts[3] === 'audit' && parts.length === 4) {
    const q = url.searchParams;
    return json(res, 200, await audit.list({ before: q.get('before') ?? undefined, limit: q.get('limit') ?? undefined, action: q.get('action') ?? undefined }));
  }

  if (parts[3] === 'server-update' && parts.length === 4) return serverUpdate.handle(req, res, { json, fail });

  if (parts[3] === 'members') {
    return members.handle(req, res, parts.slice(4), { readBody, json, fail });
  }

  if (parts[3] === 'roster') {
    return roster.handle(req, res, parts.slice(4), { readBody, json, fail, person: personOf(req), url });
  }

  if (parts[3] === 'attendance') {
    return attendance.handle(req, res, parts.slice(4), { json, fail, url });
  }

  if (parts[3] === 'loot' && parts[4] === 'simc') {
    return simQueue.handle(req, res, parts.slice(5), {
      readBody,
      json,
      fail,
      person: personOf(req),
      can: (key) => permissions.can(req, key),
    });
  }

  if (parts[3] === 'loot') {
    return loot.handle(req, res, parts.slice(4), {
      readBody,
      json,
      fail,
      url,
      person: personOf(req),
      can: (key) => permissions.can(req, key),
    });
  }

  if (parts[3] === 'addon') {
    return addonSync.handle(req, res, parts.slice(4), {
      readBody,
      guild: parts[2],
      json,
      fail,
      person: personOf(req),
      can: (key) => permissions.can(req, key),
    });
  }

  if (parts[3] === 'auras') {
    return auraRules.handle(req, res, parts.slice(4), { json, fail });
  }

  if (parts[3] === 'boards') {
    return boards.handle(req, res, parts.slice(4), { json, fail, person: personOf(req), can: (key) => permissions.can(req, key) });
  }

  if (parts[3] === 'timers') {
    return timerLengths.handle(req, res, parts.slice(4), { readBody, json, fail });
  }

  if (parts[3] === 'plans') {
    const tools = { readBody, json, fail, person: personOf(req), url };
    if (parts[4] === 'timeline') return bossTimelines.handle(req, res, parts.slice(5), tools);
    if (parts[4] === 'debuffs') return bossDebuffs.handle(req, res, parts.slice(5), tools);
    if (parts[4] === 'bosses' || parts[4] === 'roster') return planInfo.handle(req, res, parts.slice(4), tools);
    if (parts[4] === 'items') return planItems.handle(req, res, parts.slice(5), { ...tools, can: (key) => permissions.can(req, key) });
    return plans.handle(req, res, parts.slice(4), tools);
  }

  if (parts[3] === 'pulldesk' && parts[4] === 'watcher') {
    return watcher.handle(req, res, parts.slice(5), url);
  }

  if (parts[3] === 'pulldesk' && parts[4] === 'coach') {
    return coach.handle(req, res, parts.slice(5), url);
  }

  if (parts[3] === 'pulldesk') {
    if (parts[4] === 'pulling') return simQueue.pulling(req, res, { readBody, json, fail, person: personOf(req) });
    return pullDesk.handle(req, res, parts.slice(4), url);
  }

  if (parts.length === 3 && req.method === 'GET') {
    const usage = await usageBytes();
    return json(res, 200, {
      guildName: GUILD,
      usageGB: usage / 1024 ** 3,
      limitGB: LIMIT_GB,
      mtime: Date.now(),
      expiry: 0,
      region: 'guild-server',
      disabled: false,
      migrated: false,
    });
  }

  if (parts[3] === 'video' && parts.length === 4) {
    if (req.method === 'GET') {
      const entries = await videoEntries();
      // Per caller, for the Stop sharing button: whether this caller may stop
      // the recording's own link (`stopsLink`), how many clips sent to
      // Discord they may stop (`stopsClips`) and whether that's anything at
      // all (`canStopSharing`). Only looked up for recordings with a link.
      const byKey = linksByKey();
      const rows = [];
      for (const entry of entries) {
        const row = metadataFor(entry.video);
        const links = byKey.get(entry.video.videoKey) ?? [];
        const found = links.length
          ? await stoppableLinksFor(entry.video, req.cloudUserId, mayChangeVideo, links)
          : { videoLinks: [], clips: [] };
        row.stopsLink = found.videoLinks.length > 0;
        row.stopsClips = found.clips.length;
        row.canStopSharing = row.stopsLink || row.stopsClips > 0;
        rows.push(row);
      }
      return json(res, 200, rows);
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      const key = body.videoKey;
      if (!isSafeKey(key) || typeof body.videoName !== 'string') {
        return fail(res, 400, 'Invalid video metadata');
      }

      // Replacing an entry is changing it.
      const existing = state.videos.find((video) => video.videoKey === key);
      if (existing && !(await mayChangeVideo(existing))) {
        return fail(res, 403, 'You can only replace your own recordings. Ask an officer to replace this one.');
      }

      // Nor may it take the name of someone else's recording.
      for (const other of state.videos) {
        if (other.videoName === body.videoName && other.videoKey !== key && !(await mayChangeVideo(other))) {
          return fail(res, 403, 'A recording with that name already exists and isn’t yours.');
        }
      }

      // A new recording must come from the member who asked for its upload
      // URL. Officers get no exception: they can replace, not adopt.
      const reservation = ownReservation(state.uploadReservations, key, req.cloudUserId, Date.now());
      if (!existing && !reservation) {
        return fail(res, 403, 'This upload was not started by you, or it took too long. Start the upload again.');
      }

      // Confirm the upload actually landed in R2 before trusting the client.
      const head = await r2HeadObject(key);
      if (!head) return fail(res, 409, 'Video upload missing');

      // The file may not be bigger than the size declared with the URL.
      if (reservation && head.ContentLength > reservation.bytes) {
        const failedDeletes = await r2DeleteObjects([key]);
        invalidateListingCache();
        if (failedDeletes.length > 0) {
          // Still there: keep the reservation so it can be cleaned up later.
          return fail(res, 502, 'The file is bigger than you said it would be, and it could not be removed. Try again in a moment.');
        }
        releaseReservation(state.uploadReservations, key);
        // A replace has just lost its file: the list must not show it.
        if (existing) state.videos = state.videos.filter((video) => video.videoKey !== key);
        await persist();
        await pruneTimelines();
        return fail(res, 413, 'The file is bigger than you said it would be, so it was removed. Start the upload again.');
      }

      state.videos = state.videos.filter((video) => video.videoKey !== key);
      state.videos.push({
        ...stampVideo(body, existing, req.cloudUserId, req.cloudUserName),
        videoKey: key,
      });
      evictDownloadUrl(key);
      releaseReservation(state.uploadReservations, key);
      // New object in the bucket: any cached listing is now out of date.
      invalidateListingCache();
      await persist();
      await housekeep();
      return json(res, 200, {});
    }
  }

  // Spell timeline for a video: PUT by the uploader, GET by viewers.
  if (parts[3] === 'video' && parts[4] && parts[5] === 'timeline') {
    const key = parts[4];
    if (!isSafeKey(key)) return fail(res, 400, 'Invalid video key');

    if (req.method === 'GET') {
      try {
        const body = await fsp.readFile(timelineFile(key));
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': body.length,
        });
        return res.end(body);
      } catch {
        return fail(res, 404, 'No timeline for this video');
      }
    }

    if (req.method === 'PUT') {
      const video = state.videos.find((entry) => entry.videoKey === key);
      if (!video) return fail(res, 404, 'Video not found');
      if (!(await mayChangeVideo(video))) {
        return fail(res, 403, 'You can only change the timeline of your own recordings.');
      }
      const body = await readBody(req, MAX_TIMELINE_BYTES);
      if (!body || body.v !== 1 || !Array.isArray(body.casts)) {
        return fail(res, 400, 'Invalid timeline');
      }
      await fsp.mkdir(TIMELINE_DIR, { recursive: true });
      await writeFileAtomic(timelineFile(key), JSON.stringify(body));
      return json(res, 200, {});
    }

    return fail(res, 405, 'Method not allowed');
  }

  if (parts[3] === 'video' && parts[4] && parts[5] === 'size') {
    if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
    if (!isSafeKey(parts[4])) return fail(res, 400, 'Invalid video key');
    const head = await r2HeadObject(parts[4]);
    if (!head) return fail(res, 404, 'Video not found');
    return json(res, 200, { bytes: head.ContentLength });
  }

  if (parts[3] === 'video' && parts[4] && parts[5] === 'link') {
    if (req.method !== 'POST' && req.method !== 'DELETE') return fail(res, 405, 'Method not allowed');
    const video = state.videos.find(
      (entry) => entry.videoName === parts[4] || entry.videoKey === parts[4],
    );
    if (!video) return fail(res, 404, 'Video not found');

    if (req.method === 'POST') {
      const { id } = await createShareLink(guild, video, { createdBy: req.cloudUserId });
      return json(res, 200, { id });
    }

    // Stop sharing: every public link to the recording the caller may stop
    // (the recording's own link and the clips sent to Discord; see
    // stoppableLinksFor). Nothing in R2 is touched; only the public pages
    // and their redirects go.
    const found = await stoppableLinksFor(video, req.cloudUserId, mayChangeVideo);
    if (found.exist === 0) return json(res, 200, { removed: 0, clips: 0 }); // already stopped
    if (found.videoLinks.length + found.clips.length === 0) {
      return fail(res, 403, 'Only the person who shared it, the uploader or an officer can stop sharing');
    }
    const gone = new Set([...found.videoLinks, ...found.clips]);
    state.links = state.links.filter((link) => !gone.has(link));
    await persist();
    for (const clip of found.clips) await coach.removeThumbnail(clip.id);
    return json(res, 200, { removed: found.videoLinks.length, clips: found.clips.length });
  }

  if (parts[3] === 'upload' && req.method === 'POST') {
    const body = await readBody(req, 64 * 1024);
    if (!isSafeKey(body.key) || !Number.isSafeInteger(body.bytes) || body.bytes < 1) {
      return fail(res, 400, 'Invalid upload request');
    }

    // The app sends a file under 5 GiB in one piece and switches to a
    // multipart upload from there, which this server has no route for, so a
    // bigger request could never be completed.
    if (body.bytes > MAX_UPLOAD_BYTES) {
      return fail(res, 413, 'That file is too big to upload (the limit is 5 GB).');
    }

    // The URL overwrites whatever is stored under this key.
    const existing = state.videos.find((video) => video.videoKey === body.key);
    if (existing && !(await mayChangeVideo(existing))) {
      return fail(res, 403, 'You can only replace your own recordings. Ask an officer to replace this one.');
    }

    const taken = () => heldByOther(state.uploadReservations, body.key, req.cloudUserId, Date.now());
    if (taken()) return fail(res, 409, UPLOAD_TAKEN_MESSAGE);

    await housekeep();
    if ((await usageBytes({ fresh: true })) + body.bytes > limitBytes()) {
      return fail(res, 413, 'Guild storage limit reached');
    }

    // Checked again: someone may have reserved it while the above ran.
    if (taken()) return fail(res, 409, UPLOAD_TAKEN_MESSAGE);
    reserveUpload(state.uploadReservations, {
      key: body.key,
      userId: req.cloudUserId,
      userName: req.cloudUserName,
      bytes: body.bytes,
      now: Date.now(),
    });
    await persist();

    // The client PUTs the file straight to R2 with this URL -- never
    // touching this server. Same interface the client already used for the
    // old home-server upload URL, so no app changes needed on this side.
    const signed = await r2PresignedPutUrl(body.key, body.bytes, TOKEN_TTL_SECONDS);
    return json(res, 200, { signed });
  }

  if (parts[3] === 'usage' && req.method === 'GET') {
    return json(res, 200, { bytes: await usageBytes() });
  }

  if (parts[3] === 'limit' && req.method === 'GET') {
    return json(res, 200, { bytes: limitBytes() });
  }

  if (parts[3] === 'housekeeper' && req.method === 'POST') {
    return json(res, 200, { bytes: await housekeepFromRoute() });
  }

  if (parts[3] === 'bulk' && parts[4] === 'delete' && req.method === 'POST') {
    const names = await readBody(req, 2 * 1024 * 1024);
    if (!Array.isArray(names)) return fail(res, 400, 'Expected video names');

    // Every entry with a requested name, as protect and tag do.
    const requested = state.videos.filter((entry) => names.includes(entry.videoName));
    const { allowed: matched, refused } = await splitByAccess(requested, mayChangeVideo);
    if (matched.length === 0 && refused.length > 0) {
      return fail(res, 403, 'You can only delete your own recordings. Ask an officer to remove the others.');
    }

    const failedKeys = new Set(await r2DeleteObjects(matched.map((video) => video.videoKey)));
    invalidateListingCache();

    // Only drop metadata for videos actually confirmed deleted from R2 --
    // a video that failed to delete stays visible in the app (and keeps
    // counting against quota) rather than silently disappearing from the
    // library while the bytes are still sitting in the bucket, unreachable
    // and unaccounted for.
    const failedVideos = matched.filter((video) => failedKeys.has(video.videoKey));
    const deletedKeys = new Set(
      matched.map((video) => video.videoKey).filter((key) => !failedKeys.has(key)),
    );
    state.videos = state.videos.filter((video) => !deletedKeys.has(video.videoKey));
    const removedLinks = state.links.filter((link) => deletedKeys.has(link.key));
    if (removedLinks.length > 0) {
      state.links = state.links.filter((link) => !deletedKeys.has(link.key));
    }
    for (const key of deletedKeys) evictDownloadUrl(key);
    await persist();
    await Promise.all([
      ...removedLinks.map((link) => coach.removeThumbnail(link.id)),
      ...[...deletedKeys].map((key) => fsp.unlink(timelineFile(key)).catch(() => {})),
    ]);

    if (failedVideos.length > 0) {
      return fail(
        res,
        502,
        `Failed to delete ${failedVideos.length} of ${matched.length} video(s) from storage -- please retry`,
      );
    }
    return json(res, 200, refused.length ? { refused: refused.map((video) => video.videoName) } : {});
  }

  if (parts[3] === 'bulk' && parts[4] === 'protect' && req.method === 'POST') {
    const body = await readBody(req);
    if (!Array.isArray(body.videos) || typeof body.protect !== 'boolean') {
      return fail(res, 400, 'Invalid protection request');
    }
    const { allowed, refused } = await splitByAccess(
      state.videos.filter((video) => body.videos.includes(video.videoName)),
      mayChangeVideo,
    );
    if (allowed.length === 0 && refused.length > 0) {
      return fail(res, 403, 'You can only protect your own recordings. Ask an officer to protect the others.');
    }
    allowed.forEach((video) => {
      video.protected = body.protect;
    });
    await persist();
    return json(res, 200, refused.length ? { refused: refused.map((video) => video.videoName) } : {});
  }

  if (parts[3] === 'bulk' && parts[4] === 'tag' && req.method === 'POST') {
    const body = await readBody(req);
    if (!Array.isArray(body.videos) || typeof body.tag !== 'string') {
      return fail(res, 400, 'Invalid tag request');
    }
    const { allowed, refused } = await splitByAccess(
      state.videos.filter((video) => body.videos.includes(video.videoName)),
      mayChangeVideo,
    );
    if (allowed.length === 0 && refused.length > 0) {
      return fail(res, 403, 'You can only tag your own recordings. Ask an officer to tag the others.');
    }
    allowed.forEach((video) => {
      video.tag = body.tag || undefined;
    });
    await persist();
    return json(res, 200, refused.length ? { refused: refused.map((video) => video.videoName) } : {});
  }

  if (parts[3] === 'chat') {
    if (parts.length === 6 && req.method === 'POST') {
      const correlator = createCorrelator(`${parts[4]}:${parts[5]}`);
      chatFor(correlator);
      await persist();
      return json(res, 200, { correlator });
    }

    if (parts.length === 5 && req.method === 'GET') {
      // Reading must not create a chat; only posting does.
      return json(res, 200, state.chats.find((entry) => entry.correlator === parts[4])?.messages ?? []);
    }

    if (parts.length === 5 && req.method === 'POST') {
      const body = await readBody(req);
      if (typeof body.message !== 'string' || !body.message.trim()) {
        return fail(res, 400, 'Message must not be empty');
      }
      const chat = chatFor(parts[4]);
      const message = {
        id: state.nextMessageId++,
        correlator: parts[4],
        message: body.message.trim().slice(0, 2000),
        userName: req.cloudUserName,
        discordId: req.cloudUserId,
        timestamp: Date.now(),
      };
      chat.messages.push(message);
      await persist();
      return json(res, 200, {});
    }

    if (parts.length === 5 && req.method === 'DELETE') {
      const id = Number.parseInt(parts[4], 10);
      const target = state.chats.flatMap((chat) => chat.messages).find((message) => message.id === id);
      if (
        target &&
        !canDeleteMessage(target, req.cloudUserId, false) &&
        !(await permissions.can(req, 'chatModerate'))
      ) {
        return fail(res, 403, 'You can only delete your own chat messages.');
      }
      state.chats.forEach((chat) => {
        chat.messages = chat.messages.filter((message) => message.id !== id);
      });
      await persist();
      return json(res, 200, {});
    }
  }

  if (parts[3] === 'named-chat' && parts.length === 5 && req.method === 'POST') {
    const correlator = createCorrelator(`named:${parts[4]}`);
    chatFor(correlator);
    await persist();
    return json(res, 200, { correlator });
  }

  return fail(res, 404, 'Unknown API route');
};

const htmlEscape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ],
  );

const findLink = (id) => state.links.find((entry) => entry.id === id);

const linkLikes = (link) =>
  Number.isSafeInteger(link.likes) && link.likes >= 0 ? link.likes : 0;

const handleLink = async (res, id, startAt) => {
  const link = findLink(id);
  if (!link) return text(res, 404, 'Link not found');
  if (!(await r2Exists(link.key))) return text(res, 404, 'Video not found');

  const video = state.videos.find((entry) => entry.videoKey === link.key);
  const title = video?.videoName || 'Room Forty Toolkit video';
  // ?t=151 starts the page's player at 2:31 (sent coaching clips use it).
  const start = Math.floor(Number(startAt));
  const source = `/link/${encodeURIComponent(id)}/video${
    Number.isFinite(start) && start > 0 ? `#t=${start}` : ''
  }`;
  const likes = linkLikes(link);
  // Discord's link unfurler (and most other chat apps) reads these tags
  // from the raw HTML -- no JS execution -- to decide whether to render an
  // inline playable video instead of a plain link card. It needs the
  // og:video* trio pointed at an unauthenticated, range-request-capable
  // video, which the Worker provides (reached through the redirect below).
  //
  // Width/height are a hint for the embed's aspect ratio, not something
  // Discord validates against the actual file -- if your guild mostly
  // records at a different resolution than 1920x1080, update these two
  // values to match, but a mismatch won't break playback.
  // The embed points at this link's own /video address, which signs a fresh
  // Worker URL on every fetch: Discord can re-fetch it whenever its media
  // cache drops the file, for as long as the link is shared, and Stop sharing
  // ends it. Without GUILD_CLOUD_PUBLIC_URL there's no absolute address to
  // give, so a signed URL (2 hours) is used instead.
  const embedVideoUrl = PUBLIC_URL
    ? `${PUBLIC_URL}/link/${encodeURIComponent(id)}/video`
    : signedDownloadUrl(link.guild, link.key, SHARE_REDIRECT_TTL_SECONDS);
  const embedWidth = 1920;
  const embedHeight = 1080;
  const canonicalUrl = `${PUBLIC_URL || ''}/link/${encodeURIComponent(id)}`;
  // Coaching clips carry a preview frame; Discord shows it until played.
  const thumb = (await coach.thumbnailPath(id))
    ? `${PUBLIC_URL || ''}/link/${encodeURIComponent(id)}/thumb.jpg`
    : null;
  const page = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta property="og:type" content="video.other">
<meta property="og:title" content="${htmlEscape(title)}">
<meta property="og:url" content="${htmlEscape(canonicalUrl)}">
<meta property="og:video" content="${htmlEscape(embedVideoUrl)}">
<meta property="og:video:secure_url" content="${htmlEscape(embedVideoUrl)}">
<meta property="og:video:type" content="video/mp4">
<meta property="og:video:width" content="${embedWidth}">
<meta property="og:video:height" content="${embedHeight}">
${thumb ? `<meta property="og:image" content="${htmlEscape(thumb)}">
<meta property="og:image:type" content="image/jpeg">
<meta name="twitter:image" content="${htmlEscape(thumb)}">
` : ''}<meta name="twitter:card" content="player">
<title>${htmlEscape(title)}</title>
<style>
:root{color-scheme:dark}body{margin:2rem;background:#111;color:#eee;font:16px system-ui,sans-serif;text-align:center}main{margin:auto;max-width:1200px}h1{font-size:1.25rem;font-weight:500;overflow-wrap:anywhere}video{display:block;margin:1.5rem auto;max-width:100%;max-height:78vh}button{border:1px solid #555;border-radius:.5rem;background:#222;color:#eee;cursor:pointer;font:inherit;padding:.6rem 1rem}button:hover:not(:disabled){background:#333}button.liked{border-color:#e85d75;color:#ff8ca0}button:disabled{cursor:default;opacity:.9}#status{min-height:1.5em;color:#aaa;font-size:.9rem}
</style></head><body><main>
<h1>${htmlEscape(title)}</h1>
<video controls playsinline src="${htmlEscape(source)}"></video>
<button id="like" type="button" aria-pressed="false"><span id="like-label">Like</span> ♥ <span id="likes">${likes}</span></button>
<p id="status" aria-live="polite"></p>
</main><script>
const id = ${JSON.stringify(id).replace(/</g, '\\u003c')};
const button = document.getElementById('like');
const label = document.getElementById('like-label');
const count = document.getElementById('likes');
const status = document.getElementById('status');
const storageKey = 'roomforty-liked-' + id;
const markLiked = () => {
  label.textContent = 'Liked';
  button.classList.add('liked');
  button.setAttribute('aria-pressed', 'true');
  button.disabled = true;
};
// The server counts one like per address a day; this keeps the button pressed.
try { if (localStorage.getItem(storageKey) === '1') markLiked(); } catch {}
button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const response = await fetch('/link/' + encodeURIComponent(id) + '/like', { method: 'POST' });
    if (!response.ok) throw new Error('Like failed');
    const body = await response.json();
    count.textContent = String(body.likes);
    try { localStorage.setItem(storageKey, '1'); } catch {}
    markLiked();
    status.textContent = body.counted === false ? 'Already liked from this network today.' : 'Thanks for the like!';
  } catch {
    button.disabled = false;
    status.textContent = 'Could not save your like. Please try again.';
  }
});
</script></body></html>`;
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(page),
  });
  return res.end(page);
};

// Public share links now redirect straight to the Worker instead of this
// server streaming the bytes itself -- same as every other download.
const handleLinkVideo = async (req, res, id) => {
  const link = findLink(id);
  if (!link) return fail(res, 404, 'Link not found');

  // No R2 check here: the Worker answers 404 itself when the file is gone,
  // and Discord's media proxy may come back for every range it plays. A
  // minute's caching of the redirect spares this PC most of those trips.
  return redirect(res, signedDownloadUrl(link.guild, link.key, SHARE_REDIRECT_TTL_SECONDS), {
    'Cache-Control': 'public, max-age=60',
  });
};

// One like per address per share link a day (the page also remembers it in
// the browser). Likes are saved together a few seconds later instead of
// rewriting state.json on every press; any other save in between carries
// them too. GUILD_CLOUD_LIKE_SAVE_MS exists only for tests.
const likesSeen = createSeenOnce({ ttlMs: 24 * 60 * 60 * 1000 });
const LIKE_SAVE_MS = (() => {
  const ms = Number.parseInt(process.env.GUILD_CLOUD_LIKE_SAVE_MS ?? '', 10);
  return Number.isInteger(ms) && ms >= 0 ? ms : 5000;
})();
let likeSaveTimer = null;
const persistLikesSoon = () => {
  if (likeSaveTimer) return;
  likeSaveTimer = setTimeout(() => {
    likeSaveTimer = null;
    persist();
  }, LIKE_SAVE_MS);
};

// Saves likes now when their timer is waiting (POST /internal/flush).
const flushLikes = async () => {
  if (!likeSaveTimer) return;
  clearTimeout(likeSaveTimer);
  likeSaveTimer = null;
  await persist();
};

const handleLike = async (req, res, id) => {
  const link = findLink(id);
  if (!link) return fail(res, 404, 'Link not found');
  if (!(await r2Exists(link.key))) return fail(res, 404, 'Video not found');

  const { address } = clientAddress(req);
  // With the limits off (e.g. behind a proxy that hides addresses) every
  // visitor may look the same, so only the browser's own memory applies.
  const counted = !RATE_LIMIT_ON || likesSeen.first(`${addressKey(address)}\n${link.id}`);
  if (counted) {
    if (linkLikes(link) < Number.MAX_SAFE_INTEGER) link.likes = linkLikes(link) + 1;
    persistLikesSoon();
  }
  return json(res, 200, { likes: linkLikes(link), counted });
};

const rateLimits = createRateLimits({
  enabled: RATE_LIMIT_ON,
  log: (message) => console.warn(`[guild-cloud] ${message}`),
});

const requestHandler = async (req, res) => {
  let url;
  let parts;
  try {
    url = new URL(req.url, 'http://localhost');
    parts = parseParts(url.pathname);
  } catch (error) {
    // A bad URL or %-escape in the path (anyone can send one): not worth a log line.
    if (error instanceof URIError || error instanceof TypeError) return fail(res, 400, 'Bad request');
    throw error;
  }
  res.setHeader('Cache-Control', 'no-store');

  // Per-address limits (rate-limit.mjs). Requests from this PC itself
  // (MediaMTX, the updater) are never limited.
  const limited = rateLimits.check(req, parts);
  if (!limited.ok) {
    const seconds = limited.retryAfterSec;
    return json(
      res,
      429,
      { error: `Too many requests. Try again in ${seconds} s.` },
      withCors({ 'Retry-After': String(seconds) }),
    );
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, withCors());
    return res.end();
  }

  if (parts[0] === 'auth' && parts[1] === 'discord') {
    return handleDiscordAuth(req, res, url, parts);
  }

  if (parts[0] === 'health') {
    // Local checks only; 503 when storage or state is broken. Older
    // updaters read just the status code, the app reads `version`.
    const result = await health.check();
    return json(res, result.status, result.body);
  }
  if (parts[0] === 'internal' && parts[1] === 'mediamtx-auth' && req.method === 'POST') {
    return handleMediamtxAuth(req, res);
  }
  if (parts[0] === 'internal' && parts[1] === 'flush' && req.method === 'POST') {
    return handleFlush(req, res);
  }
  // Note: no /upload or /download routes anymore -- uploads go straight to
  // R2 via a presigned URL, and downloads go straight to the Worker. This
  // server never touches video bytes.
  if (parts[0] === 'link' && parts[2] === 'video' && req.method === 'GET') {
    return handleLinkVideo(req, res, parts[1]);
  }
  if (parts[0] === 'link' && parts[2] === 'thumb.jpg' && req.method === 'GET') {
    const file = await coach.thumbnailPath(parts[1]);
    if (!file) return fail(res, 404, 'No preview');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
    sendFile(file, res);
    return undefined;
  }
  if (parts[0] === 'link' && parts[2] === 'like' && req.method === 'POST') {
    return handleLike(req, res, parts[1]);
  }
  if (parts[0] === 'link' && parts.length === 2 && req.method === 'GET') {
    return handleLink(res, parts[1], url.searchParams.get('t'));
  }
  if (parts[0] === 'recruit') return recruit.handlePage(req, res, parts, url);
  if (parts[0] === 'api' && parts[1] === 'recruit') return recruit.handleApi(req, res, parts);
  if (parts[0] === 'api') return handleApi(req, res, url, parts);

  return text(res, 404, 'Not found');
};

// ---- Role names in .env ---------------------------------------------------------
// A role name that matches nothing in Discord (a typo) locks people out
// without any error, so say so once at start-up. Not part of /health.
const warnUnmatchedRoles = async () => {
  if (!DISCORD_BOT_TOKEN || !DISCORD_GUILD_ID) return;
  try {
    const roles = await Promise.race([
      discordJson(`${DISCORD_API}/guilds/${encodeURIComponent(DISCORD_GUILD_ID)}/roles`, {
        headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), 10000).unref()),
    ]);
    if (!Array.isArray(roles)) throw new Error('unexpected answer');
    const names = roles
      .slice()
      .sort((a, b) => (b.position || 0) - (a.position || 0))
      .map((role) => String(role.name || ''));
    for (const line of unmatchedRoleWarnings(process.env, names)) console.warn(line);
    await permissions.ready();
    for (const line of permissions.roleWarnings(names)) console.warn(line);
  } catch (error) {
    console.warn(`[guild-cloud] Could not check the configured role names against Discord: ${error?.message || error}`);
  }
};

// ---- Daily clean-up -----------------------------------------------------------
// The server's data should stop only growing: old pull logs go even when
// nobody uploads a pull, share links to deleted recordings and their preview
// images go, and so do chats nobody wrote in (reading one used to create it).
// Runs a minute after start-up and then every 24 hours.
// GUILD_CLOUD_CLEANUP_DELAY_MS (first run, and the gap after it) exists only
// for tests.
const CLEANUP_TEST_MS = Number.parseInt(process.env.GUILD_CLOUD_CLEANUP_DELAY_MS ?? '', 10);
const CLEANUP_TEST = Number.isInteger(CLEANUP_TEST_MS) && CLEANUP_TEST_MS > 0;
const CLEANUP_DELAY_MS = CLEANUP_TEST ? CLEANUP_TEST_MS : 60 * 1000;
const CLEANUP_EVERY_MS = CLEANUP_TEST ? CLEANUP_TEST_MS : 24 * 60 * 60 * 1000;

const dailyCleanup = async () => {
  const logs = await pullDesk.housekeep();
  // The audit log keeps 13 months.
  await audit.prune(13).catch((error) => console.warn('[audit] Prune failed', error?.message || error));
  let deadLinks = 0;
  let previews = 0;
  // A state.json restored from a backup can miss newer videos and links, so
  // nothing is judged dead until the owner has dealt with that.
  if (!stateRestoredAt) {
    const keys = new Set(state.videos.map((video) => video.videoKey));
    const before = state.links.length;
    state.links = state.links.filter((link) => keys.has(link.key));
    deadLinks = before - state.links.length;
    previews = await coach.removeThumbnails(new Set(state.links.map((link) => link.id)));
  }
  const chatsBefore = state.chats.length;
  state.chats = state.chats.filter((chat) => chat.messages?.length > 0);
  const chats = chatsBefore - state.chats.length;

  if (deadLinks > 0 || chats > 0) await persist();
  if (logs + deadLinks + previews + chats > 0) {
    console.log(
      `[guild-cloud] Clean-up: ${logs} old pull logs, ${deadLinks} dead share links, ${previews} previews, ${chats} empty chats`,
    );
  }
};

// Links from before 1.9.161 have no kind. Coaching clips sent with a
// preview frame have coach-thumbs/<id>.jpg, so those become clips: Stop
// sharing on the recording then doesn't end clips already posted in Discord,
// and the link button doesn't hand out a clip's link. The rest were made with
// the link button. Runs once at start-up; later links carry a kind.
const classifyOldLinks = async () => {
  let changed = 0;
  for (const link of state.links) {
    if (link.kind) continue;
    link.kind = (await coach.thumbnailPath(link.id)) ? 'clip' : 'video';
    changed += 1;
  }
  if (changed > 0) await persist();
};

const scheduleCleanup = () => {
  const run = () => {
    dailyCleanup()
      .catch((error) => console.error('[guild-cloud] Clean-up failed', error))
      .finally(() => setTimeout(run, CLEANUP_EVERY_MS).unref());
  };
  setTimeout(run, CLEANUP_DELAY_MS).unref();
};

const main = async () => {
  if (SECRET_PROBLEM) {
    throw new Error(
      `${SECRET_PROBLEM}. Put a long random value in GUILD_CLOUD_SECRET in the server's .env (the same value the R2 Worker has), then start the server again.`,
    );
  }
  const shortSecret = secretWarning(SECRET);
  if (shortSecret) console.warn(`[guild-cloud] ${shortSecret}`);
  logUnhandledRejections();
  await loadState();
  // Presence (last seen, app version) is written by a timer at most once a
  // minute; there is no shutdown hook in this server, so a stop loses at most
  // that last minute of it. Overrides and characters are written at once.
  await members.ready();
  // Before listening: a permissions.json that can't be read stops the start,
  // so /health fails and the updater rolls back.
  await permissions.ready();
  await classifyOldLinks();
  await pullDesk.ready();
  // Warm the attendance participation index in the background so the first
  // GET /attendance request doesn't have to parse every report file synchronously.
  attendance.warm();
  const server = http.createServer((req, res) => {
    requestHandler(req, res).catch((error) => {
      if (
        error?.expose === true &&
        Number.isInteger(error?.status) &&
        error.status >= 400 &&
        error.status < 500
      ) {
        if (!res.headersSent) fail(res, error.status, error.message || 'Bad request');
        else res.destroy();
        return;
      }
      console.error('[guild-cloud] Request failed', error);
      if (!res.headersSent) fail(res, 500, 'Internal server error');
      else res.destroy();
    });
  });

  // Port already taken (a second copy started) or similar: say so and stop,
  // instead of an uncaught exception with a stack trace.
  server.on('error', (error) => {
    console.error('[guild-cloud] The server could not listen', error?.message || error);
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    console.log(`[guild-cloud] Listening on http://${HOST}:${PORT}`);
    console.log(`[guild-cloud] Metadata storage: ${STORAGE}`);
    console.log(`[guild-cloud] Video storage: R2 bucket "${R2_BUCKET}"`);
    console.log(`[guild-cloud] Playback via Worker: ${WORKER_URL || '(not set!)'}`);
    console.log(`[guild-cloud] Guild: ${GUILD}`);
    scheduleCleanup();
    // After the server is up, and never awaited: a Discord problem can't
    // hold up or stop start-up.
    warnUnmatchedRoles();
    timerLengths.warm();
    pace.changed();
    simQueue.start();
  });
};

main().catch((error) => {
  console.error('[guild-cloud] Failed to start', error?.message || error);
  // Exit now: background timers (crawls, clean-up) would otherwise keep a
  // server that isn't listening alive.
  process.exit(1);
});
