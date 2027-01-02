# RoomFortyRecorder private guild cloud

This is the **one-time host setup** for the guild member who owns the Windows
server. Once it is done, a normal raider only needs to:

1. Install the RoomFortyRecorder `.exe`.
2. Open Cloud settings.
3. Click **Sign in with Discord** and authorize with the Room Forty Discord server.

No raider needs Tailscale, Node.js, Caddy, the repository, or router access.

```text
RoomFortyRecorder PC -- HTTPS --> roomfortyrecorder.com -- Caddy --> Node server --> D:\GuildCloud (metadata)
        |                                                    | signs upload/download links
        +--------------- uploads (signed PUT) ------------> Cloudflare R2 bucket (recordings)
        +--------------- playback (signed URL) ----------> Cloudflare Worker (r2-worker/) --> R2
```

**Recordings live in a Cloudflare R2 bucket, not on this PC.** The home
server handles Discord sign-in, permissions, recording metadata, chat, share
links, the pull desk, the journal and live streaming; it signs short-lived
upload and download links but never stores or serves video bytes. Playback
goes through the Cloudflare Worker in `guild-cloud-server/r2-worker/` (see
its `TESTING.md`). Caddy is only the secure HTTPS front door for the home
server. `GUILD_CLOUD_STORAGE_PATH` (here `D:\GuildCloud`) holds the server's
own data: `state.json`, the pull desk, the journal cache, logs and backups.
See `docs/RELEASING.md` for shipping new app versions.

## What the cloud login is

The app uses Discord OAuth. The server sends the user to Discord, verifies that
they belong to the configured Room Forty Discord server and have an allowed
role, then returns a 30-day cloud session to the app. Discord client secrets stay only in the server's
private `.env` file; they are never included in the installer.

The guild is fixed by `GUILD_CLOUD_GUILD` and is not selected in the app.
`GUILD_CLOUD_SECRET` signs video URLs and app sessions; it is only for the
server (and the R2 Worker, which must have the same value). The server
refuses to start when it is missing or still the example value.

## Capacity

