// Declarative scenes for shots.mjs.
//
//   { name, shows, steps: async (t) => {...},
//     init?: { config, answers },   // mock start-up options (see mock.ts)
//     viewport?: { width, height }, // default 1440x900
//     continue?: true,              // keep the page from the previous scene
//     wait?: ms }                   // extra settle time before the shot
//
// A scene without `continue` opens a fresh page (fresh storage, fresh mock).
// `t` is from helpers.mjs: t.nav('Logs'), t.click('Pull 3'), t.text('...'),
// t.answer('pullDesk:serverHealth', {...}), t.emit('updateAvailable'), t.page.
// A scene that throws is recorded as an error and the run goes on.

const OCT21 = '2026-10-21';
const NIGHT_TRIGGER = /Nov 10/;

// Pull desk and Logs pages for the made-up night of 21 Oct (real pull logs).
const openLogsOct21 = async (t) => {
  await t.nav('Logs');
  await t.logsLoaded();
  await t.pickNight(OCT21, 'Nov 10');
  await t.settle();
};

const ulatek = async (t) => {
  await t.page.getByRole('option', { name: "Ula'tek" }).click();
  await t.logsLoaded();
};

const tab = async (t, name) => {
  await t.page.getByText(name, { exact: true }).first().click();
  await t.logsLoaded();
};

const small = { width: 1100, height: 700 };
const smallest = { width: 1024, height: 640 };

// ---- Sidebar status strip, update arrow and recorder chip -------------------
const STRIP = '[data-status="strip"], [data-status="strip-dot"]';

/** Wait for the strip, showing this tone (and text, when unfolded). */
const strip = async (t, tone, text) => {
  const loc = t.page.locator(
    `[data-status="strip"][data-state="${tone}"], [data-status="strip-dot"][data-state="${tone}"]`,
  );
  await (text ? loc.filter({ hasText: text }) : loc)
    .first()
    .waitFor({ timeout: 10000 });
};
/** All is well: no strip at all (checked once the app has had its answers). */
const noStrip = async (t) => {
  await t.settle(800);
  if (await t.page.locator(STRIP).count())
    throw new Error('the status strip is showing');
};
const openStrip = async (t) => {
  await t.page.locator(STRIP).first().click({ timeout: 10000 });
  await t.page.locator('[data-status-details]').waitFor({ timeout: 10000 });
  await t.settle(500);
};
const fold = async (t) => {
  await t.page
    .locator('svg.lucide-panel-left-close')
    .locator('xpath=..')
    .click();
  await t.settle(500);
};
const unfold = async (t) => {
  await t.page
    .locator('svg.lucide-panel-left-open')
    .locator('xpath=..')
    .click();
  await t.settle(500);
};
const arrow = async (t, pulse) => {
  await t.page
    .locator(`[data-nav="updates"][data-pulse="${pulse}"]`)
    .waitFor({ timeout: 10000 });
};
const openUpdates = async (t) => {
  await t.page.locator('[data-nav="updates"]').click({ timeout: 10000 });
  await t.page
    .locator('[data-testid="updates-server"]')
    .waitFor({ timeout: 10000 });
  await t.settle(500);
  // Away from the arrow, so its tooltip isn't in the shot (it closes on the
  // second move outside).
  await t.page.mouse.move(700, 850);
  await t.settle(100);
  await t.page.mouse.move(720, 852);
  await t.settle(300);
};
const APP_READY = async (t) => {
  await t.emit('updateStatus', { state: 'ready', version: '1.9.999' });
  await t.emit('updateAvailable');
};
/** An addon update that was just installed (`/reload` to load it). */
const ADDON_INSTALLED = {
  installedVersion: '0.2.0',
  bundledVersion: '0.2.0',
  addonNotice: { from: '0.1.0', to: '0.2.0', needsGameRestart: false, at: 1 },
};
/** An addon update waiting to be installed. */
const ADDON_WAITING = {
  bundledVersion: '0.2.0',
  addonUpToDate: false,
  rowState: 'updateAvailable',
};
const OLD_SERVER = {
  'pullDesk:serverHealth': {
    ok: true,
    data: { server: '1.9.120', app: '1.9.196' },
  },
};
/** The guild server's answer to the "Update server" card (server-update.mjs). */
const serverUpdate = (patch = {}) => ({
  ok: true,
  data: {
    now: Date.now(),
    current: 'v1.9.120',
    target: 'v1.9.998',
    task: 'ready',
    running: null,
    result: null,
    work: { live: [], uploads: [], analyses: [] },
    ...patch,
  },
});
const updateResult = (patch = {}) => ({
  ok: true,
  from: 'v1.9.120',
  to: 'v1.9.998',
  reason: '',
  finishedAt: Date.now() + 60000,
  ...patch,
});
const updateAnswers = (patch) => ({
  ...OLD_SERVER,
  'pullDesk:serverUpdateStatus': serverUpdate(patch),
});
const serverCard = (t, text) =>
  t.page
    .locator('[data-testid="updates-server"]')
    .getByText(text, { exact: false })
    .first()
    .waitFor({ timeout: 10000 });
const RAIDER_PERMS = {
  'pullDesk:permissionsMe': {
    ok: true,
    data: {
      owner: false,
      viewAs: null,
      roles: ['raider'],
      can: { analysisView: false, liveWatch: true },
    },
  },
};
const LOG_FOLDER_ERROR =
  'Retail log path is not a folder: D:\\World of Warcraft\\_retail_\\Logs';
const QUEUED_PULL = {
  'pullDesk:uploadState': {
    ok: true,
    data: {
      last: {
        state: 'queued',
        encounterName: "Kith'ix",
        difficultyId: 16,
        result: 'wipe',
        at: Date.parse('2026-10-21T22:41:00'),
      },
      backfill: null,
    },
  },
};

/** The page's recorder chip, in this tone. */
const chip = async (t, tone) => {
  await t.page
    .locator(`[data-status="recorder-chip"][data-state="${tone}"]:visible`)
    .waitFor({ timeout: 10000 });
};
/** The header holding the chip must not wrap its buttons onto a second line. */
const oneLineHeader = async (t) => {
  const wrapped = await t.page
    .locator('[data-status="recorder-chip"]:visible')
    .evaluate((el) => {
      const actions = el.parentElement;
      return (
        actions.getBoundingClientRect().top >=
        actions.previousElementSibling.getBoundingClientRect().bottom - 10
      );
    });
  if (wrapped) throw new Error('the page header wrapped onto a second line');
};
const record = async (t) => {
  await t.emit('updateMicStatus', 2);
  await t.emit('updateSaveStatus', 0); // SaveStatus.Saving
  await t.emit('updateRecStatus', 1, '');
  await t.emit('updateActivityStatus', {
    category: 'Raids',
    start: Date.now() - 134000,
  });
};

// A made-up night for the Dashboard: a kill, two wipes and a reset, with
// deaths, a boss health curve, prep and meters (the test logs have none).
const dashFixture = (rich = false) => {
  const roster = [
    { guid: 'P-1', name: 'Smoggw', specId: 73, role: 'tank' },
    { guid: 'P-2', name: 'Azraelus', specId: 65, role: 'healer' },
    { guid: 'P-3', name: 'Evipaladin', specId: 70, role: 'dps' },
    { guid: 'P-4', name: 'Milkbagman', specId: 62, role: 'dps' },
  ];
  const night = '2026-10-21';
  const mk = (i, result, bossPercent, duration, deaths, startedAt) => ({
    id: `fx${i}`,
    encounterId: 3182,
    encounterName: "Kith'ix",
    difficultyId: 16,
    night,
    pullNumber: i,
    totalPullNumber: i,
    createdAt: startedAt,
    startedAt,
    uploadedBy: 'Shadeaux',
    status: 'done',
    result,
    duration,
    bossPercent,
    deaths,
    wipeText: null,
    plan: i === 3 ? { ontime: 3, late: 1, early: 0, missed: 2, dead: 0 } : null,
    avoidableHits: i === 3 ? 6 : 0,
    error: null,
  });
  const base = Date.parse('2026-10-21T23:00:00');
  const pulls = [
    mk(4, 'kill', 0, 292, 2, base + 3e6),
    mk(3, 'wipe', 38, 159, 5, base + 2e6),
    mk(2, 'wipe', 71, 6, 0, base + 1.5e6),
    mk(1, 'wipe', 55, 201, 3, base + 1e6),
  ];
  const hit = (t, spellName, amount, overkill) => ({
    t,
    spellId: 1,
    spellName,
    source: "Kith'ix",
    amount,
    overkill,
  });
  const report = {
    id: 'fx4',
    encounterId: 3182,
    encounterName: "Kith'ix",
    difficultyId: 16,
    difficulty: 'Mythic',
    result: 'kill',
    duration: 292,
    bossPercent: 0,
    pullNumber: 4,
    totalPullNumber: 4,
    startedAt: base + 3e6,
    uploadedBy: 'Shadeaux',
    roster,
    bossHpCurve: [
      [0, 100],
      [40, 90],
      [80, 74],
      [120, 60],
      [160, 41],
      [200, 28],
      [240, 12],
      [292, 0],
    ],
    deaths: [
      {
        t: 119,
        name: 'Smoggw',
        role: 'tank',
        killingBlow: hit(119, 'Void Slam', 612000, 88000),
        lastHits: [hit(118, 'Void Slam', 612000, 88000)],
        available: [
          {
            ability: 'Shield Wall',
            kind: 'personal',
            status: 'ready',
            readyIn: 0,
            lastUsed: null,
            usedCount: 0,
          },
          {
            ability: 'Rallying Cry',
            kind: 'raid',
            status: 'ready',
            readyIn: 0,
            lastUsed: null,
            usedCount: 0,
          },
        ],
      },
      {
        t: 203,
        name: 'Milkbagman',
        role: 'dps',
        killingBlow: hit(203, 'Dark Eruption', 240000, 0),
        lastHits: [],
        available: [],
      },
    ],
    defensives: { players: [], raid: [], warlockInRaid: false },
    wipe: null,
    plan: {
      parsed: 0,
      phaseSkipped: 0,
      unmatched: 0,
      items: [],
      summary: { ontime: 0, late: 0, early: 0, missed: 0, dead: 0 },
    },
    avoidable: [
      {
        name: 'Evipaladin',
        hits: 3,
        damage: 90000,
        bySpell: {},
        spells: [
          { spellId: 11, spellName: 'Void Pool', hits: 3, damage: 90000 },
        ],
      },
      {
        name: 'Milkbagman',
        hits: 2,
        damage: 40000,
        bySpell: {},
        spells: [
          { spellId: 11, spellName: 'Void Pool', hits: 1, damage: 20000 },
          { spellId: 12, spellName: 'Cleave', hits: 1, damage: 20000 },
        ],
      },
    ],
    prep: {
      players: roster.map((p, i) => ({
        name: p.name,
        specId: p.specId,
        food: i === 3 ? null : 'Feast',
        flask: 'Flask',
        augment: null,
        vantus: null,
        weaponOil: null,
        prepot: true,
        potsUsed: 1,
        potsPossible: 1,
        enchants: [],
        gems: [],
        enchantsMissing: 0,
        gemsMissing: 0,
      })),
      raidBuffs: [],
    },
  };
  if (rich) {
    // Defensives, a cooldown plan and spell names for the report sections.
    report.defensives = {
      warlockInRaid: false,
      raid: [
        { t: 60, name: 'Azraelus', ability: 'Aura Mastery' },
        { t: 140, name: 'Azraelus', ability: 'Aura Mastery' },
      ],
      players: [
        {
          name: 'Smoggw',
          role: 'tank',
          specId: 73,
          diedAt: 119,
          personal: 2,
          external: 1,
          raid: 0,
          potions: 1,
          healthstones: 0,
          uses: [
            { t: 30, ability: 'Shield Wall', kind: 'personal' },
            { t: 90, ability: 'Ignore Pain', kind: 'personal' },
            {
              t: 100,
              ability: 'Blessing of Sacrifice',
              kind: 'external',
              target: 'Smoggw',
            },
          ],
        },
        {
          name: 'Azraelus',
          role: 'healer',
          specId: 65,
          diedAt: null,
          personal: 1,
          external: 0,
          raid: 2,
          potions: 0,
          healthstones: 0,
          uses: [{ t: 60, ability: 'Aura Mastery', kind: 'raid' }],
        },
        {
          name: 'Evipaladin',
          role: 'dps',
          specId: 70,
          diedAt: null,
          personal: 0,
          external: 0,
          raid: 0,
          potions: 0,
          healthstones: 0,
          uses: [],
        },
      ],
    };
    report.plan = {
      parsed: 1,
      phaseSkipped: 0,
      unmatched: 0,
      noteEncounterId: 3182,
      summary: { ontime: 3, late: 1, early: 0, missed: 3, dead: 0 },
      items: [
        {
          t: 60,
          name: 'Azraelus',
          spellId: 31821,
          spellName: 'Aura Mastery',
          status: 'ontime',
          delta: 1,
        },
        {
          t: 140,
          name: 'Azraelus',
          spellId: 31821,
          spellName: 'Aura Mastery',
          status: 'late',
          delta: 6,
        },
        {
          t: 90,
          name: 'Smoggw',
          spellId: 871,
          spellName: 'Shield Wall',
          status: 'missed',
          delta: null,
          nearest: null,
        },
        {
          t: 200,
          name: 'Milkbagman',
          spellId: 1,
          spellName: 'Ice Block',
          status: 'missed',
          delta: null,
          nearest: 14,
        },
        {
          // Nobody cast it, so the log has no name: the app looks it up.
          t: 230,
          name: 'Azraelus',
          spellId: 198103,
          spellName: null,
          status: 'missed',
          delta: null,
          nearest: null,
        },
      ],
    };
    report.spellNames = { 11: 'Void Pool', 12: 'Cleave' };
  }
  const row = (name, specId, total) => ({ name, specId, total, abilities: [] });
  return {
    'pullDesk:list': { ok: true, data: { pulls } },
    // The made-up night in the calendar too: otherwise, with a seeded backend
    // (and always with --shift-dates), the picker opens on the backend's
    // newest night and this one never shows.
    'pullDesk:nights': {
      ok: true,
      data: {
        nights: [
          {
            night,
            bosses: [
              {
                encounterId: 3182,
                encounterName: "Kith'ix",
                difficultyId: 16,
                pulls: 3,
                kills: 1,
                bestPercent: 38,
              },
            ],
          },
        ],
      },
    },
    'pullDesk:report': { ok: true, data: report },
    'pullDesk:meters': {
      ok: true,
      data: {
        v: 2,
        bucketSeconds: 5,
        duration: 292,
        damage: roster.map((p, i) => row(p.name, p.specId, 90e6 - i * 12e6)),
        healing: [],
        taken: [],
        mitigation: [],
      },
    },
  };
};

// What the main process pushes when the retail combat log folder can't be
// watched (renamed or deleted while the app runs), and when it's back.
const WATCHER_UP = {
  retail: { advanced: true, latestLogAgeMs: 4000 },
  retailPtr: { advanced: true, latestLogAgeMs: -1 },
};
const WATCHER_DOWN = {
  ...WATCHER_UP,
  retail: {
    ...WATCHER_UP.retail,
    watcherDown: {
      reason:
        "ENOENT: no such file or directory, scandir 'D:\\World of Warcraft\\_retail_\\Logs'",
      folder: 'D:\\World of Warcraft\\_retail_\\Logs',
    },
  },
};

