// Helpers handed to scene steps (see scenes.mjs). All waits are on visible
// text or data-state, not sleeps.
const T = 20000;

export const makeHelpers = (page) => {
  const sidebar = () => page.locator('[data-sidebar]').first();
  const h = {
    page,
    /** Click the first visible element with exactly this text. */
    async click(text, opts = {}) {
      const root = opts.in ? page.locator(opts.in) : page;
      const loc =
        typeof text === 'string'
          ? root.getByText(text, { exact: opts.exact ?? true })
          : root.getByText(text);
      await loc.nth(opts.nth ?? 0).click({ timeout: opts.timeout ?? T });
      await h.settle();
    },
    /** Click a sidebar item by its visible text. */
    async nav(text) {
      // Menu items are role=button; their name can carry a badge ("Raids 7").
      const esc = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      await sidebar()
        .getByRole('button', { name: new RegExp(`^${esc}( |$)`) })
        .first()
        .click({ timeout: T });
      await h.settle();
    },
    async role(role, name, opts = {}) {
      await page
        .getByRole(role, { name, exact: opts.exact ?? true })
        .nth(opts.nth ?? 0)
        .click({ timeout: T });
      await h.settle();
    },
    async text(text, opts = {}) {
      await page
        .getByText(text, { exact: opts.exact ?? false })
        .first()
        .waitFor({ timeout: opts.timeout ?? T });
    },
    async gone(text, opts = {}) {
      await page
        .getByText(text, { exact: false })
        .first()
        .waitFor({ state: 'hidden', timeout: opts.timeout ?? T });
    },
    /** Wait until nothing is loading, then let the layout settle. */
    async settle(ms = 350) {
      await page.waitForTimeout(100);
      // A loading state that never ends is usually an app bug (1.9.167:
      // the Dashboard with no pulls said "Still analyzing" for ever), so say
      // so instead of only being slow.
      const loading = page.locator('[data-state="loading"]:visible').first();
      await loading
        .waitFor({ state: 'hidden', timeout: 120000 })
        .catch(async () => {
          const label = await loading.innerText().catch(() => '');
          console.warn(
            `[harness] still loading after 120 s: ${label.slice(0, 80) || '(no text)'}`,
          );
        });
      await page.waitForTimeout(ms);
    },
    /** Wait for the Logs explorer to finish loading a pull. */
    async logsLoaded() {
      await h.settle(100);
      // A table, or an empty/failed state; some tabs show neither (charts).
      await page
        .waitForSelector(
          'table tbody tr, [data-state="failed"], [data-state="empty"]',
          { timeout: 8000 },
        )
        .catch(() => {});
      await page.waitForTimeout(500);
    },
    /** Send a pullDesk IPC request through the app's real PullDesk (seeding, checks). */
    async ipc(request) {
      return page.evaluate(async (body) => {
        const r = await fetch('/ipc/pullDesk', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        return r.json();
      }, request);
    },
    /**
     * For the `logs-any-*` scenes: open the Logs page on a seeded pull that has
     * a full log (the richest one under ~8 MB gzipped, so the scene is quick),
     * on its night, difficulty and boss. Throws (the scene is recorded as an
     * error) when no seeded pull has a full log, or the page shows no
     * table rows, instead of screenshotting an empty page.
     * Returns the pull summary it opened.
     */
    async openFullLogPull() {
      const res = await page.evaluate(async () => {
        const r = await fetch('/ipc/pullDesk', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'list', days: 120 }),
        });
        return r.json();
      });
      const pulls = res?.ok ? (res.data?.pulls ?? []) : [];
      const full = pulls.filter((p) => p.hasFull);
      if (!full.length) {
        throw new Error(
          `harness: none of the ${pulls.length} seeded pulls has a full log (hasFull). ` +
            'Seed from the repo test logs, see tools/harness/README.md "Which logs".',
        );
      }
      const cap = 8 * 1024 * 1024;
      const fits = full.filter((p) => (p.fullBytes ?? 0) <= cap);
      const target = (fits.length ? fits : full).sort((a, b) =>
        fits.length ? b.fullBytes - a.fullBytes : a.fullBytes - b.fullBytes,
      )[0];
      const label = (iso) =>
        new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        });
      const want = label(target.night);
      await h.nav('Logs');
      await h.logsLoaded();
      // The night picker's button reads "Wed, Oct 21 · Mythic 1/1".
      const night = () =>
        page
          .locator('button', { hasText: / · / })
          .filter({ hasText: /^\w{3}, \w{3} \d+/ })
          .first()
          .innerText()
          .then((s) => s.split(' · ')[0].trim());
      for (let i = 0; i < 60 && (await night()) !== want; i++) {
        const prev = page.getByRole('button', { name: 'Previous raid night' });
        if (await prev.isDisabled()) break;
        await prev.click();
        await h.settle(150);
      }
      if ((await night()) !== want)
        throw new Error(
          `harness: could not reach the night ${want} in the Logs page`,
        );
      const diff = {
        14: 'Normal',
        15: 'Heroic',
        16: 'Mythic',
        17: 'LFR',
        233: 'Mythic',
      }[target.difficultyId];
      const diffBtn = page
        .getByRole('button', { name: diff, exact: false })
        .filter({ hasText: new RegExp(`^${diff}$`) });
      if (await diffBtn.count()) {
        await diffBtn.first().click();
        await h.settle(150);
      }
      // The boss strip's buttons are titled "<boss> — <result> · N pulls".
      await page
        .locator(`button[title^="${target.encounterName} —"]`)
        .first()
        .click({ timeout: T });
      await h.settle(150);
      // The boss's first pull is opened on its own (its tab title shows it).
      await h.logsLoaded();
      return target;
    },
    /** Throws when the Logs table on screen has no rows. */
    async expectRows(what) {
      const rows = await page.locator('table tbody tr').count();
      if (!rows)
        throw new Error(
          `harness: ${what} shows no table rows (does the seeded pull's full log have this data?)`,
        );
      return rows;
    },
    /** Pick a night in the (open or closed) calendar popover: 'YYYY-MM-DD'. */
    async pickNight(iso, trigger) {
      const [y, m, d] = iso.split('-').map(Number);
      await page
        .getByText(trigger, { exact: false })
        .first()
        .click({ timeout: T });
      const month = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', {
        month: 'long',
        timeZone: 'UTC',
      });
      for (let i = 0; i < 24; i++) {
        if (
          await page
            .getByText(`${month} ${y}`, { exact: true })
            .first()
            .isVisible()
            .catch(() => false)
        )
          break;
        const shown = await page
          .locator('[role="dialog"]')
          .locator('text=/^[A-Z][a-z]+ \\d{4}$/')
          .first()
          .innerText();
        const cur = new Date(`${shown} 1 UTC`);
        const back = cur.getTime() > Date.UTC(y, m - 1, 1);
        // The month arrows flank the heading: first and second buttons in the popover.
        const arrows = page.locator('[role="dialog"] button');
        await arrows.nth(back ? 0 : 1).click();
        await page.waitForTimeout(100);
      }
      await page
        .locator(`[role="dialog"] >> text=/^${d}$/`)
        .first()
        .click({ timeout: T });
      await page.waitForTimeout(500);
    },
    async key(k) {
      await page.keyboard.press(k);
      await h.settle(200);
    },
    /** Push a state change as the main process would. */
    emit: (channel, ...args) =>
      page.evaluate(
        ([c, a]) => window.__harness.emit(c, ...a),
        [channel, args],
      ),
    /** Override a mock answer with a JSON value (channel or 'pullDesk:action'). */
    answer: (key, value) =>
      page.evaluate(([k, v]) => window.__harness.answer(k, v), [key, value]),
  };
  return h;
};
