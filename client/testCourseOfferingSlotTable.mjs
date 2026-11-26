import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import { chromium } from "playwright";

// Render the actual form with isolated API fixtures. No server or database writes.
const course = { id: "a".repeat(24), code: "CSEN 301", name: "Computer Science III", majors: ["CS"], recommendedSemester: 3, offeringSeasons: ["WINTER"], lectureHours: 2, tutorialHours: 2, labHours: 2 };
const year = new Date().getFullYear();
const term = { id: "b".repeat(24), academicYear: `${year}/${year + 1}`, season: "WINTER" };
const offering = {
  id: "c".repeat(24), course: course.id, academicTerm: term.id, courseDetails: course, academicTermDetails: term, publicationStatus: "DRAFT",
  instructors: [{ fullName: "Doctor Test", email: "doctor@guc.edu.eg", role: "DOCTOR" }],
  eligibleGroups: [{ major: "CS", semester: 3, studyGroup: "1" }],
  groups: ["LECTURE", "TUTORIAL", "LAB"].map((type, index) => ({ id: `slot${index}`, type, major: "CS", groupNumber: 1, ...(type === "TUTORIAL" ? { lectureGroupNumber: 1 } : {}), frequency: "WEEKLY", day: ["SUNDAY", "MONDAY", "TUESDAY"][index], startTime: "08:15", endTime: "09:45", room: ["H1", "c2.101", "c2.102"][index], maximumCapacity: 20, assignedStudentCount: 5 })),
};
const formPath = resolve("src/pages/CourseOfferingFormPage.jsx").replaceAll("\\", "/");
const authPath = resolve("src/context/authContext.js").replaceAll("\\", "/");
const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [{
    name: "offering-editor-fixture", enforce: "pre",
    resolveId(id) {
      if (id === "virtual:offering-editor") return "\0editor";
      if (id === "../api/catalogueApi") return "\0catalogue";
      if (id === "../api/courseOfferingApi") return "\0offerings";
      if (id === "../utils/operationToast") return "\0toasts";
    },
    load(id) {
      if (id === "\0catalogue") return `export async function listAcademicTerms(){return {data:{terms:[${JSON.stringify(term)}]}}} export async function listCatalogueCourses(){return {data:{courses:[${JSON.stringify(course)}]}}}`;
      if (id === "\0offerings") return `export const COURSE_OFFERING_REQUEST_TIMEOUT_MS=1000;export const getCourseOfferingErrorMessage=(e,f)=>e.message||f;export async function getCourseOffering(){return{data:{offering:${JSON.stringify(offering)}}}};export async function createCourseOffering(payload){window.writes.push({method:'POST',payload});if(window.failSave)throw Error('Fixture save failed.');return{data:{offering:${JSON.stringify(offering)}}}};export async function updateCourseOffering(id,payload){window.writes.push({method:'PUT',id,payload});return{data:{offering:${JSON.stringify(offering)}}}}`;
      if (id === "\0toasts") return `export const operationToast=Object.fromEntries(['success','error'].map(type=>[type,options=>window.toasts.push({type,...options})]));`;
      if (id === "\0editor") return `
        import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter,Routes,Route}from'react-router-dom';
        import Form from '${formPath}';import{AuthContext}from'${authPath}';window.writes=[];window.toasts=[];window.shakes=0;
        const animate=Element.prototype.animate;Element.prototype.animate=function(...args){window.shakes++;return animate.apply(this,args)};
        const form=React.createElement(Form,{modal:!!window.modal,onCancel(){},onCreated(){window.created=true}});
        createRoot(document.getElementById('root')).render(React.createElement(AuthContext.Provider,{value:{user:{role:window.role||'ADMINISTRATOR'}}},
          React.createElement(MemoryRouter,{initialEntries:[window.edit?'/admin/course-offerings/${offering.id}/edit':'/admin/course-offerings/new']},
            React.createElement(Routes,null,React.createElement(Route,{path:'/admin/course-offerings/new',element:form}),
              React.createElement(Route,{path:'/admin/course-offerings/:offeringId/edit',element:form}),
              React.createElement(Route,{path:'/admin/course-offerings',element:React.createElement('p',null,'Offering directory')})))));`;
    },
  }],
  build: { write: false, rollupOptions: { input: "virtual:offering-editor", output: { format: "iife" } } },
});
const js = bundle.output.find((file) => file.type === "chunk").code;
// Include the full production CSS cascade, including styles from other routes.
const css = readFileSync(`dist/assets/${readdirSync("dist/assets").find((file) => file.endsWith(".css"))}`, "utf8").replace(/@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;/g, "");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const pageErrors = [];
const open = async ({ width = 1440, height = 900, edit = false, modal = false, reducedMotion = "no-preference", role = "ADMINISTRATOR" } = {}) => {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.setContent(`<html data-theme="light"><body><div class="app-root theme-light">${modal ? '<div class="offering-modal-overlay"><div class="offering-modal">' : ''}<div id="root"></div>${modal ? '</div></div>' : ''}</div></body></html>`);
  await page.addStyleTag({ content: css + "*{animation:none!important;transition:none!important}" });
  await page.evaluate((values) => Object.assign(window, values), { edit, modal, role });
  await page.addScriptTag({ content: js });
  return page;
};

