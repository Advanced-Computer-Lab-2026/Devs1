import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const artifacts = path.join(os.tmpdir(), 'normal-student-navigation-island');
await mkdir(artifacts, { recursive: true });
const course = { courseId: 'course', code: 'CSEN 401', name: 'Computer Programming', creditHours: 4 };
const schedule = { scheduleId: 'schedule', studentName: 'Fixture Student', studentGucId: '61-00001', type: 'STANDARD', status: 'PROCESSED', registeredCreditHours: 4, daysOff: ['FRIDAY'], courses: [course], weeklyActivities: [{ courseId: 'course', courseCode: course.code, courseName: course.name, dayName: 'SUNDAY', type: 'LECTURE', startTime: '08:15', endTime: '09:45', room: 'C6.203' }] };
schedule.weeklyActivities = ['08:15', '10:00', '11:45', '13:45', '15:45'].map((startTime, index) => ({ ...schedule.weeklyActivities[0], startTime, endTime: ['09:45', '11:30', '13:15', '15:15', '17:15'][index], dayName: ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'][index] }));
schedule.weeklyActivities.push({ ...schedule.weeklyActivities[0], type: 'LAB', room: 'C2.109' });
let notifications = [{ _id: 'initial', title: 'Existing notice', message: 'Earlier notification', isRead: false }];
let mode = 'populated', pdfMode = 'success', releasePdf, pdfGate = Promise.resolve();
const errors = [];
async function fixture(route) {
  const request = route.request(), path = new URL(request.url()).pathname;
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  assert.equal(request.method(), 'GET', 'No live mutations');
  if (path.endsWith('/current/pdf')) {
    await pdfGate;
    return pdfMode === 'error' ? route.fulfill({ headers, status: 503, json: { message: 'Unable to prepare PDF. Try again.' } }) : route.fulfill({ headers, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF' });
  }
  if (path.endsWith('/current')) {
    if (mode === 'error') return route.fulfill({ headers, status: 503, json: { message: 'Schedule unavailable' } });
    return route.fulfill({ headers, json: mode === 'empty' ? { ...schedule, courses: [], weeklyActivities: [], registeredCreditHours: 0 } : schedule });
  }
  const json = path === '/api/notifications' ? { notifications }
    : path.includes('academic-terms') ? { term: { wholeScheduleSwapDeadline: '2099-01-01T00:00:00Z' } }
    : path.includes('/calendar') ? { status: 'DISCONNECTED', configured: false }
    : path.includes('swap-groups') ? { eligibleGroups: [], currentGroupNumber: 1 }
    : path.includes('graduation-plans') ? { students: [], submitted: [] }
    : path.includes('slot-change-requests') ? { requests: [], count: 0 }
    : { students: [], total: 0, summary: { assignedToMe: 0, waitingOnStep: 0, withoutAdvisor: 0 } };
  return route.fulfill({ headers, json });
}
async function newContext(user) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.addInitScript(user => { localStorage.setItem('gucToken', 'fixture'); localStorage.setItem('gucUser', JSON.stringify(user)); }, user);
  await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ body: '', contentType: 'text/css' }));
  await context.route(url => url.pathname.startsWith('/api/'), fixture);
  return context;
}
try {
  const context = await newContext({ id: 'student', role: 'STUDENT', studentType: 'NORMAL', fullName: 'Fixture Student' });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  const emit = (type, options) => page.evaluate(async ({ type, options }) => { const { operationToast } = await import('/src/utils/operationToast.js'); operationToast[type](options); }, { type, options });
  const dismiss = () => page.getByRole('button', { name: 'Dismiss message and restore navigation' }).click();
  for (const [width, height, expectedHeight] of [[1920, 1080, 46], [1440, 900, 46], [1280, 720, 46], [1024, 768, 84], [768, 900, 84], [390, 844, 122], [320, 568, 122]]) {
    await page.setViewportSize({ width, height });
    let homeBox;
    for (const path of ['/home', '/my/schedule']) {
      await page.goto(origin + path);
      await page.getByRole('navigation', { name: 'Student pages' }).waitFor();
      await page.locator('.student-home-class').first().waitFor();
      const box = await page.locator('.advisor-navigation-island').boundingBox();
      if (path === '/my/schedule') {
        assert(await page.locator('.student-home-table-scroll').evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'All five slots fit without vertical table scrolling');
        // Course-name tooltips intentionally extend outside the cell; check the cards themselves.
        assert(await page.locator('.student-home-cell-cards').evaluateAll(els => els.every(el => {
          const bounds = el.getBoundingClientRect();
          return [...el.children].every(card => card.getBoundingClientRect().bottom <= bounds.bottom + 1);
        })), 'Stacked cards fit without internal scrolling');
      } else {
        await page.getByRole('heading', { name: 'Upcoming events', exact: true }).waitFor();
        if (width > 1200) { const title = await page.locator('#standard-student-schedule-heading').boundingBox(); assert(title.y >= box.y - 1 && title.y < box.y + box.height, 'Schedule title shares the upper header'); }
      }
      if (path === '/home') homeBox = box;
      else for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(box[key] - homeBox[key]) < 1, `${width}px: Home and Schedule match ${key}`);
      assert(Math.abs(box.height - expectedHeight) < 1, 'Responsive navigation height');
      const navigation = page.getByRole('navigation', { name: 'Student pages' });
      const links = navigation.locator('.admin-nav-item');
      assert.equal(await navigation.getByRole('link').count(), 5);
      assert.deepEqual(await navigation.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href'))), ['/home', '/my/schedule', '/my/events', '/my/gpa-what-if', '/my/cvs']);
      assert.equal(await navigation.locator('summary').count(), 2);
      const linkBoxes = [];
      for (const link of await links.all()) {
        assert(await link.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${width}px: navigation label fits`);
        const linkBox = await link.boundingBox();
        assert(linkBox.x >= box.x && linkBox.x + linkBox.width <= box.x + box.width + 1, 'Link stays inside menu');
        assert(linkBox.y >= box.y && linkBox.y + linkBox.height <= box.y + box.height + 1, 'Link stays vertically inside menu');
        for (const previous of linkBoxes) assert(linkBox.x >= previous.x + previous.width - 1 || linkBox.y >= previous.y + previous.height - 1, 'Navigation links do not overlap');
        linkBoxes.push(linkBox);
      }
      assert.equal(await page.locator('.normal-student-navigation [aria-current="page"]').getAttribute('href'), path);
      for (const [label, destinations] of [['Room', ['/rooms', '/my/room-reservations']], ['Planner', ['/my/planner', '/my/planner/focus']]]) {
        const toggle = navigation.locator('summary').filter({ hasText: label });
        await toggle.click();
        for (const href of destinations) assert(await navigation.locator(`a[href="${href}"]`).isVisible());
        await page.keyboard.press('Escape');
        assert.equal(await navigation.locator('details[open]').count(), 0);
      }
      assert.equal(await page.locator('.standard-student-greeting-notch').count(), 0);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${width}px: no horizontal overflow`);
      assert.equal(await page.locator('.advisor-navigation-island').evaluate(el => getComputedStyle(el, '::before').content), 'none', 'No clipped rectangular shadow');
      if (width > 760) assert(parseFloat(await page.locator(path === '/home' ? '.normal-student-home-body' : '.schedule-workspace-panel > .schedule-page-content').evaluate(el => getComputedStyle(el).borderTopLeftRadius)) > 0, 'Content below navbar is rounded');
      if ([1440, 390, 320].includes(width)) await page.screenshot({ path: `${artifacts}/${width}-${path === '/home' ? 'home' : 'schedule'}.png`, fullPage: true });
    }
    console.log(`PASS ${width}x${height}: identical student island placement/size, advisor height, rounded content and no page overflow`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + '/home');
  const studentStyle = await page.locator('.normal-student-navigation > .advising-student-navigation-items > a').first().evaluate(el => { const s = getComputedStyle(el); return [s.fontSize, s.fontWeight, s.paddingTop, s.paddingLeft, s.borderRadius]; });
  const advisor = await newContext({ id: 'advisor', role: 'ADVISOR', fullName: 'Fixture Advisor' });
  const advisorPage = await advisor.newPage(); await advisorPage.setViewportSize({ width: 1440, height: 900 }); await advisorPage.goto(origin + '/home');
  // Student dropdown navigation and the compact advisor menu intentionally use different sizing.
  assert.deepEqual(studentStyle, ['15px', '600', '8px', '14px', '999px']);
  assert.deepEqual(await advisorPage.locator('.advisor-island-links a').first().evaluate(el => { const s = getComputedStyle(el); return [s.fontSize, s.fontWeight, s.paddingTop, s.paddingLeft, s.borderRadius]; }), ['13.5px', '600', '6px', '10px', '22px']);
  await advisor.close();
  await page.getByRole('navigation', { name: 'Student pages' }).getByRole('link', { name: 'Schedule', exact: true }).click();
  await page.waitForURL('**/my/schedule');
  await page.getByRole('button', { name: 'Download PDF' }).waitFor();
  pdfGate = new Promise(resolve => { releasePdf = resolve; });
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await page.locator('.advisor-island-message').getByText('Preparing schedule PDF', { exact: true }).waitFor();
  assert.equal(await page.locator('.app-toast-layer').getByText('Preparing schedule PDF', { exact: true }).count(), 0);
  const download = page.waitForEvent('download'); releasePdf(); await download;
  await page.locator('.advisor-island-message').getByText('Schedule downloaded', { exact: true }).waitFor();
  await page.screenshot({ path: `${artifacts}/feedback.png` }); await dismiss();
  pdfMode = 'error'; await page.getByRole('button', { name: 'Download PDF' }).click();
  await page.locator('.advisor-island-message').getByText('Schedule download failed', { exact: true }).waitFor();
  pdfMode = 'success'; const retryDownload = page.waitForEvent('download'); await page.getByRole('button', { name: 'Retry', exact: true }).click(); await retryDownload;
  await page.locator('.advisor-island-message').getByText('Schedule downloaded', { exact: true }).waitFor(); await dismiss();
  await page.emulateMedia({ media: 'print' }); assert.equal(await page.locator('.advisor-navigation-row').evaluate(el => getComputedStyle(el).display), 'none'); await page.emulateMedia({ media: 'screen' });
  console.log('PASS advisor typography/padding, Schedule navigation, PDF loading/success/failure/retry and print visibility');
  for (mode of ['empty', 'error']) for (const path of ['/home', '/my/schedule']) {
    await page.goto(origin + path); await page.getByRole('navigation', { name: 'Student pages' }).waitFor();
    await page.getByText(mode === 'error' ? 'Schedule unavailable' : /No classes (are )?scheduled/).first().waitFor();
  }
  mode = 'populated';
  await page.clock.install(); await page.goto(origin + '/home'); await page.locator('.student-home-notification-list li').first().waitFor(); await page.mouse.move(1200, 850);
  notifications = [{ _id: 'fresh', title: 'New student notification', message: 'Review your schedule', isRead: false }, ...notifications];
  await page.clock.fastForward(30010); await page.locator('.advisor-island-message').getByText('New notification', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'View notification', exact: true }).click(); await page.waitForURL('**/notifications'); await page.locator('.advisor-navigation-shell').waitFor({ state: 'detached' });
  await page.goto(origin + '/schedule/swap-groups'); await page.getByText('No eligible swap destinations are available', { exact: false }).waitFor();
  assert.equal(await page.locator('.advisor-navigation-shell').count(), 0);
  await emit('success', { title: 'Existing deeper-page toast' }); await page.locator('.app-toast-layer').getByText('Existing deeper-page toast', { exact: true }).waitFor();
  assert.deepEqual(errors, []); await context.close();
  for (const user of [{ id: 'advising', role: 'STUDENT', studentType: 'ADVISING', fullName: 'Advising Student' }, { id: 'admin', role: 'ADMINISTRATOR', fullName: 'Administrator' }]) {
    const other = await newContext(user), check = await other.newPage(); await check.goto(origin + '/my/schedule'); await check.getByRole('heading', { name: /schedule/i }).first().waitFor();
    assert.equal(await check.locator('.normal-student-island-page').count(), 0);
    if (user.studentType === 'ADVISING') assert.equal(await check.locator('.advising-student-island-page').count(), 1);
    else assert.equal(await check.getByRole('navigation', { name: 'Student pages' }).count(), 0);
    await other.close();
  }
  console.log('PASS empty/error states, new notifications, deeper-page toast fallback and unchanged advising student/admin schedule views; no live database writes');
} finally { await browser.close(); await server.close(); }