export const scenes = [
  // ---- Shell ---------------------------------------------------------------
  {
    name: 'sidebar-expanded',
    shows:
      'Start-up view: the app opens on Home, sidebar expanded with Home current, recorder waiting for WoW',
    steps: async (t) => t.text('Raids'),
  },
  {
    name: 'sidebar-folded',
    shows: 'Sidebar folded to the icon rail',
    steps: async (t) => {
      await t.page
        .locator('svg.lucide-panel-left-close')
        .locator('xpath=..')
        .click();
      await t.settle();
    },
  },

  // ---- Recordings ----------------------------------------------------------
  {
    name: 'rec-raids-list',
    shows: 'Recordings > Raids: kills and wipes, disk and cloud',
    steps: async (t) => {
      await t.nav('Raids');
      await t.text("Ula'tek");
    },
  },
  {
    name: 'rec-raids-selected',
    shows:
      'A raid recording selected: player (no video file: its own error state), timeline, chat',
    continue: true,
    steps: async (t) => {
      await t.page.locator('tr', { hasText: "Ula'tek" }).first().click();
      await t.settle(800);
    },
  },
  {
    // Accessible names of the row/selection buttons (prints "A11YNAMES ...").
    name: 'rec-button-names',
    shows:
      'Recordings > Raids; prints the buttons accessible names and descriptions',
    continue: true,
    steps: async (t) => {
      const names = await t.page.evaluate(() =>
        [...document.querySelectorAll('button[aria-label]')]
          .map((b) => [
            b.getAttribute('aria-label'),
            b.hasAttribute('disabled'),
            b.getAttribute('aria-describedby')
              ? document.getElementById(b.getAttribute('aria-describedby'))
                  ?.textContent
              : null,
          ])
          .filter((n) => n[1] || n[2]),
      );
      console.log('A11YNAMES', JSON.stringify(names));
    },
  },
  {
    name: 'rec-raids-multiselect',
    shows:
      'Raids with three rows selected (Ctrl-click): selection count and the protected, tagged row',
    continue: true,
    steps: async (t) => {
      await t.page.locator('tr', { hasText: "Ula'tek" }).first().click();
      await t.page
        .locator('tr', { hasText: 'Heroic' })
        .first()
        .click({ modifiers: ['Control'] });
      await t.page
        .locator('tr', { hasText: "Kith'ix" })
        .first()
        .click({ modifiers: ['Control'] });
      await t.settle(600);
    },
  },
  {
    name: 'rec-raids-protected',
    shows:
      'Raids sorted by date, oldest first: the protected, tagged Heroic kill with a brass lock',
    steps: async (t) => {
      await t.nav('Raids');
      await t.text("Ula'tek");
      await t.page.getByRole('columnheader', { name: 'Date' }).click();
      await t.settle(800);
      await t.page
        .locator('tr', { hasText: 'Heroic' })
        .first()
        .scrollIntoViewIfNeeded();
    },
  },
  {
    name: 'rec-search-dropdown',
    shows:
      'Raids with the search suggestions open: the list sits above the sticky table header',
    steps: async (t) => {
      await t.nav('Raids');
      await t.text("Ula'tek");
      await t.page
        .getByRole('combobox', { name: 'Search boss or player' })
        .click();
      await t.page.keyboard.type('k');
      await t.settle(600);
    },
  },
  {
    name: 'smallest-tall-player',
    shows:
      'Raids: player dragged tall at 1440x900, then the window shrunk to 1024x640 (filter row and table stay on screen)',
    steps: async (t) => {
      await t.nav('Raids');
      await t.text("Ula'tek");
      const grip = t.page.locator('svg.lucide-grip-horizontal').first();
      const box = await grip.boundingBox();
      await t.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await t.page.mouse.down();
      await t.page.mouse.move(box.x + box.width / 2, box.y + 250, {
        steps: 10,
      });
      await t.page.mouse.up();
      await t.settle(500);
      await t.page.setViewportSize({ width: 1024, height: 640 });
      await t.settle(1200);
    },
  },
  {
    name: 'rec-date-picker',
    shows: 'The date filter open (Nov-style range, "Any date" when empty)',
    continue: true,
    steps: async (t) => {
      await t.page
        .getByRole('group', { name: 'Date filter' })
        .locator('input')
        .click();
      await t.settle(600);
    },
  },
  {
    name: 'rec-mythicplus',
    shows: 'Recordings > Mythic+',
    steps: async (t) => {
      await t.nav('Mythic+');
      await t.text('Windrunner');
    },
  },
  {
    name: 'rec-clips',
    shows: 'Recordings > Clips',
    steps: async (t) => {
      await t.nav('Clips');
      await t.settle();
    },
  },
  {
    name: 'rec-manual',
    shows: 'Recordings > Manual',
    steps: async (t) => {
      await t.nav('Manual');
      await t.settle();
    },
  },
  {
    name: 'rec-empty-category',
    shows: 'Manual with no recordings (empty state)',
    steps: async (t) => {
      await t.emit('setDiskVideos', []);
      await t.emit('setCloudVideos', []);
      await t.nav('Manual');
      await t.settle();
    },
  },
  ...[
    ['Raids', 'raids'],
    ['Mythic+', 'mythicplus'],
    ['Clips', 'clips'],
  ].map(([label, key]) => ({
    name: `rec-small-${key}`,
    shows: `${label} at 1100x700`,
    viewport: small,
    steps: async (t) => {
      await t.nav(label);
      await t.settle(1000);
    },
  })),
  {
    name: 'smallest-mythicplus',
    shows: 'Mythic+ at 1024x640 (filter bar wraps to two rows)',
    viewport: smallest,
    steps: async (t) => {
      await t.nav('Mythic+');
      await t.settle(1200);
    },
  },
  {
    name: 'smallest-clips',
    shows: 'Clips at 1024x640',
    viewport: smallest,
    steps: async (t) => {
      await t.nav('Clips');
      await t.settle(1200);
    },
  },
  {
    name: 'instant-replay',
    shows: 'Instant replay page with a buffer file open (no real video)',
    steps: async (t) => {
      await t.emit('updateInstantReplayState', {
        path: 'D:\\Recordings\\buffer\\replay.mp4',
        category: 'Raids',
        deaths: [],
      });
      await t.nav('Instant replay');
      await t.settle(800);
    },
  },

  // ---- Watch live ----------------------------------------------------------
  {
    name: 'watch-live-list',
    shows: 'Watch live: two fixture streams',
    steps: async (t) => {
      await t.nav('Watch live');
      await t.text('Fixture-Aldra');
    },
  },
  {
    name: 'watch-live-no-picture',
    shows:
      'Opening a stream: no WebRTC server here, so the page shows its own connect error',
    continue: true,
    steps: async (t) => {
      await t.click('Fixture-Aldra', { exact: false });
      await t.text('not running', { timeout: 30000 });
    },
  },

  {
    name: 'watch-live-empty',
    shows: 'Watch live with nobody live: the empty state',
    init: {
      answers: {
        liveListStreams: { allowed: true, signedIn: true, streams: [] },
      },
    },
    steps: async (t) => {
      await t.nav('Watch live');
      await t.text('Nobody is live right now');
    },
  },
  {
    name: 'smallest-watch-live-empty',
    shows: 'Watch live, nobody live, at 1024x640',
    viewport: smallest,
    init: {
      answers: {
        liveListStreams: { allowed: true, signedIn: true, streams: [] },
      },
    },
    steps: async (t) => {
      await t.nav('Watch live');
      await t.text('Nobody is live right now');
    },
  },
  {
    name: 'smallest-watch-live-list',
    shows: 'Watch live with streams at 1024x640',
    viewport: smallest,
    steps: async (t) => {
      await t.nav('Watch live');
      await t.text('Fixture-Aldra');
    },
  },
  {
    name: 'smallest-instant-replay',
    shows: 'Instant replay at 1024x640',
    viewport: smallest,
    steps: async (t) => {
      await t.emit('updateInstantReplayState', {
        path: 'D:\\Recordings\\buffer\\replay.mp4',
        category: 'Raids',
        deaths: [],
      });
      await t.nav('Instant replay');
      await t.settle(800);
    },
  },

  // ---- Dashboard -----------------------------------------------------------
  {
    name: 'dash-pulls-list',
    shows: 'Dashboard > Pulls, latest night (10 Nov)',
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.text('Kill');
    },
  },
  {
    name: 'dash-pulls-oct21',
    shows: "Dashboard > Pulls on the 21 Oct night: five Kith'ix pulls",
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.pickNight(OCT21, 'Nov 10');
      await t.settle(800);
    },
  },
  {
    name: 'dash-pull-report',
    shows: "A wipe's report: deaths, defensives, cooldown plan",
    continue: true,
    steps: async (t) => {
      await t.page.getByText('#3', { exact: false }).first().click();
      await t.settle(800);
    },
  },
  {
    name: 'dash-fixture-report',
    shows:
      'Dashboard > Pulls with a made-up night: wipes, a kill, a reset; deaths, boss health, stat tiles',
    init: { answers: dashFixture() },
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.text('Smoggw');
      await t.settle(600);
    },
  },
  ...[
    'Defensives',
    'Cooldown plan',
    'Avoidable hits',
    'Consumables & buffs',
  ].map((tab) => ({
    name: `dash-fixture-${tab.split(' ')[0].toLowerCase()}`,
    shows: `Dashboard > Pulls, report section "${tab}" (made-up night)`,
    init: { answers: dashFixture(true) },
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.text('Smoggw');
      await t.page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
      await t.settle(600);
      if (tab === 'Defensives') {
        await t.page.getByText('Smoggw', { exact: true }).last().click();
        await t.settle(300);
      }
      if (tab === 'Cooldown plan') {
        // Azraelus's assignments include a spell nobody cast (named by lookup).
        await t.page.getByText('Azraelus', { exact: true }).last().click();
        await t.text('Earth Elemental');
        await t.settle(300);
      }
    },
  })),
  {
    name: 'dash-fixture-small',
    shows: 'The made-up night at 1100x700',
    viewport: small,
    init: { answers: dashFixture() },
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.text('Smoggw');
      await t.settle(600);
    },
  },
  {
    name: 'dash-fixture-resets',
    shows: 'Same night with Show resets on; Meters section',
    init: { answers: dashFixture() },
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.text('Smoggw');
      await t.page.getByLabel(/Show resets/).check();
      await t.settle(500);
    },
  },
  {
    name: 'dash-night-summary',
    shows: 'Dashboard > Night summary',
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.click('Night summary');
      await t.settle(1000);
    },
  },
  {
    name: 'dash-progression',
    shows: 'Dashboard > Progression',
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.click('Progression');
      await t.settle(1000);
    },
  },
  {
    name: 'dash-reclears',
    shows: 'Dashboard > Reclears',
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.click('Reclears');
      await t.settle(1000);
    },
  },
  {
    name: 'dash-compare',
    shows: 'Dashboard > Compare',
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.click('Compare');
      await t.settle(1000);
    },
  },
  {
    name: 'dash-journal',
    shows: 'Dashboard > Journal (fixture boss)',
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.click('Journal');
      await t.settle(1000);
    },
  },

  // ---- Logs ----------------------------------------------------------------
  {
    name: 'logs-night-picker',
    shows: 'Logs: night picker open on October',
    steps: async (t) => {
      await t.nav('Logs');
      await t.logsLoaded();
      await t.page.getByText('Nov 10').first().click();
      await t.page.locator('[role="dialog"] button').first().click();
      await t.settle();
    },
  },
  {
    name: 'logs-boss-strip',
    shows: "Logs on 21 Oct: boss strip (K, U), five Kith'ix pulls",
    continue: true,
    steps: async (t) => {
      await t.page.locator('[role="dialog"] >> text=/^21$/').first().click();
      await t.logsLoaded();
    },
  },
  {
    name: 'logs-ulatek-summary',
    shows: "Ula'tek kill: Summary tab",
    continue: true,
    steps: async (t) => {
      await ulatek(t);
      await tab(t, 'Summary');
    },
  },
  {
    name: 'logs-ulatek-damage-done',
    shows: 'Damage done',
    continue: true,
    steps: async (t) => tab(t, 'Damage done'),
  },
  {
    name: 'logs-ulatek-player',
    shows: 'Damage Done: one player drilled into (their abilities)',
    continue: true,
    steps: async (t) => {
      await t.page
        .locator('table tbody tr')
        .first()
        .getByRole('button')
        .first()
        .click();
      await t.settle(800);
    },
  },
  {
    name: 'logs-ulatek-damage-taken',
    shows: 'Damage taken',
    continue: true,
    steps: async (t) => tab(t, 'Damage taken'),
  },
  {
    name: 'logs-ulatek-healing',
    shows: 'Healing',
    continue: true,
    steps: async (t) => tab(t, 'Healing'),
  },
  {
    name: 'logs-ulatek-prevented',
    shows: 'Healing with Mitigations on (damage prevented)',
    continue: true,
    steps: async (t) => {
      await t.page.getByText('Mitigations', { exact: true }).first().click();
      await t.settle(1500);
    },
  },
  {
    name: 'logs-ulatek-buffs',
    shows: 'Buffs',
    continue: true,
    steps: async (t) => tab(t, 'Buffs'),
  },
  {
    name: 'logs-ulatek-debuffs',
    shows: 'Debuffs',
    continue: true,
    steps: async (t) => tab(t, 'Debuffs'),
  },
  {
    name: 'logs-ulatek-deaths',
    shows: 'Deaths',
    continue: true,
    steps: async (t) => tab(t, 'Deaths'),
  },
  {
    name: 'logs-ulatek-death-recap',
    shows: 'Deaths with a recap open',
    continue: true,
    steps: async (t) => {
      await t.page.locator('table tbody tr').first().click();
      await t.settle(800);
    },
  },
  {
    name: 'logs-ulatek-interrupts',
    shows: 'Interrupts',
    continue: true,
    steps: async (t) => tab(t, 'Interrupts'),
  },
  {
    name: 'logs-ulatek-dispels',
    shows: 'Dispels',
    continue: true,
    steps: async (t) => tab(t, 'Dispels'),
  },
  {
    name: 'logs-ulatek-resources',
    shows: 'Resources',
    continue: true,
    steps: async (t) => tab(t, 'Resources'),
  },
  {
    name: 'logs-ulatek-casts',
    shows: 'Casts',
    continue: true,
    steps: async (t) => tab(t, 'Casts'),
  },
  {
    name: 'logs-ulatek-timelines',
    shows: 'Timelines view',
    continue: true,
    steps: async (t) => {
      await t.page.getByText('Timelines', { exact: true }).first().click();
      await t.settle(1500);
    },
  },
  {
    name: 'logs-ulatek-events',
    shows: 'Events view',
    continue: true,
    steps: async (t) => {
      await t.page.getByText('Events', { exact: true }).first().click();
      await t.settle(1500);
    },
  },
  {
    name: 'logs-ulatek-queries',
    shows: 'Queries view',
    continue: true,
    steps: async (t) => {
      await t.page.getByText('Queries', { exact: true }).first().click();
      await t.settle(1000);
    },
  },
  {
    name: 'logs-ulatek-enemies',
    shows: 'Enemies side (Damage Taken)',
    continue: true,
    steps: async (t) => {
      await t.page.getByText('Tables', { exact: true }).first().click();
      await t.page
        .getByRole('button', { name: 'Enemies', exact: true })
        .first()
        .click();
      await t.logsLoaded();
    },
  },
  {
    // Works with the repo's test logs (README "Which logs"): opens a seeded
    // pull that has a full log (t.openFullLogPull), then Casts. Throws if none.
    name: 'logs-any-casts',
    shows: 'Logs > Casts table (sort arrows) on the first boss found',
    steps: async (t) => {
      await t.openFullLogPull();
      await tab(t, 'Casts');
      await t.expectRows('Casts');
    },
  },
  {
    name: 'logs-any-summary',
    shows: 'Logs > Summary on the first boss found (talent trees)',
    steps: async (t) => {
      await t.openFullLogPull();
      await tab(t, 'Summary');
      await t.settle(1200);
      // Prints "TABSTOPS talents {...}" (fixture trees, see fixtures.mjs) and
      // tries the arrow keys inside the class tree.
      const probe = t.page.locator('[role="group"][aria-label$=" talents"]');
      if (await probe.count()) {
        await probe.first().scrollIntoViewIfNeeded();
        const stops = await t.page.evaluate(() => ({
          nodes: document.querySelectorAll(
            '[role="img"][aria-label*="rank"], [role="img"][aria-label*="not taken"]',
          ).length,
          tabbableNodes: document.querySelectorAll('[role="img"][tabindex="0"]')
            .length,
          groups: document.querySelectorAll(
            '[role="group"][aria-label*="talents"]',
          ).length,
        }));
        console.log('TABSTOPS talents', JSON.stringify(stops));
        await t.page.keyboard.press('Tab'); // keyboard is now the last input
        await t.page.locator('[role="img"][tabindex="0"]').first().focus();
        const label = () =>
          t.page.evaluate(
            () =>
              document.activeElement?.getAttribute('aria-label') ??
              `(${document.activeElement?.tagName})`,
          );
        const seen = [await label()];
        for (const k of [
          'ArrowRight',
          'ArrowRight',
          'ArrowDown',
          'ArrowLeft',
          'End',
          'Home',
        ]) {
          await t.page.keyboard.press(k);
          seen.push(await label());
        }
        console.log('TABSTOPS talent keys', JSON.stringify(seen));
        await t.page.keyboard.press('Tab');
        console.log('TABSTOPS after Tab', await label());
        await t.page.keyboard.press('Shift+Tab');
        console.log('TABSTOPS back with Shift+Tab', await label());
        await probe.first().scrollIntoViewIfNeeded();
      } else {
        console.warn(
          '[harness] logs-any-summary: no talent tree on this page (no COMBATANT_INFO in the seeded full log?)',
        );
      }
    },
  },
  {
    // Keyboard check for the roving tab stops: counts Tab-reachable controls
    // in the Buffs table, then tries arrows. Prints "TABSTOPS ..." lines.
    name: 'logs-any-buffs',
    shows: 'Logs > Buffs table (one tab stop for the uptime bars)',
    steps: async (t) => {
      await t.openFullLogPull();
      await tab(t, 'Buffs');
      await t.expectRows('Buffs');
      await t.settle(800);
      const stops = await t.page.evaluate(() => {
        const sel =
          '[tabindex]:not([tabindex="-1"]), button:not([disabled]), a[href], input, select';
        const main =
          document.querySelector('table')?.closest('section') ?? document.body;
        const all = [...main.querySelectorAll(sel)];
        return {
          focusable: all.length,
          bars: all.filter((e) =>
            e.getAttribute('aria-label')?.startsWith('Open a recording'),
          ).length,
          items: main.querySelectorAll('[data-roving-key]').length,
        };
      });
      console.log('TABSTOPS buffs', JSON.stringify(stops));
      if (!stops.items) {
        // The bars are only keyboard targets when a recording matches the pull
        // (the fixture recordings are Kith'ix on Oct 21); the table itself is real.
        console.warn(
          '[harness] logs-any-buffs: no uptime bar is linked to a recording for this pull; keyboard probe skipped',
        );
        return;
      }
      // Real keys: enter the bars, arrow down twice, Home, End, then Tab out.
      const key = () =>
        t.page.evaluate(
          () =>
            document.activeElement?.getAttribute('data-roving-key') ??
            `(${document.activeElement?.tagName})`,
        );
      // A Tab press marks the keyboard as the last input (after clicks, arrows seek).
      await t.page.keyboard.press('Tab');
      await t.page.locator('[data-roving-key][tabindex="0"]').first().focus();
      const seen = [await key()];
      for (const k of ['ArrowDown', 'ArrowDown', 'End', 'ArrowUp', 'Home']) {
        await t.page.keyboard.press(k);
        seen.push(await key());
      }
      await t.page.keyboard.press('Tab');
      seen.push(await key());
      console.log('TABSTOPS keys', JSON.stringify(seen));
    },
  },
  {
    name: 'logs-two-pulls',
    shows: "Two Kith'ix pulls picked (added up)",
    steps: async (t) => {
      await openLogsOct21(t);
      await t.page.getByRole('option', { name: "Kith'ix" }).click();
      await t.logsLoaded();
      await t.page.getByRole('button', { name: /^Pull 5,/ }).click();
      await t.page
        .getByRole('button', { name: /^Pull 3,/ })
        .click({ modifiers: ['Control'] });
      await t.logsLoaded();
    },
  },
  {
    name: 'logs-compare',
    shows: 'Compare side by side',
    continue: true,
    steps: async (t) => {
      await t.click('Compare side by side');
      await t.logsLoaded();
    },
  },
  {
    name: 'logs-analyze',
    shows: 'Analyze tab: the starting widgets for a spec',
    steps: async (t) => {
      await t.nav('Logs');
      await t.logsLoaded();
      await tab(t, 'Analyze');
    },
  },
  {
    name: 'logs-analyze-preset',
    shows:
      "Analyze: after 'Share as guild preset' the header says the guild's preset (undone afterwards)",
    continue: true,
    steps: async (t) => {
      await t.page
        .getByRole('button', { name: /Share as guild preset/ })
        .click();
      await t.text('Shared with the guild');
      await t.settle(800);
    },
    after: async (page) => {
      await page.getByRole('button', { name: /Remove guild preset/ }).click();
      await page.waitForTimeout(500);
    },
  },
  {
    name: 'logs-analyze-builder',
    shows: 'Analyze: the widget builder open',
    continue: true,
    steps: async (t) => {
      await t.page
        .getByRole('button', { name: /Add widget/ })
        .first()
        .click();
      const builder = t.page.locator('aside').last();
      await builder.waitFor({ timeout: 10000 });
      await builder.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await t.settle(600);
    },
  },

  // ---- Top logs ------------------------------------------------------------
  {
    name: 'toplogs',
    shows: 'Top logs (fixture rankings, "Fixture Guild")',
    steps: async (t) => {
      await t.nav('Top logs');
      await t.settle(1500);
    },
  },
  {
    name: 'toplogs-time-trial',
    shows: 'Time trial: a fixture track against our pull',
    continue: true,
    steps: async (t) => {
      await t.page
        .getByRole('button', { name: /Race me/ })
        .first()
        .click();
      await t.page.waitForTimeout(2500);
      await t.settle(1500);
    },
  },

  {
    name: 'toplogs-sorted',
    shows: 'Top logs sorted by DPS (arrow on the header), then by Date',
    steps: async (t) => {
      await t.nav('Top logs');
      await t.settle(1000);
      await t.page.getByRole('button', { name: /^DPS/ }).click();
      await t.settle(400);
    },
  },
  {
    name: 'toplogs-sorted-date',
    shows: 'Top logs sorted by Date, newest first',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('button', { name: /^Date/ }).click();
      await t.settle(400);
    },
  },
  {
    name: 'toplogs-progress',
    shows:
      'Top logs, US: casts still coming (progress line, two rows on a second try)',
    steps: async (t) => {
      await t.nav('Top logs');
      await t.settle(800);
      await t.page.getByRole('button', { name: 'US', exact: true }).click();
      await t.page
        .getByText(/Fetching casts for/)
        .first()
        .waitFor({ timeout: 10000 });
      await t.settle(800);
    },
  },
  {
    name: 'toplogs-waiting',
    shows:
      'Top logs, EU (scrolled to the end): paused by the Warcraft Logs hourly limit (resumes around ...)',
    steps: async (t) => {
      await t.nav('Top logs');
      await t.settle(800);
      await t.page.getByRole('button', { name: 'EU', exact: true }).click();
      await t.page
        .getByText(/Waiting for the Warcraft Logs hourly limit/)
        .first()
        .waitFor({ timeout: 10000 });
      await t.settle(800);
      await t.page.evaluate(() => {
        document.querySelectorAll('.overflow-y-auto').forEach((e) => {
          e.scrollTop = e.scrollHeight;
        });
      });
      await t.settle(300);
    },
  },
  {
    name: 'toplogs-waiting-member',
    shows:
      "Top logs, EU Heroic (scrolled to the end): the member's own hourly Top logs limit is used up (more at ...)",
    steps: async (t) => {
      await t.nav('Top logs');
      await t.settle(800);
      await t.page.getByRole('button', { name: 'Heroic', exact: true }).click();
      await t.page.getByRole('button', { name: 'EU', exact: true }).click();
      await t.page
        .getByText(/Your hourly Top logs limit is used up/)
        .first()
        .waitFor({ timeout: 10000 });
      await t.settle(800);
      await t.page.evaluate(() => {
        document.querySelectorAll('.overflow-y-auto').forEach((e) => {
          e.scrollTop = e.scrollHeight;
        });
      });
      await t.settle(300);
    },
  },
  {
    name: 'toplogs-failed',
    shows:
      'Top logs, Heroic: logs that failed, each with its reason and Retry; Retry failed above',
    steps: async (t) => {
      await t.nav('Top logs');
      await t.settle(800);
      await t.page.getByRole('button', { name: 'Heroic', exact: true }).click();
      await t.page
        .getByRole('button', { name: /Retry failed/ })
        .waitFor({ timeout: 10000 });
      await t.settle(800);
      await t.page.evaluate(() => {
        document.querySelectorAll('.overflow-y-auto').forEach((e) => {
          e.scrollTop = e.scrollHeight;
        });
      });
      await t.settle(300);
    },
  },
  {
    name: 'toplogs-failed-retried',
    shows: 'Top logs, Heroic after Retry failed: every row done',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('button', { name: /Retry failed/ }).click();
      await t.page
        .getByRole('button', { name: /Retry failed/ })
        .waitFor({ state: 'hidden', timeout: 10000 });
      await t.settle(800);
    },
  },
  {
    name: 'smallest-toplogs-progress',
    shows: 'Top logs, US (casts still coming) at the smallest window size',
    viewport: smallest,
    steps: async (t) => {
      await t.nav('Top logs');
      await t.settle(800);
      await t.page.getByRole('button', { name: 'US', exact: true }).click();
      await t.page
        .getByText(/Fetching casts for/)
        .first()
        .waitFor({ timeout: 10000 });
      await t.settle(800);
    },
  },
  {
    name: 'toplogs-timeline-close-casts',
    shows:
      'Time trial timeline on made-up tracks with close casts (labels must not overprint)',
    entry: 'trial-timeline',
    steps: async (t) => {
      await t.page
        .getByText('Fixture Avatar')
        .first()
        .waitFor({ timeout: 20000 });
      await t.settle(600);
    },
  },
  {
    name: 'smallest-toplogs-timeline-close-casts',
    shows: 'The same timeline at the smallest window size',
    entry: 'trial-timeline',
    viewport: smallest,
    steps: async (t) => {
      await t.page
        .getByText('Fixture Avatar')
        .first()
        .waitFor({ timeout: 20000 });
      await t.settle(600);
    },
  },
  {
    name: 'toplogs-timeline-marker',
    shows:
      'The same timeline with the keyboard slider moved (Tab, then arrows): marker box and focus ring',
    entry: 'trial-timeline',
    steps: async (t) => {
      await t.page
        .getByText('Fixture Avatar')
        .first()
        .waitFor({ timeout: 20000 });
      await t.page.keyboard.press('Tab');
      for (let i = 0; i < 31; i += 1) await t.page.keyboard.press('ArrowRight');
      await t.settle(400);
    },
  },

  // ---- Settings ------------------------------------------------------------
  {
    name: 'settings-application',
    shows: 'Settings > Application tab',
    steps: async (t) => {
      await t.nav('General');
      await t.page
        .getByRole('tab', { name: 'Application', exact: true })
        .click();
      await t.settle();
    },
  },
  {
    name: 'settings-game',
    shows: 'Settings > Game tab',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('tab', { name: 'Game', exact: true }).click();
      await t.settle();
    },
  },
  {
    name: 'settings-game-send-off',
    shows:
      'Settings > Game: "Send my logs" off, the status line says why nothing is sent',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('switch', { name: 'Send my logs' }).click();
      await t.settle();
    },
  },
  {
    name: 'settings-cloud',
    shows: 'Settings > Cloud tab (signed in, Send my Logs on)',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('tab', { name: 'Cloud', exact: true }).click();
      await t.settle();
    },
  },
  {
    name: 'settings-cloud-lower',
    shows:
      'Settings > Cloud tab scrolled to the bottom (filters, character filter)',
    continue: true,
    steps: async (t) => {
      await t.page.evaluate(() => {
        document
          .querySelectorAll('[data-radix-scroll-area-viewport]')
          .forEach((e) => {
            e.scrollTop = e.scrollHeight;
          });
      });
      await t.settle(400);
    },
  },
  {
    name: 'settings-game-backfill-failed',
    shows:
      'Settings > Game: Send my Logs says the automatic check of saved logs failed, with Try now',
    init: {
      answers: {
        'pullDesk:uploadState': {
          ok: true,
          data: {
            last: null,
            backfill: {
              at: Date.parse('2026-10-21T22:41:00'),
              uploaded: 0,
              files: 3,
            },
            backfillFailure: {
              kind: 'error',
              at: Date.parse('2026-10-21T22:41:00'),
              reason: 'connect ECONNREFUSED 192.168.1.5:8080',
            },
          },
        },
      },
    },
    steps: async (t) => {
      await t.nav('General');
      await t.page.getByRole('tab', { name: 'Game', exact: true }).click();
      await t.settle();
      await t.page
        .getByText('Send my Logs', { exact: false })
        .first()
        .scrollIntoViewIfNeeded();
      await t.settle(400);
    },
  },
  {
    name: 'smallest-settings-game-backfill-failed',
    shows:
      'Smallest window, Settings > Game: Send my Logs says the automatic check of saved logs failed, with Try now',
    viewport: smallest,
    init: {
      answers: {
        'pullDesk:uploadState': {
          ok: true,
          data: {
            last: null,
            backfill: {
              at: Date.parse('2026-10-21T22:41:00'),
              uploaded: 0,
              files: 3,
            },
            backfillFailure: {
              kind: 'error',
              at: Date.parse('2026-10-21T22:41:00'),
              reason: 'connect ECONNREFUSED 192.168.1.5:8080',
            },
          },
        },
      },
    },
    steps: async (t) => {
      await t.nav('General');
      await t.page.getByRole('tab', { name: 'Game', exact: true }).click();
      await t.settle();
      await t.page
        .getByText('Send my Logs', { exact: false })
        .first()
        .scrollIntoViewIfNeeded();
      await t.settle(400);
    },
  },
  {
    name: 'settings-game-lower',
    shows:
      'Settings > Game tab scrolled to the bottom (Mythic+, manual recording)',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('tab', { name: 'Game', exact: true }).click();
      await t.page.evaluate(() => {
        document
          .querySelectorAll('[data-radix-scroll-area-viewport]')
          .forEach((e) => {
            e.scrollTop = e.scrollHeight;
          });
      });
      await t.settle(400);
    },
  },
  {
    name: 'settings-addon-updates',
    shows:
      'Settings > Game: WoW Addon Manager "Addon updates" row, now a link to the Updates page',
    steps: async (t) => {
      await t.nav('General');
      await t.page.getByRole('tab', { name: 'Game', exact: true }).click();
      await t.settle();
      await t.page
        .getByText('Addon updates', { exact: true })
        .first()
        .scrollIntoViewIfNeeded();
      await t.settle(400);
    },
  },
  {
    name: 'scene-editor',
    shows: 'Scene editor page (recorder preview is native: blank here)',
    steps: async (t) => {
      await t.nav('Scene');
      await t.settle(800);
    },
  },
  {
    name: 'scene-editor-audio',
    shows: 'Scene editor > Audio tab',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('tab', { name: 'Audio' }).click();
      await t.settle(600);
    },
  },
  {
    name: 'scene-editor-video',
    shows: 'Scene editor > Video tab',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('tab', { name: 'Video' }).click();
      await t.settle(600);
    },
  },
  {
    name: 'scene-editor-overlay',
    shows: 'Scene editor > Overlay tab',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('tab', { name: 'Overlay' }).click();
      await t.settle(600);
    },
  },
  {
    name: 'smallest-scene-editor',
    shows: 'Scene editor at 1024x640',
    viewport: smallest,
    steps: async (t) => {
      await t.nav('Scene');
      await t.settle(800);
    },
  },
  {
    name: 'admin',
    shows:
      'Admin > Members: online dots, ranks, app and addon versions (out of date, not installed), last seen, characters, a Custom chip, live badge',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('row', { name: /Puzzlebox/ }).waitFor();
      await t.settle(600);
    },
  },
  {
    name: 'admin-members-filter',
    shows:
      'Admin > Members: filtered to Out of date or no addon, then searched by character name',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('combobox', { name: 'Show members' }).click();
      await t.page
        .getByRole('option', { name: 'Out of date or no addon' })
        .click();
      await t.settle(300);
      const rows = await t.page
        .getByRole('row')
        .filter({ hasText: /\d+\.\d+\.\d+/ })
        .count();
      if (rows !== 4)
        throw new Error(`Out of date filter: expected 4 rows, saw ${rows}`);
      await t.page.getByRole('combobox', { name: 'Show members' }).click();
      await t.page.getByRole('option', { name: 'Custom permissions' }).click();
      await t.page
        .getByRole('searchbox', { name: /Search members/ })
        .fill('brindlette');
      await t.settle(300);
      const hits = await t.page
        .getByRole('row')
        .filter({ hasText: /\d+\.\d+\.\d+/ })
        .count();
      if (hits !== 1)
        throw new Error(`search by character: expected 1 row, saw ${hits}`);
    },
  },
  {
    name: 'admin-member-panel',
    shows:
      'Admin > Members: the side panel of Puzzlebox (two ranks), opened with Enter; 40 Tab presses stay inside it',
    steps: async (t) => {
      await t.nav('Admin');
      const row = t.page.getByRole('row', { name: /Puzzlebox/ });
      await row.waitFor();
      await row.focus();
      await t.page.keyboard.press('Enter');
      const dialog = t.page.getByRole('dialog');
      await dialog.waitFor();
      await t.settle(500);
      // Focus trap: many Tab presses never leave the panel.
      for (let i = 0; i < 40; i++) await t.page.keyboard.press('Tab');
      const inside = await t.page.evaluate(
        () => !!document.activeElement?.closest('[role=dialog]'),
      );
      if (!inside) throw new Error('Focus left the side panel');
    },
  },
  {
    name: 'admin-member-panel-escape',
    shows:
      'Admin > Members: after Escape the panel is closed and focus is back on the Puzzlebox row',
    continue: true,
    steps: async (t) => {
      await t.page.keyboard.press('Escape');
      await t.page.getByRole('dialog').waitFor({ state: 'hidden' });
      await t.settle(400);
      await t.page.waitForTimeout(200);
      const back = await t.page.evaluate(() => document.activeElement?.tagName);
      if (back !== 'TR') throw new Error(`Focus after Escape: ${back}`);
    },
  },
  {
    name: 'admin-member-override',
    shows:
      "Admin > Members: Brindle's panel after Deny on See cooldown plans: Edit everyone's plan rows (allowed for them) now warns it needs it",
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('row', { name: /Brindle:/ }).click();
      const dialog = t.page.getByRole('dialog');
      await dialog.waitFor();
      const group = dialog.getByRole('radiogroup', {
        name: /^See cooldown plans/,
      });
      // Keyboard: arrow keys move through Rank default / Allow / Deny.
      await group.getByRole('radio', { name: /^Rank default/ }).focus();
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('ArrowRight');
      const checked = await group
        .getByRole('radio', { name: 'Deny' })
        .getAttribute('aria-checked');
      if (checked !== 'true')
        throw new Error('Deny not chosen by the arrow keys');
      await t.settle(600);
      await dialog
        .getByText('Only works with See cooldown plans')
        .first()
        .scrollIntoViewIfNeeded();
      await t.settle(300);
    },
  },
  {
    name: 'admin-member-characters',
    shows:
      'Admin > Members: panel scrolled to Characters (auto and by-hand ones), a new one added, one removed',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('row', { name: /Brindle:/ }).click();
      const dialog = t.page.getByRole('dialog');
      await dialog.waitFor();
      await dialog.getByLabel('Name').fill('Brindlefox');
      await dialog.getByLabel('Realm').fill('Area 52');
      await dialog.getByRole('button', { name: 'Add character' }).click();
      await dialog.getByText('Brindlefox-Area 52').waitFor();
      await dialog
        .getByRole('button', { name: 'Remove Brindleboo-Area 52' })
        .click();
      await dialog.getByText('Brindleboo-Area 52').waitFor({ state: 'hidden' });
      await dialog
        .getByRole('heading', { name: 'Characters' })
        .scrollIntoViewIfNeeded();
      await t.settle(400);
    },
  },
  {
    name: 'admin-sign-out-confirm',
    shows:
      'Admin > Members: confirm signing a member out (from the side panel)',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('row', { name: /Tessaly/ }).click();
      const dialog = t.page.getByRole('dialog').first();
      await dialog.waitFor();
      await dialog.getByRole('button', { name: 'Sign out' }).click();
      await t.text('Sign out Tessaly?');
      await t.settle();
    },
  },
  {
    name: 'admin-remove-confirm',
    shows:
      "Admin > Members: a signed-out member's panel offers Remove from list, and its confirmation",
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('row', { name: /Gnomeregan Jim/ }).click();
      const dialog = t.page.getByRole('dialog').first();
      await dialog.waitFor();
      await dialog.getByRole('button', { name: 'Remove from list' }).click();
      await t.text('Remove Gnomeregan Jim from the list?');
      await t.settle();
    },
  },
  {
    name: 'admin-owner-panel',
    shows: "Admin > Members: the owner's own panel (no overrides, no sign-out)",
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('row', { name: /Evi:/ }).click();
      await t.page.getByRole('dialog').waitFor();
      await t.settle(500);
    },
  },
  {
    name: 'admin-ranks',
    shows:
      'Admin > Ranks & permissions: ranks as columns (highest left), ticks per permission, Discord roles list, Save / Discard bar',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('tab', { name: 'Ranks & permissions' }).click();
      await t.page.getByRole('table').waitFor();
      await t.settle(500);
    },
  },
  {
    name: 'admin-roles',
    shows:
      "Admin > Ranks & permissions: the Discord roles list with each role's rank",
    continue: true,
    steps: async (t) => {
      await t.page
        .getByRole('heading', { name: 'Discord roles' })
        .scrollIntoViewIfNeeded();
      await t.page
        .getByRole('combobox', { name: 'Rank for Recruiter' })
        .click();
      await t.settle(400);
    },
  },
  {
    name: 'admin-roles-warning',
    shows:
      'Admin > Ranks & permissions: Trial set to No access: amber warning that a signed-in person loses access; Save and Discard now enabled',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('tab', { name: 'Ranks & permissions' }).click();
      await t.page.getByRole('table').waitFor();
      await t.page.getByRole('combobox', { name: 'Rank for Trial' }).click();
      await t.page.getByRole('option', { name: 'No access' }).click();
      await t.page.getByText(/takes sign-in away from/).waitFor();
      await t.page
        .getByRole('heading', { name: 'Discord roles' })
        .scrollIntoViewIfNeeded();
      await t.settle(400);
    },
  },
  {
    name: 'admin-rank-delete-blocked',
    shows:
      'Admin > Ranks: the delete button of a rank that Discord roles still use, hovered (says why); a new rank added by "+ Rank"',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('tab', { name: 'Ranks & permissions' }).click();
      await t.page.getByRole('table').waitFor();
      await t.page
        .getByRole('button', { name: '+ Rank' })
        .or(t.page.getByRole('button', { name: 'Rank', exact: true }))
        .click();
      await t.page.getByLabel('Rank name (New rank)').waitFor();
      await t.page.getByRole('button', { name: 'Delete Trial' }).hover();
      await t.settle(900);
    },
  },
  {
    name: 'admin-view-as-open',
    shows: 'Admin: the "View as rank" select open (shared select)',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('combobox', { name: 'Rank to view as' }).waitFor();
      await t.page.getByRole('combobox', { name: 'Rank to view as' }).click();
      await t.settle(400);
    },
  },
  {
    name: 'admin-view-as-active',
    shows:
      'Admin: viewing as Trial (header says so, title-bar banner, Back to yourself)',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('combobox', { name: 'Rank to view as' }).click();
      await t.page.getByRole('option', { name: 'Trial' }).click();
      await t.page.getByRole('button', { name: 'View as' }).click();
      await t.page.getByText('Back to yourself').waitFor();
      await t.settle(500);
    },
  },
  {
    name: 'admin-needs-analysis',
    shows:
      'Admin > Ranks: See Analysis unticked for Officer, so its Edit Analysis tick turns grey with a hint icon; the hint hovered',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('tab', { name: 'Ranks & permissions' }).click();
      await t.page.getByRole('table').waitFor();
      await t.page
        .getByRole('checkbox', { name: 'See Analysis: Officer' })
        .uncheck();
      // Keyboard: Space on a grey tick keeps focus on it (the cell isn't rebuilt).
      const box = t.page.getByRole('checkbox', {
        name: 'Edit Analysis: Officer',
      });
      await box.focus();
      await t.page.keyboard.press('Space');
      await t.page.keyboard.press('Space');
      const focused = await t.page.evaluate(
        () => document.activeElement?.tagName,
      );
      if (focused !== 'INPUT')
        throw new Error(`Focus left the tick (${focused})`);
      await t.page
        .locator('tbody tr', { hasText: 'Edit Analysis' })
        .first()
        .locator('svg.lucide-circle-alert')
        .first()
        .hover();
      await t.settle(900);
    },
  },
  {
    name: 'admin-activity',
    shows: 'Admin > Activity: the audit log, newest first, one sentence each',
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('tab', { name: 'Activity' }).click();
      await t.page.getByText(/Evi allowed Brindle: Edit everyone/).waitFor();
      await t.settle(400);
    },
  },
  {
    name: 'admin-old-server',
    shows:
      'Admin > Ranks & permissions against an old guild server: one EmptyState telling to update',
    init: {
      answers: {
        'pullDesk:permissions': {
          ok: true,
          data: {
            capabilities: [],
            columns: [],
            roles: [],
            roleError: '',
            customized: false,
            updatedAt: null,
            updatedBy: null,
          },
        },
        'pullDesk:permissionMembers': {
          ok: true,
          data: {
            members: [
              {
                discordId: 'd1',
                userName: 'Evi',
                lastLogin: Math.floor(Date.now() / 1000) - 600,
                signedOut: false,
                owner: true,
              },
              {
                discordId: 'd2',
                userName: 'Puzzlebox',
                lastLogin: Math.floor(Date.now() / 1000) - 86400,
                signedOut: false,
              },
              {
                discordId: 'd3',
                userName: 'Gnomeregan Jim',
                lastLogin: Math.floor(Date.now() / 1000) - 9 * 86400,
                signedOut: true,
              },
            ],
          },
        },
        'pullDesk:liveStatus': { ok: false, error: 'Unknown API route' },
        'pullDesk:audit': { ok: false, error: 'Unknown API route' },
      },
    },
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('tab', { name: 'Ranks & permissions' }).click();
      await t.text(
        'Update the guild server to use ranks and per-person permissions.',
      );
      await t.settle(400);
    },
  },
  {
    name: 'admin-old-server-members',
    shows:
      'Admin > Members against an old guild server: the old rows with dashes, panel says to update',
    init: {
      answers: {
        'pullDesk:permissions': {
          ok: true,
          data: {
            capabilities: [],
            columns: [],
            roles: [],
            roleError: '',
            customized: false,
            updatedAt: null,
            updatedBy: null,
          },
        },
        'pullDesk:permissionMembers': {
          ok: true,
          data: {
            members: [
              {
                discordId: 'd1',
                userName: 'Evi',
                lastLogin: Math.floor(Date.now() / 1000) - 600,
                signedOut: false,
                owner: true,
              },
              {
                discordId: 'd2',
                userName: 'Puzzlebox',
                lastLogin: Math.floor(Date.now() / 1000) - 86400,
                signedOut: false,
              },
              {
                discordId: 'd3',
                userName: 'Gnomeregan Jim',
                lastLogin: Math.floor(Date.now() / 1000) - 9 * 86400,
                signedOut: true,
              },
            ],
          },
        },
        'pullDesk:liveStatus': { ok: false, error: 'Unknown API route' },
      },
    },
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('row', { name: /Puzzlebox/ }).click();
      await t.page.getByRole('dialog').waitFor();
      await t.settle(500);
    },
  },
  {
    name: 'admin-fail',
    shows:
      'Admin > Ranks: the guild server did not answer (ErrorState with Try again)',
    init: {
      answers: {
        'pullDesk:permissions': { ok: false, error: 'connect ECONNREFUSED' },
      },
    },
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('tab', { name: 'Ranks & permissions' }).click();
      await t.page.locator('[data-state="failed"]').first().waitFor();
      await t.settle(500);
    },
  },
  {
    name: 'smallest-admin-members',
    shows: 'Admin > Members at 1024x640',
    viewport: smallest,
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('row', { name: /Puzzlebox/ }).waitFor();
      await t.settle(500);
    },
  },
  {
    name: 'smallest-admin-panel',
    shows: 'Admin > Members: side panel at 1024x640',
    viewport: smallest,
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('row', { name: /Brindle:/ }).click();
      await t.page.getByRole('dialog').waitFor();
      await t.settle(500);
    },
  },
  {
    name: 'smallest-admin-ranks',
    shows: 'Admin > Ranks & permissions at 1024x640',
    viewport: smallest,
    steps: async (t) => {
      await t.nav('Admin');
      await t.page.getByRole('tab', { name: 'Ranks & permissions' }).click();
      await t.page.getByRole('table').waitFor();
      await t.settle(500);
    },
  },

  // ---- Dialogs and notices -------------------------------------------------
  {
    name: 'bug-report-dialog',
    shows: 'Bug report dialog',
    steps: async (t) => {
      await t.page.locator('svg.lucide-bug').locator('xpath=..').click();
      await t.settle();
    },
  },
  {
    name: 'bug-report-typed',
    shows: 'Bug report dialog with some text typed (Send enabled)',
    steps: async (t) => {
      await t.page.locator('svg.lucide-bug').locator('xpath=..').click();
      await t.page
        .getByRole('textbox', { name: 'What went wrong' })
        .fill('The meters page freezes when I switch nights.');
      await t.settle();
    },
  },
  {
    name: 'delete-dialog',
    shows:
      'Delete dialog for a selected raid recording (panel surface, serif title, outline Cancel, destructive Delete)',
    steps: async (t) => {
      await t.nav('Raids');
      await t.text("Ula'tek");
      await t.page.locator('tr', { hasText: "Ula'tek" }).first().click();
      await t.settle(400);
      await t.page
        .locator('svg.lucide-trash')
        .locator('xpath=..')
        .first()
        .click();
      await t.settle();
    },
  },
  {
    name: 'character-filter-dialog',
    shows:
      'Add character filter dialog (Settings > Cloud): help line instead of the (i) icon',
    steps: async (t) => {
      await t.nav('General');
      await t.page.getByRole('tab', { name: 'Cloud', exact: true }).click();
      await t.settle();
      await t.page
        .getByRole('button', { name: /Add character/i })
        .first()
        .click();
      await t.settle();
    },
  },
  {
    name: 'diagnostics-dialog',
    shows: 'Diagnostics (log files) dialog',
    steps: async (t) => {
      await t.page.locator('svg.lucide-file-text').locator('xpath=..').click();
      await t.settle();
    },
  },
  {
    name: 'update-notifier',
    shows: 'An app update downloaded: toast, and the update arrow pulsing',
    steps: async (t) => {
      await APP_READY(t);
      await t.text('update', { timeout: 10000 });
      await arrow(t, 'app');
    },
  },

  // ---- Failure variants ----------------------------------------------------
  {
    name: 'fail-signed-out',
    shows:
      'Signed out: Dashboard says to sign in; the sidebar strip says "Not signed in", details open with Sign in',
    init: {
      config: { cloudSessionToken: '', cloudDiscordName: '' },
      answers: {
        pullDesk: {
          ok: false,
          signedOut: true,
          error: 'Sign in with Discord in Cloud settings to use the pull desk.',
        },
        liveListStreams: { allowed: false, signedIn: false, streams: [] },
      },
    },
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.settle(1000);
      await strip(t, 'warn', 'Not signed in');
      await openStrip(t);
      await t.page
        .getByRole('button', { name: 'Sign in', exact: true })
        .waitFor();
    },
  },
  {
    name: 'status-offline',
    shows:
      'Strip: guild server unreachable; details with the retry countdown and Try now',
    init: {
      signIn: { state: 'offline', attempt: 2, nextRetryIn: 25000 },
    },
    steps: async (t) => {
      await strip(t, 'bad');
      await openStrip(t);
      await t.page
        .getByRole('button', { name: 'Try now', exact: false })
        .waitFor();
    },
  },
  {
    name: 'status-expired',
    shows:
      'Strip: sign-in expired; details with the server reason and Sign in again',
    init: {
      signIn: {
        state: 'expired',
        reason: 'Invalid or expired Discord session',
      },
    },
    steps: async (t) => {
      await strip(t, 'bad');
      await openStrip(t);
      await t.text('Invalid or expired Discord session');
    },
  },
  {
    name: 'status-signing-in',
    shows:
      'Strip details: Sign in again pressed, waiting for Discord with Cancel (kept after closing and reopening)',
    init: {
      signIn: {
        state: 'expired',
        reason: 'Invalid or expired Discord session',
      },
    },
    steps: async (t) => {
      // Discord never answers: the details stay on "Waiting for Discord".
      await t.page.evaluate(() =>
        window.__harness.answer(
          'signInWithDiscord',
          () => new Promise(() => {}),
        ),
      );
      await openStrip(t);
      await t.page
        .getByRole('button', { name: 'Sign in again', exact: true })
        .click();
      await t.page
        .getByRole('button', { name: 'Cancel', exact: true })
        .waitFor();
      await t.key('Escape');
      await openStrip(t);
      await t.page
        .getByRole('button', { name: 'Cancel', exact: true })
        .waitFor();
    },
  },
  {
    name: 'status-sign-in-failed',
    shows:
      'Strip details: sign-in came back with a reason (no Room Forty role)',
    init: {
      signIn: {
        state: 'expired',
        reason: 'Invalid or expired Discord session',
      },
      answers: {
        signInWithDiscord: {
          ok: false,
          reason: 'missingRole',
          message:
            'That Discord account has no Room Forty role yet. Ask an officer to give you one.',
        },
      },
    },
    steps: async (t) => {
      await openStrip(t);
      await t.page
        .getByRole('button', { name: 'Sign in again', exact: true })
        .click();
      await t.page.getByText('no Room Forty role yet').waitFor();
      await t.settle(300);
    },
  },
  {
    name: 'live-reconnecting',
    shows:
      'Sidebar Go live button after the stream dropped: Reconnecting, with the try number',
    init: {
      answers: {
        liveStreamGetState: {
          status: 'reconnecting',
          streamName: 'HarnessRaider',
          note: 'Connection dropped. Reconnecting (try 2)…',
          wasLive: true,
        },
      },
    },
    steps: async (t) => {
      await t.text('Reconnecting (try 2)');
      await t.settle(300);
    },
  },
  {
    name: 'live-gave-up',
    shows:
      'Sidebar Go live button after reconnecting gave up: the reason under the button',
    init: {
      answers: {
        liveStreamGetState: {
          status: 'error',
          streamName: 'HarnessRaider',
          error:
            'The connection to the live server dropped. Gave up after 12 tries; press Go live to try again.',
        },
      },
    },
    steps: async (t) => {
      await t.text('Gave up after 12 tries');
      await t.settle(300);
    },
  },
  {
    name: 'status-refused',
    shows: 'Strip: signed in but not allowed (role check), details open',
    init: {
      signIn: {
        state: 'refused',
        reason: 'You no longer have a Room Forty raider role.',
      },
    },
    steps: async (t) => {
      await strip(t, 'bad');
      await openStrip(t);
      await t.text('no longer have a Room Forty raider role');
    },
  },
  {
    name: 'status-upload-failed',
    shows:
      'Strip: two video uploads that failed (storage full, stalled) details with Try again and Dismiss, plus the toast',
    steps: async (t) => {
      await t.settle(500);
      await t.emit('uploadFailures', [
        {
          id: 'f2',
          path: 'D:\\Recordings\\Kith-ix 4.mp4',
          name: "Kith'ix (Heroic)",
          kind: 'stalled',
          message: 'The upload stalled. Check your connection and try again.',
          at: Date.parse('2026-10-21T22:41:00'),
        },
        {
          id: 'f1',
          path: 'D:\\Recordings\\Ula-tek 2.mp4',
          name: "Ula'tek (Mythic)",
          kind: 'full',
          message:
            "The guild's cloud storage is full (or this file is over the size limit). Ask an officer.",
          at: Date.parse('2026-10-21T22:12:00'),
        },
      ]);
      await t.emit('uploadFailed', {
        id: 'f2',
        name: "Kith'ix (Heroic)",
        message: 'The upload stalled. Check your connection and try again.',
      });
      await t.settle(400);
      await strip(t, 'bad', '2 uploads failed');
      await openStrip(t);
    },
  },
  {
    name: 'status-connecting',
    shows:
      'Checking the sign-in, before the first answer: nothing shows in the sidebar',
    init: { signIn: { state: 'connecting' } },
    steps: async (t) => {
      await noStrip(t);
    },
  },
  {
    name: 'fail-server-unreachable',
    shows: 'Guild server unreachable: every pullDesk call answers ECONNREFUSED',
    init: {
      signIn: { state: 'offline', attempt: 1, nextRetryIn: 25000 },
      answers: { pullDesk: { ok: false, error: 'connect ECONNREFUSED' } },
    },
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.settle(1000);
    },
  },
  {
    name: 'fail-server-unreachable-logs',
    shows: 'Guild server unreachable: Logs page',
    init: {
      answers: { pullDesk: { ok: false, error: 'connect ECONNREFUSED' } },
    },
    steps: async (t) => {
      await t.nav('Logs');
      await t.settle(1000);
    },
  },
  {
    name: 'fail-server-older',
    shows: 'Guild server older than the app: update card bottom right',
    init: {
      answers: {
        'pullDesk:serverHealth': {
          ok: true,
          data: { server: '1.9.100', app: '1.9.125' },
        },
      },
    },
    steps: async (t) => {
      await t.text('guild server needs an update');
      await t.text('Run update-server.cmd on the server PC');
    },
  },
  {
    name: 'fail-server-older-button',
    shows:
      'The same card for the owner when the app can update the server: the way to the Updates page',
    init: { answers: updateAnswers() },
    steps: async (t) => {
      await t.text('Update it on the Updates page');
    },
  },
  {
    name: 'fail-empty-night',
    shows: 'Dashboard with no pulls at all',
    init: {
      answers: {
        'pullDesk:list': { ok: true, data: { pulls: [] } },
        'pullDesk:nights': { ok: true, data: { nights: [] } },
      },
    },
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.settle(1000);
    },
  },
  {
    name: 'fail-no-full-log',
    shows: 'Logs for a pull whose full log was never uploaded',
    init: {
      answers: {
        'pullDesk:fullLog': {
          ok: false,
          error: 'The guild server said no (404).',
        },
      },
    },
    steps: async (t) => {
      await t.nav('Logs');
      await t.settle(1500);
    },
  },

  // ---- Small window (1100x700) --------------------------------------------
  ...[
    ['Raids', 'raids'],
    ['Dashboard', 'dashboard'],
    ['Logs', 'logs'],
    ['Top logs', 'toplogs'],
    ['General', 'settings'],
    ['Watch live', 'watch-live'],
  ].flatMap(([label, key]) => [
    {
      name: `small-${key}`,
      shows: `${label} at 1100x700`,
      viewport: small,
      steps: async (t) => {
        await t.nav(label);
        await t.settle(1200);
      },
    },
    // The other two Settings tabs, straight after the first one.
    ...(key === 'settings'
      ? [
          ['Game', 'game'],
          ['Cloud', 'cloud'],
        ].map(([tabLabel, tabKey]) => ({
          name: `small-settings-${tabKey}`,
          shows: `Settings > ${tabLabel} tab at 1100x700`,
          viewport: small,
          continue: true,
          steps: async (t) => {
            await t.page
              .getByRole('tab', { name: tabLabel, exact: true })
              .click();
            await t.settle(800);
          },
        }))
      : []),
  ]),

  // ---- Sidebar status strip: every state, wide and folded ------------------
  {
    name: 'sidebar-all-well',
    shows:
      'All well (WoW open): no strip, the arrow not pulsing, the version under the icon row',
    steps: async (t) => {
      await t.emit('updateRecStatus', 3, '');
      await noStrip(t);
      await arrow(t, 'none');
    },
  },
  {
    name: 'sidebar-all-well-folded',
    shows:
      'All well, sidebar folded: no status dot, icon column in two columns',
    continue: true,
    steps: async (t) => {
      await fold(t);
      await noStrip(t);
    },
  },
  {
    name: 'status-recording',
    shows: 'Strip while recording: REC dot, timer, saving and mic',
    steps: async (t) => {
      await record(t);
      await strip(t, 'rec', '02:1');
    },
  },
  {
    name: 'strip-recording-problem',
    shows:
      'Strip while recording with a problem beside the timer (log folder unwatched), details open with Force Stop first',
    steps: async (t) => {
      await record(t);
      await t.emit('updateCombatLoggingStatus', WATCHER_DOWN);
      await strip(t, 'rec');
      await openStrip(t);
      await t.page
        .getByRole('button', { name: 'Force Stop', exact: true })
        .waitFor();
    },
  },
  {
    name: 'strip-crash-report',
    shows: 'Strip: a crash report; details with the reason and Dismiss',
    steps: async (t) => {
      await t.page.evaluate(() =>
        window.__harness.emit('updateErrorReport', {
          date: new Date(),
          reason: 'OBS crashed: exit code 3221225477',
        }),
      );
      await strip(t, 'bad', 'Crash report');
      await openStrip(t);
      await t.page
        .getByRole('button', { name: 'Dismiss', exact: true })
        .waitFor();
    },
  },
  {
    name: 'status-not-ready',
    shows:
      'Strip: not ready, details with the recorder reason and the way to Settings',
    steps: async (t) => {
      await t.emit('updateRecStatus', 2, LOG_FOLDER_ERROR);
      await strip(t, 'bad', 'Not ready');
      await openStrip(t);
    },
  },
  {
    name: 'updates-server-behind-owner',
    shows:
      'Updates page, owner, guild server older than SERVER_CHANGED_IN: no strip, "Run update-server.cmd on the server PC"',
    init: { answers: OLD_SERVER },
    steps: async (t) => {
      await noStrip(t);
      await openUpdates(t);
      await t.text('Run update-server.cmd on the server PC');
    },
  },
  {
    name: 'updates-server-behind-raider',
    shows:
      'Updates page, raider, guild server behind: "until the guild owner updates it"',
    init: { answers: { ...OLD_SERVER, ...RAIDER_PERMS } },
    steps: async (t) => {
      await openUpdates(t);
      await t.text('until the guild owner updates it');
      if (
        await t.page
          .getByText('Run update-server.cmd', { exact: false })
          .count()
      ) {
        throw new Error('a raider sees the owner text');
      }
    },
  },
  // ---- The owner's "Update server" button, start to end (one page) -----------
  {
    name: 'updates-server-button',
    shows:
      'Updates page, owner, a newer release and the update task: "Update server to v1.9.998"',
    init: { answers: updateAnswers() },
    steps: async (t) => {
      await openUpdates(t);
      await serverCard(t, 'Update server to v1.9.998');
      if (await t.page.getByText('The guild server needs an update').count()) {
        throw new Error('the server notice shows on the Updates page');
      }
    },
  },
  {
    name: 'updates-server-dialog',
    shows:
      'Its confirm dialog with who is streaming, uploading and being analysed at that moment',
    continue: true,
    steps: async (t) => {
      const work = {
        live: ['Fixture-Aldra', 'Fixture-Bram'],
        uploads: ['Fixture-Cato (2)'],
        analyses: ['Fixture Boss pull 12'],
      };
      await t.answer('pullDesk:serverUpdateStatus', serverUpdate({ work }));
      await t.page
        .getByRole('button', { name: 'Update server to v1.9.998' })
        .click();
      await t.page.getByRole('dialog').waitFor({ timeout: 10000 });
      await t.settle(500);
    },
  },
  {
    name: 'updates-server-starting',
    shows: 'Confirmed: "Starting…"',
    continue: true,
    steps: async (t) => {
      const running = {
        startedAt: Date.now(),
        from: 'v1.9.120',
        to: 'v1.9.998',
      };
      await t.answer('pullDesk:serverUpdateStart', {
        ok: true,
        data: { now: Date.now(), running },
      });
      await t.page
        .getByRole('dialog')
        .getByRole('button', { name: 'Update server', exact: true })
        .click();
      await serverCard(t, 'Starting…');
      await t.settle(500);
    },
  },
  {
    name: 'updates-server-restarting',
    shows:
      'The server is down: "The server is restarting…", not "Not reachable"',
    continue: true,
    steps: async (t) => {
      await t.answer('pullDesk:serverHealth', {
        ok: true,
        data: { server: null, app: '1.9.998' },
      });
      await t.answer('pullDesk:serverUpdateStatus', {
        ok: false,
        error: 'connect ECONNREFUSED',
      });
      await serverCard(t, 'The server is restarting…');
    },
  },
  {
    name: 'updates-server-updated',
    shows: 'Back on the new version: "Updated to v1.9.998"',
    continue: true,
    steps: async (t) => {
      await t.answer(
        'pullDesk:serverUpdateStatus',
        serverUpdate({
          current: 'v1.9.998',
          target: null,
          result: updateResult(),
        }),
      );
      await t.answer('pullDesk:serverHealth', {
        ok: true,
        data: { server: '1.9.998', app: '1.9.998' },
      });
      await serverCard(t, 'Updated to v1.9.998');
      await t.settle(500);
    },
  },
  {
    name: 'updates-server-failed',
    shows: 'The last update was rolled back: why, and the button again',
    init: {
      answers: updateAnswers({
        result: updateResult({
          ok: false,
          reason:
            'v1.9.998 did not start properly, so the old version is back.',
        }),
      }),
    },
    steps: async (t) => {
      await openUpdates(t);
      await serverCard(t, 'so the old version is back');
    },
  },
  {
    name: 'updates-server-silent',
    shows: 'An update that never answered: check on Parsec, no button',
    init: {
      answers: updateAnswers({
        running: {
          startedAt: Date.now() - 5 * 60000,
          from: 'v1.9.120',
          to: 'v1.9.998',
        },
      }),
    },
    steps: async (t) => {
      await openUpdates(t);
      await serverCard(t, 'Check on the server with Parsec');
    },
  },
  {
    name: 'updates-server-no-task',
    shows:
      'No update task on the server PC: the instruction instead of the button',
    init: { answers: updateAnswers({ task: 'missing' }) },
    steps: async (t) => {
      await openUpdates(t);
      await serverCard(t, 'That also adds an update button here');
    },
  },
  {
    name: 'status-last-pull',
    shows:
      'Strip: last pull queued (guild server was unreachable), details open',
    init: { answers: QUEUED_PULL },
    steps: async (t) => {
      await t.emit('updateRecStatus', 3, '');
      await strip(t, 'warn', 'queued');
      await openStrip(t);
    },
  },
  {
    name: 'status-watcher-down',
    shows:
      'Strip: "Can\'t see the combat log folder", details with the folder and reason',
    steps: async (t) => {
      await t.emit('updateRecStatus', 3, '');
      await t.emit('updateCombatLoggingStatus', WATCHER_DOWN);
      await strip(t, 'warn');
      await openStrip(t);
      await t.text('ENOENT');
    },
  },
  {
    name: 'status-watcher-recovered',
    shows: 'Strip gone once the watcher is back',
    steps: async (t) => {
      await t.emit('updateRecStatus', 3, '');
      await t.emit('updateCombatLoggingStatus', WATCHER_DOWN);
      await strip(t, 'warn');
      await t.emit('updateCombatLoggingStatus', WATCHER_UP);
      await noStrip(t);
    },
  },
  {
    name: 'status-rail-watcher-down',
    shows: 'Folded sidebar: yellow strip dot, details with the warning',
    viewport: smallest,
    steps: async (t) => {
      await t.emit('updateRecStatus', 3, '');
      await t.emit('updateCombatLoggingStatus', WATCHER_DOWN);
      await strip(t, 'warn');
      await openStrip(t);
    },
  },
  {
    name: 'status-rail-ready',
    shows: 'Folded sidebar (1024x640), all well: no dot',
    viewport: smallest,
    steps: async (t) => {
      await t.emit('updateRecStatus', 3, '');
      await noStrip(t);
    },
  },
  {
    name: 'status-rail-attention',
    shows:
      'Folded sidebar: red strip dot (recorder not ready); the old server alone adds none',
    viewport: smallest,
    init: { answers: OLD_SERVER },
    steps: async (t) => {
      await t.emit('updateRecStatus', 2, 'Retail log path is not a folder');
      await strip(t, 'bad');
    },
  },
  {
    name: 'status-rail-recording',
    shows: 'Folded sidebar: recording (REC dot), details with Force Stop',
    viewport: smallest,
    steps: async (t) => {
      await t.emit('updateRecStatus', 1, '');
      await strip(t, 'rec');
      await openStrip(t);
      await t.page
        .getByRole('button', { name: 'Force Stop', exact: true })
        .waitFor();
    },
  },
  {
    name: 'status-1100-unfolded',
    shows:
      'Sidebar unfolded at 1100x700 with a problem: nav list scrolls, strip and bottom bar stay',
    viewport: small,
    steps: async (t) => {
      await unfold(t);
      await t.emit('updateRecStatus', 2, LOG_FOLDER_ERROR);
      await strip(t, 'bad');
    },
  },

  // ---- Smallest window (1024x640, the app's minimum) ----------------------
  ...[
    ['Raids', 'raids'],
    ['Dashboard', 'dashboard'],
    ['Logs', 'logs'],
    ['General', 'settings'],
  ].map(([label, key]) => ({
    name: `smallest-${key}`,
    shows: `${label} at 1024x640`,
    viewport: smallest,
    steps: async (t) => {
      await t.nav(label);
      await t.settle(1200);
    },
  })),
  // Unfolded at 1024x640: the user's own choice sticks at this width.
  ...[
    ['Raids', 'raids'],
    ['Mythic+', 'mythicplus'],
  ].map(([label, key]) => ({
    name: `smallest-unfolded-${key}`,
    shows: `${label} at 1024x640 with the sidebar unfolded`,
    viewport: smallest,
    steps: async (t) => {
      await t.page
        .locator('svg.lucide-panel-left-open')
        .locator('xpath=..')
        .click();
      await t.settle();
      await t.nav(label);
      await t.settle(1200);
    },
  })),
  {
    name: 'smallest-then-wide-raids',
    shows:
      'Raids after a narrow moment, back at 1440x900: the player is 500 again',
    viewport: smallest,
    steps: async (t) => {
      await t.nav('Raids');
      await t.settle(800);
      await t.page.setViewportSize({ width: 1440, height: 900 });
      await t.settle(1200);
    },
  },
  {
    name: 'dash-night-upload',
    shows: 'Dashboard > Night summary with "Upload from combat log" opened',
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.click('Night summary');
      await t.click('Upload from combat log');
      await t.settle(1000);
    },
  },
  {
    name: 'dash-night-import',
    shows: 'Dashboard > Night summary with "Import from Warcraft Logs" opened',
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.click('Night summary');
      await t.click('Import from Warcraft Logs');
      await t.settle(1000);
    },
  },
  {
    name: 'dash-night-avoidable',
    shows:
      'Dashboard > Night summary scrolled to the "Avoidable damage" panel (empty state: the harness data has no avoidable hits)',
    steps: async (t) => {
      await t.nav('Dashboard');
      await t.click('Night summary');
      await t.page
        .getByText('Avoidable damage', { exact: true })
        .first()
        .scrollIntoViewIfNeeded({ timeout: 20000 });
      await t.settle(500);
    },
  },

  // --- wave 1b: home ---
  ...(() => {
    // Until the sidebar's start page change lands the app opens on the
    // recordings: set the page the window "was on" and reload.
    const openHome = async (t) => {
      await t.page.evaluate(() => sessionStorage.setItem('rf-page', 'Home'));
      await t.page.reload();
      await t.page
        .getByRole('main', { name: 'Home' })
        .waitFor({ timeout: 20000 });
      await t.text('Last raid night');
      await t.settle(600);
    };
    const as = { config: { cloudDiscordName: 'Puzzlebox' } };
    const health = (server) => ({ ok: true, data: { server, app: '1.9.178' } });
    const raider = {
      ok: true,
      data: {
        owner: false,
        viewAs: null,
        roles: ['raider'],
        can: { analysisView: false, liveWatch: true },
      },
    };
    return [
      {
        name: 'home',
        shows: 'Home at 1440x900: header, chips, cards (seeded nights)',
        init: {
          ...as,
          answers: { 'pullDesk:serverHealth': health('1.9.178') },
        },
        steps: async (t) => {
          await t.emit('updateRecStatus', 3, '');
          await openHome(t);
        },
      },
      {
        name: 'home-dashboard',
        shows:
          'The Dashboard (Pulls tab) after Home: same night, to compare its pull count with the Last raid night card',
        continue: true,
        steps: async (t) => {
          await t.nav('Dashboard');
          await t.settle(800);
        },
      },
      {
        name: 'home-small',
        shows: 'Home at 1024x640',
        viewport: smallest,
        init: {
          ...as,
          answers: { 'pullDesk:serverHealth': health('1.9.178') },
        },
        steps: async (t) => {
          await t.emit('updateRecStatus', 3, '');
          await openHome(t);
        },
      },
      {
        name: 'home-raider',
        shows:
          'Home for someone without Dashboard access: no night or boss cards',
        init: {
          ...as,
          answers: {
            'pullDesk:permissionsMe': raider,
            'pullDesk:serverHealth': health('1.9.178'),
          },
        },
        steps: async (t) => {
          await t.page.evaluate(() =>
            sessionStorage.setItem('rf-page', 'Home'),
          );
          await t.page.reload();
          await t.text('Recordings');
          await t.settle(600);
        },
      },
      {
        name: 'home-attention',
        shows: 'Home with the guild server behind and the recorder not ready',
        init: {
          ...as,
          answers: { 'pullDesk:serverHealth': health('1.9.120') },
        },
        steps: async (t) => {
          await openHome(t);
          await t.emit(
            'updateRecStatus',
            2,
            'Retail log path is not a folder: D:\\World of Warcraft\\_retail_\\Logs',
          );
          await t.text('Not ready');
          await t.text('needs an update');
        },
      },
      {
        name: 'home-empty',
        shows: 'Home for a fresh guild: no raid nights',
        init: {
          ...as,
          answers: {
            'pullDesk:nights': { ok: true, data: { nights: [] } },
            'pullDesk:list': { ok: true, data: { pulls: [] } },
            'pullDesk:serverHealth': health('1.9.178'),
          },
        },
        steps: async (t) => {
          await t.page.evaluate(() =>
            sessionStorage.setItem('rf-page', 'Home'),
          );
          await t.page.reload();
          await t.text('No raid nights yet');
          await t.settle(600);
        },
      },
      {
        name: 'home-old-server',
        shows: 'Home on an old guild server: the characters card is hidden',
        init: {
          ...as,
          answers: {
            // What main says for a real 1.9.158-1.9.177 server's 404 Unknown API route.
            'pullDesk:members': {
              ok: false,
              error: 'The pull desk is not set up on the guild server yet.',
            },
            'pullDesk:serverHealth': health('1.9.170'),
          },
        },
        steps: async (t) => {
          await openHome(t);
        },
      },
    ];
  })(),

  // --- wave 1b: palette ---
  {
    name: 'palette-open',
    shows:
      'Ctrl+K on the page: empty query lists recently opened items, then the pages',
    steps: async (t) => {
      await t.page.evaluate(() =>
        localStorage.setItem(
          'rf-palette-recent',
          JSON.stringify(['page:logs', 'settings:game', 'page:toplogs']),
        ),
      );
      await openPalette(t);
      await t.text('Recently opened');
      await t.settle(300);
    },
  },
  {
    name: 'palette-kith',
    shows:
      "Ctrl+K, type 'kith': the boss's pulls, top logs and last pull, matched text in brass",
    steps: async (t) => {
      await openPalette(t);
      await t.page.keyboard.type('kith');
      await t.text('top logs');
      await t.settle(300);
    },
  },
  {
    name: 'palette-settings',
    shows: "'combat log': Settings > Game, with the matching keyword shown",
    steps: async (t) => {
      await openPalette(t);
      await t.page.keyboard.type('combat log');
      await t.text('Settings › Game');
      await t.settle(300);
    },
  },
  {
    name: 'palette-none',
    shows: "'zzz': the no-matches message",
    steps: async (t) => {
      await openPalette(t);
      await t.page.keyboard.type('zzz');
      await t.text('No matches for');
      await t.settle(300);
    },
  },
  {
    name: 'palette-raider',
    shows:
      'A raider without analysisView: no Dashboard, Logs, Top logs or bosses in the palette',
    init: {
      answers: {
        'pullDesk:permissionsMe': {
          ok: true,
          data: {
            owner: false,
            viewAs: null,
            roles: [],
            can: { analysisView: false },
          },
        },
      },
    },
    steps: async (t) => {
      await openPalette(t);
      await t.page.waitForTimeout(800);
      const dialog = t.page.getByRole('dialog', { name: 'Search or jump to' });
      for (const name of ['Dashboard', 'Logs', 'Top logs', 'Admin']) {
        if (
          await dialog
            .getByRole('option')
            .filter({ hasText: new RegExp(`^${name}`) })
            .count()
        )
          throw new Error(`${name} is offered`);
      }
      const box = t.page.getByRole('combobox', { name: 'Search or jump to' });
      await box.fill('kith');
      await t.text('No matches for');
      await box.fill('');
      await t.text('Pages');
      await t.settle(300);
    },
  },
  {
    name: 'palette-target-toplogs',
    shows:
      "Keyboard path: Ctrl+K, 'kith', ArrowDown, Enter on the boss's top logs: Top logs opens at that boss",
    steps: async (t) => {
      await openPalette(t);
      await t.page.keyboard.type('kith');
      await t.text('top logs');
      await t.page.keyboard.press('ArrowDown');
      const picked = await t.page
        .getByRole('option', { selected: true })
        .first()
        .innerText();
      if (!/top logs/i.test(picked))
        throw new Error(`ArrowDown landed on: ${picked}`);
      await t.page.keyboard.press('Enter');
      await t.page
        .getByRole('option', { name: "Kith'ix", selected: true })
        .waitFor({ timeout: 20000 });
      await t.settle(800);
    },
  },
  {
    name: 'palette-target-dashboard',
    shows:
      "'kith pull' Enter: the Dashboard at the night of the boss's newest pull, that pull selected",
    steps: async (t) => {
      await openPalette(t);
      await t.page.keyboard.type('kith pull');
      await t.text('Dashboard ·');
      await t.page.keyboard.press('Enter');
      await t.text("Kith'ix", { exact: false });
      await t.settle(1500);
    },
  },
  {
    name: 'palette-target-settings',
    shows: "'combat' Enter: Settings opens on the Game tab",
    steps: async (t) => {
      await openPalette(t);
      await t.page.keyboard.type('combat');
      await t.text('Settings › Game');
      await t.page.keyboard.press('Enter');
      await t.page
        .getByRole('tab', { name: 'Game', selected: true })
        .waitFor({ timeout: 20000 });
      await t.settle(600);
    },
  },
  {
    name: 'palette-newtab',
    shows:
      "Ctrl+Enter on 'clips': opens in a new tab (tab strip shows two tabs)",
    steps: async (t) => {
      await openPalette(t);
      await t.page.keyboard.type('clips');
      await t.page.keyboard.press('Control+Enter');
      await t.page
        .getByRole('dialog', { name: 'Search or jump to' })
        .waitFor({ state: 'hidden', timeout: 5000 });
      await t.settle(800);
    },
  },
  {
    name: 'palette-escape',
    shows:
      'Esc closes the palette and focus goes back to the button that had it',
    steps: async (t) => {
      const raids = t.page
        .locator('[data-sidebar]')
        .first()
        .getByRole('button', { name: /^Raids/ })
        .first();
      await raids.focus();
      const before = await t.page.evaluate(
        () => document.activeElement?.textContent ?? '',
      );
      if (!/^Raids/.test(before))
        throw new Error(`could not focus Raids: ${before.slice(0, 40)}`);
      await openPalette(t);
      await t.page.keyboard.press('Escape');
      await t.page
        .getByRole('dialog', { name: 'Search or jump to' })
        .waitFor({ state: 'hidden', timeout: 5000 });
      const back = await t.page.evaluate(
        () => document.activeElement?.textContent ?? '',
      );
      if (!/^Raids/.test(back))
        throw new Error(`focus went to: ${back.slice(0, 40)}`);
      await t.settle(300);
    },
  },
  {
    name: 'palette-keys-stay',
    shows:
      'Raids: arrows and Ctrl+A typed in the palette do not move the recording selection behind it',
    steps: async (t) => {
      await t.nav('Raids');
      await t.settle(500);
      const row = t.page.locator('tbody tr').first();
      await row.click();
      const selected = () =>
        t.page
          .locator(
            'tbody tr[aria-selected="true"], tbody tr[data-state="selected"]',
          )
          .evaluateAll((r) => r.map((x) => x.textContent));
      const before = JSON.stringify(await selected());
      await openPalette(t);
      await t.page.keyboard.type('ab');
      await t.page.keyboard.press('ArrowDown');
      await t.page.keyboard.press('ArrowDown');
      await t.page.keyboard.press('Control+a');
      const typed = await t.page.evaluate(() => {
        const i = document.activeElement;
        return { s: i.selectionStart, e: i.selectionEnd, n: i.value.length };
      });
      if (typed.s !== 0 || typed.e !== typed.n || typed.n === 0)
        throw new Error(
          `Ctrl+A did not select the text: ${JSON.stringify(typed)}`,
        );
      await t.page.keyboard.press('Escape');
      await t.page.waitForTimeout(300);
      const after = JSON.stringify(await selected());
      if (before === '[]')
        throw new Error('no recording was selected to begin with');
      if (before !== after)
        throw new Error(`selection moved: ${before} -> ${after}`);
    },
  },
  {
    name: 'palette-small',
    shows: 'The palette at 1024x640 with a query',
    viewport: smallest,
    steps: async (t) => {
      await openPalette(t);
      await t.page.keyboard.type('l');
      await t.settle(500);
    },
  },

  // --- wave 1b: sidebar ---
  {
    name: 'sidebar-a-full',
    shows:
      'Layout A sidebar at 1440x900: search box, Home, Review/Media groups, Raids current (a static page, so the shot is repeatable), Dashboard "2 new" (the badge hides while the Dashboard itself is open), Go live and icon row pinned at the bottom (no strip: all well)',
    init: {
      answers: {
        'pullDesk:list': {
          ok: true,
          data: {
            pulls: [
              { id: 'n1', createdAt: 4102444800000 },
              { id: 'n2', createdAt: 4102444800000 },
            ],
          },
        },
      },
    },
    steps: async (t) => {
      await t.page.evaluate(() =>
        localStorage.setItem('rf-dashboard-seen', '1000'),
      );
      await t.emit('updateRecStatus', 3, '');
      await t.emit('pullDeskUpdated');
      await t.text('2 new');
      await t.nav('Raids');
      await t.text("Ula'tek");
      await t.settle(600);
    },
  },
  {
    name: 'sidebar-a-small',
    shows:
      'Layout A sidebar at 1024x640 unfolded: the list scrolls (scrolled to the end) between the search box and the pinned bottom block',
    viewport: smallest,
    steps: async (t) => {
      await t.page
        .locator('svg.lucide-panel-left-open')
        .locator('xpath=..')
        .click();
      await t.settle();
      await t.page.evaluate(() => {
        const vp = document.querySelector(
          '[data-sidebar] [data-radix-scroll-area-viewport]',
        );
        if (vp) vp.scrollTop = vp.scrollHeight;
      });
      await t.settle(400);
    },
  },
  {
    name: 'sidebar-a-rail',
    shows:
      'Layout A folded rail: search icon, Home, group dividers, a brass dot on Dashboard and a green one on Watch live, icon column',
    init: {
      answers: {
        'pullDesk:list': {
          ok: true,
          data: { pulls: [{ id: 'n1', createdAt: 4102444800000 }] },
        },
      },
    },
    steps: async (t) => {
      await t.page.evaluate(() =>
        localStorage.setItem('rf-dashboard-seen', '1000'),
      );
      await t.page
        .locator('svg.lucide-panel-left-close')
        .locator('xpath=..')
        .click();
      await t.emit('pullDeskUpdated');
      await t.settle(900);
    },
  },
  {
    name: 'sidebar-a-raider',
    shows:
      'A member without analysisView: no Review group; Home and Media only',
    init: {
      answers: {
        'pullDesk:permissionsMe': {
          ok: true,
          data: {
            owner: false,
            viewAs: null,
            roles: ['raider'],
            can: { analysisView: false, liveWatch: true },
          },
        },
      },
    },
    steps: async (t) => {
      await t.gone('Top logs');
      await t.settle(500);
    },
  },
  {
    name: 'sidebar-a-status-details',
    shows:
      'Layout A: the strip details open to the right, bottom-aligned, not off-screen',
    steps: async (t) => {
      await t.emit('updateRecStatus', 3, '');
      await t.emit('updateCombatLoggingStatus', WATCHER_DOWN);
      await strip(t, 'warn');
      await openStrip(t);
    },
  },
  {
    name: 'sidebar-a-folded-groups',
    shows: 'Layout A: the Review group folded (chevron), Media still open',
    steps: async (t) => {
      await t.page.getByRole('button', { name: 'Review', exact: true }).click();
      await t.settle(500);
    },
  },
];

