const { test, expect } = require('@playwright/test');

const PASSWORD = process.env.E2E_TEST_PASSWORD || 'Test1234!';
const ACCOUNTS = {
  administrator: process.env.E2E_ADMIN_EMAIL || 'administrator@guc.edu.eg',
  coordinator: process.env.E2E_COORDINATOR_EMAIL || 'coordinator@guc.edu.eg',
  advisor: process.env.E2E_ADVISOR_EMAIL || 'nour.advisor@guc.edu.eg',
  advisingStudent: process.env.E2E_ADVISING_EMAIL || 'omar.eltahawy@student.guc.edu.eg',
  readyStudent: process.env.E2E_READY_STUDENT_EMAIL || 'ahmed.sadikaly@student.guc.edu.eg',
  normalStudent: process.env.E2E_NORMAL_EMAIL || 'nour.normal@student.guc.edu.eg',
};

test.beforeEach(async ({ page }) => {
  page.__diagnostics = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  page.on('console', message => {
    if (message.type() === 'error') page.__diagnostics.consoleErrors.push(message.text());
  });
  page.on('pageerror', error => page.__diagnostics.pageErrors.push(error.message));
  page.on('requestfailed', request => {
    page.__diagnostics.failedRequests.push(
      `${request.method()} ${request.url()} — ${request.failure()?.errorText || 'unknown failure'}`
    );
  });
});

test.afterEach(async ({ page }, testInfo) => {
  await testInfo.attach('browser-diagnostics.json', {
    body: JSON.stringify(page.__diagnostics, null, 2),
    contentType: 'application/json',
  });
  expect(page.__diagnostics.consoleErrors, 'browser console errors').toEqual([]);
  expect(page.__diagnostics.pageErrors, 'uncaught page errors').toEqual([]);
  expect(page.__diagnostics.failedRequests, 'failed network requests').toEqual([]);
});

async function login(page, email) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  const response = page.waitForResponse(
    candidate => candidate.url().endsWith('/api/auth/login') && candidate.request().method() === 'POST'
  );
  await page.getByRole('button', { name: /log in/i }).click();
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(/\/home$/);
}

async function waitForText(page, text) {
  await expect(page.getByText(text, { exact: false }).first()).toBeVisible();
}

