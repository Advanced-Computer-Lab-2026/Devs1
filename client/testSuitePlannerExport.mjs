import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { DateTime } from 'luxon';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
await server.listen();
let browser;
try {
  const samples = Object.fromEntries(await Promise.all(['daily', 'weekly', 'focus'].map(async name => [name, await readFile(`../../artifacts/planner-pdf/${name}.pdf`)])));
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const requests = [], errors = [];
    let fail = false, hold = null;
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('gucToken', 'fixture');
      localStorage.setItem('gucUser', JSON.stringify({ id: 'fixture', role: 'STUDENT', studentType: 'NORMAL', fullName: 'Fixture Student' }));
    });
    await page.route('**/api/**', async route => {
      const request = route.request(), url = new URL(request.url());
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
      if (request.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
      if (url.pathname.includes('/exports/')) {
        const body = request.postDataJSON(); requests.push({ kind: url.pathname.includes('/focus/') ? 'focus' : 'plan', body });
        if (hold) await hold;
        if (fail) return route.fulfill({ headers, status: 503, json: { message: 'PDF temporarily unavailable.' } });
        const name = url.pathname.includes('/focus/') ? 'focus' : body.view;
        return route.fulfill({ headers, contentType: 'application/pdf', body: samples[name] });
      }
      assert.equal(request.method(), 'GET', 'Only PDF generation may use POST');
      const json = { events: [], classMessage: '', categories: [], notifications: [], tasks: [], total: 0, counts: { pending: 0, todo: 0, done: 0 }, session: null, recentSessions: [], sessions: [] };
      return route.fulfill({ headers, json });
    });
    const openPlan = async () => {
      await page.getByRole('button', { name: 'Download calendar', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Download calendar', exact: true });
      await dialog.waitFor(); return dialog;
    };
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/my/planner`);
    let dialog = await openPlan();
    const downloadButton = () => dialog.getByRole('button', { name: 'Download PDF', exact: true });
    await dialog.locator('canvas').first().waitFor();
    await downloadButton().waitFor();
    await page.waitForFunction(() => !document.querySelector('.planner-export-footer .planner-primary')?.disabled);
    assert.equal(requests.at(-1).body.view, 'weekly');
    assert.equal(await dialog.getByRole('checkbox').isDisabled(), true);
    assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Modal has no horizontal overflow');
    const downloadEvent = page.waitForEvent('download');
    await downloadButton().click();
    const file = await downloadEvent;
    assert.match(file.suggestedFilename(), /^plan-weekly-.*\.pdf$/);
    assert.deepEqual(await readFile(await file.path()), samples.weekly, 'Download is byte-for-byte identical to the preview source');
    let release;
    hold = new Promise(resolve => { release = resolve; });
    await dialog.getByRole('button', { name: 'Daily', exact: true }).click();
    assert.equal(await downloadButton().isDisabled(), true, 'Changing options immediately disables stale downloads');
    hold = null; release();
    await page.waitForFunction(() => !document.querySelector('.planner-export-footer .planner-primary')?.disabled);
    assert.equal(requests.at(-1).body.view, 'daily');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await page.locator('.planner-calendar-toolbar').getByRole('button', { name: 'Month', exact: true }).click();
    dialog = await openPlan();
    await dialog.locator('canvas').first().waitFor();
    assert.equal(requests.at(-1).body.date, DateTime.now().setZone('Africa/Cairo').toISODate(), 'Month defaults to today when visible');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    if (width === 1440) {
      await page.locator('.planner-calendar-toolbar').getByRole('button', { name: 'Day', exact: true }).click();
      dialog = await openPlan();
      await dialog.locator('canvas').first().waitFor();
      assert.equal(requests.at(-1).body.view, 'daily', 'Day view defaults to a daily PDF');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.getByRole('button', { name: /^Filter tasks/ }).click();
      const searching = page.waitForRequest(request => new URL(request.url()).pathname === '/api/planner/tasks' && new URL(request.url()).searchParams.get('search') === 'graphs');
      await page.getByRole('searchbox', { name: 'Search tasks', exact: true }).fill('graphs');
      await searching;
      await page.getByRole('switch', { name: 'Apply to calendar', exact: true }).check();
      await page.getByRole('button', { name: 'Close filters', exact: true }).click();
      dialog = await openPlan();
      await dialog.locator('canvas').first().waitFor();
      assert.equal(await dialog.getByRole('checkbox').isChecked(), true);
      assert.equal(requests.at(-1).body.filters.search, 'graphs', 'PDF receives the active calendar search');
      await dialog.getByRole('checkbox').uncheck();
      await page.waitForFunction(() => !document.querySelector('.planner-export-footer .planner-primary')?.disabled);
      assert.equal(requests.at(-1).body.filters, undefined, 'User can export all tasks instead');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    }
    fail = true;
    dialog = await openPlan();
    await dialog.getByRole('alert').getByText('PDF temporarily unavailable.').waitFor();
    assert.equal(await downloadButton().isDisabled(), true);
    fail = false;
    await dialog.getByRole('button', { name: 'Retry preview' }).click();
    await dialog.locator('canvas').first().waitFor();
    await page.keyboard.press('Escape');
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/my/planner/focus`);
    const today = DateTime.now().setZone('Africa/Cairo');
    const selectedDate = today.set({ day: today.day === 1 ? 2 : 1 }).toISODate();
    await page.getByRole('button', { name: 'Open Task date calendar', exact: true }).click();
    await page.locator(`.planner-focus-task-calendar [data-date="${selectedDate}"]`).click();
    await page.getByRole('button', { name: 'Download Focus sheet', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Download Focus sheet', exact: true });
    await dialog.locator('canvas').first().waitFor();
    assert.equal(requests.at(-1).kind, 'focus');
    assert.equal(requests.at(-1).body.date, selectedDate, 'Focus export follows the right-hand task date');
    assert.equal(await dialog.getByRole('group', { name: 'Calendar PDF format' }).count(), 0);
    assert.equal(await dialog.getByRole('checkbox').count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`PASS ${width}px: preview, exact download bytes, daily/weekly defaults, stale-download guard, retry, close and Focus date; no screenshots`);
  }
} finally { await browser?.close(); await server.close(); }