// --- wave 2a: server-small ---
scenes.push({
  name: 'home-characters-me',
  shows:
    'Home on a 1.9.180 server: Your characters comes from /members/me (a character the display name could not find; the member list answer is empty)',
  init: {
    config: { cloudDiscordName: 'Puzzlebox' },
    answers: {
      'pullDesk:serverHealth': {
        ok: true,
        data: { server: '1.9.180', app: '1.9.180' },
      },
      'pullDesk:members': { ok: true, data: { members: [] } },
      'pullDesk:membersMe': {
        ok: true,
        data: {
          discordId: 'd2',
          userName: 'Puzzlebox',
          buckets: ['raider'],
          characters: [
            {
              key: 'mirrorbox-zuljin',
              guid: 'Player-3676-0A1B2C3D',
              name: 'Mirrorbox',
              realm: "Zul'jin",
              region: 'us',
              source: 'auto',
              addedAt: 1760000000000,
              addedBy: null,
            },
          ],
        },
      },
    },
  },
  steps: async (t) => {
    await t.page.evaluate(() => sessionStorage.setItem('rf-page', 'Home'));
    await t.page.reload();
    await t.page
      .getByRole('main', { name: 'Home' })
      .waitFor({ timeout: 20000 });
    await t.text('Mirrorbox');
    await t.settle(600);
  },
});