test.describe('Sprint 1 administrator catalogue, term, offering, and directory flows', () => {
  test('requirements 16–23, 25–27: terms, catalogue, offerings, and offering form', async ({ page }) => {
    await login(page, ACCOUNTS.administrator);

    await page.goto('/admin/terms');
    await expect(page.getByRole('heading', { name: 'Academic Terms' })).toBeVisible();
    const termTable = page.getByRole('table', { name: 'Academic Terms' });
    await expect(termTable).toBeVisible();
    await expect(termTable.getByRole('cell', { name: /2026\/2027/ }).first()).toBeVisible();
    await page.getByRole('button', { name: /add term/i }).click();
    await expect(page.getByRole('dialog', { name: /create academic term/i })).toBeVisible();
    await expect(page.getByLabel(/academic year/i)).toBeVisible();
    await page.getByRole('button', { name: /close term creation form/i }).click();

    await page.goto('/courses');
    await expect(page.getByRole('heading', { name: 'University Course Catalogue' })).toBeVisible();
    await expect(page.getByText(/Showing 75 of 75 courses/i)).toBeVisible();
    const catalogueTable = page.getByRole('table', { name: 'University Course Catalogue' });
    await expect(catalogueTable).toBeVisible();
    await page.getByRole('button', { name: 'Open filters' }).click();
    await page.getByPlaceholder(/search by course code/i).fill('CSEN 701');
    await page.getByRole('button', { name: 'Close filters' }).click();
    const courseRow = catalogueTable.getByRole('row', { name: /CSEN 701/ });
    await expect(courseRow.getByText(/Embedded System Architecture/i)).toBeVisible();
    await courseRow.getByRole('button', { name: 'Edit Details' }).click();
    const courseDialog = page.getByRole('dialog', { name: 'Edit course' });
    await expect(courseDialog).toBeVisible();
    await expect(courseDialog.getByLabel('Course Code')).toHaveValue('CSEN 701');
    await courseDialog.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: /import csv/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(/import courses from a csv file/i)).toBeVisible();
    await page.getByRole('button', { name: /cancel|close/i }).first().click();

    await page.goto('/admin/course-offerings');
    await expect(page.getByRole('heading', { name: /course offerings/i })).toBeVisible();
    await expect(page.getByText('DMET 501', { exact: true })).toBeVisible();
    const termFilter = page.getByLabel('Academic term *');
    await termFilter.selectOption({ label: '2026/2027 Winter' });
    await expect(page.getByText(/2026\/2027.*Winter/i).first()).toBeVisible();
    await page.getByRole('button', { name: /reset filters/i }).click();
    await expect(termFilter).toHaveValue('');
    await expect(page.getByText('DMET 501', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: /view all details and slots/i }).first().click();
    await expect(page).toHaveURL(/\/admin\/course-offerings\/[^/]+$/);
    await expect(page.getByRole('heading', { name: /DMET 501|course offering/i }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /edit offering/i })).toBeVisible();
    await page.getByRole('link', { name: /edit offering/i }).click();
    await expect(page).toHaveURL(/\/admin\/course-offerings\/[^/]+\/edit$/);
    await expect(page.getByRole('heading', { name: /edit course offering/i })).toBeVisible();
    await expect(page.getByText(/group structure/i)).toBeVisible();

    await page.goto('/admin/course-offerings/new');
    await expect(page.getByRole('heading', { name: /new course offering|course offering/i }).first()).toBeVisible();
    const catalogueCourse = page.getByLabel(/catalogue course/i);
    await expect(catalogueCourse).toBeVisible();
    await catalogueCourse.selectOption({ index: 1 });
    await expect(page.getByLabel(/academic term/i)).toBeEnabled();
    await expect(page.getByText(/catalogue slot requirements/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /add lecture slot/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /add instructor/i })).toBeVisible();
    await page.getByRole('button', { name: /add instructor/i }).click();
    await expect(page.getByLabel(/instructor type/i).last()).toBeVisible();
    await expect(page.getByLabel(/instructor type/i).last().locator('option')).toContainText(['Doctor', 'TA']);
  });

  test('requirements 6–10: administrator student directory, search, filters, and detail view', async ({ page }) => {
    await login(page, ACCOUNTS.administrator);
    await page.goto('/admin/students');
    await expect(page.getByRole('heading', { name: /student directory/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'GUC students' })).toBeVisible();
    await expect(page.getByText('61-10001')).toBeVisible();

    await page.getByPlaceholder('Student ID, name, or GUC email').fill('61-10005');
    await expect(page.getByText('61-10005')).toBeVisible();
    await page.getByRole('combobox', { name: 'Student type' }).selectOption('ADVISING');
    await expect(page.getByText('61-10005')).toBeVisible();
    await page.getByRole('combobox', { name: 'Major' }).selectOption('CS');
    await expect(page.getByText('61-10005')).toBeVisible();

    const details = page.getByRole('button', { name: /view details for/i }).first();
    await details.click();
    const detailDialog = page.getByRole('dialog');
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.getByText('Student type', { exact: true })).toBeVisible();
    await expect(detailDialog.getByText('Account status', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /deactivate account|activate account/i })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
  });
});

