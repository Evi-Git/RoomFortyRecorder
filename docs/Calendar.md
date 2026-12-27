# Calendar: raid nights, signups, attendance (WoWUtils wave 4)

The Calendar page (Raid group) replaces WoWUtils' calendar, signups and
attendance. There is no Discord integration yet.

- Server: `guild-cloud-server/calendar.mjs` (document types, who may change
  what, `nightsBetween`), `guild-cloud-server/attendance.mjs` (attendance
  from our logs, `GET /attendance`).
- App: `src/renderer/calendar/` (`model.ts` mirrors `calendar.mjs`; keep the
  two in step). `tests/calendar/nights.json` holds nights both sides must
  derive the same way (`calendar.test.mjs`, `calendar/model.test.ts`).

## Permissions

- `calendarView`: see raid nights, everyone's answers and attendance; answer
  for yourself and add your own time away.
- `calendarEdit` (needs `calendarView`): the schedule, one-off and cancelled
  nights, answering for anyone (also after a night started), attendance marks.
- Both count only together with `rosterView` (the calendar shows roster cards).
- Both are new at capability level 4. A saved `permissions.json` gets
  `calendarView` on ranks with `rosterView` and `calendarEdit` on ranks with
  `rosterEdit`; ranks derived from `.env` follow the same rule.

## Documents

All three are shared documents (collab.mjs): live, undoable, logged in the
audit trail ("Evi made 3 post out edits (week of Dec 1)").

### `calendar/config` (officers)

```
{
  v: 1,
  tz: 'America/New_York',                       // IANA time zone
  schedules: { s<6–20 base36>: {
    days: [1, 2, 3],                            // 0 = Sunday … 6 = Saturday
    start: '20:00', end: '23:30',               // 24-hour, guild time; end <= start = next day
    difficultyId: 14 | 15 | 16 | 17,
    from: 'yyyy-mm-dd', until: 'yyyy-mm-dd' | null,
    title?: string (≤ 40) } },
  extra: { '<yyyy-mm-dd>-x<6–20>': { date, start, end, difficultyId, title? } },
  cancelled: { <nightId>: { by: <discordId (must be the sender)>, at, note? } },
  marks: { <nightId>: { <pid>: 'benched' | 'excused' | 'noshow' } }
}
```

An officer's mark: `benched` = There, `excused` = Out, `noshow` = missing
without posting out. The first two words are older than their meaning; they
stay so saved marks and older apps keep working.

A schedule's `days`, times and difficulty never change in place (only
`until` and `title` do): the app changes a schedule by setting `until` to the
day before and adding a new one `from` that day (`changeSchedule`), so nights
already past keep their time and their answers. `until` and `title` change
only a schedule that exists, and `until` is never before its `from`.

