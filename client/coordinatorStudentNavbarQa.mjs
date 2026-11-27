// Hide the coordinator navbar across client transitions and full page loads.
// Keeping this in the test fixture makes it possible to audit removal without
// changing the product or hiding the Advisor's navigation.
export async function hideCoordinatorNavbar(context) {
  await context.addInitScript(() => {
    const install = () => {
      const style = document.createElement("style");
      style.textContent = ".coordinator-student-board-page:not(.advisor-student-board-page) .student-details-navigation { display: none !important; }";
      document.head.append(style);
    };
    if (document.head) install();
    else document.addEventListener("DOMContentLoaded", install, { once: true });
  });
}
