import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(8000);
  const errors = [], mutations = [];
  let lookupCount = 0, rejectRemove = true, isMember = false;
  page.on('pageerror', error => errors.push(error.message));
  const advisor = { id: 'advisor1', fullName: 'Dr. Noha Hamid', email: 'noha.hamid@guc.edu.eg' };
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('http://localhost:5000/api/**', route => {
    const request = route.request(), url = new URL(request.url());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let json = {}, status = 200;
    if (url.pathname === '/api/coordinator/students') json = { students: [] };
    if (url.pathname === '/api/advising-students') json = { students: [], total: 0, summary: { assignedToMe: 0, waitingOnStep: 0, withoutAdvisor: 0 }, filterOptions: {} };
    if (url.pathname.endsWith('/advisors/lookup')) {
      lookupCount++;
      if (url.searchParams.get('email') === advisor.email) json = { advisor };
      else { status = 404; json = { message: 'Advisor not found.' }; }
    }
    if (url.pathname === '/api/coordinator/advisors') {
      mutations.push({ method: request.method(), body: request.postDataJSON() });
      if (request.method() === 'POST' && isMember) { status = 409; json = { message: 'The advisor is already in the advising system.' }; }
      else if (request.method() === 'DELETE' && rejectRemove) { status = 409; json = { message: 'Advisor still has assigned students.' }; }
      else { isMember = request.method() === 'POST'; json = { advisor }; }
    }
    return route.fulfill({ status, headers, json });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  async function enter(role, path) {
    await page.goto(origin + '/login');
    await page.evaluate(role => {
      localStorage.setItem('gucToken', 'fixture');
      localStorage.setItem('gucUser', JSON.stringify({ id: 'staff', role, fullName: 'Fixture Staff' }));
    }, role);
    await page.goto(origin + path);
  }
  await enter('COORDINATOR', '/coordinator/students');
  const trigger = page.getByRole('button', { name: 'Advisors', exact: true });
  await trigger.waitFor();
  const triggerBox = await trigger.boundingBox(), filterBox = await page.getByRole('button', { name: 'Open filters', exact: true }).boundingBox();
  assert(triggerBox.x + triggerBox.width <= filterBox.x);
  assert.equal(await trigger.evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
  assert.equal(await page.getByRole('heading', { name: 'Advisor membership' }).count(), 0);
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Advisor membership', exact: true });
  await dialog.waitFor();
  const input = dialog.getByLabel('Advisor GUC email', { exact: true });
  assert(await input.evaluate(el => el === document.activeElement));
  await input.fill('bad');
  await dialog.getByRole('button', { name: 'Look up', exact: true }).click();
  assert.equal(lookupCount, 0);
  await input.fill('missing@guc.edu.eg');
  await dialog.getByRole('button', { name: 'Look up', exact: true }).click();
  await dialog.getByRole('alert').filter({ hasText: 'Advisor not found.' }).waitFor();
  await input.fill(advisor.email);
  await dialog.getByRole('button', { name: 'Look up', exact: true }).click();
  await dialog.getByText(advisor.fullName, { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Add advisor', exact: true }).click();
  await dialog.getByRole('status').filter({ hasText: 'was added to' }).waitFor();
  await dialog.getByRole('button', { name: 'Add advisor', exact: true }).click();
  await dialog.getByRole('alert').filter({ hasText: 'The advisor is already in the advising system.' }).waitFor();
  assert.equal(await dialog.getByRole('status').filter({ hasText: 'was added to' }).count(), 0);
  assert(await dialog.getByText(advisor.fullName, { exact: true }).isVisible());
  await dialog.getByRole('button', { name: 'Remove advisor', exact: true }).click();
  await dialog.getByRole('alert').filter({ hasText: 'Advisor still has assigned students.' }).waitFor();
  assert(await dialog.getByText(advisor.fullName, { exact: true }).isVisible());
  rejectRemove = false;
  await dialog.getByRole('button', { name: 'Remove advisor', exact: true }).click();
  await dialog.getByRole('status').filter({ hasText: 'was removed from' }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Add advisor', exact: true }).count(), 0);
  assert.deepEqual(mutations.map(item => item.method), ['POST', 'POST', 'DELETE', 'DELETE']);
  assert(mutations.every(item => item.body.email === advisor.email));
  await dialog.getByRole('button', { name: 'Look up', exact: true }).click();
  await dialog.getByText(advisor.fullName, { exact: true }).waitFor();
  await fs.mkdir('../docs/screenshots/advisor-membership', { recursive: true });
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    const bounds = await dialog.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= width);
    assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await dialog.getByRole('button', { name: 'Add advisor', exact: true }).click();
    await dialog.getByRole('status').filter({ hasText: 'was added to' }).waitFor();
    await dialog.getByRole('button', { name: 'Add advisor', exact: true }).click();
    await dialog.getByRole('alert').filter({ hasText: 'The advisor is already in the advising system.' }).waitFor();
    assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.screenshot({ path: `../docs/screenshots/advisor-membership/${width}.png`, animations: 'disabled' });
    await dialog.getByRole('button', { name: 'Remove advisor', exact: true }).click();
    await dialog.getByRole('status').filter({ hasText: 'was removed from' }).waitFor();
    await dialog.getByRole('button', { name: 'Look up', exact: true }).click();
    await dialog.getByText(advisor.fullName, { exact: true }).waitFor();
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert(await trigger.evaluate(el => el === document.activeElement));
  await trigger.click();
  await dialog.waitFor();
  await page.mouse.click(2, 2);
  await dialog.waitFor({ state: 'detached' });
  await enter('ADMINISTRATOR', '/admin/students');
  await page.getByRole('button', { name: 'Open filters', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Advisors', exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS: Coordinator-only Advisors button, email validation, lookup, add/remove, duplicate-add message and error recovery, keyboard/backdrop dismissal, focus restoration, desktop/mobile layout; mocked APIs only.');
} finally {
  await browser?.close();
  await server.close();
}