// --- wave 1b: palette (helper for the scenes above; used at run time only) ---
async function openPalette(t) {
  await t.page.keyboard.press('Control+k');
  await t.page
    .getByRole('combobox', { name: 'Search or jump to' })
    .waitFor({ timeout: 10000 });
  await t.settle(300);
}

// --- wave 2b: cooldown plans -------------------------------------------------
// The planner needs a boss with a kill's full log (a saved timeline): the
// seeded logs from --shift-dates give one (see the README). `seedPlan`
// writes a plan straight through the doc API, as an officer would.

/** The first boss the planner offers with a timeline, or throws. */
export async function planBoss(t) {
  const r = await t.ipc({ action: 'planBosses' });
  const bosses = r?.ok ? r.data.bosses : [];
  const boss = bosses.find((b) => b.hasTimeline) ?? null;
  if (!boss)
    throw new Error(
      `harness: no boss with a kill's full log among ${bosses.length} (seed with --shift-dates)`,
    );
  return boss;
}

/** This raid week, as the app's weekOf works it out. */
export function planWeek(ms = Date.now()) {
  const shifted = new Date(ms - 15 * 3600000);
  const back = (shifted.getUTCDay() - 2 + 7) % 7;
  const d = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ) -
      back * 86400000,
  );
  return d.toISOString().slice(0, 10);
}

/** Apply ops to this week's plan for `boss` (one batch of at most 200). */
export async function seedPlan(t, boss, ops) {
  const id = `${boss.encounterId}-${boss.difficultyId}-${planWeek()}`;
  const doc = await t.ipc({ action: 'docGet', type: 'plan', id });
  const r = await t.ipc({
    action: 'docOps',
    type: 'plan',
    id,
    opId: `seed-${Date.now()}-${Math.random()}`,
    baseVersion: doc?.data?.version ?? 0,
    ops,
  });
  if (!r?.ok) throw new Error(`harness: seeding the plan failed: ${r?.error}`);
  return id;
}

/** A small plan: two healers and a tank, a few cooldowns, a note. */
export const SAMPLE_PLAN_OPS = [
  {
    op: 'set',
    path: ['rows', 'rtank0001'],
    value: {
      name: 'Evipaladin',
      realm: "Zul'jin",
      class: 'PALADIN',
      spec: '66',
      order: 1,
      inactive: false,
    },
  },
  {
    op: 'set',
    path: ['rows', 'rheal0001'],
    value: {
      name: 'Puzzlebox',
      realm: "Zul'jin",
      class: 'SHAMAN',
      spec: '264',
      order: 1,
      inactive: false,
    },
  },
  {
    op: 'set',
    path: ['rows', 'rheal0002'],
    value: {
      name: 'Shadeaux',
      realm: "Zul'jin",
      class: 'PRIEST',
      spec: '257',
      order: 2,
      inactive: false,
    },
  },
  {
    op: 'set',
    path: ['cds', 'cseed0001'],
    value: { row: 'rheal0001', spellId: 108280, t: 40 },
  },
  {
    op: 'set',
    path: ['cds', 'cseed0002'],
    value: { row: 'rheal0001', spellId: 98008, t: 95 },
  },
  {
    op: 'set',
    path: ['cds', 'cseed0003'],
    value: { row: 'rheal0001', spellId: 108280, t: 120 },
  },
  {
    op: 'set',
    path: ['cds', 'cseed0004'],
    value: { row: 'rheal0002', spellId: 64843, t: 70 },
  },
  {
    op: 'set',
    path: ['notes', 'nseed0001'],
    value: { t: 30, text: 'Stack in the middle' },
  },
];

/** Open the planner on a boss (page target) and wait for it to settle. */
export async function openPlans(t, boss, view = 'timeline') {
  await t.page.evaluate(
    ([b, v]) => {
      localStorage.setItem(
        'rf-plans-boss',
        `${b.encounterId}-${b.difficultyId}`,
      );
      localStorage.setItem('rf-plans-view', v);
      sessionStorage.setItem('rf-page', 'Plans');
    },
    [boss, view],
  );
  await t.page.reload();
  await t.page
    .getByRole('main', { name: 'Cooldown plans' })
    .waitFor({ timeout: 20000 });
  await t.settle(800);
}

scenes.push(
  {
    name: 'plans-start',
    shows:
      'Cooldown plans on a boss with no plan this week: officers see Start',
    steps: async (t) => {
      const boss = await planBoss(t);
      await openPlans(t, boss);
      await t.text('Start empty');
    },
  },
  {
    name: 'plans-seeded',
    shows: 'Cooldown plans with a small seeded plan (the Timeline view)',
    steps: async (t) => {
      const boss = await planBoss(t);
      await seedPlan(t, boss, SAMPLE_PLAN_OPS);
      await openPlans(t, boss);
      await t.page.getByTestId('plan-sync').waitFor({ timeout: 20000 });
    },
  },
);

// --- guild aura sounds ---------------------------------------------------------
// The debuffs come from the seeded full logs; the rules are written through
// the doc API, as an officer would.
async function openAuras(t, { glow = false } = {}) {
  const bosses = (await t.ipc({ action: 'planBosses' }))?.data?.bosses ?? [];
  let boss = null;
  let debuffs = [];
  for (const b of bosses) {
    const r = await t.ipc({
      action: 'planDebuffs',
      encounterId: b.encounterId,
      difficultyId: b.difficultyId,
    });
    if ((r?.data?.debuffs?.length ?? 0) > debuffs.length)
      [boss, debuffs] = [b, r.data.debuffs];
  }
  if (!boss) throw new Error('harness: no boss with debuffs seen');
  const id = String(boss.encounterId);
  const doc = await t.ipc({ action: 'docGet', type: 'auras', id });
  const rule = (d, extra) => ({
    spellId: d.id,
    name: d.name,
    on: 'gain',
    unit: 'me',
    sound: 'Target -Toolkit',
    ...extra,
  });
  // Only a picture: its own section, and gone again for the other scenes.
  const { sound, ...glowing } = rule(debuffs[2] ?? debuffs[0], {
    unit: 'raid',
    who: ['healer'],
    show: { as: 'glow' },
    look: { maxDur: 10, dispel: 'Magic' },
  });
  const r = await t.ipc({
    action: 'docOps',
    type: 'auras',
    id,
    opId: `seed-${Date.now()}`,
    baseVersion: doc?.data?.version ?? 0,
    ops: [
      {
        op: 'set',
        path: ['rules', 'uharness0001'],
        value: rule(debuffs[0], {}),
      },
      {
        op: 'set',
        path: ['rules', 'uharness0002'],
        value: rule(debuffs[1] ?? debuffs[0], {
          on: 'stack',
          unit: 'raid',
          who: ['healer', 'class:PALADIN'],
          diffs: [15, 16],
          sound: 'Ready Check',
        }),
      },
      glow
        ? { op: 'set', path: ['pictures', 'uharness0003'], value: glowing }
        : { op: 'del', path: ['pictures', 'uharness0003'] },
    ],
  });
  if (!r?.ok)
    throw new Error(`harness: seeding the aura sounds failed: ${r?.error}`);
  await openPlans(t, boss, 'auras');
  await t.page
    .getByRole('list', { name: 'Debuffs from our pulls' })
    .waitFor({ timeout: 20000 });
  await t.settle(1500);
}

scenes.push(
  {
    name: 'plans-auras',
    shows:
      'Cooldown plans, Aura sounds: a few rules of a boss and the debuffs seen in its pulls',
    steps: openAuras,
  },
  {
    name: 'plans-auras-picker',
    shows: 'Aura sounds with the sound picker of the second rule open',
    steps: async (t) => {
      await openAuras(t);
      await t.page
        .getByRole('button', { name: 'Sound: Target -Toolkit' })
        .click();
      await t.page.getByRole('dialog', { name: 'Pick a sound' }).waitFor();
      await t.settle(600);
    },
  },
  {
    name: 'plans-auras-picture',
    shows:
      'Aura sounds: a sound with big text, and only a glow, each with the debuffs it also shows for',
    steps: async (t) => {
      await openAuras(t, { glow: true });
      const card = t.page
        .getByRole('button', { name: 'Sound: Target -Toolkit' })
        .locator('xpath=ancestor::li');
      await card
        .getByRole('combobox', { name: 'Picture' })
        .selectOption('text');
      await t.page.getByTestId('mix-ups').nth(1).waitFor();
      await card.scrollIntoViewIfNeeded();
      await t.settle(800);
    },
  },
);

// --- wave 2b: grid ------------------------------------------------------------
// The grid and the roster dialog. The seeded plan has a tank and two healers;
// Puzzlebox's row is rheal0001.

// The seeded kill is a short excerpt with no boss casts, so the grid's
// columns come from a made-up timeline in the real answer's shape
// (GET /plans/timeline: { timeline, pull, pulls }).
const GRID_TIMELINE = {
  v: 1,
  pullId: 'harness-pull',
  encounterId: 0,
  difficultyId: 16,
  duration: 330,
  phases: [
    { n: 1, t: 0, label: 'Phase 1' },
    { n: 2, t: 180, label: 'Phase 2' },
  ],
  casts: [
    [20, 1001],
    [21.5, 1001],
    [50, 1002],
    [65, 1001],
    [110, 1001],
    [140, 1002],
    [155, 1003],
    [200, 1001],
    [230, 1002],
    [245, 1001],
    [290, 1001],
    [320, 1002],
  ].map(([t, spellId]) => ({ t, spellId, kind: 'cast', npcId: 5000 })),
  abilities: {
    1001: { name: 'Void Eruption', npcId: 5000, count: 7 },
    1002: { name: 'Gathering Darkness', npcId: 5000, count: 3 },
    1003: { name: 'Shifting Ground', npcId: 5000, count: 1 },
  },
  npcs: { 5000: { name: "Kith'ix" } },
};
const GRID_PULL = {
  id: 'harness-pull',
  startedAt: Date.now() - 86400000,
  night: '2026-11-30',
  result: 'kill',
  duration: 330,
  hasTimeline: true,
};
const GRID_ANSWERS = {
  'pullDesk:planTimeline': {
    ok: true,
    data: { timeline: GRID_TIMELINE, pull: GRID_PULL, pulls: [GRID_PULL] },
  },
};
const GRID_PLAN_OPS = [
  ...SAMPLE_PLAN_OPS,
  { op: 'set', path: ['abilities', '1001'], value: { kind: 'raid' } },
  { op: 'set', path: ['abilities', '1002'], value: { kind: 'soak' } },
  { op: 'set', path: ['abilities', '1003'], value: { kind: 'move' } },
];
const gridPlanDoc = async (t, boss) => {
  const id = `${boss.encounterId}-${boss.difficultyId}-${planWeek()}`;
  const r = await t.ipc({ action: 'docGet', type: 'plan', id });
  return r?.data?.data;
};
const gridCds = (plan, row) =>
  Object.values(plan?.cds ?? {}).filter((cd) => cd.row === row);

scenes.push(
  {
    name: 'plans-grid',
    init: { answers: GRID_ANSWERS },
    shows:
      'Cooldown plans, Grid view: seeded plan, boss casts across, raiders down, coverage row',
    steps: async (t) => {
      const boss = await planBoss(t);
      await seedPlan(t, boss, GRID_PLAN_OPS);
      await openPlans(t, boss, 'grid');
      await t.text('Coverage');
    },
  },
  {
    name: 'plans-grid-stamp',
    init: { answers: GRID_ANSWERS },
    shows:
      'Grid stamp mode: Healing Tide Totem stamped into two cells of Puzzlebox',
    steps: async (t) => {
      const boss = await planBoss(t);
      await seedPlan(t, boss, GRID_PLAN_OPS);
      await openPlans(t, boss, 'grid');
      await t.page
        .getByRole('button', { name: 'Puzzlebox', exact: false })
        .first()
        .click();
      await t.page
        .getByRole('button', { name: /Healing Tide Totem/ })
        .first()
        .click();
      await t.text('Stamping Healing Tide Totem for Puzzlebox');
      const before = gridCds(await gridPlanDoc(t, boss), 'rheal0001').length;
      const empty = t.page.locator(
        '[data-cell^="rheal0001:"]:not(:has([data-cd]))',
      );
      await empty.first().click();
      await t.settle(600);
      await empty.last().click();
      await t.settle(1500);
      const after = gridCds(await gridPlanDoc(t, boss), 'rheal0001');
      if (after.length !== before + 2 || !after.every((cd) => cd.t >= 0))
        throw new Error(
          `stamp: expected ${before + 2} cds on Puzzlebox, got ${after.length}`,
        );
      if (!after.some((cd) => cd.anchor))
        throw new Error('stamp: placed cds have no anchor');
    },
  },
  {
    name: 'plans-grid-drag',
    init: { answers: GRID_ANSWERS },
    shows: 'Grid: a spell dragged from the palette into a cell',
    steps: async (t) => {
      const boss = await planBoss(t);
      await seedPlan(t, boss, GRID_PLAN_OPS);
      await openPlans(t, boss, 'grid');
      await t.page
        .getByRole('button', { name: 'Shadeaux', exact: false })
        .first()
        .click();
      const before = gridCds(await gridPlanDoc(t, boss), 'rheal0002').length;
      await t.page
        .getByRole('button', { name: /Power Word: Barrier|Divine Hymn/ })
        .first()
        .dragTo(
          t.page
            .locator('[data-cell^="rheal0002:"]:not(:has([data-cd]))')
            .nth(2),
        );
      await t.settle(1500);
      const after = gridCds(await gridPlanDoc(t, boss), 'rheal0002');
      if (after.length !== before + 1)
        throw new Error(
          `drag: expected ${before + 1} cds on Shadeaux, got ${after.length}`,
        );
    },
  },
  {
    name: 'plans-grid-raider',
    shows:
      'Grid for a raider whose character is Puzzlebox: only that row has "+" and the palette lists only that raider',
    init: {
      config: { cloudDiscordName: 'Puzzlebox' },
      answers: {
        ...GRID_ANSWERS,
        'pullDesk:permissionsMe': {
          ok: true,
          data: {
            owner: false,
            viewAs: null,
            roles: ['raider'],
            can: { planView: true, planEditAll: false, planEditOwn: true },
          },
        },
        'pullDesk:membersMe': {
          ok: true,
          data: {
            discordId: 'd2',
            userName: 'Puzzlebox',
            buckets: ['raider'],
            characters: [
              {
                key: 'puzzlebox-zuljin',
                guid: 'Player-1-0A',
                name: 'Puzzlebox',
                realm: "Zul'jin",
                region: 'us',
                source: 'auto',
                addedAt: 1760000000000,
                addedBy: null,
              },
            ],
          },
        },
      },
    },
    steps: async (t) => {
      const boss = await planBoss(t);
      await seedPlan(t, boss, GRID_PLAN_OPS);
      await openPlans(t, boss, 'grid');
      await t.text('Coverage');
      const plus = await t.page
        .getByRole('button', { name: /^Add a spell for/ })
        .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      if (!plus.length || !plus.every((l) => l.includes('Puzzlebox')))
        throw new Error(
          `raider: "+" buttons for others: ${plus.filter((l) => !l.includes('Puzzlebox')).length} of ${plus.length}`,
        );
      if (await t.page.getByRole('button', { name: 'Edit roster' }).count())
        throw new Error('raider: sees Edit roster');
      await t.page.locator('[data-cell="rheal0001:2"]').hover();
      await t.settle(300);
    },
  },
  {
    name: 'plans-grid-small',
    shows: 'Grid at 1024x640',
    viewport: smallest,
    init: { answers: GRID_ANSWERS },
    steps: async (t) => {
      const boss = await planBoss(t);
      await seedPlan(t, boss, GRID_PLAN_OPS);
      await openPlans(t, boss, 'grid');
      await t.text('Coverage');
    },
  },
  {
    name: 'plans-roster',
    init: { answers: GRID_ANSWERS },
    shows: 'Edit roster dialog with the seeded raiders',
    steps: async (t) => {
      const boss = await planBoss(t);
      await seedPlan(t, boss, GRID_PLAN_OPS);
      await openPlans(t, boss, 'grid');
      await t.page.getByRole('button', { name: 'Edit roster' }).click();
      await t.text('Add by hand');
      await t.settle(1200);
    },
  },
  {
    name: 'plans-roster-add',
    init: { answers: GRID_ANSWERS },
    shows: 'Roster: a raider added by hand (verified through the doc)',
    steps: async (t) => {
      const boss = await planBoss(t);
      await seedPlan(t, boss, GRID_PLAN_OPS);
      await openPlans(t, boss, 'grid');
      await t.page.getByRole('button', { name: 'Edit roster' }).click();
      await t.text('Add by hand');
      await t.page.getByLabel('Name', { exact: true }).fill('Handmade');
      await t.page.getByLabel('Class', { exact: true }).selectOption('MAGE');
      await t.page
        .getByLabel('Spec', { exact: true })
        .selectOption({ label: 'Frost' });
      await t.page.getByRole('button', { name: 'Add', exact: true }).click();
      await t.settle(1500);
      const plan = await gridPlanDoc(t, boss);
      const row = Object.values(plan?.rows ?? {}).find(
        (r) => r.name === 'Handmade',
      );
      if (!row || row.class !== 'MAGE' || !row.spec)
        throw new Error(`roster add: row is ${JSON.stringify(row)}`);
      await t.text('Handmade');
    },
  },
);

// --- 6.7: items and the glow grid --------------------------------------------
// The harness's server has no Blizzard keys, so item answers are made up
// (icon null: icons are blank offline). The potion's use spell is a
// placeholder number; the real one comes from Blizzard.
const itemAnswer = (name, useSpellId) => ({
  name,
  icon: null,
  quality: 'COMMON',
  useSpellId,
});
const ITEM_ANSWERS = {
  ...GRID_ANSWERS,
  'pullDesk:planItems': {
    ok: true,
    data: {
      pending: 0,
      items: {
        5512: itemAnswer('Healthstone', 6262),
        241304: itemAnswer('Silvermoon Health Potion', 9000001),
      },
    },
  },
  'pullDesk:planRoster': {
    ok: true,
    data: {
      players: [
        {
          name: 'Fixturemage',
          realm: "Zul'jin",
          class: 'MAGE',
          specId: 64,
          pulls: 3,
          lastSeenAt: 1,
          member: null,
        },
      ],
    },
  },
};
const ITEM_OPS = [
  ...GRID_PLAN_OPS,
  {
    op: 'set',
    path: ['cds', 'citem0001'],
    value: { row: 'rheal0001', spellId: 6262, itemId: 5512, t: 65 },
  },
  {
    op: 'set',
    path: ['cds', 'citem0002'],
    value: { row: 'rheal0002', spellId: 9000001, itemId: 241304, t: 140 },
  },
];
scenes.push(
  {
    name: 'plans-items',
    shows:
      'Timeline: a healthstone and a health potion placed, in their own item lanes, with "Add an item" under each raider',
    init: { answers: ITEM_ANSWERS },
    steps: async (t) => {
      const boss = await planBoss(t);
      await seedPlan(t, boss, ITEM_OPS);
      await openPlans(t, boss, 'timeline');
      await t.page
        .getByRole('button', { name: /^Healthstone at 1:05/ })
        .waitFor({ timeout: 20000 });
      await t.page
        .locator('[data-row="rheal0002"]')
        .evaluate((el) => el.scrollIntoView({ block: 'end' }));
      await t.settle(600);
    },
  },
  {
    name: 'plans-items-picker',
    continue: true,
    shows:
      'Timeline: the item picker open, a typed ID that Blizzard does not know',
    steps: async (t) => {
      await t.page
        .getByRole('button', { name: 'Add an item for Shadeaux' })
        .click();
      await t.page
        .getByRole('group', { name: 'Healing' })
        .waitFor({ timeout: 5000 });
      await t.page.getByLabel('Item ID').fill('123');
      await t.text('No such item');
    },
  },
  {
    name: 'plans-items-grid',
    continue: true,
    shows:
      "Grid: the same healthstone and potion as chips, and the palette's Items group",
    steps: async (t) => {
      const boss = await planBoss(t);
      await openPlans(t, boss, 'grid');
      await t.text('Coverage');
      await t.page
        .getByRole('button', { name: /^Healthstone for Puzzlebox/ })
        .waitFor({ timeout: 5000 });
      await t.page
        .getByRole('complementary', { name: 'Spells to place' })
        .getByRole('button', { name: /^Puzzlebox/ })
        .click();
      await t.page
        .getByRole('group', { name: 'Items' })
        .scrollIntoViewIfNeeded();
      await t.settle(400);
    },
  },
  {
    name: 'plans-glow-grid',
    shows:
      'Three lines selected: the raid by class color, Shadeaux on all of them, the tank (dashed) on some',
    init: { answers: ITEM_ANSWERS },
    steps: async (t) => {
      const boss = await planBoss(t);
      const glow = (id, names) => ({
        op: 'set',
        path: ['cds', id, 'glowUnits'],
        value: names,
      });
      await seedPlan(t, boss, [
        ...GRID_PLAN_OPS,
        glow('cseed0001', ['Shadeaux-Zuljin', 'Evipaladin-Zuljin']),
        glow('cseed0002', ['Shadeaux-Zuljin']),
        glow('cseed0003', ['Shadeaux-Zuljin']),
      ]);
      await openPlans(t, boss, 'timeline');
      const chip = (id) => t.page.locator(`[data-chip][data-cd="${id}"]`);
      await chip('cseed0001').click();
      for (const id of ['cseed0002', 'cseed0003'])
        await chip(id).click({ modifiers: ['Control'] });
      const grid = t.page.getByRole('group', { name: 'Raid frames that glow' });
      await grid.waitFor({ timeout: 10000 });
      await grid.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      await t.settle(600);
      const on = await grid
        .locator('[data-glow]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-on')));
      if (
        on.filter((v) => v === 'all').length !== 1 ||
        on.filter((v) => v === 'some').length !== 1
      )
        throw new Error(`glow grid: ${on.join()}`);
    },
  },
);

// --- wave 2b: timeline -------------------------------------------------------
// A fuller plan for the Timeline view: tanks, healers, DPS, an absent raider,
// casts (one placed while still on cooldown), two notes.
const TL_OPS = [
  ...SAMPLE_PLAN_OPS,
  {
    op: 'set',
    path: ['rows', 'rtank0002'],
    value: {
      name: 'Grimhorn',
      realm: "Zul'jin",
      class: 'DEATHKNIGHT',
      spec: '250',
      order: 2,
      inactive: false,
    },
  },
  {
    op: 'set',
    path: ['rows', 'rheal0003'],
    value: {
      name: 'Paladrip',
      realm: "Zul'jin",
      class: 'PALADIN',
      spec: '65',
      order: 3,
      inactive: false,
    },
  },
  {
    op: 'set',
    path: ['rows', 'rdps00001'],
    value: {
      name: 'Blaake',
      realm: "Zul'jin",
      class: 'WARRIOR',
      spec: '71',
      order: 1,
      inactive: false,
    },
  },
  {
    op: 'set',
    path: ['rows', 'rdps00002'],
    value: {
      name: 'Kaelthorn',
      realm: "Zul'jin",
      class: 'DEMONHUNTER',
      spec: '577',
      order: 2,
      inactive: true,
    },
  },
  {
    op: 'set',
    path: ['cds', 'cseed0005'],
    value: { row: 'rheal0003', spellId: 31821, t: 60 },
  },
  {
    op: 'set',
    path: ['cds', 'cseed0006'],
    value: { row: 'rheal0003', spellId: 31821, t: 110 },
  },
  {
    op: 'set',
    path: ['cds', 'cseed0007'],
    value: { row: 'rdps00001', spellId: 97462, t: 80 },
  },
  {
    op: 'set',
    path: ['notes', 'nseed0002'],
    value: { t: 90, text: 'Healers: spread out', who: 'healer' },
  },
];

