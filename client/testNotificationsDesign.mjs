import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

// Notifications page (REQ 117-120) in its directory layout: cards, categories,
// action links, filters, mark as read / mark all read, and every page state.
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
  { _id: '1', type: 'ADVISING_SCHEDULE_UPDATED', title: 'Course slots assigned', message: 'Course slots assigned for your advising schedule.',
    createdAt: '2026-11-13T10:00:00Z', isRead: false, relatedEntity: { entityType: 'Schedule', entityId: 's1' } },
  { _id: '2', type: 'GRADUATION_PLAN_ACCEPTED', title: 'Graduation plan accepted', message: 'Your graduation plan has been accepted.',
    createdAt: '2026-11-12T10:00:00Z', isRead: true, relatedEntity: { entityType: 'GraduationPlan', entityId: 'g1' } },
];
let scenario = 'populated';
let markAllCalls = 0;
await page.route('http://localhost:5000/api/**', (route) => {
  const path = new URL(route.request().url()).pathname;
  const method = route.request().method();
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
  if (path === '/api/notifications' && method === 'GET') {
    if (scenario === 'error') return route.fulfill({ status: 503, headers, json: { message: 'Unable to load your notifications.' } });
    if (scenario === 'delayed') return new Promise((resolve) => setTimeout(resolve, 300))
      .then(() => route.fulfill({ status: 200, headers, json: { notifications } }));
    return route.fulfill({ status: 200, headers, json: { notifications: scenario === 'empty' ? [] : notifications } });
  }
  if (path === '/api/notifications/1/read') return route.fulfill({ status: 200, headers, json: { notification: { ...notifications[0], isRead: true } } });
  if (path === '/api/notifications/read-all') { markAllCalls += 1; return route.fulfill({ status: 200, headers, json: { updated: 1 } }); }
  return route.fulfill({ status: 200, headers, json: {} });
});

const cards = page.locator('.notification-card');
const unread = page.locator('.notification-card.is-unread');
const markAll = page.getByRole('button', { name: 'Mark all notifications as read' });
const openFilters = async () => {
  const toggle = page.getByRole('button', { name: 'Open filters' });
  if (await toggle.count()) await toggle.click();
};

try {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/notifications`);

  // Populated page: title, counts, cards, categories and action links.
  await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Course slots assigned' }).waitFor();
  assert.equal(await cards.count(), 2);
  assert.equal(await unread.count(), 1);
  assert.equal(await page.getByText('1 unread · 2 total').count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Mark as read' }).count(), 1);
  assert.equal(await page.getByText('ADVISING_SCHEDULE_UPDATED').count(), 0, 'raw notification types are hidden');
  assert.equal(await page.locator('.notification-category', { hasText: 'Schedules' }).count(), 1);
  assert.equal(await page.locator('.notification-category', { hasText: 'Graduation Plans' }).count(), 1);
  assert.equal(await page.getByRole('link', { name: /View schedule/ }).getAttribute('href'), '/my/schedule');
  assert.equal(await page.getByRole('link', { name: /View graduation plan/ }).getAttribute('href'), '/my/graduation-plans-and-exit-exams');
  assert.equal(await markAll.count(), 1);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Notifications overflow at ${width}px`);
    if (process.env.NOTIFICATION_QA_SHOT && [1440, 390].includes(width)) {
      await page.screenshot({ path: `.notification-qa-${width}.png`, fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Filters: status, category and search, then clearing them.
  await openFilters();
  await page.getByLabel('Status').selectOption('UNREAD');
  assert.equal(await cards.count(), 1);
  await page.getByLabel('Status').selectOption('READ');
  await page.getByRole('heading', { name: 'Graduation plan accepted' }).waitFor();
  assert.equal(await cards.count(), 1);
  await page.getByLabel('Status').selectOption('ALL');
  await page.getByLabel('Category / Type').selectOption('Schedules');
  assert.equal(await cards.count(), 1);
  await page.getByLabel('Category / Type').selectOption('ALL');
  await page.getByRole('button', { name: 'Search notifications', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search notifications', exact: true }).fill('no such text');
  await page.getByText('No notifications match your current filters.').waitFor();
  assert.equal(await cards.count(), 0);
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await page.getByRole('heading', { name: 'Course slots assigned' }).waitFor();
  assert.equal(await cards.count(), 2);
  const closeFilters = page.getByRole('button', { name: 'Close filters' });
  if (await closeFilters.count()) await closeFilters.click();

  // Mark one as read: the unread marker, button and Mark all read go away.
  await page.getByRole('button', { name: 'Mark as read' }).click();
  await unread.waitFor({ state: 'detached' });
  assert.equal(await page.getByRole('button', { name: 'Mark as read' }).count(), 0);
  assert.equal(await page.getByText('0 unread · 2 total').count(), 1);
  assert.equal(await markAll.count(), 0);

  // Mark all read clears every unread notification with one request.
  await page.reload();
  await page.getByText('1 unread · 2 total').waitFor();
  await markAll.click();
  await page.getByText('0 unread · 2 total').waitFor();
  assert.equal(await unread.count(), 0);
  assert.equal(markAllCalls, 1);

  // Every role sees the same directory-style page without overflow.
  for (const role of ['ADVISOR', 'COORDINATOR', 'ADMINISTRATOR']) {
    await page.evaluate((nextRole) => localStorage.setItem('gucUser', JSON.stringify({ id: 'staff', role: nextRole, fullName: 'Alex Staff' })), role);
    await page.reload();
    await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Course slots assigned' }).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${role} notifications overflow`);
  }

  // Empty, loading, error and retry states.
  scenario = 'empty';
  await page.reload();
  await page.getByText('You have no notifications yet.').waitFor();
  assert.equal(await cards.count(), 0);
  assert.equal(await markAll.count(), 0);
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
  console.log('PASS populated, categories, action links, filters, mark as read, mark all read, roles, loading, empty, error, retry and responsive layout');
} finally {
  await page.close();
  await browser.close();
  await server.close();
}
