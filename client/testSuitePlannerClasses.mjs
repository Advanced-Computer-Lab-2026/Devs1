import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { DateTime } from 'luxon';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const start = DateTime.now().setZone('Africa/Cairo').plus({ months: 2 }).startOf('month');
  const classStart = start.set({ hour: 10 });
  const teachingDates = { start: start.toISODate(), end: start.plus({ months: 2 }).toISODate() };
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const errors = [], writes = [];
    let mode = 'ready';
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('gucToken', 'fixture');
      localStorage.setItem('gucUser', JSON.stringify({ id: 'fixture', role: 'STUDENT', studentType: 'NORMAL', fullName: 'Student' }));
    });
    await page.route('**/api/**', route => {
      const request = route.request(), url = new URL(request.url());
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,OPTIONS' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (request.method() !== 'GET') writes.push(url.pathname);
      let json = { notifications: [], unreadCount: 0 };
      if (url.pathname === '/api/planner/categories') json = { categories: [] };
      if (url.pathname === '/api/planner/tasks') json = { tasks: [], total: 0, counts: { pending: 0, todo: 0, done: 0 } };
      if (url.pathname === '/api/planner/focus') json = { session: null };
      if (url.pathname === '/api/planner/events') {
        const visible = Date.parse(url.searchParams.get('start')) <= classStart.toMillis() && Date.parse(url.searchParams.get('end')) > classStart.toMillis();
        json = { classTeachingDates: mode === 'ready' ? teachingDates : null, classMessage: mode === 'unavailable' ? 'University classes will appear when your processed schedule and teaching dates are available.' : '', events: visible && mode === 'ready' ? [{ id: 'class-readonly', title: 'MATH 501 — Mathematics V (Discrete Math) (LECTURE)', start: classStart.toISO(), end: classStart.plus({ hours: 1 }).toISO(), editable: false, extendedProps: { kind: 'class', description: 'MATH 501: Mathematics V (Discrete Math)\nSlot: LECTURE\nTime: 10:00 AM–11:00 AM (Africa/Cairo)\nRoom: H6\nInstructor: Fixture Instructor', location: 'H6' } }] : [] };
      }
      return route.fulfill({ headers, json });
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/my/planner`);
    const jump = page.getByRole('button', { name: 'View classes', exact: true });
    await jump.waitFor({ timeout: 10000 }).catch(async error => {
      console.log({ errors, page: await page.locator('body').innerText() });
      throw error;
    });
    await page.getByRole('status').filter({ hasText: 'University schedule' }).waitFor();
    assert(await page.locator('.planner-teaching-notice').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Notice content fits at this viewport');
    const noticeBox = await page.locator('.planner-teaching-notice').boundingBox(), actionBox = await jump.boundingBox();
    assert(actionBox.x >= noticeBox.x && actionBox.x + actionBox.width <= noticeBox.x + noticeBox.width + 1, 'View classes stays inside the notice');
    await jump.click();
    const event = page.locator('.fc-timegrid-event.planner-class-event');
    await event.waitFor();
    assert.equal(await jump.count(), 0, 'Teaching-date notice clears in the teaching period');
    assert.equal(await event.locator('.fc-event-resizer').count(), 0, 'Classes have no resize handles');
    assert.equal(await event.evaluate(el => el.classList.contains('fc-event-draggable')), false, 'Classes cannot be dragged');
    await event.scrollIntoViewIfNeeded();
    await event.click();
    const dialog = page.getByRole('dialog', { name: 'University class', exact: true });
    await dialog.waitFor();
    await dialog.getByRole('heading', { name: 'Mathematics V (Discrete Math)', exact: true }).waitFor();
    assert.equal(await dialog.getByText('MATH 501', { exact: true }).count(), 1, 'Course code appears once');
    assert.equal(await dialog.getByText('Lecture', { exact: true }).count(), 1, 'Lecture type has its own label');
    assert.equal(await dialog.getByText('H6', { exact: true }).count(), 1, 'Room appears once');
    assert.equal(await dialog.getByText('Fixture Instructor', { exact: true }).count(), 1, 'Instructor details are preserved');
    assert.equal(await dialog.locator('.planner-class-description').count(), 0, 'Structured details replace the duplicated description');
    assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Class dialog fits at this viewport');
    await dialog.getByText('University classes are read-only.', { exact: false }).waitFor();
    assert.equal(await dialog.locator('input, textarea, select').count(), 0, 'Class details contain no editable fields');
    assert.equal(await dialog.getByRole('button', { name: /edit|delete|complete|pending/i }).count(), 0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await jump.waitFor();
    mode = 'unavailable';
    await page.reload();
    await page.getByRole('button', { name: 'Retry classes & calendar', exact: true }).waitFor();
    assert.equal(await jump.count(), 0, 'Missing schedule shows the existing recovery notice');
    mode = 'empty';
    await page.getByRole('button', { name: 'Retry classes & calendar', exact: true }).click();
    await page.getByRole('button', { name: 'Retry classes & calendar', exact: true }).waitFor({ state: 'detached' });
    assert.equal(await jump.count(), 0, 'Empty schedules do not advertise classes');
    assert.deepEqual(writes, [], 'Viewing and navigating classes sends no mutations');
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`PASS ${width}px: teaching-date notice, jump, read-only class details, Today, unavailable/empty states; no screenshots or writes`);
  }
} finally { await browser?.close(); await server.close(); }