// The seeded kill's log has no boss casts, so the Timeline scenes answer
// planTimeline themselves: three phases and four boss abilities.
const TL_MOCK = (() => {
  const abilities = {
    1: { name: 'Voidtouched Barrage', npcId: 1, count: 6 },
    2: { name: 'Crushing Blow', npcId: 1, count: 5 },
    3: { name: 'Anchor of Shadows', npcId: 1, count: 3 },
    4: { name: 'Rift Eruption', npcId: 1, count: 3 },
  };
  const at = (spellId, times) =>
    times.map((t) => ({ t, spellId, kind: 'cast', npcId: 1 }));
  const casts = [
    ...at(2, [35, 80, 125, 215, 260]),
    ...at(1, [20, 65, 110, 200, 245, 290]),
    ...at(3, [50, 140, 230]),
    ...at(4, [10, 95, 190]),
  ].sort((a, b) => a.t - b.t);
  const pull = {
    id: 'pull-mock',
    startedAt: Date.parse('2026-11-10T02:00:00Z'),
    night: '2026-11-10',
    result: 'kill',
    duration: 360,
    hasTimeline: true,
  };
  const wipe = {
    ...pull,
    id: 'pull-mock-2',
    night: '2026-11-03',
    result: 'wipe',
    duration: 212,
  };
  return {
    ok: true,
    data: {
      timeline: {
        v: 1,
        pullId: pull.id,
        encounterId: 1,
        difficultyId: 16,
        duration: 360,
        phases: [
          { n: 1, t: 0, label: 'Phase 1' },
          { n: 2, t: 150, label: 'Intermission' },
          { n: 3, t: 180, label: 'Phase 2' },
        ],
        casts,
        abilities,
        npcs: { 1: { name: "Kith'ix" } },
      },
      pull,
      pulls: [pull, wipe],
    },
  };
})();
const tlInit = (extra = {}) => ({
  ...extra,
  answers: { 'pullDesk:planTimeline': TL_MOCK, ...(extra.answers ?? {}) },
});

async function tlOpen(t, view = 'timeline') {
  const boss = await planBoss(t);
  // Casts placed by earlier runs of these scenes go, so every run starts alike.
  const week = planWeek();
  const old = await t.ipc({
    action: 'docGet',
    type: 'plan',
    id: `${boss.encounterId}-${boss.difficultyId}-${week}`,
  });
  const strays = Object.keys(old?.data?.data?.cds ?? {})
    .filter((id) => !id.startsWith('cseed'))
    .map((id) => ({ op: 'del', path: ['cds', id] }));
  await seedPlan(t, boss, [...strays, ...TL_OPS]);
  await openPlans(t, boss, view);
  await t.page.getByTestId('tl-view').waitFor({ timeout: 20000 });
  await t.page.getByTestId('tl-player').first().waitFor({ timeout: 20000 });
  await t.settle(600);
  const tl = await t.ipc({
    action: 'planTimeline',
    encounterId: boss.encounterId,
    difficultyId: boss.difficultyId,
  });
  console.log(
    `  timeline: ${tl?.data?.timeline?.casts?.length} casts, ${Object.keys(tl?.data?.timeline?.abilities ?? {}).length} abilities, ${tl?.data?.timeline?.phases?.length} phases, ${tl?.data?.timeline?.duration}s`,
  );
  return boss;
}

const tlPlan = async (t, boss) => {
  const week = planWeek();
  const r = await t.ipc({
    action: 'docGet',
    type: 'plan',
    id: `${boss.encounterId}-${boss.difficultyId}-${week}`,
  });
  return r.data.data;
};

const tlChip = (t, cd) => t.page.locator(`[data-chip][data-cd="${cd}"]`);

// Looks on the seeded plan's lines, for the settings scenes.
const LOOK_FIELDS = {
  cds: {
    cseed0001: {
      displayType: 'bar',
      colors: [0, 0.439, 0.867, 1],
      duration: 8,
      glowUnits: ['Evipaladin-Zuljin'],
    },
    cseed0004: { displayType: 'circle', duration: 8, soundName: 'Alarm Clock' },
    cseed0005: { displayType: 'bar', duration: 8 },
  },
  notes: {
    nseed0001: {
      displayType: 'text',
      colors: [1, 0.486, 0.039, 1],
      countdown: 3,
      ttsText: 'Stack now',
      itemId: 5512,
    },
  },
};

/**
 * The Timeline on a server that knows the look fields. A guild server without
 * them refuses the seed: then the fields are laid over its answers here.
 */
async function lookOpen(t) {
  await t.page.route('**/ipc/pullDesk', async (route) => {
    const body = route.request().postDataJSON();
    const request = Array.isArray(body) ? body[0] : (body?.args?.[0] ?? body);
    const response = await route.fetch();
    const json = await response.json();
    const data = json?.data;
    if (request?.action === 'planBosses' && data) data.planLook = true;
    if (request?.action === 'docGet' && request.type === 'plan' && data?.data) {
      for (const [section, lines] of Object.entries(LOOK_FIELDS))
        for (const [id, fields] of Object.entries(lines))
          if (data.data[section]?.[id])
            Object.assign(data.data[section][id], fields);
    }
    await route.fulfill({ response, json });
  });
  return tlOpen(t);
}

scenes.push(
  {
    name: 'plans-timeline',
    shows:
      'Planner Timeline view: toolbar, ruler, boss track, notes lane, players with spell sub-rows',
    init: tlInit(),
    steps: async (t) => {
      await tlOpen(t);
    },
  },
  {
    name: 'plans-timeline-select',
    shows:
      'Timeline: a cast selected (brass ring, hairline) with its settings panel open',
    init: tlInit(),
    steps: async (t) => {
      await tlOpen(t);
      await tlChip(t, 'cseed0001').click();
      await t.page
        .getByRole('region', { name: /settings$/ })
        .waitFor({ timeout: 5000 });
      await t.page
        .getByTestId('tl-hairline')
        .first()
        .waitFor({ timeout: 5000 });
      await t.settle(300);
    },
  },
  {
    name: 'plans-batch-settings',
    shows:
      'Timeline: three cooldowns selected (Ctrl+click), two styles: the settings for all of them say Mixed',
    init: tlInit(),
    steps: async (t) => {
      await lookOpen(t);
      await tlChip(t, 'cseed0001').click();
      await tlChip(t, 'cseed0004').click({ modifiers: ['Control'] });
      await tlChip(t, 'cseed0005').click({ modifiers: ['Control'] });
      await t.page.getByTestId('lines-settings').waitFor({ timeout: 5000 });
      const style = await t.page.getByLabel('Style').inputValue();
      if (style !== 'mixed')
        throw new Error(`batch: Style is ${style}, not mixed`);
      await t.settle(400);
    },
  },
  {
    name: 'plans-note-settings',
    shows:
      'Timeline: an existing general assignment selected, with the same settings a cooldown has',
    init: tlInit(),
    viewport: { width: 1440, height: 1500 },
    steps: async (t) => {
      await lookOpen(t);
      await t.page.getByTestId('tl-note').first().click();
      await t.page.getByTestId('note-settings').waitFor({ timeout: 5000 });
      await t.page.getByLabel('Seconds on screen').waitFor({ timeout: 5000 });
      await t.settle(400);
    },
  },
  {
    name: 'plans-timeline-place',
    shows:
      'Timeline: clicking an empty spot on a spell row places the cooldown there',
    init: tlInit(),
    steps: async (t) => {
      const boss = await tlOpen(t);
      const before = Object.keys((await tlPlan(t, boss)).cds).length;
      const lane = t.page.locator(
        '[data-lane-row="rheal0003"][data-lane-spell="31821"]',
      );
      await lane.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const box = await lane.boundingBox();
      await t.page.mouse.click(
        box.x + box.width * 0.85,
        box.y + box.height / 2,
      );
      await t.page.waitForTimeout(1500);
      const plan = await tlPlan(t, boss);
      const added = Object.values(plan.cds).filter(
        (c) => c.row === 'rheal0003' && c.spellId === 31821,
      );
      if (Object.keys(plan.cds).length !== before + 1 || added.length < 3) {
        throw new Error(
          `place: expected one new Avenging Wrath, cds ${before} -> ${Object.keys(plan.cds).length}`,
        );
      }
      console.log(
        `  place: new cd at t=${added[0].t} (clicked at 85% of the fight)`,
      );
      await t.settle(400);
    },
  },
  {
    name: 'plans-timeline-drag',
    shows: 'Timeline: a cast dragged sideways lands at its new time',
    init: tlInit(),
    steps: async (t) => {
      const boss = await tlOpen(t);
      const chip = tlChip(t, 'cseed0004');
      await chip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const box = await chip.boundingBox();
      const before = (await tlPlan(t, boss)).cds.cseed0004.t;
      const x = box.x + 8;
      const y = box.y + box.height / 2;
      await t.page.mouse.move(x, y);
      await t.page.mouse.down();
      await t.page.mouse.move(x + 60, y, { steps: 6 });
      await t.page.mouse.move(x + 120, y, { steps: 6 });
      await t.page.mouse.up();
      await t.page.waitForTimeout(1500);
      const after = (await tlPlan(t, boss)).cds.cseed0004.t;
      if (!(after > before + 10))
        throw new Error(`drag: t ${before} -> ${after}`);
      console.log(`  drag: t ${before} -> ${after}`);
      await t.settle(300);
    },
  },
  {
    name: 'plans-timeline-notes',
    shows: 'Timeline: general assignments lane and the new-note popover',
    init: tlInit(),
    steps: async (t) => {
      await tlOpen(t);
      await t.page
        .locator('[data-lane="notes"]')
        .click({ position: { x: 600, y: 4 } });
      await t.page.getByTestId('tl-note-popover').waitFor({ timeout: 5000 });
      await t.settle(300);
    },
  },
  {
    name: 'plans-timeline-raider',
    shows:
      'Timeline as a raider linked to Puzzlebox: only Puzzlebox rows take edits (hover on his row)',
    init: tlInit({
      config: { cloudDiscordName: 'Puzzlebox' },
      answers: {
        'pullDesk:permissionsMe': {
          ok: true,
          data: {
            owner: false,
            viewAs: null,
            roles: ['raider'],
            can: { planView: true, planEditOwn: true, planEditAll: false },
          },
        },
        'pullDesk:membersMe': {
          ok: true,
          data: {
            discordId: 'd2',
            userName: 'Puzzlebox',
            buckets: ['raider'],
            characters: [
              {
                key: 'puzzlebox-zuljin',
                guid: 'Player-1-0A',
                name: 'Puzzlebox',
                realm: "Zul'jin",
                region: 'us',
                source: 'auto',
                addedAt: 1760000000000,
                addedBy: null,
              },
            ],
          },
        },
      },
    }),
    steps: async (t) => {
      const boss = await tlOpen(t);
      // His own row takes a click; someone else's does nothing.
      const count = (plan) => Object.keys(plan.cds).length;
      const before = count(await tlPlan(t, boss));
      const other = t.page.locator(
        '[data-lane-row="rheal0002"][data-lane-spell="64843"]',
      );
      await other.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const ob = await other.boundingBox();
      await t.page.mouse.click(ob.x + ob.width * 0.5, ob.y + ob.height / 2);
      await t.page.waitForTimeout(1000);
      if (count(await tlPlan(t, boss)) !== before)
        throw new Error('raider placed a cooldown on someone else');
      if ((await t.page.getByText('Hide this ability').count()) !== 0)
        throw new Error('raider sees officer menus');
      const own = t.page.locator('[data-lane-row="rheal0001"]').first();
      await own.scrollIntoViewIfNeeded();
      const b = await own.boundingBox();
      await t.page.mouse.move(b.x + b.width * 0.6, b.y + b.height / 2);
      await t.settle(300);
    },
  },
  {
    name: 'plans-timeline-small',
    shows: 'Timeline at 1024x640',
    viewport: smallest,
    init: tlInit(),
    steps: async (t) => {
      await tlOpen(t);
      await tlChip(t, 'cseed0001').click();
      await t.page.getByTestId('tl-note').first().scrollIntoViewIfNeeded();
      await t.page
        .getByRole('main', { name: 'Cooldown plans' })
        .evaluate((el) => {
          el.scrollTop = 260;
        });
      await t.settle(300);
    },
  },
  {
    name: 'plans-timeline-abilities',
    shows:
      'Timeline: an officer sets a boss ability to Soak / adds; its dot and rings change colour',
    init: tlInit(),
    steps: async (t) => {
      const boss = await tlOpen(t);
      await t.page
        .getByTestId('tl-boss-lane')
        .first()
        .getByRole('button')
        .first()
        .click();
      await t.page.getByRole('button', { name: 'Soak / adds' }).click();
      await t.page.waitForTimeout(1500);
      const abilities = (await tlPlan(t, boss)).abilities ?? {};
      if (!Object.values(abilities).some((a) => a.kind === 'soak'))
        throw new Error('ability kind not saved');
      await t.page
        .locator('[data-kind="soak"]')
        .first()
        .waitFor({ timeout: 5000 });
      await t.settle(300);
    },
  },
);

// --- wave 2b: outputs (export, weeks, My assignments, Versions, Home card) ---
// Raider views override the permissions and the linked characters as the
// `home-raider` scene does.
{
  const raiderCan = {
    ok: true,
    data: {
      owner: false,
      viewAs: null,
      roles: ['raider'],
      can: {
        planView: true,
        planEditAll: false,
        planEditOwn: true,
        analysisView: false,
        liveWatch: true,
      },
    },
  };
  const linked = (name) => ({
    ok: true,
    data: {
      discordId: 'd2',
      userName: name,
      buckets: ['raider'],
      characters: name
        ? [
            {
              key: `${name.toLowerCase()}-zuljin`,
              guid: 'Player-3676-0A1B2C3D',
              name,
              realm: "Zul'jin",
              region: 'us',
              source: 'auto',
              addedAt: 1760000000000,
              addedBy: null,
            },
          ]
        : [],
    },
  });
  const asRaider = (name) => ({
    config: { cloudDiscordName: name || 'Raider' },
    answers: {
      'pullDesk:permissionsMe': raiderCan,
      'pullDesk:membersMe': linked(name),
    },
  });

  /** A plan with settings in it: a countdown, reminder text, an anchor, notes for roles and a raider. */
  const RICH_OPS = [
    ...SAMPLE_PLAN_OPS,
    { op: 'set', path: ['cds', 'cseed0001', 'note'], value: 'Soak: left side' },
    { op: 'set', path: ['cds', 'cseed0001', 'countdown'], value: 3 },
    { op: 'set', path: ['cds', 'cseed0002', 'timer'], value: 'pull' },
    {
      op: 'set',
      path: ['notes', 'nseed0002'],
      value: { t: 60, text: 'Healers: spread out', who: 'healer' },
    },
    {
      op: 'set',
      path: ['notes', 'nseed0003'],
      value: { t: 90, text: 'Puzzlebox: tank soak', who: 'row:rheal0001' },
    },
  ];

  const seedWeek = async (t, boss, week, ops) => {
    const id = `${boss.encounterId}-${boss.difficultyId}-${week}`;
    const doc = await t.ipc({ action: 'docGet', type: 'plan', id });
    const r = await t.ipc({
      action: 'docOps',
      type: 'plan',
      id,
      opId: `seed-${Date.now()}-${Math.random()}`,
      baseVersion: doc?.data?.version ?? 0,
      ops,
    });
    if (!r?.ok) throw new Error(`harness: seeding ${id} failed: ${r?.error}`);
    return id;
  };
  const lastWeek = () => planWeek(Date.now() - 7 * 86400000);
  const allow = async (t) => {
    await t.page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'], {
        origin: new URL(t.page.url()).origin,
      });
  };

  scenes.push(
    {
      name: 'plans-export',
      shows:
        'Copy boss note: the confirmation toast; the note read back from the clipboard has the header, a countdown, reminder text and the general assignments',
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedPlan(t, boss, RICH_OPS);
        await openPlans(t, boss);
        await allow(t);
        await t.role('button', 'Copy boss note');
        await t.text('Copied 7 reminders');
        const note = await t.page.evaluate(() =>
          navigator.clipboard.readText(),
        );
        for (const part of [
          'EncounterID:',
          'tag:Puzzlebox;spellid:108280;countdown:3;text:Soak left side;',
          'tag:healer;text:Healers spread out;',
        ])
          if (!note.includes(part))
            throw new Error(
              `harness: the copied note lacks "${part}":\n${note}`,
            );
        await t.settle(300);
      },
    },
    {
      name: 'plans-export-menu',
      shows:
        'The copy menu open for a raider with rows: Copy my note, Copy all Mythic bosses',
      init: asRaider('Puzzlebox'),
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedPlan(t, boss, RICH_OPS);
        await openPlans(t, boss);
        await allow(t);
        await t.role('button', 'More ways to copy');
        await t.text('Copy my note');
        await t.settle(300);
      },
    },
    {
      name: 'plans-export-all',
      shows:
        'Copy all bosses: the note read back from the clipboard starts with an EncounterID header',
      continue: true,
      steps: async (t) => {
        await t.click('Copy all Mythic bosses');
        await t.text('Copied');
        const note = await t.page.evaluate(() =>
          navigator.clipboard.readText(),
        );
        if (
          !note.startsWith('EncounterID:') ||
          !note.includes('spellid:108280')
        )
          throw new Error(`harness: Copy all bosses wrote:\n${note}`);
      },
    },
    {
      name: 'plans-week',
      shows:
        'The raid week picker with an earlier week that has a plan (options read back: next week, this week, week of ... with its cooldown count)',
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedWeek(t, boss, lastWeek(), SAMPLE_PLAN_OPS);
        await seedPlan(t, boss, SAMPLE_PLAN_OPS);
        await openPlans(t, boss);
        const select = t.page.getByRole('combobox', { name: 'Raid week' });
        await select.waitFor({ timeout: 20000 });
        await t.page.waitForFunction(
          () =>
            [
              ...document.querySelectorAll(
                'select[aria-label="Raid week"] option',
              ),
            ].some((o) => /4 cooldowns/.test(o.textContent)),
          null,
          { timeout: 20000 },
        );
        const options = await select.locator('option').allTextContents();
        if (
          !/^Next week/.test(options[0]) ||
          !/^This week/.test(options[1]) ||
          !/^Week of .* · 4 cooldowns$/.test(options[2])
        )
          throw new Error(
            `harness: week options are ${JSON.stringify(options)}`,
          );
        await t.settle(300);
      },
    },
    {
      name: 'plans-week-start',
      shows:
        'A week with no plan where an earlier week has one: Carry forward / Start empty for an officer',
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedWeek(t, boss, lastWeek(), RICH_OPS);
        await openPlans(t, boss);
        await t.text('Carry forward from');
        await t.settle(300);
      },
    },
    {
      name: 'plans-week-carry',
      shows:
        "After Carry forward: the plan is open with last week's raiders and cooldowns; docGet confirms the copy",
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedWeek(t, boss, lastWeek(), RICH_OPS);
        await openPlans(t, boss);
        await t.click('Carry forward from', { exact: false });
        await t.page.getByTestId('plan-sync').waitFor({ timeout: 20000 });
        await t.text('Copy boss note');
        const id = `${boss.encounterId}-${boss.difficultyId}-${planWeek()}`;
        const got = await t.ipc({ action: 'docGet', type: 'plan', id });
        const src = await t.ipc({
          action: 'docGet',
          type: 'plan',
          id: `${boss.encounterId}-${boss.difficultyId}-${lastWeek()}`,
        });
        const n = (d) =>
          [
            Object.keys(d.data.data.rows).length,
            Object.keys(d.data.data.cds).length,
            Object.keys(d.data.data.notes).length,
          ].join('/');
        if (n(got) !== n(src) || n(got) !== '3/4/3')
          throw new Error(
            `harness: carried ${n(got)} but the source has ${n(src)}`,
          );
        await t.settle(500);
      },
    },
    {
      name: 'plans-week-raider',
      shows:
        'A raider on a week with no plan: "Officers start the plans." and See last week\'s plan',
      init: asRaider('Puzzlebox'),
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedWeek(t, boss, lastWeek(), SAMPLE_PLAN_OPS);
        await openPlans(t, boss);
        await t.text('Officers start the plans');
        await t.settle(300);
      },
    },
    {
      name: 'plans-mine',
      shows:
        'My assignments for a raider linked to Puzzlebox: cooldowns by time, reminder text, timer and countdown badges, general assignments (dashed)',
      init: asRaider('Puzzlebox'),
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedPlan(t, boss, RICH_OPS);
        await openPlans(t, boss, 'mine');
        await t
          .text('Soak: left side'.replace(':', ''), { timeout: 3000 })
          .catch(() => {});
        await t.text('Healing Tide Totem');
        await t.text('Healers: spread out');
        await t.settle(600);
      },
    },
    {
      name: 'plans-personal',
      shows:
        'My personal edits: per-boss cards with a muted and retimed cooldown, a retexted note, an orphaned edit, pasted and added lines',
      steps: async (t) => {
        const boss = await planBoss(t);
        await openPlans(t, boss, 'personal');
        await t.text('Your edit to a removed line');
        await t.text('Clear pastes (3)');
        await t.settle(400);
      },
    },
    {
      name: 'plans-mine-click',
      shows:
        'Clicking a line in My assignments opens the Timeline with that cast selected',
      continue: true,
      steps: async (t) => {
        await t.page.locator('[data-cd]').first().click();
        await t.page
          .getByRole('tab', { name: 'Timeline' })
          .waitFor({ timeout: 10000 });
        await t.settle(800);
      },
    },
    {
      name: 'plans-mine-none',
      shows:
        "My assignments with no linked character: the 'isn't linked yet' message",
      init: asRaider(''),
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedPlan(t, boss, RICH_OPS);
        await openPlans(t, boss, 'mine');
        await t.text("isn't linked yet");
      },
    },
    {
      name: 'plans-mine-officer',
      shows: "An officer previewing Shadeaux's sheet with Show for",
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedPlan(t, boss, RICH_OPS);
        await openPlans(t, boss, 'mine');
        await t.text('Show for');
        await t.page.getByLabel('Show for').selectOption({ label: 'Shadeaux' });
        await t.text('Copy their note');
        await t.settle(500);
      },
    },
    {
      name: 'plans-versions',
      shows:
        'Versions after four seeded batches: who changed what, newest first',
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedPlan(t, boss, [
          { op: 'set', path: ['timeline', 'pullId'], value: null },
        ]);
        await seedPlan(t, boss, SAMPLE_PLAN_OPS.slice(0, 3));
        await seedPlan(t, boss, SAMPLE_PLAN_OPS.slice(3, 7));
        await seedPlan(t, boss, [
          { op: 'set', path: ['cds', 'cseed0001', 't'], value: 200 },
          { op: 'set', path: ['rows', 'rheal0002', 'inactive'], value: true },
        ]);
        await openPlans(t, boss, 'versions');
        await t.text('started the plan');
        await t.text('moved');
        await t.settle(500);
      },
    },
    {
      name: 'home-plan',
      shows:
        'Home for a raider linked to Puzzlebox: the Your cooldowns this week card',
      init: asRaider('Puzzlebox'),
      steps: async (t) => {
        const boss = await planBoss(t);
        await seedPlan(t, boss, RICH_OPS);
        await t.page.evaluate(() => sessionStorage.setItem('rf-page', 'Home'));
        await t.page.reload();
        await t.text('Your cooldowns this week');
        await t.settle(600);
      },
    },
  );
}

// --- wave 3: roster (foundation helpers; each tab's worker adds its scenes below) ---
// The roster is a shared document (`roster/team`) and setups are
// `setup/<difficultyId>-<week>`; `seedRoster` / `seedSetup` write them
// through the doc API as an officer would. The names are the raiders in the
// seeded Belo'ren log (beloren_boss_hp), with their specs from that log.
// The harness user (Harness Raider, the owner) is discordId
// 100000000000000001; Odonkey's card is theirs.

const RAIDERS = [
  ['Ascendclap', 'TwistingNether', 'WARRIOR', 73, 'tank'],
  ['Cordidk', 'TwistingNether', 'DEATHKNIGHT', 250, 'tank'],
  ['Rubiscomonk', 'TwistingNether', 'MONK', 270, 'healer'],
  ['Zinic', 'TwistingNether', 'DRUID', 105, 'healer'],
  ['Livs', 'TwistingNether', 'PRIEST', 256, 'healer'],
  ['Odonkey', 'TwistingNether', 'MONK', 269, 'melee'],
  ['Psiethyr', 'TwistingNether', 'DEATHKNIGHT', 252, 'melee'],
  ['Skoopi', 'TwistingNether', 'ROGUE', 261, 'melee'],
  ['Fartfarmer', 'TwistingNether', 'WARLOCK', 266, 'ranged'],
  ['Fitzyy', 'TwistingNether', 'WARLOCK', 266, 'ranged'],
  ['Twati', 'Draenor', 'HUNTER', 254, 'ranged'],
  ['Meraned', 'TwistingNether', 'HUNTER', 254, 'ranged'],
  ['Flakecope', 'TwistingNether', 'DEMONHUNTER', 1480, 'ranged'],
  ['Yargi', 'Kazzak', 'DEMONHUNTER', 1480, 'ranged'],
  ['Nuggetpriest', 'Kazzak', 'PRIEST', 258, 'ranged'],
  ['Dragonper', 'TwistingNether', 'EVOKER', 1473, 'ranged'],
  ['Catza', 'TwistingNether', 'DRUID', 102, 'ranged'],
  ['Lobedanz', 'TwistingNether', 'MAGE', 64, 'ranged'],
  ['Visk', 'Sunstrider', 'MAGE', 64, 'ranged'],
  ['Vutar', 'TwistingNether', 'MAGE', 64, 'ranged'],
];

/** Player id `p…` and character id `h…` for raider index `i` (stable across scenes). */
export const rosterPid = (i) => `pseed${String(i).padStart(4, '0')}`;
export const rosterCid = (i, alt = 0) =>
  `hseed${String(i).padStart(4, '0')}${alt ? `a${alt}` : ''}`;
export const HARNESS_DISCORD_ID = '100000000000000001';

/** A full raid team: 20 players, each with a main; three alts; one inactive; a gear floor (Midnight item levels: ~265–290). */
export const SAMPLE_ROSTER_OPS = [
  ...RAIDERS.flatMap(([name, realm, cls, spec, role], i) => [
    {
      op: 'set',
      path: ['players', rosterPid(i)],
      value: {
        name,
        role,
        discordId: name === 'Odonkey' ? HARNESS_DISCORD_ID : null,
        note: '',
        order: i,
      },
    },
    {
      op: 'set',
      path: ['chars', rosterCid(i)],
      value: {
        player: rosterPid(i),
        name,
        realm,
        class: cls,
        spec,
        status: 'main',
      },
    },
  ]),
  {
    op: 'set',
    path: ['chars', rosterCid(5, 1)],
    value: {
      player: rosterPid(5),
      name: 'Odonkeypal',
      realm: 'TwistingNether',
      class: 'PALADIN',
      spec: 65,
      status: 'alt',
    },
  },
  {
    op: 'set',
    path: ['chars', rosterCid(0, 1)],
    value: {
      player: rosterPid(0),
      name: 'Ascendshaman',
      realm: 'TwistingNether',
      class: 'SHAMAN',
      spec: 264,
      status: 'alt',
    },
  },
  {
    op: 'set',
    path: ['chars', rosterCid(17, 1)],
    value: {
      player: rosterPid(17),
      name: 'Lobedruid',
      realm: 'TwistingNether',
      class: 'DRUID',
      spec: 105,
      status: 'alt',
    },
  },
  {
    op: 'set',
    path: ['chars', rosterCid(18, 1)],
    value: {
      player: rosterPid(18),
      name: 'Viskold',
      realm: 'Sunstrider',
      class: 'ROGUE',
      spec: 260,
      status: 'inactive',
    },
  },
  { op: 'set', path: ['settings', 'gearFloor'], value: 280 },
];

/** Apply ops to a shared document, in batches of 200. */
async function seedDoc(t, type, id, ops) {
  for (let i = 0; i < ops.length; i += 200) {
    const doc = await t.ipc({ action: 'docGet', type, id });
    const r = await t.ipc({
      action: 'docOps',
      type,
      id,
      opId: `seed-${Date.now()}-${Math.random()}`,
      baseVersion: doc?.data?.version ?? 0,
      ops: ops.slice(i, i + 200),
    });
    if (!r?.ok)
      throw new Error(`harness: seeding ${type}/${id} failed: ${r?.error}`);
  }
}

/** Write the raid team (`roster/team`). */
export async function seedRoster(t, ops = SAMPLE_ROSTER_OPS) {
  await seedDoc(t, 'roster', 'team', ops);
}

/** Write this week's setup at a difficulty (16 = Mythic); returns its id. */
export async function seedSetup(t, difficultyId, ops, week = planWeek()) {
  const id = `${difficultyId}-${week}`;
  await seedDoc(t, 'setup', id, ops);
  return id;
}

/** Open the Roster page at a tab ('team', 'setups', 'report') and wait for it. */
export async function openRoster(t, tab = 'team') {
  await t.page.evaluate((v) => {
    localStorage.setItem('rf-roster-tab', v);
    sessionStorage.setItem('rf-page', 'Roster');
  }, tab);
  await t.page.reload();
  await t.page
    .getByRole('main', { name: 'Roster' })
    .waitFor({ timeout: 20000 });
  await t.settle(800);
}

scenes.push({
  name: 'roster-shell',
  shows: 'Roster page shell (foundation): the three tabs, a seeded team',
  steps: async (t) => {
    await seedRoster(t);
    await openRoster(t, 'team');
  },
});

// --- wave 3: report ---
import {
  BOARD_BOSS_NAME,
  BOARD_ENCOUNTER,
  BOARD_GUIDE,
  boardGuideOps,
  boardPicture,
  boardRosterOps,
} from './fixtures/board.mjs';
import { rosterReportFixture } from './fixtures/roster-report.mjs';

