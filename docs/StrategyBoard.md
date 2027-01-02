# Strategy board

A guide to one boss: pages with a title, a short text and a map with who stands
where. Officers write it together, live; raiders read it before raid and find
their own spots. The guild server keeps it as a shared document (`collab.mjs`; see
[GuildCloudServer.md](GuildCloudServer.md#live-updates)).

Code: `guild-cloud-server/boards.mjs` (document type, list, names, pictures) and
`src/renderer/board/model.ts` in the app, which mirrors it. The limits and valid and
invalid things are in
[`tools/board/board-contract.json`](../tools/board/board-contract.json); tests on both
sides read it.

## The document

Type `boards`, one guide per boss and difficulty: id `<encounterId>-<difficultyId>`,
difficulty 14 Normal, 15 Heroic, 16 Mythic or 17 LFR. It is for the season, not for one
raid week.

```
v: 1
shown:  raiders can see this guide (off for a new one)
pages:  { <pid>: { title, phase, pos, text, pic? } }
items:  { <iid>: { page | phase, kind, x, y, z, … } }
groups: { <gid>: { name, color, who: [cid…] } }
```

Ids are a letter (`p`, `i`, `g`) and 6 to 20 of `a-z0-9`.

- **Pages** are in the order of `pos`. `phase` is the phase's name (may be empty);
  pages with the same name are one phase.
- **Things** (`items`) are on one page (`page`) or on every page of a phase (`phase`,
  "shared things"), never both. `z` is the drawing order.
- **Groups** hold roster character ids. They are used on the map (kind `group`) and in
  a page's text.
- **Text** is plain, with line breaks. `@{<cid>}` is a raider and `@{<gid>}` a group; the
  app draws them as chips. It is never HTML.
- **Raiders** are roster character ids (`docs/Roster.md`), so a rename shows
  everywhere. An id that isn't on the roster any more shows as "no longer on the
  roster".

### The map

A map is always 16:9. A picture is drawn inside it whole, so another picture or window
size moves nothing. `x`, `w` and `x2` are 0 to 1 of the map's width, `y`, `h`, `y2` and
`size` 0 to 1 of its height. `x` and `y` are the middle of a thing (a cone's tip, a
line's start).

| Kind | Needs | May have |
| --- | --- | --- |
| `raider` | `cid` | `label`, `size`, `color` |
| `icon` | `icon`: `class:WARRIOR`, `spec:65`, `role:tank` (`healer`, `melee`, `ranged`) | `label`, `size` |
| `marker` | `mark`: 1 star to 8 skull | `size` |
| `boss`, `add` | | `label`, `size`, `rot` (where it faces) |
| `group` | `gid` | `size` |
| `text` | `text` | `size`, `color`, `rot` |
| `clock` | `t`: a time in the fight, whole seconds | `label`, `size`, `color` |
| `arrow`, `line` | `x2`, `y2` | `color`, `thick`, `dash` |
| `circle` | `w` (across) | `color`, `fill`, `label` |
| `donut` | `w`, `inner` (the hole, 0.1 to 0.95 of it) | `color`, `fill`, `label` |
| `cone` | `w` (its length), `angle` (how wide) | `color`, `fill`, `label`, `rot` |
| `rect` | `w`, `h` | `color`, `fill`, `label`, `rot` |
| `cross` | `w` | `color`, `rot` |

`rot` is 0 to below 360 degrees, clockwise. `color` is one of 11 names; the app picks
the shade.

### Changes

- **Ops:** `set` / `del` a page, thing or group whole, `set` one field of it, `del` an
  optional field, `set` `shown`. No `inc`. One refused op refuses the whole batch.
- `kind` never changes. Going from a page to shared, or back, sets the whole thing.
- A thing needs its page, and a field needs its thing. Deleting a page deletes its
  things in the same batch, things first (undo turns the order around, so the page is
  back before they are). A thing someone else added in that moment stays in the file,
  unseen.
- Deleting a group deletes its chips on the map the same way, chips first. One that
  stays isn't drawn, but the server takes it: refusing would also refuse the rest of a
  batch, such as the undo of a deleted page.
- **Limits:** 40 pages, 40 groups of at most 60, 150 things on a page, 150 shared
  things in a phase, 2 MB in all.
- **Who:** every change needs `planEditAll`. Reading needs `planView`, and `shown` on
  unless the reader has `planEditAll`.

## Routes

- `GET /api/guild/:guild/boards` (`planView`) → `{ guides, bosses }`. A guide is
  `{ id, encounterId, difficultyId, shown, pages, updatedAt }`, last changed first;
  ones that aren't shown are only listed for `planEditAll`, and so is one that can't be
  read (`broken: true`). `bosses` are the season's in raid order, `{ encounterId, name }`,
  empty when Warcraft Logs isn't set up. A server before this feature answers `404`.
- `GET …/boards/people` (`planView`) → `{ people: { <cid>: { name, class, spec, role,
  status, mine? } } }`, every roster character. `mine` is on the caller's own: those on
  their roster card and their linked ones. No realms, notes or member ids.
- `POST …/boards/pic` (`planEditAll`): the image itself as the body → `{ pic }`, its name.
  `413` over 3 MB or 4,096 pixels along a side, `415` when it isn't a PNG, JPEG or
  WebP by its first bytes (never SVG), `507` at 1,000 pictures.
- `GET …/boards/pic/<name>` (`planView`): the picture, with `nosniff`. A name can't be
  guessed (it is the picture's SHA-256), so a picture of a hidden guide stays with the
  officers.

The live event `boards` (no data) tells every app that a guide was made, shown or
hidden. Hiding a guide takes everyone off its live changes at once, officers too: an app
that has a guide open must subscribe again on `boards` (it is checked then) and ask for
what it missed (`ops?since=`). Showing one
forgets its recent changes, so a raider who catches up gets the guide as it is now and
not what was written before.

## Map pictures

In `<storage>/board-pics/`, only on the guild server. Once a day the ones no guide uses
are deleted, 30 days after they were last in use. Nothing is deleted while a guide can't
be read. They can't be rebuilt: include the folder in backups of the storage folder.

## In the app

*Strategy* in the sidebar (`src/renderer/board/`, `BoardPage.tsx`).

- **Reading** needs *See cooldown plans*. Pick the boss and the difficulty; the arrow keys
  turn pages, the wheel zooms, dragging moves the map. *My jobs* keeps the pages where your
  characters or your groups are and lights up your spot; it goes by the roster card with
  your Discord account.
- **Writing** needs *Edit everyone's plan rows*: the *Edit* button. Start with an empty page
  or copy another guide. A change is sent when the mouse button is released or the field is
  left, a page's text also a moment after you stop typing. Two officers' changes to one
  text are put together, unless both are saved in the same instant; for that and for
  anything else the last one wins. Undo takes back only your own changes.
  The keyboard button lists the keys.
- **On every page of its phase** (in a thing's properties) makes it shared: moving it on
  one page moves it on all of them.
- **Raiders can see this** is off for a new guide. Until then only officers see it.
- **Map picture:** paste one with Ctrl+V, drop it on the map or pick a file. The app makes a
  large one smaller before it is sent.

The guild server must have this feature. On an older one the page says it needs an update
and nothing else changes.

Files: `model.ts` (shape, sorting, who is where), `view.ts` (zoom), `ops.ts` (every change
as ops), `geometry.ts` (sizes, handles, snapping), `useCanvas.ts` (mouse), `Things.tsx`
(how each kind looks). Screenshots: `shots.mjs --only board`, with a made-up guide from
`tools/harness/fixtures/board.mjs`.
