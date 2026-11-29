import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { ADVISING_STUDENT_NAVIGATION_GROUPS, ADVISING_STUDENT_ISLAND_PATHS } from './src/components/advisingStudentNavigation.js';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } }); await server.listen();
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const output = '../../artifacts/advising-student-islands'; await mkdir(output, { recursive: true });
const student = { studentId: '61-00001', fullName: 'Fixture Student', major: 'CS', currentSemester: 8 };
const term = { season: 'WINTER', academicYear: '2026/2027', advisingDeadline: '2099-01-01T00:00:00Z' };
const schedule = { scheduleId: 'schedule', studentName: student.fullName, studentGucId: student.studentId, type: 'ADVISING', status: 'PROCESSED', registeredCreditHours: 0, courses: [], weeklyActivities: [], daysOff: [] };
const preferences = { preferences: [], note: '', academicTerm: term, studentName: student.fullName, studentGucId: student.studentId, isDeadlineOpen: true, advisingDeadline: term.advisingDeadline, lastSubmittedAt: null, lastUpdatedAt: null };
let notifications = [{ _id: 'old', title: 'Existing notice', message: 'Earlier update', isRead: false }], fail = false, saveFail = false;
const errors = [];
try {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.addInitScript(() => { localStorage.setItem('gucToken', 'fixture'); localStorage.setItem('gucUser', JSON.stringify({ id: 'student', role: 'STUDENT', studentType: 'ADVISING', fullName: 'Fixture Student' })); });
  await context.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  await context.route(url => url.pathname.startsWith('/api/'), async r => {
    const req = r.request(), url = new URL(req.url()), path = url.pathname;
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (req.method() !== 'GET') {
      assert.equal(req.method(), 'POST'); assert(path.endsWith('/scheduling-preferences'));
      return r.fulfill({ headers, ...(saveFail ? { status: 409, json: { message: 'Preferences could not be saved. Try again.' } } : { json: { ...preferences, ...req.postDataJSON() } }) });
    }
    if (path === '/api/notifications') return r.fulfill({ headers, json: { notifications } });
    if (fail) return r.fulfill({ headers, status: 503, json: { message: 'Fixture data unavailable' } });
    if (path.endsWith('/current/pdf')) return r.fulfill({ headers, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF' });
    const pagination = { page: Number(url.searchParams.get('page') || 1), limit: Number(url.searchParams.get('limit') || 10), total: 0, totalPages: 0 };
    const json = path.includes('academic-terms') ? { term }
      : path.endsWith('/current') ? schedule
      : path.includes('scheduling-preferences') ? preferences
      : path.endsWith('/wallet') ? { student, walletBalance: 100, totals: { totalCredits: 100, totalDebits: 0 }, transactions: [] }
      : path.endsWith('/payment-history') ? { payments: [], deferredCharges: [] }
      : path.endsWith('/graduation-plans') ? { plans: [], pagination }
      : path.endsWith('/exit-exam-requests') ? { requests: [], pagination }
      : path.includes('extra-hours') || path.includes('slot-change') ? { requests: [], count: 0 }
      : path.includes('/calendar') ? { status: 'DISCONNECTED', configured: false } : null;
    return json ? r.fulfill({ headers, json }) : r.fulfill({ headers, status: 503, json: { message: 'Fixture data unavailable' } });
  });
  const page = await context.newPage(); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000); page.on('pageerror', e => errors.push(e.message));
  for (const [width, height] of [[1440, 900], [1280, 600], [768, 900], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height }); let home;
    for (const path of ADVISING_STUDENT_ISLAND_PATHS) {
      await page.goto(origin + path); await page.getByRole('navigation', { name: 'Student pages' }).waitFor(); await page.waitForTimeout(250);
      const nav = page.locator('.advisor-navigation-island'), box = await nav.boundingBox();
      if (path === '/home') home = box; else for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(box[key] - home[key]) <= 1, `${width}px ${path}: ${key} matches Home ${JSON.stringify({ box, home })}`);
      assert.equal(await page.locator('.advising-home-navigation details').count(), 3);
      assert.equal(await page.getByRole('link', { name: 'Home', exact: true }).count(), 1);
      assert.equal(await page.locator('.student-home-greeting-notch').count(), 0);
      assert.equal(await nav.evaluate(el => getComputedStyle(el, '::before').content), 'none', 'No clipped navbar shadow');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path} ${width}px page overflow`);
      assert.equal(await page.locator('.page-back-button').filter({ hasText: /^(←)?\s*(Home|Back)$/ }).count(), 0, 'No redundant back button');
      for (const action of await page.locator('.advising-student-navigation-header .page-back-button').all()) {
        if (!await action.isVisible()) continue;
        const a = await action.boundingBox(); assert(a.x >= box.x + box.width - 1 || a.y >= box.y + box.height - 1, 'Header actions do not cover the navbar');
      }
      if (width === 1440 || width === 390) await page.screenshot({ path: `${output}/${width}-${path.split('/').at(-1)}.png`, fullPage: true });
    }
    console.log(`PASS ${width}x${height}: Home and eight subpages share position/dimensions, grouped menu and clean cutouts`);
  }
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 }); await page.goto(origin + '/home');
    for (const [group] of ADVISING_STUDENT_NAVIGATION_GROUPS) {
      await page.locator('.advising-home-navigation summary').filter({ hasText: group }).press('Enter');
      const box = await page.locator('.advising-home-navigation details[open] ul').boundingBox(); assert(box.x >= -1 && box.x + box.width <= width + 1, 'Mobile menu stays in viewport');
      await page.keyboard.press('Escape');
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + '/home'); await page.emulateMedia({ reducedMotion: 'no-preference' }); await page.mouse.move(1300, 850);
  const before = await page.locator('.advisor-navigation-shell').boundingBox();
  await page.evaluate(async () => { const { operationToast } = await import('/src/utils/operationToast.js'); operationToast.success({ title: 'Animation preview', duration: 1200 }); });
  await page.waitForTimeout(400); const during = await page.locator('.advisor-navigation-shell').boundingBox(); assert(during.width < before.width - 20 && Math.abs(during.height - before.height) < 1);
  await page.getByRole('navigation', { name: 'Student pages' }).waitFor(); await page.waitForTimeout(350); await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [group, links] of ADVISING_STUDENT_NAVIGATION_GROUPS) for (const [title, path] of links) {
    await page.goto(origin + '/home'); await page.getByRole('navigation', { name: 'Student pages' }).locator('summary').filter({ hasText: group }).press('Enter');
    await page.getByRole('link', { name: title, exact: true }).click(); await page.waitForURL(origin + path);
    await page.locator('.advising-home-navigation summary.is-current').waitFor();
    assert.equal(await page.locator('.advising-home-navigation details[open]').count(), 0);
  }
  await page.goto(origin + '/my/scheduling-preferences'); await page.getByRole('button', { name: 'Save preferences', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
  await page.locator('.advisor-island-message').getByText('Add at least one scheduling preference or a note before saving.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Dismiss message and restore navigation' }).click();
  await page.locator('textarea').fill('Prefer early lectures when possible.');
  await page.getByRole('button', { name: 'Save preferences', exact: true }).click(); await page.locator('.advisor-island-message').getByText('Preferences saved', { exact: true }).waitFor();
  assert.equal(await page.locator('.app-toast-layer').getByText('Preferences saved', { exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Dismiss message and restore navigation' }).click();
  saveFail = true; await page.getByRole('button', { name: 'Save preferences', exact: true }).click(); await page.locator('.advisor-island-message').getByText('Preferences could not be saved. Try again.', { exact: true }).waitFor();
  saveFail = false; await page.getByRole('button', { name: 'Save preferences', exact: true }).click(); await page.locator('.advisor-island-message').getByText('Preferences saved', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Dismiss message and restore navigation' }).click();
  await page.goto(origin + '/my/schedule'); const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download PDF' }).click(); await download;
  await page.locator('.advisor-island-message').getByText('Schedule downloaded', { exact: true }).waitFor(); await page.getByRole('button', { name: 'Dismiss message and restore navigation' }).click();
  console.log('PASS all eight real navigation links, current group, menu close, preference save/failure/retry and schedule PDF feedback');
  fail = true;
  for (const path of ADVISING_STUDENT_ISLAND_PATHS.slice(1)) { await page.goto(origin + path); await page.getByRole('navigation', { name: 'Student pages' }).waitFor(); }
  fail = false;
  await page.clock.install(); await page.goto(origin + '/home'); await page.locator('.student-home-notification-list li').first().waitFor(); await page.mouse.move(1300, 850);
  notifications = [{ _id: 'new', title: 'New advising notification', message: 'Review the update', isRead: false }, ...notifications];
  await page.clock.fastForward(30010); await page.locator('.advisor-island-message').getByText('New notification', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'View notification', exact: true }).click(); await page.waitForURL('**/notifications'); await page.locator('.advisor-navigation-shell').waitFor({ state: 'detached' });
  await page.goto(origin + '/my/extra-hours-requests/history'); await page.getByRole('heading', { name: /extra-hours/i }).first().waitFor(); assert.equal(await page.locator('.advisor-navigation-shell').count(), 0);
  assert.deepEqual(errors, []); await context.close();
  console.log('PASS navigation survives API failures; new notification preview; no island on deeper history/notifications; no live database writes');
} finally { await browser.close(); await server.close(); }