Caps: at most 20 **running** schedules (no `until`, or `until` today or
later; ended ones are history and don't count), 200 kept in all. One-off
nights (200), cancelled nights (500) and nights with marks (500) count
entries from the last year and later.

### Nights (derived, never stored)

`nightsBetween(config, fromMs, toMs)` gives every night starting in the range:
`{ id, date, start, end, startAt, endAt, week, difficultyId, title,
scheduleId, cancelled }`.

- `id` = `<date>-<schedule id>` or the one-off's key. `date` is the night's
  date in the guild's time zone.
- `startAt` / `endAt` are worked out in the guild's time zone (DST-safe).
- `week` = `weekOf(startAt)` (Tuesday 15:00 UTC): **a Monday raid belongs to
  the raid week that started the Tuesday before**, the same key as
  `setup/<difficulty>-<week>` and plans.

### `signups/<week>` (week = a raid week's Tuesday)

```
{ v: 1, nights: { <nightId>: { <pid>: { status, note?, by, at } } } }
```

- `status`: `present | absent | tentative | late | standby`. Everyone is
  expected at every night, so only two of them say something: `absent` = **Out**
  (posted out) and `late` = **Late**. No entry, or any other status, reads as
  **In**. `present` is written only to be in on a night inside one's own time
  away. (`statusFor` still answers `pending` for "no entry".)
- `pid` is the roster card (`roster/team` players). `by` must be the sender.
- Raiders: only their own card (the one whose `discordId` is theirs), only
  before the night starts and only if it isn't cancelled. Without a card:
  "Claim your spot on the roster first".
- Officers: any card on the roster, any time. They can also remove answers
  for nights that no longer exist.
- The night must exist and belong to this week; at most 26 weeks ahead.

### `calendar/away`

```
{ v: 1, away: { a<6–20>: { pid, from, to, note?, by } } }   // ≤ 180 days
```

A player is **Absent** on every night whose `date` is inside the range,
including nights added later, unless they answered that night themselves
(`statusFor`). Officers add, change and remove anyone's. Raiders manage their
own, without rewriting the past: new time away starts today (guild date) or
later, tomorrow once one of today's (not cancelled) raids has started; time
away that has started can't be removed, only ended early (same `from`, `to`
no earlier than yesterday, or today once a raid of
today's has started); time away that has ended can't be changed; at
most 20 upcoming entries each.
500 entries ending within the last year are kept for the guild.

## Attendance: `GET /api/guild/:guild/attendance?from=<ms>&to=<ms>`

**Everyone is there, playing or on the bench, unless they posted out or an
officer marked a no-show.** The bench never shows in a combat log, so having no
pulls says nothing by itself.

Access `calendarView` (everyone with it sees the whole team). App action
`calendarAttendance { from, to }`. At most 120 days per request.

```
{ from, to, computedAt,
  starts: { <pid>: ms | null },  // whose attendance starts at a known date
  nights: [{
    nightId | null,          // null: pulls outside any night ("unscheduled")
    date, startAt, endAt, difficultyId, cancelled,
    pulls,                   // non-reset pulls (≥ 10 s) in the window
    encounters: [{ encounterId, name, pulls, kills }],
    wclPulls,                // how many came from Warcraft Logs imports
    players: { <pid>: { result, pulls, status, marked } },
    early: { <pid>: pulls },  // before their start: not in players, never counted
    unmatched: [{ name, pulls, ambiguous }]
  }] }
```

- A pull belongs to a night when it starts between `startAt − 60 min` and
  `endAt + 90 min` (never by `pull.night`). Pulls in no window are grouped
  into unscheduled nights by guild-time date (6 AM cut-off).
- Pickup groups don't count: a night's Normal and Heroic pulls are left out
  unless at least 10 roster players (half of a roster under 20) were in those
  pulls. Split groups add up; a pull with fewer than half that many of ours is
  somebody's own run and is left out also when the guild raids at the same time.
  Mythic pulls always count, but don't make the others count.
- Players are matched by GUID → member → roster card, else by a character
  name unique on the roster, else by a member's linked characters. Names that
  match two cards are listed as `ambiguous`, never guessed.
- `status` is the answer as `statusFor` reads it.
- `result` per roster player:
  - `upcoming`: the night hasn't started, or it is still running (until
    `endAt + 90 min`) and they have no pulls yet.
  - an officer's mark wins (`marked: true`): `attended`, `excused` or `noshow`.
  - `attended` (There): in at least one non-reset pull, also after posting out.
  - `unknown`: the night is over but has no pulls (no logs reached us, or no
    raid).
  - `excused` (Out): posted out, or on time away.
  - `attended` with 0 pulls otherwise: on the bench. Officers see these names
    for the latest night, to mark anyone who was really missing.
  - Someone no longer on the roster is listed only with a mark, a pull or a
    post out.
- The rate (worked out in the app) = there ÷ (there + out + no-shows).
- **Start:** a member's attendance counts from their first sign-in to the app
  (`joinedAt` in `members.json`, kept for good, not editable). Nights that began
  before it are in `early`. `starts` lists only who has a limit: `null` = the
  card's member has never signed in, so nothing counts yet. Whoever had signed
  in before sign-ins were recorded, and cards linked to nobody, count every
  night.
- `benched` and `pending` results came from servers up to 1.9.195; the app reads
  both as There.
- Cancelled nights list no players.
- Unscheduled nights list only the cards that were in a pull there
  (`attended`).
