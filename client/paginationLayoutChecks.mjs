import assert from "node:assert/strict";

export async function checkPaginationLayout(page, nav, { viewportBottom = true } = {}) {
  const size = page.viewportSize();
  const measure = () => nav.evaluate(el => {
    const rect = node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
    const select = el.querySelector("select");
    return { bar: rect(el), select: rect(select), radius: getComputedStyle(select).borderRadius,
      fields: [...el.querySelectorAll("select, .offering-page-range, .offering-page-controls > *")].map(rect) };
  });
  const before = await measure();
  assert.equal(before.select.width, 84, "Shared rows selector width");
  assert.equal(before.select.height, 38, "Shared rows selector height");
  assert.equal(before.radius, "10px", "Shared rows selector shape");
  const ordering = await nav.evaluate(el => {
    const label = el.querySelector(".offering-page-size-text").getBoundingClientRect();
    const select = el.querySelector("select").getBoundingClientRect();
    const previous = el.querySelector(".pagination-previous").getBoundingClientRect();
    const current = el.querySelector(".offering-page-controls > span").getBoundingClientRect();
    const next = el.querySelector(".pagination-next").getBoundingClientRect();
    return { labelFirst: label.right <= select.left, controlsOrdered: Math.abs(previous.y - next.y) > 1 || (previous.right <= current.left && current.right <= next.left) };
  });
  assert(ordering.labelFirst, "Rows per page label precedes its selector");
  assert(ordering.controlsOrdered, "Previous, current page, Next use a consistent order");
  assert(before.bar.x >= -1 && before.bar.x + before.bar.width <= size.width + 1, "Pager fits viewport width");
  if (viewportBottom) assert(Math.abs(before.bar.y + before.bar.height - size.height) <= 32, `Pager remains at page bottom: ${JSON.stringify(before.bar)}`);
  if (before.bar.width > 680) {
    const centers = before.fields.map(r => r.y + r.height / 2);
    assert(Math.max(...centers) - Math.min(...centers) <= 1, `Pagination controls align: ${centers}`);
  }
  await nav.evaluate(el => {
    const panel = el.closest(".advisor-plan-block, .catalogue-results-section, .student-academic-column");
    for (const node of panel.querySelectorAll(".advisor-plans-table-wrap, .courses-grid, .student-academic-column-body")) {
      node.scrollTop = node.scrollHeight;
      node.scrollLeft = node.scrollWidth;
    }
  });
  const after = await measure();
  assert(Math.abs(after.bar.y - before.bar.y) <= 1, "Pager stays fixed when its data scrolls vertically/horizontally");
  assert(Math.abs(after.bar.x - before.bar.x) <= 1, "Horizontal table scrolling does not move the pager");
}
