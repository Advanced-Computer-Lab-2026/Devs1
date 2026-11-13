import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(() => {
  localStorage.setItem('gucToken', 'test');
  if (!localStorage.getItem('gucUser')) localStorage.setItem('gucUser', JSON.stringify({ id: 'student', role: 'STUDENT', studentType: 'ADVISING', fullName: 'Alex Student' }));
});
const notifications = [
  { _id: '1', type: 'ADVISING_SCHEDULE_UPDATED', title: 'Course slots assigned', message: 'Course slots assigned for your advising schedule.', createdAt: '2026-11-13T10:00:00Z', isRead: false },
  { _id: '2', type: 'GRADUATION_PLAN_ACCEPTED', title: 'Graduation plan accepted', message: 'Your graduation plan has been accepted.', createdAt: '2026-11-12T10:00:00Z', isRead: true },
];
let scenario = 'populated';
await page.route('http://localhost:5000/api/**', (route) => {
  const path = new URL(route.request().url()).pathname;
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  if (path === '/api/notifications' && route.request().method() === 'GET') {
    if (scenario === 'error') return route.fulfill({ status: 503, headers, json: { message: 'Unable to load your notifications.' } });
    if (scenario === 'delayed') return new Promise((resolve) => setTimeout(resolve, 300))
      .then(() => route.fulfill({ status: 200, headers, json: { notifications } }));
    return route.fulfill({ status: 200, headers, json: { notifications: scenario === 'empty' ? [] : notifications } });
  }
  if (path === '/api/notifications/1/read') return route.fulfill({ status: 200, headers, json: { notification: { ...notifications[0], isRead: true } } });
  return route.fulfill({ status: 200, headers, json: {} });
});

try {
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/notifications`);
  await page.getByRole('heading', { name: 'Course slots assigned' }).waitFor();
  assert.equal(await page.locator('.notification-card').count(), 2);
  assert.equal(await page.locator('.notification-card.is-unread').count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Mark as read' }).count(), 1);
  assert.equal(await page.getByText('ADVISING_SCHEDULE_UPDATED').count(), 0);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Notifications overflow at ${width}px`);
    if (process.env.NOTIFICATION_QA_SHOT && [1440, 390].includes(width)) {
      await page.screenshot({ path: `.notification-qa-${width}.png`, fullPage: true });
    }
  }
  await page.getByRole('button', { name: 'Mark as read' }).click();
  await page.locator('.notification-card.is-unread').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.notification-card.is-unread').count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Mark as read' }).count(), 0);
  assert.equal(await page.getByText('0 unread · 2 total').count(), 1);
  for (const role of ['ADVISOR', 'COORDINATOR', 'ADMINISTRATOR']) {
    await page.evaluate((nextRole) => localStorage.setItem('gucUser', JSON.stringify({ id: 'staff', role: nextRole, fullName: 'Alex Staff' })), role);
    await page.reload();
    await page.getByRole('heading', { name: 'Notifications' }).waitFor();
    const font = await page.locator('.workspace-heading .admin-title').evaluate((element) => getComputedStyle(element).fontFamily);
    assert(font.includes('DM Sans'), `${role} notification heading uses the wrong type`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${role} notifications overflow`);
  }
  scenario = 'empty';
  await page.reload();
  await page.getByText('You have no notifications yet.').waitFor();
  assert.equal(await page.locator('.notification-card').count(), 0);
  scenario = 'delayed';
  await page.reload();
  await page.getByText('Loading notifications...').waitFor();
  await page.getByRole('heading', { name: 'Course slots assigned' }).waitFor();
  scenario = 'error';
  await page.reload();
  await page.getByRole('alert').getByText('Unable to load your notifications.').waitFor();
  assert.equal(await page.getByText('You have no notifications yet.').count(), 0);
  const retry = page.getByRole('button', { name: 'Try again' });
  await retry.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  assert(await retry.evaluate((element) => element === document.activeElement &&
    getComputedStyle(element).outlineStyle !== 'none'), 'Retry action lacks visible keyboard focus');
  scenario = 'populated';
  await retry.click();
  await page.getByRole('heading', { name: 'Course slots assigned' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS populated, loading, empty, error, retry, responsive layout, and mark as read');
} finally {
  await page.close();
  await browser.close();
  await server.close();
}
