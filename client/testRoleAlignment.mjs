import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const url = `http://127.0.0.1:${server.httpServer.address().port}/home`;

async function checkRole(role, studentType, selectors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(({ role, studentType }) => {
    localStorage.setItem('gucToken', 'test');
    localStorage.setItem('gucUser', JSON.stringify({
      id: 'test', role, studentType, fullName: 'Alex Student', email: 'alex@example.com',
    }));
  }, { role, studentType });
  await page.route('http://localhost:5000/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const json = path === '/api/notifications'
      ? { notifications: [] }
      : path === '/api/bachelor-projects'
        ? { projects: [{ id: 'project-1', code: 'BP-001', title: 'Scheduling tools', description: 'Build tools for timetable planning.', supervisor: { fullName: 'Taylor Smith', email: 'taylor.smith@guc.edu.eg' }, majors: ['CS', 'DMET'] }] }
      : path === '/api/academic-terms'
        ? { terms: [] }
        : path === '/api/coordinator/schedule-history'
          ? { count: 0, entries: [] }
        : path === '/api/schedule-activities'
          ? { activities: [] }
        : path === '/api/advising-students/me/academic-history'
          ? { student: { fullName: 'Alex Student', studentId: '43-12345', major: 'CS', faculty: 'Engineering', gpa: 3.2, completedHours: 90, currentSemester: 5 }, totals: { completedCourses: 0, completedHours: 0, currentCourses: 0, currentHours: 0, remainingCourses: 0, remainingHours: 0 }, completedTerms: [], currentCourses: [], remainingCourses: [] }
        : path === '/api/advising-students/me/wallet'
          ? { student: { fullName: 'Alex Student', studentId: '43-12345', major: 'CS', currentSemester: 5 }, walletBalance: 0, totals: { totalCredits: 0, totalDebits: 0, transactionCount: 0 }, transactions: [] }
        : path === '/api/advising-students/me/payment-history'
          ? { payments: [], deferredCharges: [] }
        : path === '/api/courses'
          ? { courses: [] }
          : path === '/api/catalogue/courses'
            ? { courses: [] }
            : path === '/api/course-offerings'
              ? { offerings: [] }
              : path === '/api/profile/me'
                ? { fullName: 'Alex Student', email: 'alex@example.com', role, student: role === 'STUDENT' ? {
                    studentId: '43-12345', studentType, major: 'CS', currentSemester: 5,
                    academicStanding: 'GOOD_ACADEMIC_STANDING', scheduleStatus: 'DRAFT',
                  } : null }
      : path === '/api/academic-terms/active'
        ? { term: { season: 'WINTER', academicYear: '2026/2027' } }
        : path === '/api/schedules/me/current'
          ? { status: 'DRAFT', type: studentType, studentName: 'Alex Student', studentGucId: '43-12345', registeredCreditHours: 0, weeklyActivities: studentType === 'ADVISING' ? [{
              dayName: 'MONDAY', startTime: '08:15', endTime: '09:45',
              courseCode: 'CSEN603', courseName: 'Software Engineering', type: 'LECTURE', room: 'H1',
            }] : [] }
          : {};
    return route.fulfill({ status: 200, headers, json });
  });

  try {
    await page.goto(url);
    await page.locator(selectors.root).waitFor();
    for (const [width, height] of [[1440, 900], [800, 700], [390, 844], [320, 568]]) {
      await page.setViewportSize({ width, height });
      const dimensions = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
      }));
      assert(dimensions.scrollWidth <= dimensions.viewportWidth + 1,
        `${role}/${studentType} overflows at ${width}px: ${JSON.stringify(dimensions)}`);
      const target = page.locator(selectors.target).first();
      assert(await target.isVisible(), `${role}/${studentType} primary destination hidden at ${width}px`);
      if (process.env.ROLE_QA_SHOTS && [1440, 390].includes(width)) {
        await page.screenshot({ path: `.role-qa-${role.toLowerCase()}-${studentType?.toLowerCase() || 'admin'}-${width}.png`, fullPage: true });
      }
    }
    await selectors.interact(page);
    assert.deepEqual(errors, []);
    console.log(`PASS ${role}/${studentType || '—'}: responsive layout and navigation`);
  } finally {
    await page.close();
  }
}