const reportInit = (opts = {}) => ({
  answers: { 'pullDesk:rosterReport': rosterReportFixture(opts) },
});

// The Report tab for a view; `prefs` are written to storage before the page loads.
async function openReport(t, view = 'summary', filters) {
  await t.page.evaluate(
    ([v, f]) => {
      localStorage.setItem('rf-roster-report-view', v);
      if (f)
        localStorage.setItem('rf-roster-report-filters', JSON.stringify(f));
      else localStorage.removeItem('rf-roster-report-filters');
    },
    [view, filters ?? null],
  );
  await openRoster(t, 'report');
  await t.page.getByTestId('roster-report').waitFor({ timeout: 20000 });
  await t.settle(500);
}

scenes.push(
  ...['summary', 'gear', 'enchants', 'raid', 'mplus', 'data'].map((view) => ({
    name: `roster-report-${view}`,
    shows: `Roster Report, ${view} view, fixture data for the 20 seeded raiders`,
    init: reportInit(),
    steps: async (t) => {
      await seedRoster(t);
      await openReport(t, view);
    },
  })),
  {
    name: 'roster-report-filter-healers',
    shows: 'Report summary: healers only, alts and mains',
    init: reportInit(),
    steps: async (t) => {
      await seedRoster(t);
      await openReport(t, 'summary', {
        status: 'both',
        roles: ['healer'],
        group: 'role',
      });
    },
  },
  {
    name: 'roster-report-group-armor',
    shows: 'Report summary: grouped by armor type',
    init: reportInit(),
    steps: async (t) => {
      await seedRoster(t);
      await openReport(t, 'summary', { group: 'armor' });
    },
  },
  {
    name: 'roster-report-sorted-ilvl',
    shows:
      'Report summary: no grouping, sorted by item level (click the header twice for ascending)',
    init: reportInit(),
    steps: async (t) => {
      await seedRoster(t);
      await openReport(t, 'summary', { group: 'none' });
      await t.page.getByRole('button', { name: 'Sort by item level' }).click();
      await t.settle(300);
    },
  },
  {
    name: 'roster-report-flag-tooltip',
    shows: 'Report summary: a needs-attention chip tooltip',
    init: reportInit(),
    steps: async (t) => {
      await seedRoster(t);
      await openReport(t, 'summary', { group: 'none' });
      await t.page
        .getByText('Missing enchants', { exact: true })
        .first()
        .hover();
      await t.settle(900);
    },
  },
  {
    name: 'roster-report-armory-off',
    shows: 'Report summary with the armory off (source line, no gear data)',
    init: reportInit({ armory: 'off' }),
    steps: async (t) => {
      await seedRoster(t);
      await openReport(t, 'summary');
    },
  },
  {
    name: 'roster-report-real-server',
    shows:
      'Report against the real local server (no mock): every character shows No data yet',
    steps: async (t) => {
      await seedRoster(t);
      await openReport(t, 'summary');
    },
  },
  {
    name: 'roster-report-small-gear',
    shows: 'Report gear view at 1024x640: scrolls sideways, name column sticks',
    init: reportInit(),
    viewport: { width: 1024, height: 640 },
    steps: async (t) => {
      await seedRoster(t);
      await openReport(t, 'gear');
      await t.page.evaluate(() => {
        for (const el of document.querySelectorAll('div.overflow-x-auto'))
          el.scrollLeft = 400;
      });
      await t.settle(300);
    },
  },
);

// --- wave 3: setups ---
// The week's setup (`setup/<difficultyId>-<week>`) for the bosses the seeded
// logs have pulled. `setupBossOps` lays out a believable week: everyone in
// except a rotating bench, two pins, and two alt choices.

/** The bosses pulled at the planner boss's difficulty, with that difficulty. */
async function setupBossList(t) {
  const first = await planBoss(t);
  const r = await t.ipc({ action: 'planBosses' });
  const list = new Map();
  for (const b of r.data.bosses)
    if (b.difficultyId === first.difficultyId) list.set(b.encounterId, b);
  return {
    difficultyId: first.difficultyId,
    bosses: [...list.values()].sort((a, b) => a.encounterId - b.encounterId),
  };
}

function setupBossOps(bosses) {
  const ops = [];
  bosses.forEach((b, i) => {
    ops.push({ op: 'del', path: ['seats', String(b.encounterId)] });
    ops.push({
      op: 'set',
      path: ['bosses', String(b.encounterId)],
      value: { name: b.encounterName, order: i + 1, off: false },
    });
    for (let p = 0; p < 20; p += 1) {
      // Two sit out each boss in turn; player 17's seat is an alt on the second boss.
      const sits = p % 10 === (i * 3) % 10 || p === (i * 7 + 4) % 20;
      if (sits) continue;
      const seat = { in: true, char: null, lock: null };
      if (p === 5 && i === 1) seat.char = rosterCid(5, 1);
      if (p === 0 && i === 2) seat.char = rosterCid(0, 1);
      if (p === 2 || p === 3) seat.lock = 'in';
      ops.push({
        op: 'set',
        path: ['seats', String(b.encounterId), rosterPid(p)],
        value: seat,
      });
    }
    ops.push({
      op: 'set',
      path: ['seats', String(b.encounterId), rosterPid(12)],
      value: { in: false, char: null, lock: 'out' },
    });
  });
  return ops;
}

async function openSetups(t, bosses, difficultyId) {
  await seedRoster(t);
  await seedSetup(t, difficultyId, setupBossOps(bosses));
  await t.page.evaluate(
    (d) => localStorage.setItem('rf-roster-setup-difficulty', String(d)),
    difficultyId,
  );
  await openRoster(t, 'setups');
  await t.page
    .getByRole('grid', { name: 'Setup grid' })
    .waitFor({ timeout: 20000 });
  await t.settle(600);
}

const RAIDER_VIEW = {
  config: { cloudDiscordName: 'Odonkey' },
  answers: {
    'pullDesk:permissionsMe': {
      ok: true,
      data: {
        owner: false,
        viewAs: null,
        roles: ['raider'],
        can: { rosterView: true, rosterEdit: false, planView: true },
      },
    },
    'pullDesk:membersMe': {
      ok: true,
      data: {
        discordId: HARNESS_DISCORD_ID,
        userName: 'Odonkey',
        buckets: ['raider'],
        characters: [],
      },
    },
  },
};

scenes.push(
  {
    name: 'roster-setups-new',
    shows:
      'Setups on a week with no setup: pick the bosses and Start this week',
    steps: async (t) => {
      const { difficultyId } = await setupBossList(t);
      await seedRoster(t);
      await t.page.evaluate(
        (d) => localStorage.setItem('rf-roster-setup-difficulty', String(d)),
        difficultyId,
      );
      await openRoster(t, 'setups');
      await t.page
        .getByLabel('Raid week')
        .selectOption(planWeek(Date.now() + 14 * 86400000));
      await t.page
        .getByRole('region', { name: 'Start this week' })
        .waitFor({ timeout: 20000 });
      await t.settle(400);
    },
  },
  {
    name: 'roster-setups-grid',
    shows:
      'Setups grid: boss headers with counts, warnings and CD, pinned seats, alt choices, totals band',
    steps: async (t) => {
      const { bosses, difficultyId } = await setupBossList(t);
      await openSetups(t, bosses, difficultyId);
    },
  },
  {
    name: 'roster-setups-menu',
    shows: 'Right-click on a cell: pin in/out, play another character here',
    continue: true,
    steps: async (t) => {
      await t.page
        .locator('[data-player="Odonkey"] button[data-c="0"]')
        .click({ button: 'right' });
      await t.page
        .getByRole('menu', { name: 'Seat options' })
        .waitFor({ timeout: 5000 });
      await t.settle(300);
    },
  },
  {
    name: 'roster-setups-warnings',
    shows: 'A boss header warning tooltip (missing tanks, buffs)',
    continue: true,
    steps: async (t) => {
      await t.page.keyboard.press('Escape');
      await t.page.locator('[data-testid^="boss-warn-"]').first().hover();
      await t.settle(700);
    },
  },
  {
    name: 'roster-setups-auto',
    shows:
      'AutoComp dialog: suggestion grid with changed seats ringed, fit scores, warnings',
    continue: true,
    steps: async (t) => {
      await t.page.mouse.move(5, 5);
      await t.page.getByRole('button', { name: 'AutoComp' }).click();
      await t.page
        .getByRole('dialog')
        .getByRole('table', { name: 'Suggested setup' })
        .waitFor({ timeout: 5000 });
      await t.settle(500);
    },
  },
  {
    name: 'roster-setups-raider',
    shows:
      "A raider's Setups: the grid read-only, their own row highlighted, no editing controls",
    init: RAIDER_VIEW,
    steps: async (t) => {
      const { bosses, difficultyId } = await setupBossList(t);
      await seedRoster(t);
      await seedSetup(t, difficultyId, setupBossOps(bosses));
      await t.page.evaluate(
        (d) => localStorage.setItem('rf-roster-setup-difficulty', String(d)),
        difficultyId,
      );
      await openRoster(t, 'setups');
      await t.page
        .getByRole('grid', { name: 'Setup grid' })
        .waitFor({ timeout: 20000 });
      if (await t.page.getByRole('button', { name: 'AutoComp' }).count())
        throw new Error('raider sees AutoComp');
      if (await t.page.locator('button[data-c]').count())
        throw new Error('raider can click cells');
      await t.settle(400);
    },
  },
  {
    name: 'roster-setups-small',
    shows: 'Setups at 1024x640',
    viewport: { width: 1024, height: 640 },
    steps: async (t) => {
      const { bosses, difficultyId } = await setupBossList(t);
      await openSetups(t, bosses, difficultyId);
    },
  },
  {
    name: 'roster-setups-plan-link',
    shows:
      'The planner\'s Roster dialog with the "Use this week\'s setup" button and what it will change',
    init: { answers: GRID_ANSWERS },
    steps: async (t) => {
      const { bosses, difficultyId } = await setupBossList(t);
      const boss = bosses.find((b) => b.hasTimeline) ?? bosses[0];
      await seedRoster(t);
      await seedSetup(t, difficultyId, setupBossOps(bosses));
      await seedPlan(
        t,
        { encounterId: boss.encounterId, difficultyId },
        GRID_PLAN_OPS,
      );
      await openPlans(
        t,
        { encounterId: boss.encounterId, difficultyId },
        'grid',
      );
      await t.page.getByRole('button', { name: 'Edit roster' }).click();
      await t.page
        .getByRole('button', { name: /Use this week's setup/ })
        .waitFor({ timeout: 10000 });
      await t.settle(400);
    },
  },
);

// --- wave 3: team ---
// Raid team tab. `members` and `rosterCharacters` are mocked so the lists are
// the same on every run (the real answers depend on who is linked in the
// seeded server). The team document itself is the real one: every scene
// clears it first (the keep dir is shared between scenes of one run).

const TEAM_MEMBERS = [
  ...RAIDERS.map(([name, realm], i) => ({
    discordId: i === 5 ? HARNESS_DISCORD_ID : String(100000000000100 + i),
    userName: name,
    characters: [{ name, realm, region: 'us', source: 'auto' }],
  })),
  {
    discordId: '100000000000200',
    userName: 'Brightwing',
    characters: [
      { name: 'Brightwing', realm: 'Kazzak' },
      { name: 'Brightalt', realm: 'Kazzak' },
    ],
  },
  {
    discordId: '100000000000201',
    userName: 'Newtrial',
    characters: [{ name: 'Newtrial', realm: 'Draenor' }],
  },
  { discordId: '100000000000202', userName: 'Quietone', characters: [] },
];
const TEAM_SEEN = [
  ...RAIDERS.map(([name, realm, cls, spec], i) => ({
    name,
    realm,
    class: cls,
    specId: spec,
    lastSeenAt: Date.now() - (i + 1) * 3600e3,
    pulls: 20 - i,
    member: {
      discordId: i === 5 ? HARNESS_DISCORD_ID : String(100000000000100 + i),
      userName: name,
    },
  })),
  {
    name: 'Brightwing',
    realm: 'Kazzak',
    class: 'PALADIN',
    specId: 65,
    lastSeenAt: Date.now() - 2 * 86400e3,
    pulls: 6,
    member: { discordId: '100000000000200', userName: 'Brightwing' },
  },
  {
    name: 'Brightalt',
    realm: 'Kazzak',
    class: 'SHAMAN',
    specId: 264,
    lastSeenAt: Date.now() - 5 * 86400e3,
    pulls: 2,
    member: { discordId: '100000000000200', userName: 'Brightwing' },
  },
  {
    name: 'Newtrial',
    realm: 'Draenor',
    class: 'MAGE',
    specId: 62,
    lastSeenAt: Date.now() - 86400e3,
    pulls: 3,
    member: { discordId: '100000000000201', userName: 'Newtrial' },
  },
  {
    name: 'Brenda',
    realm: 'Kazzak',
    class: 'PRIEST',
    specId: 257,
    lastSeenAt: Date.now() - 3 * 86400e3,
    pulls: 4,
    member: null,
  },
  {
    name: 'Brandon',
    realm: 'Kazzak',
    class: 'PALADIN',
    specId: 66,
    lastSeenAt: Date.now() - 4 * 86400e3,
    pulls: 1,
    member: null,
  },
];
const TEAM_REPORT = (() => {
  const levels = [
    290, 289, 288, 287, 286, 285, 284, 283, 282, 281, 280, 279, 278, 277, 276,
    275, 274, 273, 272, 271,
  ];
  return {
    ok: true,
    data: {
      updatedAt: Date.now() - 600e3,
      refreshing: false,
      nextRefreshAt: null,
      sources: { armory: 'ok', raiderio: 'ok' },
      characters: RAIDERS.map(([name, realm, cls, spec], i) => ({
        key: `${name.toLowerCase()}-${realm.toLowerCase()}`,
        name,
        realm,
        class: cls,
        specId: spec,
        ilvl: levels[i],
        gear: [],
        tier: 2,
        missing: { enchants: [], sockets: 0 },
        mplus: null,
        raid: null,
        week: [],
        vault: { raid: 0, dungeons: 0 },
        lastLogin: null,
        sources: { armory: Date.now(), raiderio: null, log: null },
        errors: [],
      })),
    },
  };
})();
const TEAM_ANSWERS = {
  'pullDesk:members': { ok: true, data: { members: TEAM_MEMBERS } },
  'pullDesk:rosterCharacters': { ok: true, data: { characters: TEAM_SEEN } },
  'pullDesk:rosterReport': TEAM_REPORT,
};
const RAIDER_ANSWERS = (discordId, characters) => ({
  ...TEAM_ANSWERS,
  'pullDesk:permissionsMe': {
    ok: true,
    data: {
      owner: false,
      viewAs: null,
      roles: ['raider'],
      can: { rosterView: true, rosterEdit: false, planView: true },
    },
  },
  'pullDesk:membersMe': {
    ok: true,
    data: { discordId, userName: 'Odonkey', buckets: ['raider'], characters },
  },
});

/** Link the first twelve cards to their members (Odonkey's is linked already). */
const TEAM_LINK_OPS = RAIDERS.slice(0, 12)
  .map((_, i) => i)
  .filter((i) => i !== 5)
  .map((i) => ({
    op: 'set',
    path: ['players', rosterPid(i), 'discordId'],
    value: String(100000000000100 + i),
  }));
const seedTeam = (t) => seedRoster(t, [...SAMPLE_ROSTER_OPS, ...TEAM_LINK_OPS]);

/** Empty the team document (the harness user is the owner). */
async function clearTeam(t) {
  const r = await t.ipc({ action: 'docGet', type: 'roster', id: 'team' });
  const doc = r?.data?.data ?? r?.data?.doc ?? r?.data ?? {};
  const ops = [
    ...Object.keys(doc.chars ?? {}).map((id) => ({
      op: 'del',
      path: ['chars', id],
    })),
    ...Object.keys(doc.players ?? {}).map((id) => ({
      op: 'del',
      path: ['players', id],
    })),
    ...(doc.settings?.gearFloor
      ? [{ op: 'del', path: ['settings', 'gearFloor'] }]
      : []),
  ];
  if (ops.length) await seedDoc(t, 'roster', 'team', ops);
}

async function teamPrefs(t, prefs = {}) {
  await t.page.evaluate((p) => {
    localStorage.removeItem('rf-roster-team-overview-collapsed');
    localStorage.removeItem('rf-roster-team-filter');
    Object.entries(p).forEach(([k, v]) => localStorage.setItem(k, v));
  }, prefs);
}

scenes.push(
  {
    name: 'roster-team-empty',
    shows:
      'Raid team, no players yet, as an officer: Start from members / Add player',
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await openRoster(t, 'team');
      await t.text('No raid team yet');
    },
  },
  {
    name: 'roster-team-start',
    shows: 'Start from members: the confirm lists what would be added',
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await openRoster(t, 'team');
      await t.page
        .getByRole('button', { name: 'Start from members' })
        .first()
        .click();
      await t.text('This adds');
      await t.settle(500);
      const summary = await t.page.getByTestId('start-summary').innerText();
      if (!/This adds 22 cards with 23 characters/.test(summary))
        throw new Error(`start: summary was "${summary}"`);
    },
  },
  {
    name: 'roster-team-started',
    shows:
      'After confirming Start from members: cards by role, verified through the document',
    init: { answers: TEAM_ANSWERS },
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('button', { name: /^Add \d+ cards$/ }).click();
      await t.settle(1500);
      const r = await t.ipc({ action: 'docGet', type: 'roster', id: 'team' });
      const doc = r?.data?.data ?? r?.data?.doc ?? r?.data ?? {};
      const players = Object.values(doc.players ?? {});
      const mains = Object.values(doc.chars ?? {}).filter(
        (c) => c.status === 'main',
      );
      if (players.length !== 22 || mains.length !== 22)
        throw new Error(
          `start: ${players.length} players, ${mains.length} mains`,
        );
      const bright = Object.values(doc.chars).filter((c) =>
        c.name.startsWith('Bright'),
      );
      if (bright.length !== 2)
        throw new Error('start: Brightwing and Brightalt should both come');
    },
  },
  {
    name: 'roster-team-default',
    shows:
      'Raid team, seeded: overview (Mains), four role sections, the gear floor',
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      await t.text('Overview');
      await t.settle(800);
      const under = await t.page.getByTestId('under-count').innerText();
      // Floor 280: the mains at 279..271 are under it.
      if (under.trim() !== '9')
        throw new Error(`default: under count "${under}", expected 9`);
    },
  },
  {
    name: 'roster-team-all',
    shows:
      'Overview counting mains and alts (All): more characters, Lobedruid and the alts included',
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t, { 'rf-roster-team-filter': 'all' });
      await openRoster(t, 'team');
      await t.text('Overview');
      await t.text('Counting mains and alts');
      await t.settle(500);
      const text = await t.page.getByTestId('team-overview').innerText();
      if (!/23\s*characters/.test(text))
        throw new Error(`all: overview text "${text.slice(0, 120)}"`);
    },
  },
  {
    name: 'roster-team-collapsed',
    shows:
      'Overview folded to one line: role counts, item level, a dot per missing buff',
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t, { 'rf-roster-team-overview-collapsed': '1' });
      await openRoster(t, 'team');
      await t.text('Overview');
      await t.settle(500);
      const collapsed = await t.page
        .getByTestId('team-overview')
        .getAttribute('data-collapsed');
      if (collapsed !== 'true')
        throw new Error('collapsed: overview is not folded');
    },
  },
  {
    name: 'roster-team-add-player',
    shows:
      'Add player dialog: the member list (members already on the team greyed out)',
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      await t.page
        .getByRole('button', { name: 'Add player', exact: true })
        .click();
      await t.text('Pick a guild member');
      await t.page.getByRole('button', { name: /Brightwing/ }).click();
      await t.text('Characters that come with the card');
      await t.settle(500);
    },
  },
  {
    name: 'roster-team-add-player-done',
    shows: 'The card Brightwing was added with (verified through the document)',
    init: { answers: TEAM_ANSWERS },
    continue: true,
    steps: async (t) => {
      await t.page
        .getByRole('button', { name: 'Add player', exact: true })
        .last()
        .click();
      await t.settle(1500);
      const r = await t.ipc({ action: 'docGet', type: 'roster', id: 'team' });
      const doc = r?.data?.data ?? r?.data?.doc ?? r?.data ?? {};
      const card = Object.entries(doc.players ?? {}).find(
        ([, p]) => p.discordId === '100000000000200',
      );
      if (!card) throw new Error('add player: no card for Brightwing');
      const chars = Object.values(doc.chars).filter(
        (c) => c.player === card[0],
      );
      if (card[1].role !== 'melee' && card[1].role !== 'healer')
        throw new Error(`add player: role ${card[1].role}`);
      if (chars.length !== 2 || chars[0].status === chars[1].status)
        throw new Error('add player: wrong characters');
      await t.text('Brightwing');
    },
  },
  {
    name: 'roster-team-add-character-guild',
    shows:
      "Add character with the guild's members (Blizzard): a guild-only character, a low-level one with its level, picked by hand",
    init: {
      answers: {
        ...TEAM_ANSWERS,
        'pullDesk:rosterCharacters': {
          ok: true,
          data: {
            characters: [
              ...TEAM_SEEN.map((c) => ({ ...c, inGuild: true, level: 90 })),
              {
                name: 'Brakka',
                realm: "Zul'jin",
                class: 'DEMONHUNTER',
                specId: 0,
                lastSeenAt: 0,
                pulls: 0,
                member: null,
                inGuild: true,
                level: 90,
              },
              {
                name: 'Brambank',
                realm: "Zul'jin",
                class: 'WARRIOR',
                specId: 0,
                lastSeenAt: 0,
                pulls: 0,
                member: null,
                inGuild: true,
                level: 12,
              },
            ],
            guild: {
              state: 'ok',
              guild: 'Room Forty',
              realm: "Zul'jin",
              at: Date.now() - 600e3,
              error: null,
            },
          },
        },
      },
    },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      const card = t.page.getByRole('article', { name: 'Zinic' });
      await card.getByRole('button', { name: 'Add character' }).click();
      await t.text('Add a character');
      await t.page.getByLabel('Name', { exact: true }).fill('br');
      await t.text('Seen in our pulls, or in the guild');
      await t.page.getByRole('button', { name: /Brakka/ }).waitFor();
      await t.page
        .getByRole('button', { name: /Brambank.*Level 12/ })
        .waitFor();
      await t.settle(300);
    },
  },
  {
    name: 'roster-team-add-character-guild-pick',
    shows: 'Picking a guild-only character fills its realm and class',
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('button', { name: /Brakka/ }).click();
      const dialog = t.page.getByRole('dialog');
      const realm = await dialog
        .getByLabel('Realm', { exact: true })
        .inputValue();
      const cls = await dialog.getByLabel(/^Class/).inputValue();
      if (realm !== "Zul'jin" || cls !== 'DEMONHUNTER')
        throw new Error(`guild pick: ${realm} ${cls}`);
      await t.settle(200);
    },
  },
  {
    name: 'roster-team-add-character-guild-error',
    shows:
      "Add character when Blizzard's guild list failed: the pulls still suggest, the reason shows under the list",
    init: {
      answers: {
        ...TEAM_ANSWERS,
        'pullDesk:rosterCharacters': {
          ok: true,
          data: {
            characters: TEAM_SEEN,
            guild: {
              state: 'error',
              guild: 'Room Forty',
              realm: "Zul'jin",
              at: null,
              error: "Couldn't reach Blizzard",
            },
          },
        },
      },
    },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      const card = t.page.getByRole('article', { name: 'Zinic' });
      await card.getByRole('button', { name: 'Add character' }).click();
      await t.text('Add a character');
      await t.page.getByLabel('Name', { exact: true }).fill('bre');
      await t.text('Seen in our pulls');
      await t.text(
        "The guild's member list isn't available. Couldn't reach Blizzard.",
      );
      await t.settle(300);
    },
  },
  {
    name: 'roster-team-add-character',
    shows: 'Add character on a card: typing "bre" filters the seen characters',
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      const card = t.page.getByRole('article', { name: 'Zinic' });
      await card.getByRole('button', { name: 'Add character' }).click();
      await t.text('Add a character');
      await t.page.getByLabel('Name', { exact: true }).fill('bre');
      await t.text('Seen in our pulls');
      await t.page.getByRole('button', { name: /Brenda/ }).waitFor();
      if (await t.page.getByRole('button', { name: /Brandon/ }).count())
        throw new Error('add character: "bre" matched Brandon');
      await t.settle(300);
    },
  },
  {
    name: 'roster-team-add-character-done',
    shows: 'Brenda added to Zinic as an alt (verified through the document)',
    init: { answers: TEAM_ANSWERS },
    continue: true,
    steps: async (t) => {
      await t.page.getByRole('button', { name: /Brenda/ }).click();
      const cls = await t.page
        .getByRole('dialog')
        .getByLabel(/^Class/)
        .inputValue();
      if (cls !== 'PRIEST') throw new Error(`add character: class ${cls}`);
      await t.page
        .getByRole('button', { name: 'Add character', exact: true })
        .last()
        .click();
      await t.settle(1500);
      const r = await t.ipc({ action: 'docGet', type: 'roster', id: 'team' });
      const doc = r?.data?.data ?? r?.data?.doc ?? r?.data ?? {};
      const brenda = Object.values(doc.chars ?? {}).find(
        (c) => c.name === 'Brenda',
      );
      if (
        !brenda ||
        brenda.status !== 'alt' ||
        brenda.spec !== 257 ||
        brenda.player !== 'pseed0003'
      )
        throw new Error(`add character: ${JSON.stringify(brenda)}`);
    },
  },
  {
    name: 'roster-team-character',
    shows: 'A character panel open: status, class, spec, remove',
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      await t.page.getByRole('button', { name: /^Ascendshaman/ }).click();
      await t.page.getByTestId('character-panel').waitFor();
      await t.settle(300);
    },
  },
  {
    name: 'roster-team-character-main',
    shows:
      'Main on Ascendshaman: Ascendclap becomes the alt (verified through the document)',
    init: { answers: TEAM_ANSWERS },
    continue: true,
    steps: async (t) => {
      await t.page
        .getByTestId('character-panel')
        .getByRole('button', { name: 'Main', exact: true })
        .click();
      await t.settle(1500);
      const r = await t.ipc({ action: 'docGet', type: 'roster', id: 'team' });
      const doc = r?.data?.data ?? r?.data?.doc ?? r?.data ?? {};
      if (
        doc.chars.hseed0000a1.status !== 'main' ||
        doc.chars.hseed0000.status !== 'alt'
      )
        throw new Error('make main: statuses did not swap');
      // Ctrl+Z puts it back.
      await t.page.keyboard.press('Escape');
      await t.page.locator('body').click({ position: { x: 5, y: 5 } });
      await t.settle(600);
      await t.page.keyboard.press('Control+z');
      await t.settle(1500);
      const again = await t.ipc({
        action: 'docGet',
        type: 'roster',
        id: 'team',
      });
      const back = again?.data?.data ?? again?.data?.doc ?? again?.data ?? {};
      if (back.chars.hseed0000.status !== 'main')
        throw new Error('make main: Ctrl+Z did not undo');
    },
  },
  {
    name: 'roster-team-menu',
    shows: 'Card menu (officer) on Zinic',
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      await t.page.getByRole('button', { name: 'Card menu for Zinic' }).click();
      await t.text('Change role');
      await t.settle(300);
    },
  },
  {
    name: 'roster-team-raider',
    shows:
      'A raider (Odonkey, no rosterEdit): only their own card is editable, no card menus, no Add player',
    init: {
      answers: RAIDER_ANSWERS(HARNESS_DISCORD_ID, [
        {
          key: 'odonkey-twistingnether',
          name: 'Odonkey',
          realm: 'TwistingNether',
        },
      ]),
    },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      await t.text('Overview');
      if (
        await t.page
          .getByRole('button', { name: 'Add player', exact: true })
          .count()
      )
        throw new Error('raider: sees Add player');
      if (await t.page.getByRole('button', { name: /^Card menu/ }).count())
        throw new Error('raider: sees card menus');
      if (
        await t.page
          .getByRole('button', { name: 'Edit the gear floor' })
          .count()
      )
        throw new Error('raider: sees the gear floor pencil');
      const own = t.page.getByRole('article', { name: 'Odonkey' });
      await own.getByRole('button', { name: /Add a note/ }).click();
      await t.page.getByLabel('Note for Odonkey').fill('Late on Tuesday');
      await t.page.keyboard.press('Enter');
      await own.getByRole('button', { name: 'Add character' }).waitFor();
      const other = t.page.getByRole('article', { name: 'Zinic' });
      if (await other.getByRole('button', { name: 'Add character' }).count())
        throw new Error("raider: can add to someone else's card");
      if (await other.getByRole('button', { name: /^Zinic,/ }).count())
        throw new Error("raider: other card's characters are buttons");
      await t.settle(1200);
      await own.scrollIntoViewIfNeeded();
    },
  },
  {
    name: 'roster-team-raider-new',
    shows:
      'A raider with no card: "Add my card" and its dialog (their linked characters come along)',
    init: {
      answers: RAIDER_ANSWERS('100000000000999', [
        { key: 'brightwing-kazzak', name: 'Brightwing', realm: 'Kazzak' },
        { key: 'brightalt-kazzak', name: 'Brightalt', realm: 'Kazzak' },
      ]),
    },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      await t.page.getByRole('button', { name: 'Add my card' }).click();
      await t.text('Your own card on the raid team');
      await t.text('Characters that come with the card');
      await t.settle(400);
    },
  },
  {
    name: 'roster-team-small',
    shows: 'Raid team at 1024x640',
    viewport: smallest,
    init: { answers: TEAM_ANSWERS },
    steps: async (t) => {
      await clearTeam(t);
      await seedTeam(t);
      await teamPrefs(t);
      await openRoster(t, 'team');
      await t.text('Overview');
      await t.settle(600);
    },
  },
);

