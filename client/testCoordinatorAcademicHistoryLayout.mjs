import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const term = { id: 't1', season: 'WINTER', academicYear: '2026/2027' };
const student = { fullName: 'Test Student', studentId: '61-00001', email: 'test@student.guc.edu.eg', major: 'CS', faculty: 'MET', currentSemester: 5, gpa: 2.5, completedHours: 30, academicStanding: 'GOOD_ACADEMIC_STANDING', advisor: { fullName: 'Dr. Advisor', email: 'advisor@guc.edu.eg' } };
const course = { courseId: 'c1', code: 'CSEN 501', name: 'Database Systems', creditHours: 6, courseType: 'CORE', attemptType: 'REGULAR', recordId: 'r1', status: 'COMPLETED', grade: 'B', term };
const history = { student, totals: { completedCourses: 1, completedHours: 6, currentCourses: 1, currentHours: 6, remainingCourses: 1, remainingHours: 6 }, completedTerms: [{ term, creditHours: 6, attemptedHours: 6, courses: [course] }], currentCourses: [course], remainingCourses: [{ ...course, prerequisites: [], offeringSeasons: ['WINTER'], status: 'NOT_TAKEN' }] };
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  const errors = [], calls = [];
  let mode = 'loaded';
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('http://localhost:5000/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (path.endsWith('/pdf')) return route.fulfill({ headers, contentType: 'application/pdf', body: '%PDF-1.4\nfixture' });
    if (path.endsWith('/academic-history')) {
      if (mode === 'error') return route.fulfill({ status: 503, headers, json: { message: 'History temporarily unavailable.' } });
      if (mode === 'loading') await new Promise(resolve => setTimeout(resolve, 1200));
      return route.fulfill({ headers, json: mode === 'empty' ? { ...history, completedTerms: [], currentCourses: [], remainingCourses: [] } : mode === 'long' ? { ...history, completedTerms: [{ ...history.completedTerms[0], courses: Array.from({ length: 60 }, (_, index) => ({ ...course, recordId: `record-${index}`, courseId: `course-${index}` })) }] } : history });
    }
    const json = path.endsWith('/transcript') ? { attendedYears: ['2026/2027'], academicYear: '2026/2027', totals: { results: 1, creditHoursPassed: 6 }, sections: [{ key: 'winter', label: 'Winter', creditHoursPassed: 6, courses: [{ ...course, season: 'WINTER' }] }] } : {};
    return route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const staffPath = '/advising/students/61-00001/academic-history';
  async function enter(role, path) {
    await page.goto(origin + '/login');
    await page.evaluate(role => { localStorage.setItem('gucToken', 'fixture'); localStorage.setItem('gucUser', JSON.stringify({ id: 'staff', role, fullName: 'Test User', studentType: 'ADVISING' })); }, role);
    await page.goto(origin + path);
  }
  async function select(label, name) {
    await page.locator(`summary[aria-label^="${label}:"]`).click();
    await page.getByRole('group', { name: label, exact: true }).getByRole('button', { name, exact: true }).click();
  }
  const skin = el => { const s = getComputedStyle(el); return { radius: s.borderRadius, font: s.font, padding: s.padding, background: s.backgroundColor }; };
  await enter('STUDENT', '/my/academic-history');
  await page.getByRole('heading', { name: 'Completed semesters', exact: true }).waitFor();
  const studentSkin = await page.getByRole('button', { name: 'Download as PDF', exact: true }).evaluate(skin);
  assert(calls.includes('/api/advising-students/me/academic-history'));
  await enter('COORDINATOR', staffPath);
  await page.getByRole('heading', { name: 'Completed semesters', exact: true }).waitFor();
  assert.deepEqual(await page.getByRole('button', { name: 'Download as PDF', exact: true }).evaluate(skin), studentSkin);
  assert(calls.includes('/api/advising-students/61-00001/academic-history'));
  assert.equal(await page.getByRole('link', { name: 'Back', exact: true }).getAttribute('href'), '/coordinator/students');
  const summary = page.getByRole('button', { name: 'Summary', exact: true });
  await summary.click(); assert.equal(await summary.getAttribute('aria-expanded'), 'false');
  await summary.click(); assert.equal(await summary.getAttribute('aria-expanded'), 'true');
  await select('View', 'Current courses');
  await page.getByRole('table', { name: 'Current courses', exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Completed semesters', exact: true }).isVisible(), false);
  assert(page.url().includes('view=current'));
  await select('View', 'Remaining courses');
  await page.getByRole('table', { name: 'Remaining courses', exact: true }).waitFor();
  await select('View', 'Previous semesters');
  await select('Transcript', 'Winter 2026/2027');
  assert.equal(await page.locator('.term-block:visible').count(), 1);
  await select('Transcript', 'Academic year');
  await page.getByRole('heading', { name: 'Transcript by academic year', exact: true }).waitFor();
  await page.locator('.year-select select').selectOption('2026/2027');
  await page.getByRole('table', { name: 'Winter results, 2026/2027', exact: true }).waitFor();
  assert(calls.includes('/api/advising-students/61-00001/transcript'));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as PDF', exact: true }).click();
  assert.equal((await download).suggestedFilename(), 'transcript-61-00001.pdf');
  assert(calls.includes('/api/advising-students/61-00001/academic-history/pdf'));
  await mkdir('../docs/screenshots/coordinator-academic-history', { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(origin + staffPath);
    await page.getByRole('heading', { name: 'Completed semesters', exact: true }).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.argv.includes('--screenshots')) await page.screenshot({ path: `../docs/screenshots/coordinator-academic-history/${width}.png`, animations: 'disabled' });
  }
  mode = 'loading'; await page.goto(origin + staffPath);
  await page.getByRole('button', { name: 'Summary', exact: true }).waitFor();
  assert(await page.getByRole('button', { name: 'Summary', exact: true }).isDisabled());
  await page.getByRole('heading', { name: 'Completed semesters', exact: true }).waitFor();
  mode = 'empty'; await page.goto(origin + staffPath);
  await page.getByText('No completed semesters on record yet.', { exact: true }).waitFor();
  mode = 'error'; await page.goto(origin + staffPath);
  await page.getByRole('alert').filter({ hasText: 'History temporarily unavailable.' }).waitFor();
  mode = 'loaded'; await enter('ADVISOR', staffPath);
  await page.getByRole('heading', { name: 'Completed semesters', exact: true }).waitFor();
  assert.equal(await page.locator('.academic-history-advisor.academic-history-student').count(), 1);
  assert.equal(await page.locator('main.home-shell').count(), 0, 'Advisor uses the same directory layout as Coordinator');
  assert.equal(await page.getByRole('heading', { name: 'Current courses', exact: true }).count(), 0);
  assert.deepEqual(await page.getByRole('button', { name: 'Download as PDF', exact: true }).evaluate(skin), studentSkin);
  const academicSummary = page.getByRole('region', { name: 'Academic summary', exact: true });
  await academicSummary.getByText(student.fullName, { exact: true }).waitFor();
  await academicSummary.getByText(student.email, { exact: true }).waitFor();
  const advisorSummaryToggle = page.getByRole('button', { name: 'Summary', exact: true });
  await advisorSummaryToggle.click(); assert.equal(await advisorSummaryToggle.getAttribute('aria-expanded'), 'false');
  await advisorSummaryToggle.click();
  await select('View', 'Current courses');
  await page.getByRole('heading', { name: 'Current courses', exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Completed semesters', exact: true }).count(), 0);
  await select('View', 'Remaining courses');
  await page.getByRole('heading', { name: 'Remaining courses', exact: true }).waitFor();
  await select('View', 'Previous semesters');
  await select('Transcript', 'Academic year');
  await page.getByRole('heading', { name: 'Transcript by academic year', exact: true }).waitFor();
  await select('Transcript', 'Winter 2026/2027');
  assert.equal(await page.locator('.term-block:visible').count(), 1);
  await select('Transcript', 'Full transcript');
  const advisorDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as PDF', exact: true }).click();
  assert.equal((await advisorDownload).suggestedFilename(), 'transcript-61-00001.pdf');
  await mkdir('../docs/screenshots/advisor-academic-history', { recursive: true });
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `../docs/screenshots/advisor-academic-history/${width}.png`, animations: 'disabled' });
  }
  mode = 'long';
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin + staffPath);
    await page.getByRole('heading', { name: 'Completed semesters', exact: true }).waitFor();
    const scrollArea = page.locator('.advisor-plan-block-body.coordinator-plan-list');
    const header = page.getByRole('heading', { name: 'Academic History', exact: true });
    const headerBefore = await header.boundingBox();
    assert(await scrollArea.evaluate(el => el.scrollHeight > el.clientHeight), 'Long history scrolls inside the card');
    await scrollArea.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert(await scrollArea.evaluate(el => el.scrollTop > 0));
    assert.deepEqual(await header.boundingBox(), headerBefore, 'Page header stays in place while history scrolls');
    assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1), 'No outer vertical scrollbar');
    const tableArea = page.locator('.history-table-scroll').first();
    if (width === 390) {
      await tableArea.evaluate(el => { el.scrollLeft = el.scrollWidth; });
      assert(await tableArea.evaluate(el => el.scrollLeft > 0), 'Wide table scrolls horizontally inside its frame');
    }
  }
  mode = 'loading'; await page.goto(origin + staffPath);
  assert(await page.getByRole('button', { name: 'Summary', exact: true }).isDisabled());
  await page.getByRole('heading', { name: 'Completed semesters', exact: true }).waitFor();
  mode = 'empty'; await page.goto(origin + staffPath);
  await page.getByText('No completed semesters on record yet.', { exact: true }).waitFor();
  mode = 'error'; await page.goto(origin + staffPath);
  await page.getByRole('alert').filter({ hasText: 'History temporarily unavailable.' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: Advisor matches Coordinator layout, summary, all history/transcript views, PDF download, responsive and loading/empty/error states; Coordinator and Student regression checks pass. Mocked APIs only.');
} finally { await browser?.close(); await server.close(); }
