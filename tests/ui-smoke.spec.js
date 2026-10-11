const { test, expect } = require('@playwright/test');

// These are the existing seeded test credentials from server/seedDatabase.js.
// They can be overridden without changing this test file.
const adminEmail = process.env.E2E_ADMIN_EMAIL || 'administrator@guc.edu.eg';
const testPassword = process.env.E2E_TEST_PASSWORD || 'Test1234!';

test.beforeEach(async ({ page }) => {
  page.__diagnostics = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  page.on('console', message => {
    if (message.type() === 'error') page.__diagnostics.consoleErrors.push(message.text());
  });
  page.on('pageerror', error => page.__diagnostics.pageErrors.push(error.message));
  page.on('requestfailed', request => {
    page.__diagnostics.failedRequests.push(`${request.method()} ${request.url()} — ${request.failure()?.errorText || 'unknown failure'}`);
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

async function loginAsAdministrator(page) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
  await page.getByLabel('Email').fill(adminEmail);
  await page.getByLabel('Password').fill(testPassword);
  await page.getByRole('button', { name: /log in/i }).click();
  await expect(page).toHaveURL(/\/home$/);
}

test('login page renders and rejects invalid credentials', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();

  await page.getByLabel('Email').fill(adminEmail);
  await page.getByLabel('Password').fill('DefinitelyWrong123!');
  const response = page.waitForResponse(
    candidate => candidate.url().endsWith('/api/auth/login') && candidate.request().method() === 'POST'
  );
  await page.getByRole('button', { name: /log in/i }).click();
  expect((await response).status()).toBe(401);
  await expect(page.getByText(/incorrect password|email address not found/i)).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  // This 401 is the deliberate negative test, not an unexpected application error.
  page.__diagnostics.consoleErrors = page.__diagnostics.consoleErrors.filter(
    message => !message.includes('status of 401 (Unauthorized)')
  );
});

test('administrator login, dashboard navigation, and data loading', async ({ page }) => {
  await loginAsAdministrator(page);
  await expect(page.getByRole('heading', { name: /ready to manage your campus/i })).toBeVisible();

  await page.getByRole('button', { name: 'Offerings', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/course-offerings$/);
  await expect(page.getByRole('heading', { name: /course offerings/i })).toBeVisible();
  await expect(page.getByLabel('Academic term *')).toBeVisible();
  await expect(page.getByLabel('Course')).toBeVisible();

  await page.goto('/home');
  await page.getByRole('button', { name: 'Catalogue', exact: true }).click();
  await expect(page).toHaveURL(/\/courses$/);
  await expect(page.getByRole('heading', { name: /university course catalogue/i })).toBeVisible();
  await expect(page.getByText('CSEN 701')).toBeVisible();

  await page.goto('/home');
  await page.getByRole('button', { name: 'Terms', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/terms$/);
  await expect(page.getByRole('heading', { name: /academic terms/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: '2026/2027' }).first()).toBeVisible();
});

test('protected navigation redirects unauthenticated users to login', async ({ page }) => {
  await page.goto('/admin/course-offerings');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
});
