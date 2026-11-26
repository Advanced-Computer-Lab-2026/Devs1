export async function openStudentPaymentsPage(page, origin, label, path) {
  await page.goto(`${origin}/home`);
  const nav = page.getByRole("navigation", { name: "Student pages", exact: true });
  await nav.getByText("Payments", { exact: true }).click();
  await nav.getByRole("link", { name: label, exact: true }).click();
  await page.waitForURL(`${origin}${path}`);
}