// --- wave 3: team, fix round (real server) ---
scenes.push({
  name: 'roster-team-real-suggestions',
  shows:
    'Add character with the real /roster/characters (no rosterCharacters mock): suggestions come from the server',
  init: {
    answers: {
      'pullDesk:members': TEAM_ANSWERS['pullDesk:members'],
      'pullDesk:rosterReport': TEAM_REPORT,
    },
  },
  steps: async (t) => {
    await clearTeam(t);
    await seedTeam(t);
    await teamPrefs(t);
    await openRoster(t, 'team');
    await t.page
      .getByRole('article', { name: 'Zinic' })
      .getByRole('button', { name: 'Add character' })
      .click();
    await t.text('Add a character');
    await t.settle(1500);
    const real = await t.ipc({ action: 'rosterCharacters' });
    const names = (real?.data?.characters ?? []).map((c) => c.name);
    const shown = await t.page
      .getByRole('list', { name: 'Characters seen in our pulls' })
      .getByRole('button')
      .count();
    if (!names.length)
      throw new Error(
        `real suggestions: server answered ${JSON.stringify(real).slice(0, 200)}`,
      );
    if (!shown && !(await t.page.getByText(/Nobody new has been seen/).count()))
      throw new Error(
        'real suggestions: dialog shows neither list nor empty line',
      );
  },
});
scenes.push({
  name: 'roster-team-raider-cap',
  shows:
    'A raider with 8 characters on their card: Add character is disabled with a hint',
  init: {
    answers: RAIDER_ANSWERS(HARNESS_DISCORD_ID, [
      {
        key: 'odonkey-twistingnether',
        name: 'Odonkey',
        realm: 'TwistingNether',
      },
    ]),
  },
  steps: async (t) => {
    await clearTeam(t);
    await seedTeam(t);
    await seedRoster(
      t,
      Array.from({ length: 6 }, (_, i) => ({
        op: 'set',
        path: ['chars', `hcap000${i}`],
        value: {
          player: rosterPid(5),
          name: `Odoalt${i}`,
          realm: 'TwistingNether',
          class: 'MONK',
          spec: 269,
          status: 'alt',
        },
      })),
    );
    await teamPrefs(t);
    await openRoster(t, 'team');
    const btn = t.page
      .getByRole('article', { name: 'Odonkey' })
      .getByRole('button', { name: 'Add character' });
    await btn.waitFor();
    if (!(await btn.isDisabled()))
      throw new Error('cap: Add character is enabled at 8');
  },
});

// --- wave 4: calendar (foundation) ---
// Shared documents `calendar/config`, `calendar/away`, `signups/<week>`
// (guild-cloud-server/calendar.mjs). Nights are derived from the schedules,
// so scenes compute them with the server's own `nightsBetween`.
import { nightsBetween as calendarNights } from '../../guild-cloud-server/calendar.mjs';

/** Room Forty's raid schedule: Mon/Tue/Wed Mythic, 8:00–11:30 PM Eastern, from 8 weeks ago. */
export const SAMPLE_SCHEDULE_ID = 'sseedrm40';
export const sampleCalendarConfig = (ms = Date.now()) => ({
  tz: 'America/New_York',
  schedules: {
    [SAMPLE_SCHEDULE_ID]: {
      days: [1, 2, 3],
      start: '20:00',
      end: '23:30',
      difficultyId: 16,
      from: new Date(ms - 56 * 86400000).toISOString().slice(0, 10),
      until: null,
      title: 'Mythic',
    },
  },
});
export const SAMPLE_CALENDAR_OPS = (ms = Date.now()) => {
  const config = sampleCalendarConfig(ms);
  // Scenes share the keep: clear cancellations an earlier scene left on the
  // sample nights around now, so each scene starts from the plain schedule.
  const uncancel = calendarNights(
    config,
    ms - 28 * 86400000,
    ms + 28 * 86400000,
  ).map((n) => ({
    op: 'del',
    path: ['cancelled', n.id],
  }));
  return [
    { op: 'set', path: ['tz'], value: config.tz },
    {
      op: 'set',
      path: ['schedules', SAMPLE_SCHEDULE_ID],
      value: config.schedules[SAMPLE_SCHEDULE_ID],
    },
    ...uncancel,
  ];
};

/** The sample schedule's nights starting in [from, to) (epoch ms). */
export const sampleNights = (from, to, config = sampleCalendarConfig()) =>
  calendarNights(config, from, to);

/** Write `calendar/config` (the sample schedule unless told otherwise). */
export async function seedCalendar(t, ops = SAMPLE_CALENDAR_OPS()) {
  await seedDoc(t, 'calendar', 'config', ops);
}

/** Write `calendar/away`. */
export async function seedAway(t, ops) {
  await seedDoc(t, 'calendar', 'away', ops);
}

const SAMPLE_STATUSES = [
  'present',
  'present',
  'present',
  'late',
  'tentative',
  'standby',
  'absent',
  null,
];
/**
 * Answers for these nights (as the owner, who may answer for anyone): a
 * fixed mix per raider so screenshots are stable; null = left Pending.
 * Odonkey (index 5, the harness user's card) is left Pending.
 */
export const sampleSignupOps = (nights, by = HARNESS_DISCORD_ID) =>
  nights.flatMap((night, n) =>
    RAIDERS.map((_, i) => i)
      .filter((i) => i !== 5)
      .map((i) => [i, SAMPLE_STATUSES[(i + n * 3) % SAMPLE_STATUSES.length]])
      .filter(([, status]) => status)
      .map(([i, status]) => ({
        op: 'set',
        path: ['nights', night.id, rosterPid(i)],
        value: {
          status,
          by,
          at: night.startAt - 86400000,
          ...(status === 'late' ? { note: 'Work runs late' } : {}),
        },
      })),
  );

/** Write the answers for `nights` into their weeks' signups documents. */
export async function seedSignups(t, nights, opsFor = sampleSignupOps) {
  const byWeek = new Map();
  for (const night of nights)
    byWeek.set(night.week, [...(byWeek.get(night.week) ?? []), night]);
  for (const [week, list] of byWeek)
    await seedDoc(t, 'signups', week, opsFor(list));
}

/** Open the Calendar page at a tab ('calendar', 'attendance', 'schedule') and wait for it. */
export async function openCalendar(t, tab = 'calendar') {
  await t.page.evaluate((v) => {
    localStorage.setItem('rf-calendar-tab', v);
    sessionStorage.setItem('rf-page', 'Calendar');
  }, tab);
  await t.page.reload();
  await t.page
    .getByRole('main', { name: 'Calendar' })
    .waitFor({ timeout: 20000 });
  await t.settle(800);
}

scenes.push({
  name: 'calendar-shell',
  shows:
    'Calendar page shell (foundation): the tabs, a seeded schedule and this week’s answers',
  steps: async (t) => {
    await seedRoster(t);
    await seedCalendar(t);
    const now = Date.now();
    await seedSignups(t, sampleNights(now - 7 * 86400000, now + 14 * 86400000));
    await openCalendar(t, 'calendar');
  },
});

// --- wave 4: calendar tab (month grid, night detail, my answers, bulk, time away) ---
const CAL_TALL = { width: 1440, height: 1500 };
const AWAY_SEED_ID = 'aseedaway1';
const guildDate = (ms) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(
    new Date(ms),
  );

/** A fresh calendar: roster, the sample schedule, answers for ±3 weeks, no time away. */
async function seedCalendarTab(t, rosterOps = SAMPLE_ROSTER_OPS) {
  await seedRoster(t, rosterOps);
  await seedCalendar(t);
  await seedAway(t, [{ op: 'del', path: ['away', AWAY_SEED_ID] }]);
  const now = Date.now();
  const nights = sampleNights(now - 21 * 86400000, now + 28 * 86400000);
  // Odonkey (the harness user) starts In on every night, whatever an earlier scene posted.
  await seedSignups(t, nights, (list) => [
    ...sampleSignupOps(list),
    ...list.map((n) => ({ op: 'del', path: ['nights', n.id, rosterPid(5)] })),
  ]);
  return { now, nights };
}

/** The next night that hasn't started. */
const nextNight = (nights, now) => nights.find((n) => n.startAt > now + 60000);

/** Open a night in the grid: its month, then its block. */
async function pickNight(t, night) {
  await t.page.getByRole('button', { name: 'Today', exact: true }).click();
  const here = guildDate(Date.now()).slice(0, 7);
  if (night.date.slice(0, 7) !== here)
    await t.page.getByRole('button', { name: 'Next month' }).click();
  await t.page.locator(`[data-night="${night.id}"]`).click();
  await t.settle(300);
}

const calRaider = (discordId = HARNESS_DISCORD_ID) => ({
  'pullDesk:permissionsMe': {
    ok: true,
    data: {
      owner: false,
      viewAs: null,
      roles: ['raider'],
      can: {
        calendarView: true,
        calendarEdit: false,
        rosterView: true,
        planView: true,
      },
    },
  },
  'pullDesk:membersMe': {
    ok: true,
    data: {
      discordId,
      userName: 'Odonkey',
      buckets: ['raider'],
      characters: [
        {
          key: 'odonkey-twistingnether',
          name: 'Odonkey',
          realm: 'TwistingNether',
        },
      ],
    },
  },
});

/** The owner (an officer), with the harness user's Discord id so their card is found. */
const calOwner = () => ({
  'pullDesk:membersMe': {
    ok: true,
    data: {
      discordId: HARNESS_DISCORD_ID,
      userName: 'Odonkey',
      buckets: ['raider'],
      characters: [
        {
          key: 'odonkey-twistingnether',
          name: 'Odonkey',
          realm: 'TwistingNether',
        },
      ],
    },
  },
});

scenes.push(
  {
    name: 'cal-month-grid',
    init: { answers: calOwner() },
    shows:
      'Month grid with the raid nights and out/late tallies; the next night open in the detail panel: "You\'re in", then everyone as Out / Late / In',
    viewport: CAL_TALL,
    steps: async (t) => {
      await seedCalendarTab(t);
      await openCalendar(t, 'calendar');
      await t.page.getByRole('region', { name: 'Night detail' }).waitFor();
      await t.settle(600);
    },
  },
  {
    name: 'cal-month-answer',
    init: { answers: calOwner() },
    shows:
      'Odonkey posted out of the next open night with a reason: the Out chip in the grid and the pressed button in the detail',
    viewport: CAL_TALL,
    steps: async (t) => {
      const { now, nights } = await seedCalendarTab(t);
      const night = nextNight(nights, now);
      await openCalendar(t, 'calendar');
      await pickNight(t, night);
      const mine = t.page.getByRole('region', { name: 'My raid' });
      await mine.getByLabel('Reason').fill('Visiting family');
      await mine.getByRole('button', { name: "I'm out" }).click();
      await t.page
        .locator(`[data-night="${night.id}"] [data-status="out"]`)
        .waitFor({ timeout: 10000 });
      await t.settle(800);
    },
  },
  {
    name: 'cal-month-bulk',
    init: { answers: calOwner() },
    shows:
      'Several nights: all upcoming nights this month picked, "I\'ll be late" chosen with a reason, the picked nights ticked in the grid',
    viewport: CAL_TALL,
    steps: async (t) => {
      await seedCalendarTab(t);
      await openCalendar(t, 'calendar');
      await t.page
        .getByRole('button', { name: 'Post out for several nights' })
        .click();
      await t.page
        .getByRole('button', { name: /All nights this month/ })
        .click();
      await t.page
        .getByRole('group', { name: 'Choice for the picked nights' })
        .getByRole('button', { name: "I'll be late" })
        .click();
      await t.page
        .getByLabel('Reason for the picked nights')
        .fill('Work runs late');
      await t.settle(500);
    },
  },
  {
    name: 'cal-month-away',
    init: { answers: calOwner() },
    shows:
      'Time away: one entry for Odonkey in the list, and the detail shows him out because of his time away on a night inside it',
    viewport: CAL_TALL,
    steps: async (t) => {
      const { now } = await seedCalendarTab(t);
      await seedAway(t, [
        {
          op: 'set',
          path: ['away', AWAY_SEED_ID],
          value: {
            pid: rosterPid(5),
            from: guildDate(now - 86400000),
            to: guildDate(now + 9 * 86400000),
            note: 'Family trip',
            by: HARNESS_DISCORD_ID,
          },
        },
      ]);
      await openCalendar(t, 'calendar');
      await t.page
        .getByRole('region', { name: 'Night detail' })
        .getByText('(time away)')
        .first()
        .waitFor();
      await t.settle(600);
    },
  },
  {
    name: 'cal-month-raider',
    shows:
      'A raider (no calendarEdit): no per-person menus, only their own post out and time away',
    viewport: CAL_TALL,
    init: { answers: calRaider() },
    steps: async (t) => {
      await seedCalendarTab(t);
      await openCalendar(t, 'calendar');
      await t.page.getByRole('region', { name: 'Night detail' }).waitFor();
      if (await t.page.getByLabel(/^Set .+ to in, late or out$/).count())
        throw new Error('raider: sees the officer menus');
      await t.settle(600);
    },
  },
  {
    name: 'cal-month-nocard',
    shows:
      'Odonkey has no linked card: the "Claim your spot" callout on top, the rest stays readable, post out buttons disabled with a reason',
    viewport: CAL_TALL,
    init: { answers: calRaider() },
    steps: async (t) => {
      await seedCalendarTab(t, [
        ...SAMPLE_ROSTER_OPS,
        {
          op: 'set',
          path: ['players', rosterPid(5), 'discordId'],
          value: null,
        },
      ]);
      await openCalendar(t, 'calendar');
      await t.text('Claim your spot on the roster to post out.');
      await t.settle(600);
    },
  },
  {
    name: 'cal-month-empty',
    shows:
      'No schedules and no one-off nights: the empty state pointing at the Schedule tab',
    steps: async (t) => {
      await seedRoster(t);
      await seedCalendar(t, [
        { op: 'del', path: ['schedules', SAMPLE_SCHEDULE_ID] },
      ]);
      await openCalendar(t, 'calendar');
      await t.text('No raid nights yet');
      await t.settle(400);
    },
  },
);

// --- wave 4: schedule and attendance ---
// The officers' Schedule tab and the Attendance tab. The attendance endpoint is
// built separately (server), so these scenes answer `pullDesk:calendarAttendance`
// with a made-up report (fixtures/attendance.mjs) built on the seeded nights.
import { attendanceFixture } from './fixtures/attendance.mjs';

/** Empty `calendar/config` (the docs live on between scenes). */
async function resetCalendar(t) {
  const r = await t.ipc({ action: 'docGet', type: 'calendar', id: 'config' });
  const doc = r?.data?.data ?? r?.data?.doc ?? r?.data ?? {};
  const ops = ['schedules', 'extra', 'cancelled', 'marks'].flatMap((section) =>
    Object.keys(doc[section] ?? {}).map((id) => ({
      op: 'del',
      path: [section, id],
    })),
  );
  if (ops.length) await seedDoc(t, 'calendar', 'config', ops);
}

const DAY_MS = 86400000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The schedule list scenes' config: RM40, an ended Thursday schedule and a one-off night. */
const scheduleScreenOps = (now, cancelledNightId) => [
  ...SAMPLE_CALENDAR_OPS(now),
  {
    op: 'set',
    path: ['schedules', 'spastthu01'],
    value: {
      days: [4],
      start: '20:00',
      end: '23:00',
      difficultyId: 15,
      from: isoDay(now - 140 * DAY_MS),
      until: isoDay(now - 63 * DAY_MS),
      title: 'Heroic Thursdays',
    },
  },
  {
    op: 'set',
    path: ['extra', `${isoDay(now + 10 * DAY_MS)}-xseedextra1`],
    value: {
      date: isoDay(now + 10 * DAY_MS),
      start: '19:00',
      end: '22:00',
      difficultyId: 15,
      title: 'Heroic clear',
    },
  },
  ...(cancelledNightId
    ? [
        {
          op: 'set',
          path: ['cancelled', cancelledNightId],
          value: {
            by: HARNESS_DISCORD_ID,
            at: now - DAY_MS,
            note: 'Bank holiday',
          },
        },
      ]
    : []),
];

/** Past and upcoming nights of the sample schedule for the attendance scenes, one cancelled. */
const ATTENDANCE_NOW = Date.now();
const ATTENDANCE_NIGHTS = (() => {
  const list = sampleNights(
    ATTENDANCE_NOW - 18 * DAY_MS,
    ATTENDANCE_NOW + 5 * DAY_MS,
    sampleCalendarConfig(ATTENDANCE_NOW),
  );
  const past = list.filter((n) => n.startAt <= ATTENDANCE_NOW);
  return { list, cancelledId: past[past.length - 4]?.id ?? null };
})();
const ATTENDANCE_REPORT = attendanceFixture(
  ATTENDANCE_NIGHTS.list.map((n) => ({
    ...n,
    cancelled: n.id === ATTENDANCE_NIGHTS.cancelledId,
  })),
  { now: ATTENDANCE_NOW },
);
// The report is answered before the page loads (a reload would drop `t.answer`).
const ATTENDANCE_ANSWERS = {
  'pullDesk:calendarAttendance': { ok: true, data: ATTENDANCE_REPORT },
};

const attendanceScene = async (t) => {
  await clearTeam(t);
  await seedRoster(t);
  await resetCalendar(t);
  const ops = SAMPLE_CALENDAR_OPS(ATTENDANCE_NOW);
  if (ATTENDANCE_NIGHTS.cancelledId) {
    ops.push({
      op: 'set',
      path: ['cancelled', ATTENDANCE_NIGHTS.cancelledId],
      value: {
        by: HARNESS_DISCORD_ID,
        at: ATTENDANCE_NOW - DAY_MS,
        note: 'Bank holiday',
      },
    });
  }
  // The officer's mark the report shows as marked (Yargi, There).
  const marked = ATTENDANCE_REPORT.nights.find(
    (n) =>
      n.nightId &&
      n.players.pseed0013?.marked &&
      n.players.pseed0013.result === 'attended',
  );
  if (marked)
    ops.push({
      op: 'set',
      path: ['marks', marked.nightId, 'pseed0013'],
      value: 'benched',
    });
  await seedCalendar(t, ops);
  await openCalendar(t, 'attendance');
};

const CALENDAR_RAIDER_ANSWERS = {
  ...RAIDER_ANSWERS(HARNESS_DISCORD_ID, [
    { key: 'odonkey-twistingnether', name: 'Odonkey', realm: 'TwistingNether' },
  ]),
  ...ATTENDANCE_ANSWERS,
  'pullDesk:permissionsMe': {
    ok: true,
    data: {
      owner: false,
      viewAs: null,
      roles: ['raider'],
      can: {
        calendarView: true,
        calendarEdit: false,
        rosterView: true,
        rosterEdit: false,
        planView: true,
      },
    },
  },
};

scenes.push(
  {
    name: 'cal-schedule-list',
    shows:
      'Schedule tab (officer): guild time zone, the Room Forty schedule, an ended schedule under Past schedules, the next eight weeks of nights with a one-off night',
    steps: async (t) => {
      const now = Date.now();
      await clearTeam(t);
      await seedRoster(t);
      await resetCalendar(t);
      await seedCalendar(t, scheduleScreenOps(now, null));
      await openCalendar(t, 'schedule');
      await t.text('Raid schedules');
      await t.page.getByRole('button', { name: /Past schedules/ }).click();
      await t.page.getByRole('list', { name: 'Past schedules' }).waitFor();
      await t.settle(300);
    },
  },
  {
    name: 'cal-schedule-edit',
    shows:
      'Edit schedule dialog: Thursday added and a new start time, "Apply from" tomorrow, and the line saying what changes',
    steps: async (t) => {
      const now = Date.now();
      await clearTeam(t);
      await seedRoster(t);
      await resetCalendar(t);
      await seedCalendar(t, scheduleScreenOps(now, null));
      await openCalendar(t, 'schedule');
      await t.page
        .getByRole('button', { name: /^Edit Mythic, Mon, Tue, Wed/ })
        .click();
      const dialog = t.page.getByRole('dialog');
      await dialog.getByRole('checkbox', { name: 'Thu' }).click();
      await dialog.getByRole('checkbox', { name: 'Mon' }).click();
      await dialog.getByPlaceholder('20:00').first().fill('19:30');
      await dialog.getByTestId('schedule-preview').waitFor();
      const preview = await dialog.getByTestId('schedule-preview').innerText();
      if (!/Adds Thu/.test(preview) || !/Mon nights end after/.test(preview))
        throw new Error(`edit preview: ${preview}`);
      await t.settle(300);
    },
  },
  {
    name: 'cal-schedule-after-edit',
    shows:
      'Schedule tab after saving that edit (old schedule ends the day before, new one from tomorrow) and after adding a one-off night',
    steps: async (t) => {
      const now = Date.now();
      await clearTeam(t);
      await seedRoster(t);
      await resetCalendar(t);
      await seedCalendar(t, [...SAMPLE_CALENDAR_OPS(now)]);
      await openCalendar(t, 'schedule');
      await t.page
        .getByRole('button', { name: /^Edit Mythic, Mon, Tue, Wed/ })
        .click();
      const dialog = t.page.getByRole('dialog');
      await dialog.getByRole('checkbox', { name: 'Thu' }).click();
      await dialog.getByRole('button', { name: 'Save change' }).click();
      await t.page
        .getByRole('list', { name: 'Raid schedules' })
        .getByRole('listitem')
        .nth(1)
        .waitFor({ timeout: 10000 });
      await t.page.getByRole('button', { name: 'Add a one-off night' }).click();
      const extra = t.page.getByRole('dialog');
      await extra.getByLabel('Title (optional)').fill('Mythic extra pulls');
      await extra.getByRole('button', { name: 'Add night' }).click();
      await t.page.getByText('One-off').first().waitFor({ timeout: 10000 });
      await t.settle(500);
    },
  },
  {
    name: 'cal-schedule-cancel',
    shows:
      'Schedule tab with a cancelled night (struck through, with its note) next to Restore, and Cancel on the others',
    steps: async (t) => {
      const now = Date.now();
      await clearTeam(t);
      await seedRoster(t);
      await resetCalendar(t);
      const [soon] = sampleNights(now + DAY_MS, now + 14 * DAY_MS);
      await seedCalendar(t, scheduleScreenOps(now, soon.id));
      await openCalendar(t, 'schedule');
      await t.page.getByRole('button', { name: /^Restore/ }).waitFor();
      await t.settle(300);
    },
  },
  {
    name: 'cal-attendance-table',
    viewport: CAL_TALL,
    shows:
      'Attendance tab (officer): 20 players by role × the last weeks of nights (newest first), a cancelled and an unscheduled night, a no-logs night, a marked cell, per-player rate, a late starter and one not in the app, the no-pulls list, and the notes (Warcraft Logs, unmatched names)',
    init: { answers: ATTENDANCE_ANSWERS },
    steps: async (t) => {
      await attendanceScene(t);
      await t.text('No pulls and no post out');
      await t.text('Not in the app yet');
      await t.settle(300);
    },
  },
  {
    name: 'cal-attendance-mark',
    shows:
      'Attendance tab (officer): the mark menu open on a past night (There / Out / No-show) after choosing Out',
    init: { answers: ATTENDANCE_ANSWERS },
    steps: async (t) => {
      await attendanceScene(t);
      const cell = t.page
        .locator(
          'tr[data-pid="pseed0013"] button[aria-label*="Mark this night"]',
        )
        .first();
      await cell.waitFor({ timeout: 10000 });
      await cell.click();
      const menu = t.page.getByRole('dialog');
      await menu.getByRole('button', { name: 'Out' }).click();
      await t.settle(1200);
      const marks = await t.ipc({
        action: 'docGet',
        type: 'calendar',
        id: 'config',
      });
      const doc = marks?.data?.data ?? marks?.data?.doc ?? marks?.data ?? {};
      if (
        !Object.values(doc.marks ?? {}).some((m) => m.pseed0013 === 'excused')
      )
        throw new Error(`mark not saved `);
      await cell.click();
      await t.page
        .getByRole('dialog')
        .getByRole('button', { name: 'Clear the mark' })
        .waitFor();
      await t.settle(900);
    },
  },
  {
    name: 'cal-attendance-raider',
    shows:
      'Attendance tab as a raider (no calendarEdit): the same table without any mark controls or officer hint',
    init: { answers: CALENDAR_RAIDER_ANSWERS },
    steps: async (t) => {
      await attendanceScene(t);
      await t.text('Unmatched in logs');
      if (await t.page.getByRole('button', { name: /Mark this night/ }).count())
        throw new Error('raider: sees mark buttons');
      if (await t.page.getByRole('tab', { name: 'Schedule' }).count())
        throw new Error('raider: sees the Schedule tab');
      if (await t.page.getByText('No pulls and no post out').count())
        throw new Error('raider: sees the no-pulls list');
      await t.settle(300);
    },
  },
  {
    name: 'cal-attendance-old-server',
    shows:
      'Attendance tab when the guild server answers 404: "Attendance needs the guild server update", not an error',
    init: {
      answers: {
        'pullDesk:calendarAttendance': {
          ok: false,
          error: 'Unknown API route',
          status: 404,
        },
      },
    },
    steps: async (t) => {
      await clearTeam(t);
      await seedRoster(t);
      await seedCalendar(t);
      await openCalendar(t, 'attendance');
      await t.text('Attendance needs the guild server update');
      await t.settle(300);
    },
  },
);

// --- wave 4: home next raid and setup signups ---
// Home's "Next raid" card (next night, who is out, posting out) and the
// post out badges + "Bench everyone who's out" on Roster -> Setups. Both read the
// sample schedule and answers from the calendar foundation helpers above.

// The harness user's own post out (owner, Odonkey's card): membersMe gives the Discord id the card claims.
const OWNER_AS_ODONKEY = {
  answers: {
    'pullDesk:membersMe': {
      ok: true,
      data: {
        discordId: HARNESS_DISCORD_ID,
        userName: 'Odonkey',
        buckets: ['owner'],
        characters: [],
      },
    },
  },
};

const openHomeCard = async (t) => {
  await t.page.evaluate(() => sessionStorage.setItem('rf-page', 'Home'));
  await t.page.reload();
  await t.page.getByRole('main', { name: 'Home' }).waitFor({ timeout: 20000 });
  await t.page.locator('[data-card="next-raid"]').waitFor({ timeout: 20000 });
  await t.page
    .locator(
      '[data-card="next-raid"] [data-testid="next-raid-when"], [data-card="next-raid"] [data-state="empty"]',
    )
    .first()
    .waitFor({ timeout: 20000 });
  await t.settle(800);
};

/** Post outs for the next two weeks, Odonkey In; clears any seeded time away. */
async function seedNextRaid(t) {
  await seedRoster(t);
  await seedCalendar(t);
  await seedAway(t, [{ op: 'del', path: ['away', 'aseedaway1'] }]);
  const now = Date.now();
  // Odonkey (the harness user) stays In: drop an answer an earlier run left in the keep.
  await seedSignups(
    t,
    sampleNights(now - 86400000, now + 15 * 86400000),
    (list) => [
      ...list.map((n) => ({ op: 'del', path: ['nights', n.id, rosterPid(5)] })),
      ...sampleSignupOps(list),
    ],
  );
}

scenes.push(
  {
    name: 'home-next-raid',
    shows:
      'Home with the Next raid card: when, who is out or late with reasons, and Odonkey "You\'re in"',
    init: OWNER_AS_ODONKEY,
    steps: async (t) => {
      await seedNextRaid(t);
      await openHomeCard(t);
    },
  },
  {
    name: 'home-next-raid-answered',
    shows:
      "The Next raid card after one click on I'm out: \"You're out\", listed under Who's out, I can make it offered",
    continue: true,
    steps: async (t) => {
      const card = t.page.locator('[data-card="next-raid"]');
      await card.getByRole('button', { name: "I'm out" }).click();
      await card
        .locator('[data-testid="next-raid-answer"][data-posted="out"]')
        .waitFor({ timeout: 10000 });
      await t.settle(600);
    },
  },
  {
    name: 'home-next-raid-empty',
    shows:
      'The Next raid card with no schedule at all: "No raid nights yet" and the officer link',
    steps: async (t) => {
      await seedRoster(t);
      await seedCalendar(t, [
        { op: 'del', path: ['schedules', SAMPLE_SCHEDULE_ID] },
      ]);
      await openHomeCard(t);
    },
  },
);

/** Calendar for the setup's difficulty, this week's answers, two players Absent all week, one away. */
async function seedSetupSignups(t, difficultyId) {
  await seedRoster(t);
  const config = sampleCalendarConfig();
  const schedule = { ...config.schedules[SAMPLE_SCHEDULE_ID], difficultyId };
  await seedCalendar(t, [
    { op: 'set', path: ['tz'], value: config.tz },
    { op: 'set', path: ['schedules', SAMPLE_SCHEDULE_ID], value: schedule },
  ]);
  const week = planWeek();
  const from = Date.parse(`${week}T15:00:00Z`);
  const nights = sampleNights(from, from + 7 * 86400000, {
    ...config,
    schedules: { [SAMPLE_SCHEDULE_ID]: schedule },
  }).filter((n) => n.week === week);
  const absentAll = [3, 8, 14];
  // Player 9 never posts: their time away (below) reads as Out.
  await seedSignups(t, nights, (list) => [
    ...sampleSignupOps(list),
    ...list.map((n) => ({ op: 'del', path: ['nights', n.id, rosterPid(9)] })),
    ...list.flatMap((n) =>
      absentAll.map((i) => ({
        op: 'set',
        path: ['nights', n.id, rosterPid(i)],
        value: {
          status: 'absent',
          by: HARNESS_DISCORD_ID,
          at: n.startAt - 86400000,
          note: i === 8 ? 'Away at a wedding' : undefined,
        },
      })),
    ),
  ]);
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  await seedAway(t, [
    {
      op: 'set',
      path: ['away', 'aseedaway1'],
      value: {
        pid: rosterPid(9),
        from: day(from - 86400000),
        to: day(from + 8 * 86400000),
        note: 'Holiday',
        by: HARNESS_DISCORD_ID,
      },
    },
  ]);
  return nights.length;
}