try {
  await checkRole('ADMINISTRATOR', null, {
    root: '.admin-home-page:not(.advisor-home-page)',
    target: '.quick-action[href="/admin/course-offerings"]',
    interact: async page => {
      await page.getByRole('link', { name: 'All notifications' }).waitFor();
      await page.getByLabel('Open profile menu').click();
      assert(await page.getByRole('link', { name: 'My profile' }).isVisible());
      await page.getByLabel('Open profile menu').click();
      assert.equal(await page.locator('.quick-action[href="/admin/course-offerings"]').getAttribute('href'), '/admin/course-offerings');
      for (const [path, root] of [['/admin/terms', '.academic-terms-page .advisor-directory-page'], ['/courses', '.admin-course-catalogue .advisor-directory-page'], ['/admin/course-offerings', '.home-shell']]) {
        await page.goto(new URL(path, url).href);
        await page.locator(root).waitFor();
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 844 });
          const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          assert(pageWidth <= width + 1, `${path} overflows at ${width}px`);
          if (process.env.ROLE_QA_SHOTS) {
            await page.screenshot({ path: `.role-qa-${path.slice(1).replaceAll('/', '-')}-${width}.png`, fullPage: true });
          }
        }
        if (path === '/admin/course-offerings') {
          await page.getByRole('combobox', { name: 'Eligible major' }).selectOption('CS');
          await page.getByRole('button', { name: 'Reset filters' }).click();
          assert.equal(await page.getByRole('combobox', { name: 'Eligible major' }).inputValue(), '');
        }
      }
      for (const path of ['/admin/bachelor-projects', '/admin/bachelor-offerings', '/admin/course-offerings/new', '/admin/students', '/schedule-history', '/admin/schedule-history']) {
        console.log(`Checking ${path}`);
        await page.goto(new URL(path, url).href);
        await page.locator('main, .course-catalogue-page').first().waitFor({ timeout: 5000 });
        await page.setViewportSize({ width: 390, height: 844 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} overflows at 390px`);
        if (process.env.ROLE_QA_SHOTS && ['/admin/bachelor-projects', '/admin/course-offerings/new'].includes(path)) {
          await page.screenshot({ path: `.role-qa-${path.slice(1).replaceAll('/', '-')}-390.png`, fullPage: true });
        }
        if (path === '/admin/bachelor-projects') {
          const projectTable = page.getByRole('table', { name: 'Bachelor Projects' });
          await projectTable.getByRole('cell', { name: 'BP-001' }).waitFor();
          assert.equal(await projectTable.getByText('Build tools for timetable planning.', { exact: true }).count(), 0);
          await projectTable.getByRole('cell', { name: 'BP-001' }).click();
          const detailsDialog = page.getByRole('dialog', { name: 'Scheduling tools' });
          await detailsDialog.getByText('Build tools for timetable planning.', { exact: true }).waitFor();
          await detailsDialog.getByRole('link', { name: 'taylor.smith@guc.edu.eg' }).waitFor();
          await detailsDialog.getByText('CSEN', { exact: true }).waitFor();
          await detailsDialog.getByText('DMET', { exact: true }).waitFor();
          await detailsDialog.getByRole('button', { name: 'Close' }).click();
          await page.getByRole('button', { name: 'New project' }).click();
          const createDialog = page.getByRole('dialog', { name: 'New bachelor project' });
          await createDialog.waitFor();
          await createDialog.getByRole('button', { name: 'Close' }).click();
          await page.getByRole('button', { name: 'Edit', exact: true }).click();
          const editDialog = page.getByRole('dialog', { name: 'Edit BP-001' });
          await editDialog.waitFor();
          assert.equal(await editDialog.getByLabel('Code').inputValue(), 'BP-001');
          await page.keyboard.press('Escape');
          await editDialog.waitFor({ state: 'hidden' });
        }
      }
    },
  });
  await checkRole('STUDENT', 'NORMAL', {
    root: '.standard-student-home',
    target: '.standard-student-content a[href="/my/schedule"]',
    interact: async page => {
      assert.equal(await page.locator('.standard-student-content .admin-action-card').count(), 4);
      assert.equal(await page.locator('.standard-student-content a[href="/my/schedule"]').getAttribute('href'), '/my/schedule');
      await page.locator('.standard-student-bell').click();
      await page.getByRole('heading', { name: 'Notifications' }).waitFor();
      await page.locator('.page-back-button').click();
      await page.waitForURL('**/home');
      await page.goto(new URL('/my/profile', url).href);
      await page.getByRole('heading', { name: 'Account details' }).waitFor();
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        assert(pageWidth <= width + 1, `Profile overflows at ${width}px`);
        if (process.env.ROLE_QA_SHOTS) {
          await page.screenshot({ path: `.role-qa-profile-${width}.png`, fullPage: true });
        }
      }
      for (const path of ['/notifications', '/courses', '/my/graduation-plans', '/my/exit-exam-requests', '/my/slot-change-requests', '/my/schedule', '/my/scheduling-preferences', '/my/academic-history', '/my/wallet', '/my/payment-history', '/my/extra-hours-requests']) {
        console.log(`Checking ${path}`);
        await page.goto(new URL(path, url).href);
        await page.locator('main, .course-catalogue-page').first().waitFor({ timeout: 5000 });
        await page.setViewportSize({ width: 390, height: 844 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} overflows at 390px`);
        if (process.env.ROLE_QA_SHOTS && ['/my/schedule', '/my/academic-history', '/my/wallet'].includes(path)) {
          await page.screenshot({ path: `.role-qa-${path.slice(1).replaceAll('/', '-')}-390.png`, fullPage: true });
        }
      }
    },
  });
  await checkRole('STUDENT', 'ADVISING', {
    root: '.student-home-page',
    target: '.student-home-timetable',
    interact: async page => {
      assert.equal(await page.locator('.student-home-actions a').count(), 9);
      assert(await page.getByText('CSEN603').isVisible());
      await page.getByLabel('Open profile menu').click();
      assert(await page.getByRole('link', { name: 'My Profile' }).isVisible());
      for (const path of ['/my/profile', '/my/graduation-plans', '/my/exit-exam-requests', '/my/extra-hours-requests', '/my/schedule', '/my/wallet']) {
        console.log(`Checking ${path}`);
        await page.goto(new URL(path, url).href);
        await page.locator('main, .course-catalogue-page').first().waitFor({ timeout: 5000 });
        await page.setViewportSize({ width: 390, height: 844 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} overflows at 390px`);
      }
    },
  });
} finally {
  await browser.close();
  await server.close();
}