try {
  const page = await open({ edit: true });
  await page.locator('.offering-slot-row').first().waitFor();
  assert.equal(await page.locator('.offering-slot-row').count(), 3);
  assert.equal(await page.locator('fieldset').count(), 0);
  assert.equal(await page.locator('.offering-slot-row').first().evaluate(node => getComputedStyle(node).display), 'table-row');
  assert.equal(await page.locator('.offering-slot-row').first().locator('td').first().evaluate(node => getComputedStyle(node).display), 'table-cell');
  for (let index = 0; index < 3; index++) {
    await page.locator('.offering-slot-row').nth(index).locator('td').first().click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.equal(await page.locator(`#group-room-${index}`).inputValue(), ['H1','c2.101','c2.102'][index]);
    const fieldGroups = await dialog.evaluate(node => {
      const locked = node.querySelector('.offering-slot-locked-fields');
      const controls = [...node.querySelectorAll('input, select')];
      return {
        lockedCorrect: locked.querySelectorAll('input, select').length === 0 && locked.querySelectorAll('dd').length >= 4,
        infoRows: new Set([...locked.querySelectorAll('dl > div')].map(item => item.offsetTop)).size,
        editableCorrect: controls.filter(field => !field.disabled && !field.readOnly).every(field => !locked.contains(field)),
        lockedBottom: locked.getBoundingClientRect().bottom,
        editableTop: Math.min(...controls.filter(field => !field.disabled && !field.readOnly).map(field => field.getBoundingClientRect().top)),
      };
    });
    assert(fieldGroups.lockedCorrect && fieldGroups.editableCorrect);
    assert.equal(fieldGroups.infoRows, 1);
    assert(fieldGroups.lockedBottom < fieldGroups.editableTop);
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(), 0);
  }
  console.log('PASS all three slot types open their own record by row click.');
  const trigger = page.getByRole('button', {name: /Edit slot 1:/});
  await trigger.focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#slot-editor-title').textContent(), 'Edit lecture slot 1');
  assert.equal(await page.locator('.slot-fields legend').count(), 0);
  assert.equal(await page.getByText('Changes are saved with the course offering.', {exact:true}).count(), 0);
  const modalLayout = await page.getByRole('dialog').evaluate(dialog => {
    const remove = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Remove slot');
    const apply = dialog.querySelector('.offering-slot-dialog-footer .primary-button');
    const removeBounds = remove.getBoundingClientRect();
    const applyBounds = apply.getBoundingClientRect();
    return { removeY: removeBounds.y, applyY: applyBounds.y, removeX: removeBounds.x, applyX: applyBounds.x,
      fieldsBackground: getComputedStyle(dialog.querySelector('.slot-fields')).backgroundColor,
      titleSize: getComputedStyle(dialog.querySelector('#slot-editor-title')).fontSize };
  });
  assert.equal(modalLayout.removeY, modalLayout.applyY);
  assert(modalLayout.removeX < modalLayout.applyX);
  assert.equal(modalLayout.fieldsBackground, 'rgba(0, 0, 0, 0)');
  assert.equal(modalLayout.titleSize, '22px');
  await page.locator('#group-room-0').fill('H2');
  await page.getByRole('button', {name:'Close slot editor', exact:true}).click();
  assert(await trigger.evaluate(node => node === document.activeElement));
  assert((await page.locator('.offering-slot-row').first().textContent()).includes('H1'));
  await trigger.click();
  await page.locator('#group-room-0').fill('H21');
  await page.getByRole('button', {name:'Apply slot changes'}).click();
  assert(await page.getByRole('dialog').isVisible());
  await page.locator('#group-room-0').fill('H2');
  await page.getByRole('button', {name:'Apply slot changes'}).click();
  assert((await page.locator('.offering-slot-row').first().textContent()).includes('H2'));
  assert.equal(await page.evaluate(() => window.writes.length), 0);
  console.log('PASS keyboard open, focus restoration, cancel rollback, room validation and apply without submitting.');
  await page.getByRole('button', {name:/Edit slot 2:/}).click();
  await page.locator('#group-max-1').fill('25');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:/Edit slot 3:/}).click();
  assert((await page.locator('#group-max-2').textContent()).startsWith('20'));
  assert.equal(await page.locator('#group-max-2 .offering-slot-capacity').textContent(), 'Remaining capacity: 15');
  assert.equal(await page.locator('#group-max-2').evaluate(node => node.tagName), 'DD');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:'Save course offering'}).click();
  await page.waitForFunction(() => window.writes.length === 1);
  const write = await page.evaluate(() => window.writes[0]);
  assert.equal(write.method, 'PUT');
  assert.equal(write.payload.groups[0].room, 'H2');
  assert.equal(write.payload.groups[2].maximumCapacity, 20);
  console.log('PASS paired capacity cancellation and persisted update request payload.');
  const phone = await open({ edit:true, width:390, height:844, modal:true });
  await phone.locator('.offering-slot-row').first().waitFor();
  await phone.getByRole('button', {name:/Edit slot 2:/}).click();
  const dialogBounds = await phone.getByRole('dialog').boundingBox();
  assert(dialogBounds.x >= 0 && dialogBounds.x + dialogBounds.width <= 390);
  assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await phone.screenshot({path:'../artifacts/course-offering-slot-modal-mobile.png',fullPage:true});
  await phone.getByRole('button', {name:'Close slot editor',exact:true}).click();
  await phone.screenshot({path:'../artifacts/course-offering-slot-table-mobile.png',fullPage:true});
  const desktop = await open({edit:true});
  await desktop.locator('.offering-slot-row').first().waitFor();
  await desktop.screenshot({path:'../artifacts/course-offering-slot-table-desktop.png',fullPage:true});
  await desktop.getByRole('button', {name:/Edit slot 1:/}).click();
  await desktop.screenshot({path:'../artifacts/course-offering-slot-modal-desktop.png',fullPage:true});
  await desktop.locator('#group-start-0').click();
  await desktop.waitForFunction(() => document.querySelector('#group-start-0').matches(':open'));
  const picker = await desktop.locator('#group-start-0').evaluate(select => ({
    available: parseFloat(select.style.getPropertyValue('--offering-dropdown-height')),
    modalSpace: select.closest('dialog').getBoundingClientRect().bottom - select.getBoundingClientRect().bottom,
    modalWidth: select.closest('dialog').getBoundingClientRect().width,
  }));
  assert(picker.available > picker.modalSpace);
  assert.equal(picker.modalWidth, 640);
  await desktop.waitForFunction(() => getComputedStyle(document.querySelector('#group-start-0'), '::picker(select)').opacity === '1');
  await desktop.screenshot({path:'../artifacts/course-offering-slot-dropdown.png',fullPage:true});
  await desktop.keyboard.press('Escape');
  const assertAnchored = async (selector) => {
    const position = await desktop.locator(selector).evaluate(select => {
      const picker = getComputedStyle(select, '::picker(select)');
      const bounds = select.getBoundingClientRect();
      return {x:parseFloat(picker.left), y:parseFloat(picker.top), expectedX:bounds.left, expectedY:bounds.bottom,
        anchor:getComputedStyle(select).anchorName, pickerAnchor:picker.positionAnchor};
    });
    assert.equal(position.anchor, position.pickerAnchor);
    assert(Math.abs(position.x - position.expectedX) < 2, JSON.stringify(position));
    assert(Math.abs(position.y - position.expectedY) < 2, JSON.stringify(position));
  };
  await assertAnchored('#group-start-0');
  await desktop.locator('#group-start-0').dblclick();
  await assertAnchored('#group-start-0');
  await desktop.locator('#group-start-0').evaluate(select => { if (select.matches(':open')) select.blur(); });
  await desktop.locator('#group-day-0').click();
  await desktop.waitForFunction(() => document.querySelector('#group-day-0').matches(':open'));
  await assertAnchored('#group-day-0');
  await desktop.keyboard.press('Escape');
  await assertAnchored('#group-day-0');
  console.log('PASS dropdowns retain their own anchors through closing, double-clicks and switching fields.');
  await desktop.getByRole('button', {name:'Remove slot',exact:true}).click();
  assert.equal(await desktop.locator('.offering-slot-row').count(), 2);
  assert.equal(await desktop.getByRole('dialog').count(), 0);
  const deletion = await open({edit:true});
  await deletion.locator('.offering-slot-row').first().waitFor();
  assert(await deletion.getByRole('button', {name:/Delete slot 3:/}).isDisabled());
  await deletion.getByRole('button', {name:/Delete slot 2:/}).click();
  assert.equal(await deletion.locator('.offering-slot-row').count(), 1);
  assert.equal(await deletion.getByRole('dialog').count(), 0);
  assert.equal(await deletion.evaluate(() => window.writes.length), 0);
  await deletion.getByRole('button', {name:/Delete slot 1:/}).click();
  assert.equal(await deletion.locator('.offering-slot-row').count(), 0);
  assert(await deletion.getByText('No slots added.', {exact:true}).isVisible());
  console.log('PASS table deletion removes paired labs with tutorials, prevents independent paired-lab deletion, and never opens edit or submits.');
  const cards = await open({edit:true});
  await cards.locator('.offering-slot-row').first().waitFor();
  for (const [section, addName, removeName] of [['.offering-instructors', 'Add instructor', 'Remove instructor 4'], ['.offering-eligibility', 'Add group', 'Remove eligible group 4']]) {
    await cards.getByRole('button', {name:section === '.offering-instructors' ? 'Assigned instructors' : 'Eligible major and semester groups',exact:true}).click();
    await cards.getByRole('button', {name:addName,exact:true}).click();
    await cards.getByRole('button', {name:addName,exact:true}).click();
    await cards.getByRole('button', {name:addName,exact:true}).click();
    const bounds = await cards.locator(`${section} .inline-row`).evaluateAll(nodes => nodes.map(node => ({x:node.offsetLeft,y:node.offsetTop,width:node.offsetWidth})));
    assert.equal(bounds.length, 4);
    assert(bounds.every(card => Math.abs(card.width - bounds[0].width) <= 1), 'Every row must use the same card width, including incomplete rows');
    assert.equal(bounds[0].y, bounds[1].y);
    assert(bounds[1].x > bounds[0].x);
    if (section === '.offering-instructors') assert(bounds[2].y > bounds[0].y);
    else assert.equal(bounds[2].y, bounds[0].y);
    assert(bounds[3].y > bounds[0].y);
    await cards.getByRole('button', {name:removeName,exact:true}).click();
    await cards.waitForFunction(section => document.querySelectorAll(`${section} .inline-row`).length === 3, section);
    assert.equal(await cards.locator(`${section} .inline-row`).count(), 3);
    const widths = await cards.locator(`${section} .inline-row`).evaluateAll(nodes => nodes.map(node => node.offsetWidth));
    assert(widths.every(width => Math.abs(width - widths[0]) <= 1), 'Removing a card must not stretch the remaining partial row');
  }
  console.log('PASS instructors use two-card rows and groups use three-card rows with flex wrapping, and retain corner removal.');
  const steps = await open();
  await steps.locator('#course').waitFor();
  assert(await steps.getByRole('button', {name:'Previous',exact:true}).isDisabled());
  assert(await steps.locator('.offering-basics').isVisible());
  assert(!(await steps.locator('.offering-instructors').isVisible()));
  await steps.locator('#course').selectOption(course.id);
  await steps.locator('#academicTerm').selectOption(term.id);
  await steps.getByRole('button', {name:'Next',exact:true}).click();
  assert.equal(await steps.getByRole('button', {name:'Assigned instructors',exact:true}).getAttribute('aria-current'), 'step');
  await steps.locator('#instructor-name-0').fill('Doctor Test');
  await steps.locator('#instructor-email-0').fill('doctor@guc.edu.eg');
  await steps.getByRole('button', {name:'Next',exact:true}).click();
  assert(await steps.getByRole('button', {name:'Next',exact:true}).isDisabled());
  await steps.locator('#eligible-semester-0').fill('3');
  await steps.getByRole('button', {name:'Offering',exact:true}).click();
  assert.equal(await steps.locator('#course').inputValue(), course.id);
  await steps.getByRole('button', {name:'Assigned instructors',exact:true}).click();
  assert.equal(await steps.locator('#instructor-name-0').inputValue(), 'Doctor Test');
  await steps.getByRole('button', {name:'Previous',exact:true}).click();
  assert(await steps.locator('.offering-basics').isVisible());
  await steps.getByRole('button', {name:'Assigned instructors',exact:true}).click();
  await steps.locator('#instructor-email-0').fill('wrong@example.com');
  await steps.getByRole('button', {name:'Eligible major and semester groups',exact:true}).click();
  await steps.getByRole('button', {name:'Create course offering',exact:true}).click({force:true});
  assert(await steps.locator('.offering-instructors').isVisible());
  assert.equal(await steps.evaluate(() => window.writes.length), 0);
  await steps.screenshot({path:'../artifacts/course-offering-steps-desktop.png',fullPage:true});
  await steps.setViewportSize({width:390,height:844});
  assert(await steps.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await steps.screenshot({path:'../artifacts/course-offering-steps-mobile.png',fullPage:true});
  console.log('PASS three steps, direct/Previous/Next navigation, preserved values, invalid hidden-step validation, and mobile stepper layout.');
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const animated = await open({edit:true,reducedMotion});
    await animated.locator('.offering-slot-row').first().waitFor();
    await animated.evaluate(() => {
      window.cardMotions = [];
      const original = Element.prototype.animate;
      Element.prototype.animate = function(frames, options) {
        if (this.matches('.inline-row')) window.cardMotions.push({frames,options});
        return original.call(this, frames, options);
      };
    });
    for (const [step, addName, removeName, section] of [['Assigned instructors','Add instructor','Remove instructor 2','.offering-instructors'], ['Eligible major and semester groups','Add group','Remove eligible group 2','.offering-eligibility']]) {
      await animated.getByRole('button', {name:step,exact:true}).click();
      await animated.getByRole('button', {name:addName,exact:true}).click();
      assert.equal(await animated.locator(`${section} .inline-row`).count(), 2);
      if (reducedMotion !== 'reduce') {
        const frame = await animated.locator(section).evaluate(async container => {
          const recordCards = [...container.querySelectorAll('.inline-row')];
          await new Promise(resolve => requestAnimationFrame(resolve));
          for (const card of recordCards) {
            for (const animation of card.getAnimations()) { animation.pause(); animation.currentTime = 100; }
          }
          const existing = recordCards[0];
          const incoming = recordCards[1];
          const result = {
            width: existing.getBoundingClientRect().width,
            finalWidth: existing.offsetWidth,
            incomingOpacity: Number(getComputedStyle(incoming).opacity),
            scrollWidth: container.closest('.offering-editor-sidebar').scrollWidth,
            clientWidth: container.closest('.offering-editor-sidebar').clientWidth,
          };
          recordCards.forEach(card => card.getAnimations().forEach(animation => animation.play()));
          return result;
        });
        assert(frame.width > frame.finalWidth + 5, 'Existing card must resize smoothly instead of jumping to its new width');
        assert(frame.incomingOpacity > 0, 'Incoming card must appear during reflow without a delayed blank gap');
        assert(frame.scrollWidth <= frame.clientWidth + 1, 'Card motion must not create horizontal overflow');
      }
      await animated.getByRole('button', {name:removeName,exact:true}).click();
      await animated.waitForFunction(section => document.querySelectorAll(`${section} .inline-row`).length === 1, section);
      assert.equal(await animated.getByRole('dialog').count(), 0);
    }
    const motions = await animated.evaluate(() => window.cardMotions);
    if (reducedMotion === 'reduce') assert.equal(motions.length, 0);
    else {
      assert(motions.some(motion => motion.options.duration === 480 && motion.options.delay === 0 && motion.frames[0].transform === 'translateX(70px)'));
      assert(motions.some(motion => motion.frames[0].transform.includes('scale(')));
      assert(motions.some(motion => motion.options.duration === 300 && motion.frames[1].transform === 'translateX(-6px)' && motion.frames[2].transform === 'translateX(90px)'));
    }
    assert.equal(await animated.evaluate(() => window.writes.length), 0);
  }
  console.log('PASS simultaneous card entrance and smooth flex resizing, no horizontal overflow, exit and reduced-motion support.');
  assert.deepEqual(pageErrors, []);
  console.log('PASS removal, mobile table scrolling, desktop/mobile modal layout, nested offering modal and no runtime errors.');
} finally {
  await browser.close();
}