test.describe('Sprint 1 coordinator and template flows', () => {
  test('requirements 11–14 and 30: coordinator directory, advisor lookup, and assignment controls', async ({ page }) => {
    await login(page, ACCOUNTS.coordinator);
    await page.goto('/coordinator/students');
    await expect(page.getByRole('heading', { name: /student directory/i })).toBeVisible();
    await expect(page.getByText('61-10001')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Advisor membership' })).toBeVisible();

    await page.getByLabel('Advisor GUC email').first().fill('sara.advisor@guc.edu.eg');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.locator('.advisor-preview').getByText('Dr. Sara Advisor', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add advisor' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove advisor' })).toBeVisible();

    await page.getByPlaceholder('Student ID, name, or GUC email').fill('62-20001');
    await expect(page.getByText('62-20001')).toBeVisible();
    await page.getByRole('button', { name: /view details for/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Standard schedule group')).toBeVisible();
    await expect(page.getByRole('button', { name: /assign schedule group|reassign schedule group/i })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
  });

  test('requirements 28–29: standard schedule list and template editor', async ({ page }) => {
    await login(page, ACCOUNTS.coordinator);
    await page.goto('/coordinator/standard-schedules');
    await expect(page.getByRole('heading', { name: /standard schedule templates/i })).toBeVisible();
    await expect(page.getByText(/Templates \(1\)/i)).toBeVisible();
    await expect(page.getByRole('link', { name: /new template|create template/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /delete/i }).first()).toBeVisible();

    await page.getByRole('link', { name: /new template|create template/i }).click();
    await expect(page).toHaveURL(/\/coordinator\/standard-schedules\/new$/);
    await expect(page.getByText('Template Details')).toBeVisible();
    await expect(page.getByText('Courses in Template')).toBeVisible();
    await expect(page.getByText(/Available Offerings/i)).toBeVisible();
    await expect(page.getByLabel(/publication status/i)).toBeVisible();
  });
});

test.describe('Sprint 1 advising workflows', () => {
  test('requirements 4, 5, 50–53, 58, 61: advisor list, filters, detail, preferences, and mandatory candidates', async ({ page }) => {
    await login(page, ACCOUNTS.advisor);
    await page.goto('/my/profile');
    await expect(page.getByText('Account details')).toBeVisible();
    await expect(page.getByText('Advisor', { exact: true })).toBeVisible();

    await page.goto('/notifications');
    await expect(page.getByRole('heading', { name: /notifications/i })).toBeVisible();
    await expect(
      page.getByLabel('Your notifications').or(page.getByText('You have no notifications.'))
    ).toBeVisible();

    await page.goto('/advising/students');
    await expect(page.getByRole('heading', { name: 'Advising students.' })).toBeVisible();
    await expect(page.getByText('61-10005')).toBeVisible();
    await page.getByPlaceholder(/student id.*full name/i).fill('61-10005');
    await expect(page.getByText('61-10005')).toBeVisible();
    await page.getByRole('combobox', { name: 'Major' }).selectOption('CS');
    await expect(page.getByText('61-10005')).toBeVisible();
    await page.locator('tr').filter({ hasText: '61-10005' }).getByRole('link', { name: 'Open details' }).click();
    await expect(page).toHaveURL(/\/advising\/students\/61-10005$/);
    await expect(page.getByRole('heading', { name: /Ahmed Reda|advising details/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Mandatory-course candidates', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Scheduling preferences/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pending requests', exact: true })).toBeVisible();
  });

  test('requirements 54–56: advising history, transcript, and PDF controls', async ({ page }) => {
    await login(page, ACCOUNTS.advisor);
    await page.goto('/advising/students/61-10005/academic-history');
    await expect(page.getByText(/completed semesters/i)).toBeVisible();
    await expect(page.locator('#current-heading')).toBeVisible();
    await expect(page.getByRole('button', { name: /download pdf/i })).toBeVisible();
    await page.goto('/advising/students/61-10005');
    await page.getByRole('link', { name: /academic history/i }).first().click();
    await expect(page).toHaveURL(/academic-history$/);
  });
});

test.describe('Sprint 1 student flows', () => {
  test('requirements 4, 5, 15, 31–33, 49, 57, 89: advising student workspace', async ({ page }) => {
    await login(page, ACCOUNTS.readyStudent);

    await page.goto('/my/profile');
    await expect(page.getByText('Account details')).toBeVisible();
    await expect(page.getByText('Student details')).toBeVisible();
    await expect(page.getByText('Assigned advisor', { exact: true })).toBeVisible();

    await page.goto('/notifications');
    await expect(page.getByRole('heading', { name: /notifications/i })).toBeVisible();
    await expect(
      page.getByLabel('Your notifications').or(page.getByText('You have no notifications.'))
    ).toBeVisible();

    await page.goto('/my/schedule');
    await expect(page.getByText(/Ready for your review|Processed/i).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Weekly Schedule', exact: true })).toBeVisible();
    await expect(page.getByText('Days Off')).toBeVisible();
    await expect(page.getByText('Registered Courses')).toBeVisible();
    const detailsButton = page.getByRole('button', { name: /view lecture, tutorial, and lab details/i }).first();
    if (await detailsButton.count()) {
      await detailsButton.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByText(/lecture|tutorial|lab/i).first()).toBeVisible();
      await page.getByRole('button', { name: /close/i }).first().click();
    }

    await page.goto('/my/academic-history');
    await expect(page.getByText(/completed semesters/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /download pdf/i })).toBeVisible();

    await page.goto('/my/wallet');
    await expect(page.getByText(/wallet transaction history/i)).toBeVisible();

    await page.goto('/my/scheduling-preferences');
    await expect(page.getByText('Ranked Preferences')).toBeVisible();
    await expect(page.getByText(/Advisory Policy & Guarantee Rules/i)).toBeVisible();
  });

  test('requirements 31 and 34: normal student schedule and whole-schedule swap page', async ({ page }) => {
    await login(page, ACCOUNTS.normalStudent);
    await page.goto('/my/profile');
    await expect(page.getByText('Student details')).toBeVisible();
    await expect(page.getByText(/Normal Student/i)).toBeVisible();

    await page.goto('/my/schedule');
    await expect(page.getByText(/schedule|not available|no schedule/i).first()).toBeVisible();

    await page.goto('/schedule/swap-groups');
    await expect(page.getByRole('heading', { name: /eligible destination groups|swap options/i })).toBeVisible();
    await expect(page.getByText(/current schedule|available groups|no eligible groups/i).first()).toBeVisible();

    await page.goto('/schedule/swap-requests');
    await expect(page.getByRole('heading', { name: 'Swap requests', exact: true })).toBeVisible();
    await expect(page.getByText(/open requests you can complete/i)).toBeVisible();
    await expect(page.getByText(/my submitted requests/i)).toBeVisible();
  });
});