Video uploads and playback go straight between raiders' PCs and Cloudflare,
so the home connection only carries small API calls, pull logs and live
streams (MediaMTX). The storage cap is `GUILD_CLOUD_LIMIT_GB` (the total size
of all recordings in R2; uploads past it are refused with "storage limit
reached"). Keep old recordings unprotected so housekeeping can remove them,
or raise the cap (R2 bills per GB stored).

The host should still be wired to the router: live streams and the pull desk
run through it.

## Before starting: hostname and public IP

Production builds use this stable HTTPS hostname:

```text
roomfortyrecorder.com
```

Point its DNS `A` record at the home's public IPv4 address. If the address
changes, enable the router's dynamic-DNS updater or use the DNS provider's
updater. A custom hostname also works, but it must be configured in both the
server and client build as described below.

If the router's WAN address is private or does not match the address shown by a
public “what is my IP” site, the connection is behind CGNAT and port forwarding
will not work. The ISP must provide a public IPv4 address, or we need a VPS or
a chunked-upload tunnel instead.

If Cloudflare manages the DNS, use **DNS only** (the grey cloud), not the orange
proxy. The free Cloudflare HTTP proxy has a 100 MB request-body limit, while
RoomFortyRecorder uploads whole video files. Caddy will provide HTTPS directly.

## 1. Prepare the Windows machine

### Install the prerequisites

Install these using their normal Windows installers:

- Node.js LTS from [nodejs.org](https://nodejs.org/).
- Caddy for Windows from [caddyserver.com/download](https://caddyserver.com/download).
- A drive with a few GB free for the server's data (pull logs are kept 30
  days by default; recordings are in R2, not here).

Use a wired network connection and set Windows power settings to never sleep
while plugged in. Give the data drive a stable drive letter, such as `D:`.

### Create the folders

In File Explorer, create:

```text
C:\RoomFortyRecorder\guild-cloud-server
C:\RoomFortyRecorder\caddy
D:\GuildCloud
```

Copy the files listed in `guild-cloud-server/server-files.txt` (and
`.env.example`) from this repository into
`C:\RoomFortyRecorder\guild-cloud-server`. The server's only packages are
the R2 (S3) client; install them once in that folder:

```text
npm install @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
```

(There is no `package.json` for the server in the repo, and the updater
never touches `node_modules`.) Later updates are done by `update-server.cmd`
(see "Updating the server").

Put `caddy.exe` in `C:\RoomFortyRecorder\caddy`.

## 2. Create the server `.env`

Windows may hide file extensions. In File Explorer, enable **View → Show → File
name extensions**. Then right-click `.env.example`, choose **Rename**, and
rename it to exactly:

```text
.env
```

Open `.env` in Notepad. The copied `.env.example` is the authoritative list of
variables and defaults. Replace each `replace-with-...` placeholder, and keep
the other defaults unless this deployment uses a custom hostname, storage
path, or quota. The R2 bucket, its API token and the Worker URL are required
(see `guild-cloud-server/r2-worker/TESTING.md` to set up the Worker).

Keep the Discord client secret and signing secret out of Git and private chats.

In the Discord Developer Portal, create an application, copy its client ID and
secret into `.env`, create a bot user, and copy the bot token into
`GUILD_CLOUD_DISCORD_BOT_TOKEN`. Invite that bot to Room Forty with permission
to read members and roles. Add the exact `GUILD_CLOUD_DISCORD_REDIRECT_URI` as
an OAuth2 redirect URI. Enable Developer Mode in Discord, right-click the Room
Forty server, choose **Copy Server ID**, and use that value for
`GUILD_CLOUD_DISCORD_GUILD_ID`. The app requests only the `identify` scope. The bot checks the member's roles
through Discord's server API. The comma-separated allowed role names are case-
insensitive; a user must have at least one of them to sign in. Keep the bot
token private and ensure the bot is in the Room Forty server with permission to
read members and roles. At start-up the server also logs one line for every role
name in the `.env` role settings that matches no Discord role (a typo such as
`Raider +`), after it is listening, so it never delays start-up.

## 3. Configure the router

Give the Windows machine a reserved local IP in the router's DHCP settings.
Then create only these port forwards:

| Protocol | Public port | Destination  | Purpose                                        |
| -------- | ----------: | ------------ | ---------------------------------------------- |
| TCP      |          80 | Windows host | Caddy certificate validation and HTTP redirect |
| TCP      |         443 | Windows host | HTTPS video/API traffic                        |

Do **not** forward port `8787`. The Node server is configured to listen only on
`127.0.0.1`, so it is reachable by Caddy on the same machine but not directly
from the internet or LAN.

## 4. Configure Caddy

Open Notepad and create this file:

```text
C:\RoomFortyRecorder\caddy\Caddyfile
```

Its contents should be:

```caddyfile
roomfortyrecorder.com {
    reverse_proxy 127.0.0.1:8787
}
```

Replace `roomfortyrecorder.com` with the real hostname if using a custom domain.
Caddy automatically obtains and renews the HTTPS certificate once DNS points
to the home's public IP and ports 80/443 reach the machine.

## 5. Start and test the server

For the first test, open `C:\RoomFortyRecorder\guild-cloud-server` in File
Explorer, right-click an empty area, choose **Open in Terminal**, and run:

```text
node server.mjs
```

Leave that window open. On the Windows machine, open a browser and visit:

```text
http://127.0.0.1:8787/health
```

It should display:

```text
{"ok":true,"version":null,"checks":{"storage":{"ok":true},"state":{"ok":true},"log":{"ok":true}},"uptimeSec":5}
```

(`version` is empty when the server was started by hand; the updater fills it.)
If that works, start Caddy from its folder in another terminal:

```text
caddy.exe run --config Caddyfile
```

From a phone using mobile data, or another network outside the house, visit:

```text
https://roomfortyrecorder.com/health
```

It should display the same `{"ok":true}` response with a valid HTTPS
certificate. Testing from outside the house avoids routers that do not support
accessing their own public address from inside the LAN.

## 6. Start both programs automatically

Use the Windows GUI rather than installing another service wrapper.

Open **Task Scheduler → Create Task**. Create one task for Node and one for
Caddy. For each task:

- **General:** choose “Run whether user is logged on or not” and “Run with
  highest privileges”.
- **Triggers:** choose “At startup”; add a one-minute delay.
- **Conditions:** remove any requirement for AC power if this is a desktop.
- **Settings:** enable restart on failure.

### Node task action

- **Name:** `RoomFortyRecorder Guild Cloud`
- **Program:** `C:\Program Files\nodejs\node.exe`
- **Arguments:** `C:\RoomFortyRecorder\guild-cloud-server\server.mjs`
- **Start in:** `C:\RoomFortyRecorder\guild-cloud-server`

### Caddy task action

- **Name:** `RoomFortyRecorder Caddy`
- **Program:** `C:\RoomFortyRecorder\caddy\caddy.exe`
- **Arguments:** `run --config C:\RoomFortyRecorder\caddy\Caddyfile`
- **Start in:** `C:\RoomFortyRecorder\caddy`

Run the Node task first, then the Caddy task. Revisit
`http://127.0.0.1:8787/health` locally and
`https://roomfortyrecorder.com/health` from outside the house after a reboot.

## 7. Build the client

The endpoints are compiled into the installer. Production builds default to
`https://roomfortyrecorder.com`, while local development defaults to
`http://127.0.0.1:8787`. This is done once by the person building
RoomFortyRecorder; raiders do not do it.

From the repository's WSL/Linux build shell:

```bash
npm run package
```

For a custom hostname, override both compiled endpoints:

```bash
WCR_CLOUD_API_URL='https://cloud.example.com/api' \
WCR_CLOUD_WEBSITE_URL='https://cloud.example.com' \
npm run package
```

Do not use `localhost`, a private LAN address, or a Tailscale address in a
distributed build.

## 8. Normal raider setup

Each raider only needs:

1. The current RoomFortyRecorder installer.
2. An internet connection.

In **Settings → Cloud**:

1. Enable cloud playback.
2. Click **Sign in with Discord**.
3. Authorize the Room Forty Discord server in the browser.
4. Enable cloud upload, Retail uploads, and the Raid/Mythic+ filters wanted by
   the guild.

A successful Discord sign-in confirms that the server login works. No Tailscale
installation or invitation is required.

## Live streaming and MediaMTX

Live streams run through MediaMTX on the server PC. MediaMTX does not know
who anyone is: for every publish and every watch it calls this server
(`POST /internal/mediamtx-auth`, local requests only) and plays the stream only
if the answer is 200. Set this in `mediamtx.yml`:

```yaml
authMethod: http
authHTTPAddress: http://127.0.0.1:8787/internal/mediamtx-auth # your server's port
```

The call carries the viewer's IP address as MediaMTX sees it, and the server
allows a watch (`read` or `playback`) for one of these reasons, checked in this
order:

1. **Home network.** The viewer's address is a private LAN address (`10.x`,
   `172.16-31.x`, `192.168.x`). Set `GUILD_CLOUD_LIVE_HOME_NETWORK=off` in the
   `.env` to turn this shortcut off; everyone then needs one of the next two.
2. **Discord session** with a live viewer role (`GUILD_CLOUD_LIVE_VIEWER_ROLES`,
   or the Admin page).
3. **Viewer password** (`viewer` / `GUILD_CLOUD_LIVE_VIEWER_PASSWORD`).

Loopback (`127.0.0.1`, `::1`) never counts as the home network. A viewer on the
server PC itself signs in like everyone else (the app's session or the viewer
password).

**Put every proxy in front of MediaMTX in its trusted-proxy list.** When
`live.<your domain>` goes through Cloudflare to Caddy on the server PC, and
Caddy hands the WebRTC (WHEP) request to MediaMTX on the same PC, MediaMTX
sees Caddy's address (`127.0.0.1`), not the viewer's. Tell MediaMTX to believe
the `X-Forwarded-For` header from that proxy, so it reports the real viewer
address:

```yaml
webrtcTrustedProxies: ['127.0.0.1']
hlsTrustedProxies: ['127.0.0.1'] # only if you serve HLS through the proxy
playbackTrustedProxies: ['127.0.0.1'] # only if you serve playback through the proxy
```

(`webrtcTrustedProxies`, `hlsTrustedProxies` and `playbackTrustedProxies` are
MediaMTX options, each listing the IPs or CIDRs of proxies placed before that
server (WebRTC, HLS, playback). The playback server needs the same treatment as
WebRTC whenever it is used through a proxy. Restart MediaMTX after changing
them.) Without them a remote viewer is reported as `127.0.0.1`. This
server refuses to treat that as the home network, so such a viewer must log in;
with them set, LAN viewers show their real LAN address and are let in by rule 1.

**LAN viewers who come in through Cloudflare look remote.** The home network
shortcut only applies to direct LAN addresses (a viewer on the same network
opening the server's LAN address). Someone at home who opens the public
hostname (`live.<your domain>`) goes out to Cloudflare and back, so MediaMTX
sees a public address, not their LAN one. They need a live viewer role (signed
in with Discord in the app) or the viewer password, like any remote viewer.

**Check what is happening in the server log.** Each allowed watch writes one
line saying why, for example `[live] Allowed read rf/Name from 192.168.1.5: home
network`; refusals say `Denied`. Tokens and passwords are never logged. If you
see a remote viewer allowed as `home network` from an address you don't
recognise, set `GUILD_CLOUD_LIVE_HOME_NETWORK=off`.

## Share links and likes

The player’s link button is enabled for cloud videos and clips. It copies a
public URL such as `https://roomfortyrecorder.com/link/<id>` to the
clipboard. A recording has one link: pressing the button again copies the same
one (clips sent to Discord get their own each time). The link works until
someone stops sharing or the recording is deleted.

**Stop sharing.** While a recording is shared, or has clips sent to Discord,
the player shows a second button (`DELETE .../video/<key>/link`). One press
removes every public link to the recording the caller may stop: the
recording's own link if they made it, uploaded the recording or have the
`videoManage` capability, and each clip link they sent (all clip links for the
uploader or `videoManage`). The answer is `{ removed, clips }`: recording
links and clip links taken down; clips' preview pictures go at once. Nothing
in R2 is deleted. Since 1.9.168 stopping also ends clips (in 1.9.161–1.9.167
clips already in Discord kept working). Video listings carry `shared:
true/false` but never the link id, plus, for the caller, `stopsLink`,
`stopsClips` and `canStopSharing`, so the app only shows the button to someone
it would work for. Links made before 1.9.161 have no owner, so only the
uploader or an officer can stop those; at the first start of 1.9.161 the old
ones with a coaching preview picture were marked as clip links.

A clip whose Discord post is refused (a 4xx from Discord) has its link and
preview picture removed, since nobody received it. A 5xx, timeout or network
failure leaves them, because the message may have gone out.

**How long addresses last.** The share page's video and its Discord embed
go through `/link/<id>/video`, which signs a fresh Worker address (2 hours) on
each request, so a posted clip keeps playing while the link exists. After Stop
sharing, someone already watching can usually finish (up to 2 hours), and
Discord may keep serving its own cached copy of a clip for a while. The
address the app plays from lasts 1 day; the server hands out the same one
until it has 8 hours left, so an open recording always has at least 8 hours
and the player isn't restarted by the 30-second refresh. The R2 Worker only
checks the signature, so these short lives are what limit a removed member's
or stopped share's reach.

Both link types stream the shared recording. Full-video pages accept anonymous
likes, limited to one per browser profile by browser-local storage and to one
per internet address a day by the server. Clip pages do not offer likes.
Full-video like counts are stored in `state.json`, saved a few seconds after a
like rather than on every press.

## Request limits

The server limits how fast one internet address can call it
(`rate-limit.mjs`). Each limit is a burst, then a steady rate:

| Requests | Burst | Then |
| --- | --- | --- |
| Discord sign-in and the code exchange | 20 | 20 a minute |
| A share page's Like | 10 | 10 a minute |
| Share pages, `/health`, the recruiting page | 120 | 2 a second |
| A share link's video and preview picture (Discord plays clips from a few addresses) | 600 | 10 a second |
| The app's `/api` calls | 600 | 10 a second |

Past a limit the answer is `429 Too many requests` with a `Retry-After`
header. Uploads and the app's sign-in check wait and try again; other screens
show the message, and spell icons fall back to the public icon sites. The address is the last entry of
`X-Forwarded-For`, which Caddy writes for every request it passes on (IPv6
addresses count by their /64). Requests from this PC itself, without that
header (MediaMTX, the updater), are never limited. The server log notes a
refused address once a minute (20 lines a minute at most). Set
`GUILD_CLOUD_RATE_LIMIT=off` in `.env` and restart to turn the limits off; that
also turns off the one-like-per-address check. Likes from the last few seconds
before a server restart can be lost. The limits assume Caddy runs on this PC as in
step 4; behind another proxy on another machine every request would look like
that proxy's address.

## Members and permissions

Who may sign in and what each person may do is set in the app's Admin page
(the owner only; owners are the Discord IDs in `GUILD_CLOUD_OWNER_IDS`).

- **Buckets** are ranks such as Trial, Raider and Officer. A bucket has a
  name, a rank number (higher means more senior; it only orders things) and a
  list of capabilities. A person's capabilities are the union of their
  buckets' capabilities.
- **The role map** says which Discord role puts someone in which bucket. A
  Discord role that is in the map lets its members sign in; a role that is not
  in it grants nothing and lets nobody in. Roles are matched by name: a role
  renamed or deleted in Discord stops matching, so the server warns at start-up
  and on the Admin page, and refuses a save where none of the mapped roles
  exist in Discord. Buckets follow Discord: when
  someone's Discord roles change, their buckets change (roles are re-read
  every 5 minutes; a change to the map itself applies on the next request).
- **Overrides** are per person: allow or deny any one capability for them,
  on top of their buckets. A capability that needs another (Edit Analysis
  needs See Analysis, editing plan rows needs seeing plans) counts only when
  the other one is also allowed after the overrides.
- **View as** shows the app as exactly one bucket would see it (no overrides).
- **Lock-out guard:** a save that would leave the role map empty is refused
  ("At least one Discord role must be able to sign in"). The owner can always
  sign in, whatever the map says.
- The Members list also shows each person's app version and WoW addon version
  (or "Not installed"), when they were last seen and whether they are online,
  and the WoW characters linked to them (the app reports the character it
  recorded; an officer can link or unlink them by hand with the "Link
  characters to people" capability).

**Files** (in the storage folder): `permissions.json` (buckets, role map; version
2) and `members.json` (characters, overrides, last seen, app and addon version).
Both are backed up like the other files (see "Backups and maintenance").
Last seen and versions are written at most once a minute, so stopping the
server can lose up to a minute of them; overrides and characters are written
at once.

**Update from an older server.** Nothing changes for anyone: until the owner
first saves, the server works out the buckets and role map in memory from the
old setup (the saved table in `permissions.json`, or the `.env` role lists).
Each role named in the old table becomes a bucket with the same powers, the
roles in `GUILD_CLOUD_DISCORD_ALLOWED_ROLES` become the role map, and a
`Member` bucket holds what "everyone" had. A role that had powers but could
not sign in on its own keeps adding its powers for people who sign in with
another role (it is kept in a `grantOnly` list in the file). The first save
writes the new file and keeps the old one as `permissions.v1.json`.
`GUILD_CLOUD_DISCORD_ALLOWED_ROLES` stays required: it is the sign-in roles
until a role map is saved, and what a reset goes back to.

**Roll back.** Stop the server first.

- Back to the old setup on this server: use the Admin page's reset button.
  It writes a small `permissions.json` that says "reset", so the server
  works out the buckets from the `.env` role lists again, and a restart can't
  bring an older saved map back from `backups`. (`permissions.v1.json` stays.)
- The hard reset, if the page is not reachable: with the server stopped,
  delete `permissions.json` **and** the `permissions.*.json` copies in
  `backups` (the server puts back the newest copy of a missing file at start,
  so deleting the file alone is undone), then start it.
- Back to the table you had before the first save: copy `permissions.v1.json`
  over `permissions.json` (the new server reads it as the old setup, still
  without changing anyone's access).
- An old server version reading a new `permissions.json` finds no table in it
  and uses the `.env` role lists, so keep `GUILD_CLOUD_DISCORD_ALLOWED_ROLES`
  and the other `*_ROLES` lines in `.env` correct.
- `members.json` can be deleted (with its `backups` copies) to forget
  characters, overrides and versions; an older server ignores it.

## Backups and maintenance

- The recordings themselves are in the R2 bucket, not on this PC.
- The storage folder (`GUILD_CLOUD_STORAGE_PATH`) holds everything else. Four
  files can't be rebuilt: `state.json` (the video list, chat, share links),
  `pulldesk\index.json` (every pull), `coach.json` (flags) and
  `permissions.json` (the Admin buckets and role map). `members.json`
  (characters, overrides) is saved and copied the same way. The map pictures of
  strategy guides (`board-pics`) can't be rebuilt either and have no copies.
  `addon\timer-lengths` holds the boss timer lengths raiders' addons saw (no
  names); it isn't backed up, because new pulls fill it again.
- The server copies each of those four into a `backups` folder next to it:
  when it starts (so also right before an update takes effect) and at most
  once an hour while it changes. It keeps the newest 24 copies, then the last
  copy of each day for 14 days.
- If one of the four is damaged or missing at start, the server puts the
  newest copy that reads back, keeps the damaged file as
  `<name>.damaged-<time>` and says so in its window. If no copy reads, it
  stops instead of starting empty. After `state.json` was restored, the
  admin "delete orphans" route refuses until you add `?afterRestore=yes`:
  videos uploaded after the copy are not in the list and would be deleted.
- The server also stops when `permissions.json` is there but can't be read
  (locked by a virus scanner or backup tool, no access, a disk error). Its
  window first says `can't be read (…); trying again for a few seconds`, and
  after about 12 seconds `Failed to start … can't be read`. It does not fall
  back to the `.env` roles, which could give people the wrong access. Close
  the program holding the file (or fix its access rights or the disk), then
  start the server again. An update that hits this is rolled back.
- Those copies are on the same disk. Back up the storage folder to a second
  disk or off-site storage as well. Tailscale and Caddy are not backups.
- **Clean-up.** A minute after start-up and then every 24 hours the server
  deletes pull logs older than `GUILD_CLOUD_PULLDESK_LOG_DAYS` (counted from
  the pull's date or from when its log last arrived, whichever is later; even
  if no pull has been uploaded), share links whose recording is gone with their
  preview pictures, preview pictures with no link, and chats with no
  messages. It writes one line to its window with the counts when it removed
  anything. After `state.json` was restored from a backup it leaves links and
  previews alone until the server restarts. Preview pictures under an hour
  old are always kept.
- Server code updates: use the updater below rather than copying files by
  hand.
- Keep port `8787` closed in the router and keep the `.env` file private.

## Updating the server

The server code is updated from the **latest** GitHub release. A test version
(a pre-release) does nothing, so making a release the latest one is what
approves it for the server as well as for the app.

**One-time setup:** copy `update-server.ps1` and `update-server.cmd` from
`guild-cloud-server/` into `C:\RoomFortyRecorder\guild-cloud-server`.

**Update by hand:** double-click `update-server.cmd` and choose **Yes** when
Windows asks for administrator rights. It:

1. finds the latest published release and reads its `server-files.sha256`,
   a list of every server file's SHA-256 that the Release workflow makes and
   attaches. It refuses the release if that list is missing or was uploaded
   by anyone other than the workflow (`github-actions[bot]`), or if the
   release's tag doesn't point at the commit the list was made from,
2. downloads the files listed in `server-files.txt` from that commit (not
   from the tag name, which could be moved later) and refuses to install
   anything unless every file matches the list; then checks every `.mjs`
   file with `node --check`,
3. backs up the current files to `backup\<date>-<version>\` (keeps 5),
4. stops the `RoomFortyRecorder Guild Cloud` task, copies the files in and
   starts it again,
5. waits for `/health` to say `ok` and to report the version it just
   installed. If it doesn't (no answer, a 503, or the old version still
   running), it puts the old files back and restarts that version.

`.env` is never touched. If a release adds settings, the updater lists the new
names from `.env.example` at the end. If the server is already on the latest
release it says so and does nothing, and it never goes back to an older
release on its own (if an older one is marked "latest" by mistake, it says so
and stops). A log is kept in `update-server.log`.

To install a particular release, also an older one, run
`.\update-server.ps1 -Tag v1.9.170` in an administrator PowerShell. The daily
task installs the latest release again on its next run, so disable it first if
you mean to stay there.

Releases before v1.9.170 have no checksum list, so `-Tag` can't install one of
those; to go back that far, copy the files from a folder in `backup\`. The
first update to v1.9.170 is still done by the older updater already on the PC
(it installs the new one); every update after that is checked.

The checks stop a moved tag, a changed or cut-off download, or a file added to
a release by hand. They don't protect against someone who controls the GitHub
account itself, or code that runs in this repository's workflows with write
access, since either could run the Release workflow; keep two-factor sign-in
on that account. The Release workflow keeps its write token away from the
npm install and build steps, and the other workflows only get read access.

After an update (and after `-InstallDaily`), the updater also checks who can
change the server folder. The daily task runs this script as SYSTEM and the
Node task runs with highest privileges, so if other accounts on the PC (Users,
Authenticated Users, Everyone) can change the folder, the script, `server.mjs`
or `node_modules`, it prints a warning with an `icacls` command that leaves
change rights to administrators and SYSTEM only (others can still read the
folder), and a second one that lets only administrators read `.env`. The
server still runs after that, because both tasks run as an administrator.

**Update automatically:** run this once in an administrator PowerShell in the
server folder:

```powershell
.\update-server.ps1 -InstallDaily
```

That adds a `RoomFortyRecorder Server Update` scheduled task that runs the
updater every day at 06:00, away from raid hours (`-DailyAt 05:30` picks
another time). Remove it with
`Unregister-ScheduledTask -TaskName 'RoomFortyRecorder Server Update'`.

**Update from the app:** the owner gets an **Update server to v…** button in
the Guild server card of the **Updates** page when their app is newer than the
server. Nobody else sees it, and not while viewing as a role. It says who is
streaming, uploading or being analysed, then starts the same task as above and
follows it. The release checks, the backup and the rollback are the updater's;
the app can't pick a version, and the server never updates itself.

- **Set it up once:** run `update-server.cmd` on the server PC twice. The
  first run installs the updater that knows about this, the second adds the
  `RoomFortyRecorder Server Update` task without a schedule (also when there is
  nothing to update). A daily task that is already there works too and keeps its
  schedule; `-InstallDaily` later turns the unscheduled one into a daily one.
- **After moving the server folder:** point the Node task at the new folder,
  then run `update-server.cmd` there. It corrects the update task and leaves its
  schedule. A copy in any other folder never touches the task.
- **Remove it** with the `Unregister-ScheduledTask` line above: the card then
  shows the `update-server.cmd` instruction again. The next run by hand adds the
  task back (without a schedule, also if it was a daily one before).
- **How it went** is in `update-result.json` in the server folder (from, to, ok,
  a short reason, times), written after every run and shown in the card for a
  day; the details are in `update-server.log`. Each press is one `server.update`
  line in the audit log.
- **If it goes wrong**, the old files come back and the server is started again,
  also when another program (antivirus, a backup tool) keeps one of them open.
  The card says if a file could not be put back; `update-server.log` names it.
- **One at a time:** a second press is refused until the first has a result, or
  for 15 minutes (the task's time limit). After 3 minutes without word the card
  says to check on the server, and keeps looking until the 15 minutes are over.
  Only one updater runs on the PC at a time, whoever started it: a second one
  says "An update is already running." and stops.
- **"that user is signed out"**: the Node task is set to "Run only when user is
  logged on" and nobody is signed in as that user, so the server could not be
  started again. The updater then changes nothing (by hand and daily too). Sign
  in there, or set the task to "Run whether user is logged on or not".
- **Try a failing update on a copy** (the live server isn't touched): copy
  `update-server.ps1` and `SERVER_VERSION` into an empty folder, open PowerShell
  there and run
  `powershell -ExecutionPolicy Bypass -File .\update-server.ps1 -NoRestart -Tag v1.9.169`.
  It refuses that release and writes `update-result.json` with `"ok":false` and
  the reason. Always with `-NoRestart`: without it the updater stops the live
  server, from any folder. A failed start and the rollback are tested in CI
  (`update-server.test.ps1`), not on the server PC.
- **"… is the latest published release, and the server is already on it"** after
  a press means the new one isn't live yet: the button goes by the version of
  your own app, which may be a test version.

`http://127.0.0.1:8787/health` shows the running version, for example
`{"ok":true,"version":"v1.8.7"}`.

## Log file and `/health`

The server writes everything it prints to a daily file,
`server-YYYY-MM-DD.log`, in the `logs` folder inside `GUILD_CLOUD_STORAGE_PATH`
(set `GUILD_CLOUD_LOG_DIR` to put it elsewhere). Every line has a time and
`INFO`, `WARN` or `ERROR`; crashes and background failures are in it too.
Files older than 14 days are deleted (`GUILD_CLOUD_LOG_DAYS`). Secrets and the
query part of signed links are never written. When something went wrong, open
today's file first.

`/health` needs no sign-in and makes no calls to R2 or Discord. It answers
`ok: true` with status 200 only when:

- `storage`: the storage folder exists and a small file can be written to it
  (checked at most every 10 seconds),
- `state`: the guild's data loaded at start and the last save worked.

If either fails it answers `ok: false` with status 503, and the updater rolls
back. `log` and a `state` restored from a backup show as warnings and don't
fail it. `uptimeSec` is seconds since the server started. Paths and the reason
for a failure are in the log, not in the answer.

## Troubleshooting

| Symptom                                   | Check                                                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Local `/health` fails                     | Node is not running, `.env` is misnamed, or the Node task uses the wrong **Start in** directory.                           |
| Public `/health` fails                    | Check DNS, the router's 80/443 forwards, the public IP, Caddy, and possible CGNAT.                                         |
| Browser shows a certificate error         | DNS does not point to the host, or Caddy cannot reach ports 80/443 to obtain the certificate.                              |
| App reports `401`                         | Sign in again with a Discord account that belongs to the configured Room Forty server.                                     |
| Discord sign-in fails                     | Check the Discord client ID, client secret, server ID, bot token, allowed roles, and exact OAuth redirect URI in `.env`.   |
| Upload or playback has a signed-URL error | `GUILD_CLOUD_PUBLIC_URL` must be the same reachable HTTPS hostname used by the installer.                                  |
| Large uploads fail                        | Make sure Cloudflare DNS is grey-cloud/DNS-only; do not put the free Cloudflare HTTP proxy in front of whole-file uploads. |
| Works until reboot                        | Check both Task Scheduler tasks, their program paths, arguments, working directories, and last-run results.                |

This is a private guild service restricted to Room Forty Discord members. It
is not intended to be an internet-facing multi-tenant service or a replacement
for a real backup system.

## Our own sims (SimulationCraft)

Optional. The server can run SimulationCraft ("SimC") on this PC for the Loot
page ([Loot.md](Loot.md) "Our own sims"). SimC is a separate program; the server
only starts it. It needs the armory keys (`GUILD_CLOUD_BLIZZARD_*`), which are
used for the gear only while SimC's path is set.

### Install on Windows

1. Open the official download page,
   <https://www.simulationcraft.org/download.html>, and get the newest Windows
   **win64 archive** (not the installer). Don't take SimC from anywhere else.
2. Unpack it (7-Zip, or "Extract all" on Windows 11) into a folder of its own,
   one per version, for example `C:\RoomForty\simc\1210-01\`. Keep it outside
   the server folder. The server runs it with full rights, so let only
   administrators and SYSTEM change it; in an administrator PowerShell, once:

   ```
   icacls "C:\RoomForty\simc" /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX'
   ```

3. In that folder, Shift + right-click `simc.exe` (the command-line program,
   not the window `SimulationCraft.exe`), choose "Copy as path" and paste it
   into the server's `.env`. The quotes are fine:

   ```
   GUILD_CLOUD_SIMC_PATH=C:\RoomForty\simc\1210-01\simc.exe
   ```

4. Restart the server.
5. Open the command prompt **as administrator** (`.env` may be readable only to
   administrators), go to the server folder and run the check:

   ```
   node simc-check.mjs
   ```

   It says whether SimC starts, its version and game version, how many threads a
   sim uses, about how long a whole raid takes for one character, and which tier
   pieces are missing (below). If it gives no result, run `vc_redist.x64.exe`
   from the SimC folder once.

To see how close we are to Raidbots, give it a Droptimizer report (its link, or
a saved `data.json`):

```
node simc-check.mjs https://www.raidbots.com/simbot/report/<id>
```

It sims the same gear and rows here and lists each gain next to Raidbots', and
whether the two agree within their errors. Only numbers are read from the
report. A whole report takes about as long as a character's sim, so don't run it
during a raid: unlike the server, the check doesn't stop for one.

### Tier pieces

A tier token is simmed as the piece it gives, and a drop for a tier slot also as
its catalyst version. The five pieces of each class come from Blizzard's item
sets, with the same keys as the armory: about 80 small requests before the first
sim of a new raid, then none. What Blizzard doesn't have yet is asked for again
once a day (after an hour if Blizzard didn't answer). Until then the sims leave
those tokens and catalyst versions out and say so, unless a pasted Raidbots sim
of that raid happens to name the piece. The pieces are kept in
`<storage>/loot/tier-sets.json`; to start over, delete it and restart the server.

The check's last line says how it stands for the raid that is open, or for the
next one from a week before it opens:

```
Tier pieces of The Worldcore: Blizzard has none for Mage (head), Rogue. Without them, …
```

It asks Blizzard for what is missing right away, which takes up to half a minute
the first time. A raid's set numbers are in `tier-sets.mjs` ([NewRaid.md](NewRaid.md)).

### A new patch, updating, going back

SimC only knows the game it was built for. After a patch, download the new
version into a new folder, change `GUILD_CLOUD_SIMC_PATH`, restart and run the
check: the game version it prints should be the live one. If something is wrong,
point the path back at the old folder and restart. Delete old folders when the
new one has worked for a while.

### What it costs

Time on this PC only. It runs at the lowest priority on at most half the cores
(`GUILD_CLOUD_SIMC_THREADS` for fewer) and never around raid time. One character
with about 50 drops is roughly 10 minutes of one thread's work, so a few minutes
on several; the check gives the figure for this PC. A character is stopped after
30 minutes (`GUILD_CLOUD_SIMC_TIMEOUT_MINUTES`). The updater stops a running
sim, which runs again afterwards.

### Switching it off

Remove `GUILD_CLOUD_SIMC_PATH` (or put `#` in front) and restart: sims are off
and hidden, and the sims already stored stay. To stop only the weekly run, turn
it off in the Loot settings. The SimC folder can then be deleted.

## Bug button

The bug icon at the bottom of the app's sidebar sends a short report, with the raider's Discord name, app version and the page they were on, to one Discord channel. Set one of these in the server's `.env` and restart Node:

- `GUILD_CLOUD_BUG_WEBHOOK`: a webhook made on that channel (Edit Channel → Integrations → Webhooks → New Webhook → Copy Webhook URL). Simplest.
- `GUILD_CLOUD_BUG_CHANNEL_ID`: the channel's ID, posted by the guild bot (it needs Send Messages there).

Each raider can send one report every 20 seconds; mentions in reports never ping anyone.

## Live updates

Besides normal requests, every open app keeps one long-lived connection to
`GET /api/guild/<guild>/events` (Server-Sent Events, `live.mjs`). The server
uses it to tell apps something changed ("your permissions changed", "this
shared document changed") so they don't have to poll. The same server also
keeps shared documents (`collab.mjs`, saved under `docs/<type>/<id>.json` in
the storage folder, with the usual `backups` copies) and an audit log
(`audit.mjs`, one `audit/YYYY-MM.jsonl` file per month, kept 13 months, read by
the owner through `GET /audit`).
Other server code can ask to be told after each accepted change with
`collab.onCommit(fn)` (`fn({ type, id, version })`); the pull desk uses it to
recheck pulls when a cooldown plan changes (see `docs/CooldownPlans.md`).

- **Limits.** 4 streams per person (a fifth closes the oldest), 300 in all
  (the next one gets `503`). A stream that stops reading is dropped once about
  1 MB is waiting for it. Each stream costs a few tens of KB of memory.
- **Heartbeat.** The server sends `: ping` every 20 seconds. Cloudflare closes
  silent streams after about 100 seconds, so this keeps them open; the app
  reconnects by itself (3 seconds) if a stream does drop.
- **Access.** A stream is closed within about 5 minutes of someone losing
  their Discord role (or being signed out): the app gets `signedOut` first.
- **Caddy.** The Caddyfile in step 4 is enough: Caddy sends
  `text/event-stream` straight through without buffering. If you ever add
  `encode`/compression or another proxy in front, switch buffering off for
  `/api/guild/*/events` (the server also sends `X-Accel-Buffering: no`).
- **Server timeouts.** Node's request, header and keep-alive timeouts don't
  apply to an open stream (it clears the socket timeout), so nothing needs
  changing.
- **If apps don't update live:** open
  `https://<your host>/api/guild/Room%20Forty/events` with a session token
  (`curl -N -H "Authorization: Bearer <token>" ...`): you should see `retry`,
  a `hello` event and a `: ping` every 20 seconds. Nothing at all means a proxy
  is buffering; a stream that ends after a minute or so means something in the
  path closes idle connections. The server log shows documents that could not
  be saved (`Could not save document`) and audit-log problems (`Audit log:`).
- **After a restart** the server forgets who was connected; apps reconnect
  within a few seconds and catch up from each document's last version.
  Documents are saved at most once a second. The server has no stop handler:
  from the 1.9.180 updater on, `update-server.cmd` asks the server to save
  what it holds (`POST /internal/flush`, answered only to this PC) just
  before stopping it for an update. The update that installs 1.9.180 still
  runs the old updater, which doesn't ask, and the stop for a rollback
  doesn't ask either. A plain Stop-Process, a crash or a power cut can lose
  the last second of document edits and up to the last minute of audit
  lines and presence.
