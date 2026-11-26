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
Object.assign(offering, { totalCapacity:60, totalAssignedStudents:15, totalRemainingCapacity:45, isSchedulable:false,
  curriculum:{isComplete:false,actualGroupCounts:{LECTURE:1,TUTORIAL:1,LAB:1},requiredSlotCounts:{LECTURE:1,TUTORIAL:1,LAB:1}},
  curriculumWarnings:['Fixture curriculum warning.'],conflictFlags:['ROOM_CLASH'],createdAt:'2026-01-01',updatedAt:'2026-02-01' });
  offering.groups.forEach(group => group.remainingCapacity=15);
const formPath = resolve("src/pages/CourseOfferingDetailPage.jsx").replaceAll("\\", "/");
const authPath = resolve("src/context/authContext.js").replaceAll("\\", "/");
const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [{
    name: "offering-editor-fixture", enforce: "pre",
    resolveId(id) {
      if (id === "virtual:offering-editor") return "\0editor";
      if (id === "../api/academicTermApi") return "\0terms";
      if (id === "../api/catalogueApi") return "\0catalogue";
      if (id === "../api/courseOfferingApi") return "\0offerings";
      if (id === "../utils/operationToast") return "\0toasts";
    },
    load(id) {
      if (id === "\0terms") return `export async function getAcademicTermById(){if(window.deadlinesFail)throw Error('Failed deadlines');return{data:{deadlineStatus:{registration:{startDate:'2026-01-01',deadline:'2026-02-01',isPassed:true},advising:{deadline:'2026-02-10',isOpen:true},wholeScheduleSwap:{deadline:'2026-03-01'}}}}}`;
      if (id === "\0catalogue") return `export async function listAcademicTerms(){return {data:{terms:[${JSON.stringify(term)}]}}} export async function listCatalogueCourses(){return {data:{courses:[${JSON.stringify(course)}]}}}`;
      if (id === "\0offerings") return `export const COURSE_OFFERING_REQUEST_TIMEOUT_MS=1000;export const getCourseOfferingErrorMessage=(e,f)=>e.message||f;export async function deleteCourseOffering(id){window.writes.push({method:'DELETE',id});if(window.deleteFail)throw Error('Delete failed.');return{data:{message:'Deleted'}}};export async function getCourseOffering(){if(window.loadFailure)throw Error('Load failed.');if(window.loadDelay)await new Promise(resolve=>setTimeout(resolve,window.loadDelay));return{data:{offering:${JSON.stringify(offering)}}}};export async function createCourseOffering(payload){window.writes.push({method:'POST',payload});if(window.failSave)throw Error('Fixture save failed.');return{data:{offering:${JSON.stringify(offering)}}}};export async function updateCourseOffering(id,payload){window.writes.push({method:'PUT',id,payload});return{data:{offering:${JSON.stringify(offering)}}}}`;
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
const open = async ({ width = 1440, height = 900, edit = false, modal = false, reducedMotion = "no-preference", role = "ADMINISTRATOR", loadFailure=false, loadDelay=0, deleteFail=false, deadlinesFail=false } = {}) => {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.setContent(`<html data-theme="light"><body><div class="app-root theme-light">${modal ? '<div class="offering-modal-overlay"><div class="offering-modal">' : ''}<div id="root"></div>${modal ? '</div></div>' : ''}</div></body></html>`);
  await page.addStyleTag({ content: css + "*{animation:none!important;transition:none!important}" });
  await page.evaluate((values) => Object.assign(window, values), { edit, modal, role, loadFailure, loadDelay, deleteFail, deadlinesFail });
  await page.addScriptTag({ content: js });
  return page;
};


try {
  mkdirSync('../artifacts',{recursive:true});
  for (const [width,height] of [[1440,900],[1024,768],[390,844]]) {
    const page = await open({width,height,edit:true});
    await page.getByRole('heading',{name:'CSEN 301',exact:true}).waitFor();
    await page.getByRole('heading',{name:'Term deadlines',exact:true}).waitFor();
    assert.equal(await page.locator('.offering-detail-table-scroll tbody tr').count(),3);
    assert.equal(await page.locator('.offering-detail-table-scroll thead th').count(),12);
    assert(await page.getByText('Fixture curriculum warning.',{exact:true}).count());
    assert.equal(await page.getByRole('link',{name:/Edit offering/}).getAttribute('href'),`/admin/course-offerings/${offering.id}/edit`);
    const layout = await page.evaluate(() => ({overflow:document.documentElement.scrollWidth > innerWidth + 1,
      height:document.documentElement.scrollHeight,viewport:innerHeight,
      table:getComputedStyle(document.querySelector('.offering-detail-table-scroll table')).display,
      cuts:document.querySelectorAll('.offering-detail-heading .advisor-plans-home-cutout').length}));
    assert(!layout.overflow,JSON.stringify(layout));
    assert.equal(layout.table,'table');
    assert.equal(layout.cuts,2);
    if(width===1440) {
      const spacing = await page.evaluate(() => {
        const slots = document.querySelector('.offering-detail-table-scroll td');
        const deadlines = document.querySelector('.offering-detail-deadlines-scroll td');
        const summary = document.querySelector('.offering-detail-summary-body');
        const deadlineScroll = document.querySelector('.offering-detail-deadlines-scroll');
        return {slotFont:getComputedStyle(slots).fontSize, slotPadding:getComputedStyle(slots).paddingLeft,
          deadlinePadding:getComputedStyle(deadlines).paddingLeft,summaryFits:summary.scrollWidth <= summary.clientWidth + 1,
          deadlinesFit:deadlineScroll.scrollWidth <= deadlineScroll.clientWidth + 1};
      });
      assert.equal(spacing.slotFont,'13px');
      assert.equal(spacing.slotPadding,'5px');
      assert.equal(spacing.deadlinePadding,'10px');
      assert(spacing.summaryFits && spacing.deadlinesFit,JSON.stringify(spacing));
    }
    if(width===1440) assert(await page.locator('.offering-detail-table-scroll').evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'Desktop slot table should fit without horizontal scrolling');
    if(width>800) assert(layout.height <= layout.viewport + 1,JSON.stringify(layout));
    await page.screenshot({path:`../artifacts/course-offering-detail-${width}.png`,fullPage:true});
    await page.getByRole('button',{name:'Delete offering',exact:true}).click();
    await page.getByRole('alertdialog').waitFor();
    assert.equal(await page.evaluate(()=>window.writes.length),0);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await page.getByRole('alertdialog').count(),0);
    console.log(`PASS ${width}px: curved layout, data, 12-column table, edit link, contained scrolling and cancel deletion.`);
  }
  const failed = await open({edit:true,loadFailure:true});
  await failed.getByRole('alert').waitFor();
  assert.equal(await failed.getByRole('link',{name:/Back/}).count(),1);
  const loading = await open({edit:true,loadDelay:1000});
  await loading.locator('.content-skeleton').first().waitFor();
  await loading.getByRole('heading',{name:'CSEN 301',exact:true}).waitFor();
  const deletion = await open({edit:true,deleteFail:true,deadlinesFail:true});
  await deletion.getByRole('heading',{name:'CSEN 301',exact:true}).waitFor();
  assert.equal(await deletion.getByRole('heading',{name:'Term deadlines',exact:true}).count(),0);
  await deletion.getByRole('button',{name:'Delete offering',exact:true}).click();
  await deletion.getByRole('alertdialog').getByRole('button',{name:'Delete offering',exact:true}).click();
  await deletion.getByRole('alert').waitFor();
  await deletion.evaluate(()=>window.deleteFail=false);
  await deletion.getByRole('button',{name:'Delete offering',exact:true}).click();
  await deletion.getByRole('alertdialog').getByRole('button',{name:'Delete offering',exact:true}).click();
  await deletion.getByText('Offering directory',{exact:true}).waitFor();
  assert.equal(await deletion.evaluate(()=>window.writes.length),2);
  const denied = await open({role:'STUDENT',edit:true});
  await denied.getByText('Access restricted.',{exact:true}).waitFor();
  assert.equal(await denied.getByRole('link',{name:/Edit offering/}).count(),0);
  assert.deepEqual(pageErrors,[]);
  console.log('PASS loading/error states, optional deadlines failure, delete failure/retry, successful navigation, role restriction and no runtime errors.');
} finally {
  await browser.close();
}