scenes.push(
  {
    name: 'roster-setups-signups',
    shows:
      "Roster Setups with the post out summary line, Bench everyone who's out, and a badge per Out or Late night on each player row",
    init: OWNER_AS_ODONKEY,
    steps: async (t) => {
      const { bosses, difficultyId } = await setupBossList(t);
      await seedSetupSignups(t, difficultyId);
      await seedSetup(t, difficultyId, setupBossOps(bosses));
      await t.page.evaluate(
        (d) => localStorage.setItem('rf-roster-setup-difficulty', String(d)),
        difficultyId,
      );
      await openRoster(t, 'setups');
      await t.page
        .getByRole('grid', { name: 'Setup grid' })
        .waitFor({ timeout: 20000 });
      await t.page
        .locator('[data-testid="setup-signups"]')
        .waitFor({ timeout: 20000 });
      await t.settle(800);
    },
  },
  {
    name: 'roster-setups-signups-bench',
    shows:
      'After Bench everyone who\'s out: the toast ("Benched N players on M bosses", pinned seat left alone) and the benched rows',
    continue: true,
    steps: async (t) => {
      await t.page
        .getByRole('button', { name: /Bench everyone who's out/ })
        .click();
      await t.text('Benched');
      await t.settle(700);
    },
  },
);

// --- wave 4 fixes: w3 ---
scenes.push({
  name: 'home-next-raid-cancelled',
  shows:
    'Next raid card when the very next night is cancelled: the notice above the following night, counts over every roster card',
  init: OWNER_AS_ODONKEY,
  steps: async (t) => {
    await seedNextRaid(t);
    const now = Date.now();
    const first = sampleNights(now - 3600000, now + 15 * 86400000).find(
      (n) => n.endAt > now,
    );
    await seedCalendar(t, [
      {
        op: 'set',
        path: ['cancelled', first.id],
        value: { by: HARNESS_DISCORD_ID, at: now },
      },
    ]);
    await openHomeCard(t);
    await t.page
      .locator('[data-testid="next-raid-cancelled"]')
      .waitFor({ timeout: 10000 });
  },
});

// --- wave 4 fixes: w2 ---
scenes.push(
  {
    name: 'cal-schedule-fix-edit-past',
    shows:
      'Edit dialog on a schedule that ends in 2 weeks: Apply from before today is refused (min today, red message), the end date is kept',
    steps: async (t) => {
      const now = Date.now();
      await clearTeam(t);
      await seedRoster(t);
      await resetCalendar(t);
      await seedCalendar(t, [
        ...SAMPLE_CALENDAR_OPS(now),
        {
          op: 'set',
          path: ['schedules', SAMPLE_SCHEDULE_ID, 'until'],
          value: isoDay(now + 14 * DAY_MS),
        },
      ]);
      await openCalendar(t, 'schedule');
      await t.page
        .getByRole('button', { name: /^Edit Mythic, Mon, Tue, Wed/ })
        .click();
      const dialog = t.page.getByRole('dialog');
      await dialog.getByLabel('Apply from').fill(isoDay(now - 10 * DAY_MS));
      await dialog.getByText(/Apply from today or later/).waitFor();
      if (
        !(await dialog
          .getByRole('button', { name: 'Save change' })
          .isDisabled())
      )
        throw new Error('save not disabled');
      await t.settle(300);
    },
  },
  {
    name: 'cal-schedule-fix-add-past',
    shows:
      'Add a schedule starting in the past: allowed, with the note that nights before today appear in attendance',
    steps: async (t) => {
      const now = Date.now();
      await clearTeam(t);
      await seedRoster(t);
      await resetCalendar(t);
      await seedCalendar(t, SAMPLE_CALENDAR_OPS(now));
      await openCalendar(t, 'schedule');
      await t.page.getByRole('button', { name: 'Add schedule' }).click();
      const dialog = t.page.getByRole('dialog');
      await dialog.getByRole('checkbox', { name: 'Thu' }).click();
      await dialog.getByLabel('Starts on').fill(isoDay(now - 30 * DAY_MS));
      await dialog
        .getByText('Nights before today will appear in attendance.')
        .waitFor();
      await t.settle(300);
    },
  },
);

// --- wave 4 fixes: w1 ---
scenes.push({
  name: 'cal-month-fix-raider-away',
  shows:
    'A raider with time away that has started: "End early" instead of Remove; the add form starts at today',
  viewport: CAL_TALL,
  init: { answers: calRaider() },
  steps: async (t) => {
    const { now } = await seedCalendarTab(t);
    await seedAway(t, [
      {
        op: 'set',
        path: ['away', AWAY_SEED_ID],
        value: {
          pid: rosterPid(5),
          from: guildDate(now - 86400000),
          to: guildDate(now + 9 * 86400000),
          note: 'Family trip',
          by: HARNESS_DISCORD_ID,
        },
      },
    ]);
    await openCalendar(t, 'calendar');
    await t.page
      .getByRole('button', { name: /^End time away early/ })
      .waitFor();
    if (await t.page.getByRole('button', { name: /^Remove time away/ }).count())
      throw new Error('raider can remove a started entry');
    await t.settle(500);
  },
});

// --- wave 4 fixes: nf2 ---
scenes.push(
  {
    name: 'cal-schedule-nf2-nochange',
    shows:
      'Edit dialog opened and left alone: "Nothing changes." and Save change is disabled; a title-only edit shows the in-place line and Save works',
    steps: async (t) => {
      const now = Date.now();
      await clearTeam(t);
      await seedRoster(t);
      await resetCalendar(t);
      await seedCalendar(t, SAMPLE_CALENDAR_OPS(now));
      await openCalendar(t, 'schedule');
      await t.page
        .getByRole('button', { name: /^Edit Mythic, Mon, Tue, Wed/ })
        .click();
      const dialog = t.page.getByRole('dialog');
      await dialog.getByText('Nothing changes.').waitFor();
      if (
        !(await dialog
          .getByRole('button', { name: 'Save change' })
          .isDisabled())
      )
        throw new Error('save not disabled when nothing changed');
      await dialog.getByLabel('Title (optional)').fill('Prog night');
      await dialog.getByText(/Only the title changes/).waitFor();
      if (
        await dialog.getByRole('button', { name: 'Save change' }).isDisabled()
      )
        throw new Error('save disabled for a title change');
      await t.settle(300);
    },
  },
  {
    name: 'cal-schedule-nf2-split-warning',
    shows:
      'Edit dialog with a time change: the line says answers, cancellations and marks from that date on start over',
    steps: async (t) => {
      const now = Date.now();
      await clearTeam(t);
      await seedRoster(t);
      await resetCalendar(t);
      await seedCalendar(t, SAMPLE_CALENDAR_OPS(now));
      await openCalendar(t, 'schedule');
      await t.page
        .getByRole('button', { name: /^Edit Mythic, Mon, Tue, Wed/ })
        .click();
      const dialog = t.page.getByRole('dialog');
      await dialog.getByPlaceholder('20:00').first().fill('19:30');
      await dialog.getByText(/start over/).waitFor();
      await t.settle(300);
    },
  },
);

// --- wave 5: loot (foundation) ---
// Shared documents `wishlist/<pid>` and `loot/settings`
// (guild-cloud-server/loot.mjs); sims and the ledger are server-owned.

/** A season starting a week ago with one raid (journal instance id). */
export const SAMPLE_LOOT_SETTINGS_OPS = (ms = Date.now()) => [
  {
    op: 'set',
    path: ['seasons', 'sharness1'],
    value: {
      label: 'Harness season',
      startAt: ms - 7 * 86400000,
      raids: [1320],
    },
  },
];

/** Write `loot/settings`. */
export async function seedLootSettings(t, ops = SAMPLE_LOOT_SETTINGS_OPS()) {
  await seedDoc(t, 'loot', 'settings', ops);
}

/** Open the Loot page at a tab ('mine', 'team', 'ledger', 'settings') and wait for it. */
export async function openLoot(t, tab = 'mine') {
  await t.page.evaluate((v) => {
    localStorage.setItem('rf-loot-tab', v);
    sessionStorage.setItem('rf-page', 'Loot');
  }, tab);
  await t.page.reload();
  await t.page.getByRole('main', { name: 'Loot' }).waitFor({ timeout: 20000 });
  await t.settle(800);
}

scenes.push(
  {
    name: 'loot-shell',
    init: OWNER_AS_ODONKEY,
    shows:
      'Loot page shell (foundation): the tabs an officer sees and the placeholder tabs',
    steps: async (t) => {
      await seedRoster(t);
      await seedLootSettings(t);
      await openLoot(t, 'mine');
    },
  },
  {
    name: 'loot-wishlist',
    init: OWNER_AS_ODONKEY,
    shows:
      'My wishlist tab: character/spec picker, sim import box, ranked drops and want-in boss toggles',
    steps: async (t) => {
      await seedRoster(t);
      await seedLootSettings(t);
      const pid = rosterPid(5);
      const cid = rosterCid(5);
      await seedDoc(t, 'wishlist', pid, [
        {
          op: 'set',
          path: ['chars', cid],
          value: { items: {}, got: {}, want: {} },
        },
        {
          op: 'set',
          path: ['chars', cid, 'items', '268202'],
          value: { rank: 1, note: 'BiS weapon', at: Date.now() },
        },
        { op: 'set', path: ['chars', cid, 'want', '2895'], value: 'mythic' },
      ]);
      await openLoot(t, 'mine');
    },
  },
);

// A new season: a second, running season, ranks from the last one, and a sim
// from before it. The loot table and sims are fixtures (no Blizzard keys here).
scenes.push({
  name: 'loot-new-season',
  shows:
    'My wishlist in a new season: a sim from last season and the "Not in this season" group',
  init: OWNER_AS_ODONKEY,
  steps: async (t) => {
    const day = 86400000;
    const season = (label, days) => ({
      label,
      startAt: Date.now() - days * day,
      raids: [1320],
    });
    await seedRoster(t);
    await seedLootSettings(t, [
      {
        op: 'set',
        path: ['seasons', 'sharness0'],
        value: season('Last season', 120),
      },
      {
        op: 'set',
        path: ['seasons', 'sharness1'],
        value: season('Harness season', 7),
      },
    ]);
    const pid = rosterPid(5);
    const cid = rosterCid(5);
    const ranked = { rank: 2, note: '', at: Date.now() - 60 * day };
    await seedDoc(t, 'wishlist', pid, [
      {
        op: 'set',
        path: ['chars', cid],
        value: { items: {}, got: {}, want: {} },
      },
      ...[900001, 500001, 500002, 500003, 500004, 500005, 500006].map((id) => ({
        op: 'set',
        path: ['chars', cid, 'items', String(id)],
        value: ranked,
      })),
      {
        op: 'set',
        path: ['chars', cid, 'got', '500007'],
        value: Date.now() - 60 * day,
      },
    ]);
    const team = await t.ipc({ action: 'docGet', type: 'roster', id: 'team' });
    const specId = team.data.data.chars[cid].spec;
    await openLoot(t, 'mine');
    await t.page.evaluate(
      ({ cid, specId, simmedAt }) => {
        const drop = (id, name) => ({
          id,
          name,
          quality: 'EPIC',
          slot: 'TRINKET',
          icon: null,
          itemClass: 4,
          subclass: 0,
          mainStats: [],
        });
        const table = {
          season: { id: 'sharness1', raids: [1320] },
          raids: [
            {
              id: 1320,
              name: 'Fixture Raid',
              bosses: [
                {
                  journalId: 1,
                  encounterId: 1,
                  name: 'Fixture Boss',
                  items: [drop(900001, 'Fixture Trinket')],
                },
              ],
            },
          ],
          pending: 0,
          builtAt: Date.now(),
        };
        const sim = {
          cid,
          key: `raid-myth.${specId}.st`,
          content: 'raid-myth',
          specId,
          targets: 'st',
          source: 'raidbots',
          season: 'sharness0',
          simmedAt,
          charIlvl: 700,
          stage: null,
          items: {},
        };
        window.__harness.answer('pullDesk:loot', (args) => {
          const path = args[0].path;
          if (path.startsWith('/table')) return { ok: true, data: table };
          if (path === '/sims')
            return { ok: true, data: { sims: { [cid]: { [sim.key]: sim } } } };
          return { ok: true, data: { season: 'sharness1', rows: [] } };
        });
      },
      { cid, specId, simmedAt: Date.now() - 60 * day },
    );
    // A season edit asks for the table again; reopening the tab asks for the sims.
    await seedDoc(t, 'loot', 'settings', [
      {
        op: 'set',
        path: ['seasons', 'sharness1'],
        value: season('Harness season 2', 7),
      },
    ]);
    await t.settle(1500);
    const tab = (name) =>
      t.page
        .getByRole('button', { name, exact: true })
        .or(t.page.getByRole('tab', { name, exact: true }))
        .first();
    await tab('Ledger').click();
    await tab('My wishlist').click();
    await t.page
      .getByRole('region', { name: 'Not in this season' })
      .scrollIntoViewIfNeeded({ timeout: 10000 });
    await t.settle(800);
  },
});

// Our own sims: the server here has no SimC, so the loot calls are answered.
const simsScene = (name, shows, tab, after) => ({
  name,
  shows,
  init: OWNER_AS_ODONKEY,
  steps: async (t) => {
    await seedRoster(t);
    await seedLootSettings(t);
    await openLoot(t, 'mine');
    const team = (await t.ipc({ action: 'docGet', type: 'roster', id: 'team' }))
      .data.data;
    await t.page.evaluate(
      ({ team, mine, other }) => {
        const chars = Object.entries(team.chars)
          .filter(([, c]) => c.status === 'main')
          .slice(0, 8);
        const cids = chars.map(([cid]) => cid);
        const day = 86400000;
        const sim = (cid, over) => ({
          cid,
          key: `raid-myth.${team.chars[cid].spec}.st`,
          content: 'raid-myth',
          specId: team.chars[cid].spec,
          targets: 'st',
          source: 'raidbots',
          simmedAt: Date.now() - 3 * day,
          charIlvl: 710,
          stage: null,
          items: {
            900001: {
              journalEncounterId: 1,
              encounterId: 1,
              instanceId: 1320,
              slot: 'trinket1',
              ilvl: 723,
              gain: 1520,
              pct: 1.4,
            },
          },
          warnings: [],
          ...over,
        });
        const sims = {
          [mine]: {
            own: sim(mine, {
              source: 'simc',
              simcVersion: '1100-01',
              simmedAt: Date.now() - day,
            }),
          },
          [other]: { pasted: sim(other, {}) },
        };
        sims[mine] = { [sims[mine].own.key]: sims[mine].own };
        sims[other] = { [sims[other].pasted.key]: sims[other].pasted };
        const drop = {
          id: 900001,
          name: 'Fixture Trinket',
          quality: 'EPIC',
          slot: 'TRINKET',
          icon: null,
          itemClass: 4,
          subclass: 0,
          mainStats: [],
        };
        const boss = (journalId, label, items) => ({
          journalId,
          encounterId: journalId,
          name: label,
          items,
        });
        const table = {
          season: { id: 'sharness1', raids: [1320] },
          raids: [
            {
              id: 1320,
              name: 'Fixture Raid',
              bosses: [
                boss(1, 'First Boss', [drop]),
                boss(2, 'Second Boss', []),
                boss(3, 'Third Boss', []),
              ],
            },
          ],
          pending: 0,
          builtAt: Date.now(),
        };
        const overview = {
          season: null,
          builtAt: Date.now(),
          bosses: [],
          players: chars.map(([cid, c]) => ({
            pid: c.player,
            name: c.name,
            chars: [
              {
                cid,
                name: c.name,
                realm: c.realm,
                class: c.class,
                spec: c.spec,
                status: 'main',
                simAge: {
                  'raid-myth': Date.now() - 3 * day,
                  'raid-heroic': null,
                  mplus: null,
                },
                rankedCount: 4,
                gotCount: 1,
                lootCount: 1,
                lootByKind: { bis: 1 },
                bonusCount: 0,
                personalCount: 0,
                want: {},
              },
            ],
          })),
        };
        const job = (id, cid) => ({
          id,
          cid,
          content: 'raid-myth',
          specId: team.chars[cid].spec,
          reason: 'person',
        });
        const queue = {
          available: true,
          running: { ...job('jharness01', cids[1]), stage: 2, stages: 3 },
          queue: [job('jharness02', cids[0]), job('jharness03', cids[5])],
          blocked: null,
          failed: [
            {
              id: 'jharness11',
              cid: cids[6],
              content: 'raid-myth',
              message:
                'Blizzard has no recent gear for this character. Log out in raid gear, then try again.',
            },
            {
              id: 'jharness12',
              cid: cids[7],
              content: 'raid-myth',
              message:
                "The sim didn't finish, so nothing changed. The server log says why.",
            },
          ],
        };
        window.__harness.answer('pullDesk:loot', (args) => {
          const { path } = args[0];
          if (path.startsWith('/table')) return { ok: true, data: table };
          if (path === '/sims') return { ok: true, data: { sims } };
          if (path === '/overview') return { ok: true, data: overview };
          if (path === '/simc') return { ok: true, data: queue };
          return { ok: true, data: { season: 'sharness1', rows: [] } };
        });
      },
      { team, mine: rosterCid(5), other: rosterCid(0) },
    );
    // A season edit asks for the table again; the tab switch asks for the rest.
    await seedDoc(t, 'loot', 'settings', [
      {
        op: 'set',
        path: ['seasons', 'sharness1'],
        value: {
          label: 'Harness season 2',
          startAt: Date.now() - 7 * 86400000,
          raids: [1320],
        },
      },
      // A typed level beside the one from the pasted sim.
      { op: 'set', path: ['simLevels', '1320'], value: { bosses: { 1: 730 } } },
    ]);
    await t.settle(1500);
    const press = (label) =>
      t.page
        .getByRole('button', { name: label, exact: true })
        .or(t.page.getByRole('tab', { name: label, exact: true }))
        .first()
        .click();
    await press('Ledger');
    await press(tab);
    await t.settle(500);
    await after?.(t, press);
    await t.settle(800);
  },
});

scenes.push(
  simsScene(
    'loot-sims-team',
    'Team, By player: Sim the raid, the queue line, who was left out, Sim / Cancel per raider',
    'Team',
    (t, press) => press('By player'),
  ),
  simsScene(
    'loot-sims-replace',
    'Sim the raid asking before it replaces a pasted sim',
    'Team',
    async (t, press) => {
      await press('Sim the raid');
      await t.page.getByRole('dialog').waitFor();
    },
  ),
  simsScene(
    'loot-sims-settings',
    'Loot settings: weekly run and Mythic item levels',
    'Loot settings',
  ),
  simsScene('loot-sims-mine', 'My wishlist: a sim of our own', 'My wishlist'),
);

// --- wave 7.3: shell & sidebar upload widget ---
scenes.push(
  {
    name: 'sidebar-upload-active',
    shows:
      'Expanded sidebar (232px) with active upload (64%, +2 queued) and download (38%) progress bars with specular sheen',
    steps: async (t) => {
      await t.emit('updateRecStatus', 3, '');
      await t.emit('updateUploadQueueLength', 3);
      await t.emit('updateUploadProgress', 64);
      await t.emit('updateDownloadQueueLength', 1);
      await t.emit('updateDownloadProgress', 38);
      await t.page
        .locator('[data-status="sidebar-upload"][data-mode="bar"]')
        .waitFor({ timeout: 10000 });
      await t.settle(500);
    },
  },
  {
    name: 'sidebar-upload-ring',
    shows:
      'Folded sidebar rail (64px) with active upload/download synced into the 36px SVG ProgressRing',
    steps: async (t) => {
      await t.emit('updateRecStatus', 3, '');
      await t.emit('updateUploadQueueLength', 3);
      await t.emit('updateUploadProgress', 64);
      await t.emit('updateDownloadQueueLength', 1);
      await t.emit('updateDownloadProgress', 38);
      await t.page
        .locator('svg.lucide-panel-left-close')
        .locator('xpath=..')
        .click();
      await t.page
        .locator('[data-status="sidebar-upload"][data-mode="ring"]')
        .waitFor({ timeout: 10000 });
      await t.settle(500);
    },
  },
);

// --- W7b: update arrow, Updates page, recorder chip ---
scenes.push(
  {
    name: 'arrow-pulse-app',
    shows: 'Update arrow pulsing: an app update is ready (tooltip)',
    steps: async (t) => {
      await APP_READY(t);
      await arrow(t, 'app');
      await t.page.locator('[data-nav="updates"]').hover();
      await t.settle(900);
    },
  },
  {
    name: 'arrow-pulse-addon',
    shows: 'Update arrow pulsing: an addon update is waiting (tooltip)',
    init: { addon: ADDON_WAITING },
    steps: async (t) => {
      await arrow(t, 'addon');
      await t.page.locator('[data-nav="updates"]').hover();
      await t.settle(900);
    },
  },
  {
    name: 'updates-idle',
    shows: 'Updates page: app, addon and guild server with nothing to do',
    steps: async (t) => {
      await openUpdates(t);
      await arrow(t, 'none');
    },
  },
  {
    name: 'updates-app-ready',
    shows: 'Updates page: an app update is ready, "Restart to update"',
    steps: async (t) => {
      await APP_READY(t);
      await openUpdates(t);
      await t.page
        .getByRole('button', { name: /Restart to update/ })
        .first()
        .waitFor();
    },
  },
  {
    name: 'updates-addon-reload',
    shows:
      'Updates page: the addon was just updated, "type /reload"; the pulse stops once opened',
    init: { addon: ADDON_INSTALLED },
    steps: async (t) => {
      await arrow(t, 'addon');
      await openUpdates(t);
      await t.text('If WoW was open, type /reload');
      await arrow(t, 'none');
    },
  },
  {
    name: 'updates-addon-waiting',
    shows: 'Updates page: an addon update is waiting, with the Update button',
    init: { addon: ADDON_WAITING },
    steps: async (t) => {
      await openUpdates(t);
      await t.text('Update available');
      await arrow(t, 'addon');
    },
  },
);

// The chip on each of its pages: waiting, ready and recording at 1440x900,
// then recording at 1024x640 with the sidebar unfolded (just the dot).
for (const [label, key] of [
  ['Scene', 'scene'],
  ['Raids', 'raids'],
  ['Mythic+', 'mythicplus'],
  ['Manual', 'manual'],
]) {
  scenes.push(
    {
      name: `chip-${key}-waiting`,
      shows: `${label}: recorder chip, waiting for WoW`,
      steps: async (t) => {
        await t.nav(label);
        await t.settle(800);
        await chip(t, 'quiet');
        await oneLineHeader(t);
      },
    },
    {
      name: `chip-${key}-ready`,
      shows: `${label}: recorder chip, ready to record`,
      continue: true,
      steps: async (t) => {
        await t.emit('updateRecStatus', 3, '');
        await chip(t, 'good');
        await oneLineHeader(t);
      },
    },
    {
      name: `chip-${key}-recording`,
      shows: `${label}: recorder chip while recording, with the timer, saving and mic`,
      continue: true,
      steps: async (t) => {
        await record(t);
        await chip(t, 'rec');
        await t.settle(500);
        await oneLineHeader(t);
      },
    },
    {
      name: `chip-${key}-narrow`,
      shows: `${label} at 1024x640, sidebar unfolded: the chip is just its dot, the header on one line`,
      viewport: smallest,
      steps: async (t) => {
        await unfold(t);
        await t.nav(label);
        await t.settle(800);
        await record(t);
        await chip(t, 'rec');
        await t.settle(500);
        await oneLineHeader(t);
        const box = await t.page
          .locator('[data-status="recorder-chip"]:visible')
          .boundingBox();
        if (box.width > 32)
          throw new Error(`the chip did not fold to its dot (${box.width}px)`);
      },
    },
  );
}

scenes.push({
  name: 'chip-details',
  shows:
    'Scene: the chip focused by keyboard, details open below it (recording: Force Stop, mic, last pull)',
  init: { answers: QUEUED_PULL },
  steps: async (t) => {
    await t.nav('Scene');
    await record(t);
    await chip(t, 'rec');
    await t.page.locator('[data-status="recorder-chip"]:visible').focus();
    await t.page
      .getByRole('button', { name: 'Force Stop', exact: true })
      .waitFor({ timeout: 5000 });
    await t.text('Last pull: queued');
    await t.settle(500);
  },
});

// --- the strategy board --------------------------------------------------------
// A made-up team and guide (fixtures/board.mjs), written through the doc API
// as an officer would; the boss list and the harness user's card are theirs too.
const BOARD_ME = '100000000000000001';

async function docOps(t, type, id, ops) {
  for (let i = 0; i < ops.length; i += 200) {
    const doc = await t.ipc({ action: 'docGet', type, id });
    const r = await t.ipc({
      action: 'docOps',
      type,
      id,
      opId: `seed-${Date.now()}-${i}`,
      baseVersion: doc?.data?.version ?? 0,
      ops: ops.slice(i, i + 200),
    });
    if (!r?.ok)
      throw new Error(`harness: seeding ${type}/${id} failed: ${r?.error}`);
  }
}

/** Seed the team and the guide, and open the page on it. `mine`: My jobs on. */
async function openBoard(
  t,
  {
    mine = false,
    guide = BOARD_GUIDE,
    seed = true,
    wait = '[data-thing]',
  } = {},
) {
  if (seed) {
    const team =
      (await t.ipc({ action: 'docGet', type: 'roster', id: 'team' }))?.data
        ?.data ?? {};
    const old = ['chars', 'players'].flatMap((s) =>
      Object.keys(team[s] ?? {}).map((id) => ({ op: 'del', path: [s, id] })),
    );
    if (old.length) await docOps(t, 'roster', 'team', old);
    await docOps(t, 'roster', 'team', boardRosterOps(BOARD_ME));
    const pic = await t.ipc({ action: 'boardPicUpload', data: boardPicture() });
    if (!pic?.ok)
      throw new Error(`harness: the map picture was refused: ${pic?.error}`);
    const was =
      (await t.ipc({ action: 'docGet', type: 'boards', id: BOARD_GUIDE }))?.data
        ?.data ?? {};
    const gone = ['items', 'pages', 'groups'].flatMap((s) =>
      Object.keys(was[s] ?? {}).map((id) => ({ op: 'del', path: [s, id] })),
    );
    if (gone.length) await docOps(t, 'boards', BOARD_GUIDE, gone);
    await docOps(t, 'boards', BOARD_GUIDE, boardGuideOps(pic.data.pic));
  }
  await t.page.evaluate(
    ([id, on]) => {
      localStorage.setItem('rf-board-guide', id);
      localStorage.setItem('rf-board-mine', on ? '1' : '0');
      sessionStorage.setItem('rf-page', 'Board');
    },
    [guide, mine],
  );
  await t.page.reload();
  await t.page
    .getByRole('main', { name: 'Strategy' })
    .waitFor({ timeout: 20000 });
  if (wait) await t.page.locator(wait).first().waitFor({ timeout: 20000 });
  await t.settle(800);
}

/** Without Warcraft Logs the season has no bosses: name ours. */
const BOARD_INIT = {
  answers: {
    'pullDesk:planBosses': {
      ok: true,
      data: {
        bosses: [
          {
            encounterId: BOARD_ENCOUNTER,
            encounterName: BOARD_BOSS_NAME,
            difficultyId: 16,
            pulls: 3,
            kills: 0,
            lastPullAt: 1,
            hasTimeline: false,
          },
        ],
      },
    },
  },
};

scenes.push(
  {
    name: 'board-read',
    shows:
      'Strategy: reading the first page of a guide, with a map picture, 20 raiders and a text with chips',
    init: BOARD_INIT,
    steps: (t) => openBoard(t),
  },
  {
    name: 'board-read-small',
    shows: 'Strategy: the same page at 1280x720',
    init: BOARD_INIT,
    viewport: { width: 1280, height: 720 },
    steps: (t) => openBoard(t),
  },
  {
    name: 'board-read-ring',
    shows:
      'Strategy: a page on the plain grid with every other kind of thing, reached with the arrow keys',
    init: BOARD_INIT,
    steps: async (t) => {
      await openBoard(t);
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('ArrowRight');
      await t.page.getByRole('heading', { name: /Ring and guards/ }).waitFor();
      await t.settle(400);
    },
  },
  {
    name: 'board-my-jobs',
    shows:
      'Strategy: My jobs, only my pages, my group lit up and the others dimmed',
    init: BOARD_INIT,
    steps: async (t) => {
      await openBoard(t, { mine: true });
      await t.page.getByRole('button', { name: /Two soaks/ }).click();
      await t.settle(400);
    },
  },
  {
    name: 'board-edit',
    shows: 'Strategy: editing a page, the boss picked with its handles and properties',
    init: BOARD_INIT,
    steps: async (t) => {
      await openBoard(t);
      await t.page.getByRole('button', { name: 'Edit', exact: true }).click();
      await t.page.locator('[data-kind=boss]').click();
      await t.page.getByRole('textbox', { name: 'Text of this page' }).waitFor();
      await t.settle(500);
    },
  },
  {
    name: 'board-edit-palette-small',
    shows: 'Strategy: editing at 1280x720, nothing picked: what can be put down',
    init: BOARD_INIT,
    viewport: { width: 1280, height: 720 },
    steps: async (t) => {
      await openBoard(t);
      await t.page.getByRole('button', { name: 'Edit', exact: true }).click();
      await t.page.getByRole('button', { name: /Ring and guards/ }).first().click();
      await t.settle(500);
    },
  },
  {
    name: 'board-edit-work',
    shows: 'Strategy: a marker put down, a circle drawn, both moved together, one step undone',
    init: BOARD_INIT,
    steps: async (t) => {
      await openBoard(t);
      await t.page.getByRole('button', { name: 'Edit', exact: true }).click();
      const map = t.page.getByRole('group', { name: /^Map of/ });
      const things = map.locator('[data-thing]');
      const before = await things.count();
      const box = await map.boundingBox();
      const at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
      await t.page.getByText('Shapes & icons').click();
      await t.page.getByRole('button', { name: 'Skull marker' }).click();
      await t.page.mouse.click(...at(0.1, 0.35));
      await t.page.keyboard.press('Escape');
      await t.page.getByRole('button', { name: 'Circle', exact: true }).click();
      await t.page.mouse.move(...at(0.2, 0.45));
      await t.page.mouse.down();
      await t.page.mouse.move(...at(0.26, 0.45), { steps: 4 });
      await t.page.mouse.up();
      const now = await things.count();
      if (now !== before + 2) throw new Error(`harness: ${now - before} new things, not 2`);
      await t.page.keyboard.press('Delete');
      await t.page.keyboard.press('Control+z');
      await t.settle(1500);
      const saved = (await t.ipc({ action: 'docGet', type: 'boards', id: BOARD_GUIDE })).data.data;
      const kinds = Object.values(saved.items).filter((i) => i.page === 'pagepull1').map((i) => i.kind);
      if (!kinds.includes('circle') || !kinds.includes('marker')) throw new Error('harness: the server does not have them');
    },
  },
  {
    name: 'board-start',
    shows: 'Strategy: a boss without a guide: start one or copy another',
    init: BOARD_INIT,
    steps: async (t) => {
      await openBoard(t);
      await t.page.getByRole('radio', { name: 'Heroic' }).or(t.page.getByRole('button', { name: 'Heroic' })).first().click();
      await t.page.getByRole('button', { name: /empty page/ }).waitFor();
      await t.settle(300);
    },
  },
);
