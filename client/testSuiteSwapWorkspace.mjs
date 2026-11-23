import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const originalAnimate = Element.prototype.animate;
    Element.prototype.animate = function(frames, options) {
      this.__swapAnimationFrames = frames;
      return originalAnimate.call(this, frames, options);
    };
    localStorage.setItem('gucToken', 'isolated-swap-style-test');
    localStorage.setItem('gucUser', JSON.stringify({ id: 'normal1', role: 'STUDENT', studentType: 'NORMAL', fullName: 'Normal Student' }));
  });
  const waitForOpening = async dialog => {
    await dialog.evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(animation => animation.finished.catch(() => {}))));
  };
  const assertExpansion = async (dialog, source) => {
    await waitForOpening(dialog);
    if (await dialog.evaluate(el => el.classList.contains('is-expanded'))) {
      assert(await dialog.evaluate(el => !el.__swapAnimationFrames && !el.querySelector('.student-home-table-scroll').__swapAnimationFrames), 'Schedule table and modal must open without expansion animations');
      return;
    }
    const sourceBounds = await source.boundingBox();
    const geometry = await dialog.evaluate(el => {
      const target = el.classList.contains('is-expanded') ? el.querySelector('.student-home-table-scroll') : el;
      const frames = target.__swapAnimationFrames;
      const matrix = new DOMMatrix(frames[0].transform);
      const rect = target.getBoundingClientRect();
      if (target !== el && (el.__swapAnimationFrames || getComputedStyle(el).transform !== 'none')) throw new Error('Schedule modal frame must remain stationary');
      return { x: rect.x + matrix.e, y: rect.y + matrix.f, width: rect.width * matrix.a, height: rect.height * matrix.d };
    });
    for (const key of ['x','y','width','height']) assert(Math.abs(geometry[key]-sourceBounds[key])<2, `Opening starts at source ${key}`);
  };
  const waitForClosing = async dialog => {
    if (await dialog.count() === 0) return;
    const frames = await dialog.evaluate(el => (el.classList.contains('is-expanded') ? el.querySelector('.student-home-table-scroll') : el).__swapAnimationFrames);
    assert(frames.at(-1).transform.includes('scale('), 'Closing must shrink towards its source');
    await dialog.waitFor({state:'detached'});
  };
  let mode = 'success', created = false, withdrawn = false, completed = false, conflict = false;
  let submissions = 0;
  const activity = { courseCode: 'CSEN 401', courseName: 'Computer Programming', type: 'LECTURE', dayName: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'C6.203', lectureGroupNumber: 1 };
  const schedule = { status: 'PROCESSED', type: 'STANDARD', courses: [{ courseId: 'c1', code: 'CSEN 401', name: 'Computer Programming', creditHours: 4, lectureGroupNumber: 1, tutorialGroupNumber: 1 }], weeklyActivities: [activity], registeredCreditHours: 4 };
  const own = () => ({ requestId: 'mine', currentGroupNumber: 1, desiredGroupNumbers: [2], desiredOptionLabels: ['Lecture 2 · Tutorial 2'], status: withdrawn ? 'WITHDRAWN' : 'OPEN', submittedByMe: true, academicTerm: { id: 'term1', academicYear: '2026/2027', season: 'WINTER' }, submittedAt: '2026-11-22T08:00:00Z', schedule });
  const incoming = { requestId: 'incoming', currentGroupNumber: 2, desiredGroupNumbers: [1], currentOptionLabel: 'Lecture 2 · Tutorial 2', schedule };
  await page.route('http://localhost:5000/api/**', async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const request = route.request(), path = new URL(request.url()).pathname;
    const send = (json, status = 200) => route.fulfill({ headers, status, json });
    if (request.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    if (mode === 'loading') await new Promise(resolve => setTimeout(resolve, 700));
    if (mode === 'error') return send({ message: 'Swap information unavailable' }, 500);
    if (request.method() === 'POST' && path.endsWith('/swap-requests')) {
      assert.deepEqual(request.postDataJSON(), { desiredTemplateIds: ['template2'] });
      submissions++;
      if (conflict) return send({ message: 'A request is already open' }, 409);
      created = true;
      return send(own(), 201);
    }
    if (request.method() === 'DELETE') { withdrawn = true; return send({ message: 'Withdrawn' }); }
    if (path.endsWith('/complete')) {
      if (conflict) return send({ message: 'This swap is no longer available.' }, 409);
      completed = true;
      return send({ yourPreviousGroupNumber: 1, yourNewGroupNumber: 2 });
    }
    if (path.endsWith('/swap-requests/open')) return send({ requests: mode === 'empty' || completed ? [] : [incoming] });
    if (path.endsWith('/swap-requests')) return send({ academicTerm: { id: 'term1' }, requests: created ? [own()] : [] });
    if (path.endsWith('/current')) return send(schedule);
    if (path.endsWith('/swap-groups')) return send({ currentGroupNumber: 1, currentScheduleType: 'STANDARD', studentCourseCodeSet: ['CSEN 401'], academicTerm: { wholeScheduleSwapDeadline: mode === 'expired' ? '2020-01-01T00:00:00Z' : '2099-01-01T00:00:00Z' }, eligibleGroups: mode === 'empty' ? [] : [2, 3].map(group => ({ templateId: `template${group}`, groupNumber: group, coursesCount: 1, registeredCreditHours: 4, selectedGroups: [{ courseCode: 'CSEN 401', lectureGroupNumber: group, tutorialGroupNumber: group }], weeklyActivities: [
      { ...activity, lectureGroupNumber: group, room: `C${group}.101`, dayName: group === 2 ? 'Sunday' : 'Monday', startTime: group === 2 ? '08:15' : '10:00', endTime: group === 2 ? '09:45' : '11:30' },
      { ...activity, lectureGroupNumber: group, room: `C${group}.102`, dayName: group === 2 ? 'Wednesday' : 'Thursday', startTime: '13:45', endTime: '15:15' },
      { ...activity, type: 'TUTORIAL', tutorialGroupNumber: group, room: `C${group}.TUT`, dayName: group === 2 ? 'Friday' : 'Sunday', startTime: '15:45', endTime: '17:15' },
      { ...activity, courseCode: 'CSEN 402', courseName: 'Databases', room: 'FIXED', dayName: 'Tuesday', startTime: '11:45', endTime: '13:15' },
      { ...activity, courseCode: group === 2 ? 'DMET 201' : 'DMET 202', type: 'LAB', room: group === 2 ? 'REMOVED' : 'NEW', dayName: 'Friday', startTime: '10:00', endTime: '11:30' },
    ] })) });
    return send({});
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  for (const [width, height] of [[1440, 900], [1024, 768], [768, 900], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${base}/schedule/swap-groups`);
    await page.getByRole('heading', { name: 'My Current Schedule', exact: true }).waitFor();
    const scrollArea = page.locator('.swap-page-content');
    assert(await scrollArea.evaluate(el => parseFloat(getComputedStyle(el).paddingBottom) >= 14), 'The scroll area must reserve room for soft shadows');
    for (const name of ['My schedule', 'View swap requests']) {
      const link = page.getByRole('link', {name, exact:true});
      await link.hover();
      await link.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {}))));
      const bounds = await link.boundingBox(), clip = await scrollArea.boundingBox();
      assert(bounds.x >= clip.x && bounds.y >= clip.y && bounds.x + bounds.width <= clip.x + clip.width, `${name} must stay inside the scroll area when hovered`);
    }
    await page.mouse.move(0, 0);
    await scrollArea.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const bottomCard = await page.locator('.swap-submit-panel').boundingBox(), scrollBounds = await scrollArea.boundingBox();
    assert(scrollBounds.y + scrollBounds.height - bottomCard.y - bottomCard.height >= 13, 'Submission card shadow must have space below it');
    await scrollArea.evaluate(el => { el.scrollTop = 0; });
    assert.equal(await page.getByText('Compare destination schedules, then select the groups you would accept in a swap.', { exact: true }).count(), 0);
    assert.equal(await page.locator('.swap-page-content').evaluate(el=>getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.equal(await page.locator('.swap-workspace-panel').evaluate(el=>getComputedStyle(el).filter), 'none');
    assert.equal(await page.getByRole('heading', { name: 'New swap request', exact: true }).count(), 0);
    assert.equal(await page.locator('.swap-compare-heading').getByRole('link', { name: 'My schedule', exact: true }).count(), 1);
    assert.equal(await page.locator('.swap-destination-panel .swap-compare-heading').getByRole('link', { name: 'View swap requests', exact: true }).count(), 1);
    const submit = page.getByRole('button', { name: 'Submit swap request', exact: true });
    assert(await submit.isDisabled());
    if (width === 1440) {
      await submit.scrollIntoViewIfNeeded();
      const before = await submit.evaluate(el => ({background:getComputedStyle(el).backgroundColor,transform:getComputedStyle(el).transform}));
      await submit.hover();
      const bounds = await submit.boundingBox();
      await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await page.getByText('you must select a schedule first, in order to submit a swap request',{exact:true}).waitFor();
      assert.deepEqual(await submit.evaluate(el => ({background:getComputedStyle(el).backgroundColor,transform:getComputedStyle(el).transform})),before,'Unselected submit button keeps its disabled appearance on hover');
      await submit.focus();
      await page.keyboard.press('Enter');
      assert.equal(submissions,0,'Mouse and keyboard activation without selection must never submit a request');
      await scrollArea.evaluate(el => { el.scrollTop = 0; });
      console.log('PASS Sileo selection error, keyboard activation, unchanged disabled hover and no empty submission');
    }
    await page.getByRole('checkbox', { name: 'Lecture 2 · Tutorial 2', exact: true }).check();
    assert(await submit.isEnabled());
    const dropdown = page.getByRole('combobox', { name: 'Preview group', exact: true });
    const destination = page.getByRole('region', { name: 'Destination schedule', exact: true });
    assert.equal(await page.getByText('Schedule type', { exact: true }).count(), 0);
    assert.equal(await page.getByText('Standard schedule', { exact: true }).count(), 0);
    assert.equal(await page.getByText('Courses', { exact: true }).count(), 0);
    assert.equal(await destination.locator('.section-meta').count(), 0);
    for (const row of await page.locator('.swap-compare-title-row').all()) {
      const title = await row.getByRole('heading').boundingBox();
      const value = await row.locator('.swap-current-group, .swap-group-picker').boundingBox();
      const maximize=await row.getByRole('button',{name:/Expand .* schedule/}).boundingBox();
      assert(value.x >= title.x + title.width, 'Group value belongs beside its title');
      assert(value.y < title.y + title.height && title.y < value.y + value.height, 'Title and group value must stay on the same row');
      const rowBounds = await row.boundingBox();
      assert(Math.abs(maximize.x+maximize.width-rowBounds.x-rowBounds.width)<1, 'Maximize buttons must align to the right edge');
      assert.equal(await row.locator('.swap-maximize-button').evaluate(el=>getComputedStyle(el).borderWidth),'0px');
      assert.equal(await row.getByRole('heading').evaluate(el=>getComputedStyle(el).textAlign), 'left');
    }

    await dropdown.focus();
    await dropdown.press('Enter');
    assert.equal(await dropdown.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.getByRole('listbox').evaluate(el=>getComputedStyle(el).animationName), 'swap-menu-enter');
    await destination.getByRole('table').evaluate(el=>el.dataset.gridMarker='persistent');
    await dropdown.press('ArrowDown');
    await dropdown.press('Enter');
    assert.equal(await dropdown.getAttribute('aria-expanded'), 'false');
    await destination.getByText('C3.101', { exact: true }).waitFor();
    assert.equal(await destination.getByText('C2.101', { exact: true }).count(), 0);
    assert(await page.getByRole('checkbox', { name: 'Lecture 2 · Tutorial 2', exact: true }).isChecked());
    assert.equal(await page.getByRole('checkbox', { name: 'Lecture 3 · Tutorial 3', exact: true }).isChecked(), false);
    assert.equal(await destination.getByRole('table').getAttribute('data-grid-marker'), 'persistent');
    assert.equal(await destination.getByRole('table').evaluate(el=>el.getAnimations().length), 0);
    const moving = destination.locator('.student-home-table-scroll .student-home-class').filter({ hasText: 'C3.101' });
    const frames = await moving.evaluate(el=>el.__swapAnimationFrames || []);
    assert(frames.some(frame=>frame.transform?.startsWith('translate(') && frame.transform !== 'translate(0px, 0px)'), 'Course cards should glide from their previous slots');
    const fixed = destination.locator('.student-home-table-scroll .student-home-class').filter({ hasText: 'FIXED' });
    assert.equal(await fixed.evaluate(el=>el.getAnimations().filter(animation=>animation.effect.getKeyframes().some(frame=>frame.transform)).length), 0, 'Stationary sessions should stay still');
    assert.equal(await destination.locator('.swap-card-ghost-layer').count(), 1, 'Removed sessions should fade out separately from the grid');
    await dropdown.click();
    assert.equal(await page.getByRole('option', { name: 'Lecture 3 · Tutorial 3', exact: true }).getAttribute('aria-selected'), 'true');
    await page.getByRole('option', { name: 'Lecture 2 · Tutorial 2', exact: true }).click();
    await destination.getByText('C2.101', { exact: true }).waitFor();
    await destination.locator('.swap-schedule-preview').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{}))));
    assert.equal(await page.getByRole('table').count(), 2);
    assert.equal(await page.locator('.swap-create-grid .student-home-course-name, .swap-create-grid .activity-groups').count(), 0);
    assert.equal(await page.locator('.swap-create-grid .student-home-class').first().innerText(), 'CSEN 401\nLecture\nC6.203');
    assert.equal(await page.getByRole('table').first().evaluate(el=>getComputedStyle(el).display),'grid');
    await page.locator('.swap-page-content').evaluate(el=>el.scrollTop=0);
    const currentBounds = await page.getByRole('region', { name: 'My Current Schedule', exact: true }).boundingBox();
    const destinationBounds = await destination.boundingBox();
    const submitBounds = await page.locator('.swap-submit-panel').boundingBox();
    assert(submitBounds.y >= Math.max(currentBounds.y + currentBounds.height, destinationBounds.y + destinationBounds.height) - 1);
    if (width > 1000) {
      assert(Math.abs(currentBounds.y - destinationBounds.y) < 1);
      assert(Math.abs(currentBounds.width - destinationBounds.width) < 1);
      assert(destinationBounds.x >= currentBounds.x + currentBounds.width);
      assert(Math.abs(submitBounds.width - (destinationBounds.x + destinationBounds.width - currentBounds.x)) < 1);
      const tables = await page.getByRole('table').evaluateAll(elements=>elements.map(el=>el.getBoundingClientRect().y));
      assert(Math.abs(tables[0] - tables[1]) < 1, 'Comparison timetables should align');
      for (const card of await page.locator('.swap-compare-card').all()) {
        const header=await card.locator('.swap-compare-heading').boundingBox();
        const body=await card.locator('.swap-compare-body').boundingBox();
        assert(Math.abs(header.y+header.height-body.y)<.1, 'Schedule header and body must join without a gray seam');
      }

    } else assert(destinationBounds.y >= currentBounds.y + currentBounds.height);

    assert((await dropdown.boundingBox()).height <= 34, 'Group picker should remain slim');
    await dropdown.click();
    await dropdown.press('Escape');
    assert.equal(await page.getByRole('listbox').count(), 0);
    await dropdown.click();
    await page.getByRole('heading', { name: 'My Current Schedule', exact: true }).click();
    assert.equal(await page.getByRole('listbox').count(), 0);
    if (width === 1440) {
      const gridBefore = await destination.getByRole('table').locator('td').evaluateAll(cells=>cells.map(cell=>({x:cell.getBoundingClientRect().x,y:cell.getBoundingClientRect().y,width:cell.getBoundingClientRect().width,height:cell.getBoundingClientRect().height})));
      for (const label of ['Lecture 3 · Tutorial 3', 'Lecture 2 · Tutorial 2', 'Lecture 3 · Tutorial 3']) {
        await dropdown.click();
        await page.getByRole('option', { name: label, exact: true }).click();
      }
      await destination.locator('.swap-schedule-preview').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{}))));
      assert.equal(await destination.getByRole('table').getAttribute('data-grid-marker'), 'persistent');
      const gridAfter = await destination.getByRole('table').locator('td').evaluateAll(cells=>cells.map(cell=>({x:cell.getBoundingClientRect().x,y:cell.getBoundingClientRect().y,width:cell.getBoundingClientRect().width,height:cell.getBoundingClientRect().height})));
      assert.deepEqual(gridAfter, gridBefore, 'Rapid group changes must not move or resize the grid');
      assert(await destination.locator('.student-home-table-scroll .student-home-class').evaluateAll(cards=>cards.every(card=>{
        const rect=card.getBoundingClientRect(), cell=card.closest('td').getBoundingClientRect();
        return getComputedStyle(card).transform==='none' && rect.x>=cell.x-1 && rect.x+rect.width<=cell.x+cell.width+1 && rect.y>=cell.y-1 && rect.y+rect.height<=cell.y+cell.height+1;
      })), 'All cards must settle inside their correct destination cells');
      assert.equal(await destination.locator('.swap-card-ghost-layer > *').count(), 0);
      console.log('PASS fixed grid, course/type matching, repeated sessions, stationary cards, added/removed sessions and rapid changes');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await dropdown.click();
      assert.equal(await page.getByRole('listbox').evaluate(el=>getComputedStyle(el).animationName), 'none');
      await page.getByRole('option', { name: 'Lecture 2 · Tutorial 2', exact: true }).click();
      assert.equal(await destination.locator('.swap-schedule-preview').evaluate(el=>el.getAnimations({subtree:true}).length), 0);
      await dropdown.click();
      await page.getByRole('option', { name: 'Lecture 2 · Tutorial 2', exact: true }).click();
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await destination.locator('.swap-schedule-preview').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{}))));
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    for (const table of await page.locator('.swap-create-grid .student-home-table-scroll').all()) {
      const size = await table.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,height:el.clientHeight,scrollHeight:el.scrollHeight,overflow:getComputedStyle(el).overflow}));
      assert(size.scrollWidth <= size.width + 1 && size.scrollHeight <= size.height + 1, `Timetables must show every slot without internal scrolling: ${JSON.stringify({width,size})}`);
      assert.equal(size.overflow, 'visible');
    }
    assert.equal(await destination.getByRole('columnheader', {name:'Slot',exact:true}).evaluate(el=>getComputedStyle(el).backgroundColor), 'rgb(207, 230, 232)');
    await page.mouse.move(0,0);
    assert.equal(await page.getByRole('link', { name: 'View swap requests', exact: true }).evaluate(el=>getComputedStyle(el).backgroundColor), 'rgb(8, 127, 140)');
    const currentExpand = page.getByRole('button', { name: 'Expand current schedule', exact: true });
    assert.equal(await page.locator('.swap-compare-title-row').getByRole('button', {name:/Expand .* schedule/}).count(), 2);
    assert.equal(await page.locator('.advisor-plans-home-cutout').getByRole('button', {name:/Expand .* schedule/}).count(), 0);
    await currentExpand.click();
    const currentModal=page.getByRole('dialog',{name:'My Current Schedule',exact:true});
    await currentModal.waitFor();
    await assertExpansion(currentModal, currentExpand.locator('xpath=ancestor::section[1]').locator('.student-home-table-scroll'));
    assert.equal(await currentModal.getByRole('table').count(),1);
    assert((await currentModal.locator('.student-home-table-scroll').boundingBox()).height >= height * .75 - 1, 'Maximized current timetable must be at least 75% of screen height');
    assert.equal(await currentModal.getByRole('combobox').count(),0);
    assert(await currentModal.locator('.student-home-class').evaluateAll(cards=>cards.every(card=>{
      const cell=card.closest('td').getBoundingClientRect(), rect=card.getBoundingClientRect();
      return rect.height>=cell.height-8 && rect.width>=cell.width-8;
    })), 'Maximized course cards must fill their cells with a small gutter');

    assert.equal(await currentModal.locator('.swap-dialog-heading').count(),0);
    assert.equal(await currentModal.getByRole('heading',{name:'My Current Schedule',exact:true}).count(),1);
    const groupBounds=await currentModal.locator('.swap-current-group').boundingBox();
    const closeBounds=await currentModal.getByRole('button',{name:'Close modal',exact:true}).boundingBox();
    assert(closeBounds.x>=groupBounds.x+groupBounds.width,'Close button belongs to the right of the group label');
    assert((await currentModal.boundingBox()).width<=1101);
    if(process.argv.includes('--screenshots') && width===1440) await page.screenshot({path:'../.tmp-swap-expanded-current-1440.png'});
    await currentModal.getByRole('button',{name:'View details for CSEN 401',exact:true}).click();
    await page.getByRole('dialog',{name:'CSEN 401',exact:true}).getByText('C6.203',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog',{name:'CSEN 401',exact:true}).waitFor({state:'detached'});
    await currentModal.getByRole('button',{name:'Close modal',exact:true}).click();
    await waitForClosing(currentModal);
    assert(await currentExpand.evaluate(el=>el===document.activeElement));
    const expand = page.getByRole('button', { name: 'Expand destination schedule', exact: true });
    await expand.click();
    const large = page.getByRole('dialog', { name: 'Destination schedule', exact: true });
    await large.waitFor();
    await assertExpansion(large, expand.locator('xpath=ancestor::section[1]').locator('.student-home-table-scroll'));
    assert.equal(await large.getByRole('table').count(), 1);
    assert((await large.locator('.student-home-table-scroll').boundingBox()).height >= height * .75 - 1, 'Maximized destination timetable must be at least 75% of screen height');
    assert.equal(await large.locator('.swap-dialog-heading').count(),0);
    const modalBounds=await large.boundingBox();
    assert(Math.abs(modalBounds.x+modalBounds.width/2-width/2)<2 && Math.abs(modalBounds.y+modalBounds.height/2-height/2)<2, 'Expanded modal must be centered');
    const modalDropdown=large.getByRole('combobox',{name:'Preview group',exact:true});
    await modalDropdown.click();
    await large.getByRole('option',{name:'Lecture 3 · Tutorial 3',exact:true}).click();
    const modalDestination=large.getByRole('region',{name:'Expanded destination schedule',exact:true});
    await modalDestination.locator('.swap-animated-timetable').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{}))));
    for (const table of await large.locator('.student-home-table-scroll').all()) {
      const fits = await table.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1);
      assert(fits, 'Expanded timetables must also show every slot without internal scrolling');
    }

    if (process.argv.includes('--screenshots') && [1440,390].includes(width)) await page.screenshot({path:`../.tmp-swap-expanded-${width}.png`});
    await modalDestination.getByRole('button',{name:'View details for CSEN 401',exact:true}).filter({hasText:'C3.101'}).click();
    const courseDialog=page.getByRole('dialog',{name:'CSEN 401',exact:true});
    await courseDialog.getByText('C3.101',{exact:true}).waitFor();
    await courseDialog.getByText('C3.102',{exact:true}).waitFor();
    await assertExpansion(courseDialog, modalDestination.getByRole('button',{name:'View details for CSEN 401',exact:true}).filter({hasText:'C3.101'}));
    if(width<=700) await courseDialog.getByRole('button',{name:'Tutorial',exact:true}).click();
    await courseDialog.getByText('C3.TUT',{exact:true}).waitFor();
    assert(Math.abs((await courseDialog.boundingBox()).height-height*.7)<2,'Course details modal must be 70% of screen height');
    if(width<=700) {
      for(const type of ['Lecture','Tutorial','Lab']) {
        await courseDialog.getByRole('button',{name:type,exact:true}).click();
        assert(await courseDialog.locator('.swap-dialog-body').evaluate(el=>el.scrollHeight<=el.clientHeight+1),'Each session type must fit without scrolling');
      }
      await courseDialog.getByRole('button',{name:'Tutorial',exact:true}).click();
    }
    assert.equal(await courseDialog.locator('.swap-course-context').count(),0);
    assert((await courseDialog.boundingBox()).width <= 901, 'Course details modal should be narrower');
    for(const fields of await courseDialog.locator('.swap-course-session:visible dl').all()) {
      const bounds=await fields.locator(':scope > div').evaluateAll(elements=>elements.map(el=>el.getBoundingClientRect().toJSON()));
      assert(bounds.every(field=>Math.abs(field.x-bounds[0].x)<1),'Course fields must be in one vertical column');
      assert(bounds.every((field,index)=>index===0 || field.y>=bounds[index-1].y+bounds[index-1].height),'Course fields must sit below each other');
    }
    assert.equal(await courseDialog.locator('.swap-dialog-heading h2').evaluate(el=>getComputedStyle(el).color),'rgb(8, 127, 140)');
    assert.equal(await courseDialog.locator('.swap-dialog-subtitle').textContent(),'Computer Programming');
    assert.equal(await courseDialog.locator('.swap-course-name').count(),0);
    assert.equal(await courseDialog.locator('.swap-dialog-heading .swap-course-credit').textContent(),'4 credit hours');
    assert.equal(await courseDialog.locator('.swap-dialog-body .swap-course-credit').count(),0);
    const credit=await courseDialog.locator('.swap-course-credit').boundingBox();
    const heading=await courseDialog.locator('.swap-dialog-title-group').boundingBox();
    assert(credit.y>=heading.y+heading.height && credit.y-heading.y-heading.height<=6,'Credit hours must sit directly below the title');
    const detailsFits=await courseDialog.locator('.swap-dialog-body').evaluate(el=>el.scrollHeight<=el.clientHeight+1 && el.scrollWidth<=el.clientWidth+1);
    assert(detailsFits,'Course details should fit without scrolling');
    assert.equal(await courseDialog.locator('.swap-dialog-heading').evaluate(el=>getComputedStyle(el).backgroundColor),await courseDialog.evaluate(el=>getComputedStyle(el).backgroundColor));
    if(width>700) {
      const cards=await courseDialog.locator('.swap-course-session').evaluateAll(elements=>elements.map(el=>el.getBoundingClientRect().toJSON()));
      assert.equal(cards.length,3);
      assert(cards.every(card=>Math.abs(card.y-cards[0].y)<1));
      assert(cards[1].x>cards[0].x && cards[2].x>cards[1].x);
    }
    assert.equal(await courseDialog.getByText('C6.203',{exact:true}).count(),0, 'Destination details must never show current-schedule sessions');
    if (process.argv.includes('--screenshots') && width===1440) await page.screenshot({path:'../.tmp-swap-course-details.png'});
    await page.keyboard.press('Escape');
    await waitForClosing(courseDialog);
    assert.equal(await page.getByRole('dialog',{name:'CSEN 401',exact:true}).count(),0);
    assert(await large.isVisible(), 'Closing course details should return to the expanded schedules');
    await modalDropdown.click();
    await large.getByRole('option',{name:'Lecture 2 · Tutorial 2',exact:true}).click();
    await page.keyboard.press('Escape');
    await waitForClosing(large);
    assert.equal(await page.getByRole('dialog').count(),0);
    assert(await expand.evaluate(el=>el===document.activeElement), 'Closing expanded schedules should restore focus');
    await page.getByRole('region',{name:'My Current Schedule',exact:true}).getByRole('button',{name:'View details for CSEN 401',exact:true}).click();
    await courseDialog.getByText('C6.203',{exact:true}).waitFor();
    assert.equal(await courseDialog.getByText('C3.101',{exact:true}).count(),0);
    await courseDialog.getByRole('button',{name:'Close modal',exact:true}).click();
    await waitForClosing(courseDialog);
    if (width === 1440) {
      const sourceCard = page.getByRole('region',{name:'My Current Schedule',exact:true}).getByRole('button',{name:'View details for CSEN 401',exact:true});
      // Close during expansion to verify the animation continues from its visible position.
      await sourceCard.evaluate(el => el.click());
      await courseDialog.getByRole('button',{name:'Close modal',exact:true}).evaluate(el => el.click());
      await waitForClosing(courseDialog);
      assert(await sourceCard.evaluate(el => el === document.activeElement));
      await sourceCard.click();
      await waitForOpening(courseDialog);
      await page.mouse.click(1, 1);
      await waitForClosing(courseDialog);
      await page.emulateMedia({reducedMotion:'reduce'});
      await sourceCard.click();
      assert.equal(await courseDialog.evaluate(el => el.getAnimations().length),0,'Reduced motion skips modal expansion');
      await page.keyboard.press('Escape');
      await courseDialog.waitFor({state:'detached'});
      await page.emulateMedia({reducedMotion:'no-preference'});
      console.log('PASS interrupted expansion, backdrop closing, focus restoration and reduced motion');
    }
    console.log(`PASS ${width}px: no table scrolling, teal headers/button, centered expansion, course details and modal focus restoration`);
    await page.locator('.swap-page-content').evaluate(el=>el.scrollTop=0);
    if (process.argv.includes('--screenshots') && [1440, 390].includes(width)) {
      await page.screenshot({ path: `../.tmp-swap-create-${width}.png` });
      await dropdown.click();
      const menu = page.getByRole('listbox');
      await menu.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{}))));
      const menuBounds = await menu.boundingBox();
      assert(menuBounds.x >= 0 && menuBounds.x + menuBounds.width <= width, 'Dropdown menu stays inside the viewport');
      await page.screenshot({ path: `../.tmp-swap-menu-${width}.png` });
      await dropdown.press('Escape');
    }
    await page.getByRole('link', { name: 'View swap requests', exact: true }).click();
    await page.getByRole('heading', { name: 'Open requests', exact: true }).waitFor();
    assert.equal(await page.getByRole('table').count(), 2);
    assert.equal(await page.getByRole('link', { name: 'My schedule', exact: true }).getAttribute('href'), '/my/schedule');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.argv.includes('--screenshots') && [1440, 390].includes(width)) await page.screenshot({ path: `../.tmp-swap-history-${width}.png` });
    console.log(`PASS ${width}px: both workspaces, timetable previews, animated keyboard dropdown, compact selector, two-column comparison, full-width submission and navigation`);
  }
  await page.getByRole('link', { name: 'New swap request', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Lecture 2 · Tutorial 2', exact: true }).check();
  await page.getByRole('button', { name: 'Submit swap request', exact: true }).click();
  await page.getByText(/You already have an open request/).waitFor();
  assert.equal(submissions, 1);
  await page.getByRole('link', { name: 'View swap requests', exact: true }).click();
  await page.locator('tr[data-request-id="mine"]').click();
  await page.getByRole('button', { name: 'Withdraw request', exact: true }).click();
  await page.getByText('Withdrawn', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Withdraw request', exact: true }).count(), 0);
  conflict = true;
  await page.locator('tr[data-request-id="incoming"]').click();
  await page.getByRole('button', { name: 'Swap into Lecture 2 · Tutorial 2', exact: true }).click();
  await page.getByText('Swap no longer available', { exact: true }).waitFor();
  conflict = false;
  await page.getByRole('button', { name: 'Swap into Lecture 2 · Tutorial 2', exact: true }).click();
  await page.getByText('Swap completed', { exact: true }).waitFor();
  await page.getByText('No open requests currently match your lecture, term, and registered courses.', { exact: true }).waitFor();
  console.log('PASS submission payload, active request prevention, withdrawal, completion and conflict feedback');
  created = false;
  for (mode of ['empty', 'error', 'loading']) {
    for (const path of ['swap-groups', 'swap-requests']) {
      await page.goto(`${base}/schedule/${path}`);
      if (mode === 'error') await page.getByRole('alert').waitFor();
      else if (mode === 'loading') {
        await page.getByRole('status').filter({ hasText: /Loading/ }).waitFor();
        await page.getByRole('heading', { name: path === 'swap-groups' ? 'My Current Schedule' : 'Open requests', exact: true }).waitFor();
      } else await page.getByText(path === 'swap-groups' ? 'No Eligible Lectures' : 'You have not submitted or completed any whole-schedule swap requests.', { exact: true }).waitFor();
    }
  }
  mode = 'expired';
  await page.goto(`${base}/schedule/swap-groups`);
  await page.getByRole('checkbox', { name: 'Lecture 2 · Tutorial 2', exact: true }).check();
  assert(await page.getByRole('button', { name: 'Submit swap request', exact: true }).isDisabled());
  await page.getByRole('status').filter({ hasText: 'deadline has passed' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS loading, empty, error and expired deadline states; no browser runtime errors');
} finally {
  await browser?.close();
  await server.close();
}
