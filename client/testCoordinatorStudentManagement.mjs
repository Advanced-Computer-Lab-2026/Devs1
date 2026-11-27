import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import { hideCoordinatorNavbar } from './coordinatorStudentNavbarQa.mjs';
const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}});await server.listen();let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({locale:'en-US',timezoneId:'Africa/Cairo'});page.setDefaultTimeout(7000);const errors=[];page.on('pageerror',e=>errors.push(e.message));let fail=true,mutations=0;
 const withoutNavbar = process.argv.includes('--without-coordinator-navbar');
 if (withoutNavbar) await hideCoordinatorNavbar(page.context());
 const student={studentId:'61-00001',fullName:'Fixture Student',email:'fixture@student.guc.edu.eg',studentType:'ADVISING',accountStatus:'INACTIVE',major:'CS',faculty:'MET',currentSemester:5,gpa:2.5,academicStanding:'GOOD_ACADEMIC_STANDING',enrollmentStatus:'ACTIVE',advisor:null,lastUpdatedAt:null,schedule:null,advisingReasons:[],pendingRequests:[],workflow:{status:'DRAFT',label:'Draft',blockingStep:'Complete draft'}};
 student.workflow.blockingStep = 'Advisor or Coordinator to resolve 1 pending slot-change request';
 await page.route('https://fonts.googleapis.com/**',r=>r.fulfill({body:''}));
 let gate;
 let directoryStudentType = 'ADVISING';
 let selectingBachelor = false;
 let bachelorInDraft = false;
 let bachelorHasOffering = false;
 await page.route('http://localhost:5000/api/**',async r=>{
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,PUT,OPTIONS'};if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});const path=new URL(r.request().url()).pathname;let json={},status=200;
 if (gate) await gate;
 if(path==='/api/advising-students/61-00001')json={student,academicTerm:null,labels:{advisingReasons:{}},bachelorProject:{academicTerm:{id:'term1',season:'WINTER',academicYear:'2026/2027'},eligible:true,reasons:[],failedCourses:[],selected:selectingBachelor ? null : {takenThisTerm:bachelorInDraft,season:bachelorInDraft ? 'WINTER' : 'SPRING',addedAt:'2026-11-27T01:03:00Z',offering:bachelorHasOffering ? {code:'BP-001',title:'Development of a phase-modulated DCF77 receiver',supervisor:{fullName:'Prof. Dr.-Ing. Marc Adrat'},meetingsPerWeek:5} : null},seasonOptions:[{season:'WINTER',takenThisTerm:true,available:true},{season:'SPRING',takenThisTerm:false,available:true}],draft:{version:1},canAdd:selectingBachelor,canRemove:bachelorInDraft && !bachelorHasOffering,message:bachelorHasOffering ? 'Remove the bachelor project offering from the draft before removing the project.' : '',companions:{total:0,core:0,humanities:0},companionLimits:{maxCourses:4,maxCore:2,maxHumanities:2}}};
 else if(path==='/api/coordinator/students')json={students:[{ ...student, id:'fixture', studentType:directoryStudentType,
   lastUpdatedAt:'2026-11-27T12:13:56Z',
   workflow:{...student.workflow,status:'DEFERRED_TO_NEXT_INSTALLMENT',label:'Deferred to Next Installment'},
   email:`${'a'.repeat(64)}@student.guc.edu.eg`, schedule:{status:'PROCESSED'} }]};
 else if(path==='/api/advising-students')json={students:[student],total:1,summary:{assignedToMe:0,waitingOnStep:0,withoutAdvisor:1}};
 else if(path.endsWith('/advising-summary'))json={
   advisingReasons:[],workflow:student.workflow,creditHourAllowance:{allowedHours:28,currentSemester:5},
   bachelorProject:{eligible:false,reasons:[],failedCourses:[]},
 };
 else if(path==='/api/coordinator/pending-work')json={
   generatedAt:'2026-11-26T10:00:00Z',students:[{...student,id:'fixture',requestsAwaitingAction:[]}],
   summary:{studentCount:1,withPendingWork:1,requestsAwaitingAction:0,waitingOn:{}},groups:{byAdvisor:[],byRequestType:[]},
 };
 else if(path.endsWith('/academic-history'))json={student:{...student,completedHours:0},totals:{completedCourses:0,completedHours:0,currentCourses:0,currentHours:0,remainingCourses:0,remainingHours:0},completedTerms:[],currentCourses:[],remainingCourses:[]};
 else if(path.endsWith('/extra-hours-requests'))json={requests:[]};
 else if(path.endsWith('/current'))json={studentName:student.fullName,studentGucId:student.studentId,type:'ADVISING',status:student.schedule?.status || 'PROCESSED',
   courses:withoutNavbar?[{courseId:'audit-course',code:'CSEN 501',name:'Test course',creditHours:3}]:[],weeklyActivities:[]};
 else if(path.endsWith('/courses/audit-course'))json={creditHours:3,lectureHours:2,tutorialHours:0,labHours:0,
   lectures:[{groupNumber:1,day:'SUNDAY',startTime:'08:15',endTime:'09:45',room:'QA Room'}]};
 else if(path==='/api/academic-terms')json={terms:[]};
 else if(path==='/api/coordinator/students/61-00001')json={...student, studentType:directoryStudentType,
   schedule:directoryStudentType==='NORMAL'?{status:'PROCESSED'}:student.schedule};
 else if(path.endsWith('/schedule-history'))json={entries:[],count:0};
 else if(path.endsWith('/advisor-assignment')&&r.request().method()==='PUT'){mutations++;assert.equal(JSON.parse(r.request().postData()).email,'advisor@guc.edu.eg');if(fail){status=400;json={message:'Advisor not found.'};}else {student.advisor={id:'a1',fullName:'Fixture Advisor',email:'advisor@guc.edu.eg'};json={advisor:student.advisor};}}
 else {status=503;json={message:'Fixture data unavailable'};}
 return r.fulfill({status,headers,json});});
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;await page.goto(origin+'/login');await page.evaluate(()=>{localStorage.setItem('gucToken','fixture');localStorage.setItem('gucUser',JSON.stringify({id:'staff',role:'COORDINATOR',fullName:'Fixture Coordinator'}));});await page.goto(origin+'/advising/students/61-00001');
 await page.getByRole('heading',{name:`${student.fullName} ${student.studentId}`,exact:true}).waitFor();await page.getByText('Inactive',{exact:true}).waitFor();await page.getByRole('heading',{name:'Schedule history',exact:false}).waitFor();
 await page.getByLabel('Advisor GUC email',{exact:true}).fill('advisor@guc.edu.eg');await page.getByRole('button',{name:'Assign advisor',exact:true}).click();await page.getByText('Advisor not found.',{exact:true}).waitFor();assert.equal(await page.getByLabel('Advisor GUC email').inputValue(),'advisor@guc.edu.eg');fail=false;
 await page.getByRole('button',{name:'Assign advisor',exact:true}).click();await page.getByRole('button',{name:'Reassign advisor',exact:true}).waitFor();assert.equal(mutations,2);await page.getByRole('region',{name:'Student profile',exact:true}).getByText('Fixture Advisor',{exact:true}).waitFor();await page.getByText('Current advisor: Fixture Advisor · advisor@guc.edu.eg',{exact:true}).waitFor();assert.equal(await page.getByRole('dialog').count(),0);assert.deepEqual(errors,[]);
 console.log('PASS: direct full page, account status, local history, assignment failure/retry, assignment updates both page sections; no live writes.');

 assert.equal(await page.locator('.coordinator-student-last-updated').innerText(), 'Last updated —');
 student.lastUpdatedAt = '2026-11-27T01:03:00Z';
 for (const width of [1440, 390]) {
   await page.setViewportSize({ width, height: 900 });
   let release;
   gate = new Promise(resolve => { release = resolve; });
   await page.goto(origin + '/coordinator/students?search=Fixture');
   await page.locator('.directory-summary-value-skeleton').first().waitFor();
   const tableHeader = page.locator('.coordinator-student-directory-table thead');
   const before = await tableHeader.boundingBox();
   release();
   await page.getByRole('link', { name: 'View details for Fixture Student' }).waitFor();
   const after = await tableHeader.boundingBox();
   for (const key of ['x', 'y', 'width', 'height']) {
     assert(Math.abs(before[key] - after[key]) <= 1, `Directory ${width}px: header ${key} changed from ${before[key]} to ${after[key]}`);
   }
   assert(await page.locator('.coordinator-student-directory-table tbody td:first-child .cell-secondary').last().evaluate(email => {
     const range = document.createRange();
     range.selectNodeContents(email);
     const cell = email.closest('td').getBoundingClientRect();
     return [...range.getClientRects()].every(line => line.right <= cell.right);
   }), 'The full email wraps within the Student column');
   const row = page.locator('.coordinator-student-directory-row');
   assert.match(await row.getByRole('cell').nth(6).textContent(), /\b\d{1,2}:\d{2}\s[AP]M$/);
   const statusBounds = await row.getByText('Deferred to Next Installment', { exact: true }).evaluate(badge => {
     const cell = badge.closest('td');
     const cellBox = cell.getBoundingClientRect();
     const badgeBox = badge.getBoundingClientRect();
     const cellStyle = getComputedStyle(cell);
     return {
       fits: badgeBox.left >= cellBox.left + parseFloat(cellStyle.paddingLeft) - 1
         && badgeBox.right <= cellBox.right - parseFloat(cellStyle.paddingRight) + 1
         && badge.scrollWidth <= badge.clientWidth + 1,
       center: (badgeBox.left + badgeBox.right) / 2,
     };
   });
   const workflowHeader = await tableHeader.getByRole('columnheader', { name: 'Workflow status', exact: true }).boundingBox();
   assert(statusBounds.fits, 'The longest workflow badge stays inside the padded cell');
   assert(Math.abs(statusBounds.center - (workflowHeader.x + workflowHeader.width / 2)) <= 1, 'The badge aligns with the column heading');
   const directoryMessage = row.getByText(student.workflow.blockingStep, { exact: true });
   assert.match(await row.textContent(), /27\/11\/2026, 2:13 PM/);
   assert.equal(await directoryMessage.evaluate(el => getComputedStyle(el).fontSize), '14px');
   assert.equal(await directoryMessage.evaluate(el => getComputedStyle(el).lineHeight), '21px');
   const cell = row.locator('td').nth(width > 760 ? 5 : 0);
   const directoryDetails = await row.getByRole('link', { name: 'View details for Fixture Student' }).getAttribute('href');
   assert.equal(await row.locator('.advisor-plan-action').count(), 0);
   assert.equal(await tableHeader.getByRole('columnheader').count(), 8);
   const originalRoutes = {
     'Academic history': '/advising/students/61-00001/academic-history',
     'View current schedule': '/coordinator/students/61-00001/schedule',
   };
   if (width > 760) {
     await page.getByRole('heading', { name: 'Student Directory' }).hover();
     const resting = await cell.evaluate(node => getComputedStyle(node).backgroundColor);
     await cell.hover();
     const highlights = await row.locator('td').evaluateAll(cells => cells.map(node => getComputedStyle(node).backgroundColor));
     assert.notEqual(highlights[0], resting);
     assert(highlights.every(color => color === highlights[0]), 'Hover highlights every cell in the row');
   }
   gate = new Promise(resolve => { release = resolve; });
   await cell.click();
   await page.waitForURL(origin + directoryDetails);
   await page.locator('.advising-student-profile .skeleton-block').first().waitFor();
   assert.equal(await page.locator('.coordinator-student-info-panel a.page-back-button').getAttribute('href'), '/coordinator/students?search=Fixture');
   const info = page.locator('.coordinator-student-info-panel');
   const infoBefore = await info.boundingBox();
   const originalScrollY = await page.evaluate(() => window.scrollY);
   release();
   await page.getByText('Inactive', { exact: true }).waitFor();
   const detailsMessage = page.getByRole('region', { name: 'Student profile' }).getByText(student.workflow.blockingStep, { exact: true });
   await detailsMessage.waitFor();
   assert.deepEqual(await info.locator('.advising-student-profile .detail-label').allTextContents(), [
     'Email', 'Current semester', 'Major', 'GPA', 'Schedule status', 'Bachelor project',
     'Blocking step', 'Account status', 'Student type', 'Advising reasons', 'Credit-hour allowance', 'Advisor',
   ]);
   const identity = page.locator('#coordinator-student-info-heading');
   assert.equal(await info.locator('.coordinator-student-last-updated').innerText(), 'Last updated 27/11/2026, 3:03 AM');
   const headingBounds = await identity.boundingBox();
   const timestampBounds = await info.locator('.coordinator-student-last-updated').boundingBox();
   assert(timestampBounds.x >= headingBounds.x + headingBounds.width - 1);
   assert(Math.abs(timestampBounds.y - headingBounds.y - 9) < 2, 'Timestamp sits near the top-right of the title row');
   assert.equal(await info.locator('.advising-student-profile .detail-label').first().evaluate(el => getComputedStyle(el).fontSize), '12.8px');
   assert.equal(await info.locator('.advising-student-profile').getByText(/hours? ago/).count(), 0);
   assert.equal(await identity.innerText(), `${student.fullName}\n${student.studentId}`);
   assert.equal(await info.locator('.detail-label').filter({ hasText: /^Student (name|ID)$/ }).count(), 0);
   assert(await identity.evaluate(el => {
     const name = el.querySelector('.coordinator-student-identity-heading');
     return Math.abs(name.getBoundingClientRect().left - el.getBoundingClientRect().left - parseFloat(getComputedStyle(el).paddingLeft)) <= 1;
   }), 'Student name and ID align with the left padding of the panel title');
   const typography = await identity.evaluate(el => {
     const name = el.querySelector('.coordinator-student-identity-heading > span');
     const id = el.querySelector('small');
     return { nameSize: parseFloat(getComputedStyle(name).fontSize), idSize: parseFloat(getComputedStyle(id).fontSize), nameWeight: Number(getComputedStyle(name).fontWeight), idWeight: Number(getComputedStyle(id).fontWeight) };
   });
   assert(typography.idSize < typography.nameSize && typography.idWeight < typography.nameWeight);
   assert.equal(await info.getByRole('heading', { name: 'Advising summary', exact: true }).count(), 0);
   assert.equal(await info.locator('.coordinator-student-advising-summary').count(), 0);
   assert.equal(await info.locator('.coordinator-student-advising-fields .advising-summary-grid').evaluate(el => getComputedStyle(el).display), 'contents');
   await mkdir('../../artifacts/coordinator-student-details', { recursive: true });
   assert.equal(await page.getByRole('link', { name: 'Manage schedule', exact: true }).count(), 0);
   const detailPicker = page.getByRole('combobox', { name: 'Student detail view', exact: true });
   assert.equal(await detailPicker.locator("xpath=ancestor::div[contains(@class,'coordinator-student-header-actions')]").count(), 1);
   const pickerColors = await detailPicker.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, accent: getComputedStyle(el).getPropertyValue('--ui-accent').trim(), color: getComputedStyle(el).color }));
   assert.equal(pickerColors.color, 'rgb(255, 255, 255)');
   assert.notEqual(pickerColors.background, 'rgb(255, 255, 255)');
   for (const label of ['Bachelor project', 'Mandatory course candidates', 'Pending requests', 'Schedule history']) {
     await detailPicker.click();
     const menuBounds = await page.getByRole('listbox', { name: 'Student detail views', exact: true }).boundingBox();
     assert(menuBounds.x >= 0 && menuBounds.x + menuBounds.width <= width);
     await page.getByRole('option', { name: label, exact: true }).click();
     await page.locator('#coordinator-student-history-heading').getByText(label, { exact: true }).waitFor();
     if (label === 'Bachelor project') {
       const bachelorView = page.locator('.coordinator-student-bachelor-panel');
       const eligibility = bachelorView.locator('.coordinator-student-heading-status').getByText('Eligible', { exact: true });
       await eligibility.waitFor();
       const planned = bachelorView.locator('.coordinator-bachelor-detail-grid').getByText('Spring · 2026/2027', { exact: true });
       await planned.waitFor();
       assert.equal(await eligibility.getAttribute('title'), 'Eligibility');
       assert.equal(await bachelorView.getByText('Planned', { exact: true }).getAttribute('title'), 'Planning status');
       assert.equal(await bachelorView.getByText('Planning status', { exact: true }).count(), 0);
       assert.deepEqual(await bachelorView.locator('.coordinator-bachelor-detail-grid dt').allTextContents(), ['Planned', 'Added', 'Notes']);
       assert.deepEqual(await bachelorView.locator('.coordinator-bachelor-detail-grid dd').allTextContents(), ['Spring · 2026/2027', '27/11/2026, 3:03 AM', 'This Winter draft keeps its normal credit-hour allowance.']);
       const valueStyle = await planned.evaluate(el => ({ size: parseFloat(getComputedStyle(el).fontSize), weight: Number(getComputedStyle(el).fontWeight) }));
       assert(valueStyle.size >= 16 && valueStyle.weight >= 700);
       assert.equal(await planned.locator('xpath=ancestor::header').count(), 0);
       assert.equal(await bachelorView.locator('.coordinator-student-grid-body').getByText('Eligible', { exact: true }).count(), 0);
       assert.equal(await bachelorView.locator('.coordinator-student-bachelor-term').count(), 0);
       assert.equal(await bachelorView.getByText('Winter 2026/2027', { exact: true }).count(), 0);
       const badgeBounds = await eligibility.boundingBox();
       const titleBounds = await page.locator('#coordinator-student-history-heading').boundingBox();
       assert(badgeBounds.x >= titleBounds.x + titleBounds.width - 1 && badgeBounds.y < titleBounds.y + titleBounds.height);
       await page.screenshot({ path: `../../artifacts/coordinator-student-details/bachelor-heading-${width}.png`, fullPage: true });
     }
   }
   await detailPicker.focus();
   await detailPicker.press('End');
   await detailPicker.press('Escape');
   assert.equal(await detailPicker.getAttribute('aria-expanded'), 'false');
   const csvButton = page.getByRole('button', { name: 'Export CSV', exact: true });
   assert.equal(await csvButton.locator('xpath=ancestor::header').count(), 1);
   const csvBounds = await csvButton.boundingBox();
   const historyTitleBounds = await page.locator('#coordinator-student-history-heading').boundingBox();
   assert(csvBounds.height <= 24);
   assert(csvBounds.x >= historyTitleBounds.x + historyTitleBounds.width - 1);
   assert(csvBounds.y < historyTitleBounds.y + historyTitleBounds.height && csvBounds.y + csvBounds.height > historyTitleBounds.y);
   const filterToggle = page.getByRole('button', { name: 'Filter schedule history', exact: true });
   const filterBefore = await filterToggle.boundingBox();
   await filterToggle.click();
   await page.waitForFunction(() => {
     const slot = document.querySelector('.student-history-reset-slot');
     return Math.abs(slot.getBoundingClientRect().width - 42) < .1;
   });
   const clearFilters = page.getByRole('button', { name: 'Clear filters', exact: true });
   const resetBounds = await clearFilters.boundingBox();
   const filterAfter = await filterToggle.boundingBox();
   assert(resetBounds.x + resetBounds.width < filterAfter.x, JSON.stringify({ width, resetBounds, filterAfter }));
   assert(Math.abs(filterBefore.x - filterAfter.x) < 1);
   assert.equal(await page.locator('.student-history-reset-slot').evaluate(el => getComputedStyle(el).transitionDuration), '0.28s, 0.18s');
   await clearFilters.click();
   await filterToggle.click();
   assert.equal(await clearFilters.count(), 0);
   await page.screenshot({ path: `../../artifacts/coordinator-student-details/merged-student-info-${width}.png`, fullPage: true });
   assert.equal(await detailsMessage.evaluate(el => getComputedStyle(el).fontSize), '15px');
   assert.equal(await detailsMessage.evaluate(el => getComputedStyle(el).lineHeight), '22.5px');
   assert(await detailsMessage.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
   assert.equal(await page.locator('.student-details-navigation').count(), 0);
   await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), originalScrollY);
   const infoAfter = await info.boundingBox();
   for (const key of width > 760 ? ['x', 'y', 'width', 'height'] : ['x', 'y', 'width']) {
     assert(Math.abs(infoAfter[key] - infoBefore[key]) <= 1, `Student info ${width}px: ${key} shifted`);
   }

   for (const [label, selector, ready] of [
     ['Academic history', '.academic-history-content .history-table', 'No completed semesters'],
     ['Extra hours history', '.extra-hours-history .extra-hours-history-card', 'No extra-hours requests'],
     ['Edit schedule draft', '.advising-draft-workspace .advising-course-card', 'No academic terms'],
     ['View current schedule', '.schedule-registered-courses .schedule-course-card', 'No classes scheduled'],
   ]) {
     if (withoutNavbar) {
       await page.goto(origin + '/coordinator/students?search=Fixture');
       await cell.click();
       await page.waitForURL(origin + directoryDetails);
       await page.getByText('Inactive', { exact: true }).waitFor();
       assert.equal(await page.locator('.student-details-navigation').isVisible(), false);
     }
     gate = new Promise(resolve => { release = resolve; });
     try {
       const destination = page.getByRole('region', { name: 'Other student pages' }).getByRole('link', { name: label, exact: true });
       if (originalRoutes[label]) assert.equal(await destination.getAttribute('href'), originalRoutes[label]);
       await destination.click();
       if (originalRoutes[label]) await page.waitForURL(origin + originalRoutes[label]);
       await page.locator(selector).first().waitFor();
       release();
       await page.getByText(ready, { exact: false }).first().waitFor();
       if (withoutNavbar && label === 'View current schedule') {
         await page.getByRole('button', { name: /View lecture, tutorial, and lab details for CSEN 501/ }).click();
         await page.getByText('QA Room', { exact: true }).waitFor();
         await page.getByRole('button', { name: 'Clear selected course' }).click();
         await page.getByText('QA Room', { exact: true }).waitFor({ state: 'hidden' });
       }
       const back = page.getByRole('button', { name: 'Back', exact: true })
         .or(page.getByRole('link', { name: 'Back', exact: true }));
       await back.first().click();
       await page.waitForURL(origin + directoryDetails);
       await page.getByText('Inactive', { exact: true }).waitFor();
       const returnPath = await page.locator('.coordinator-student-info-panel a.page-back-button').getAttribute('href');
       assert.equal(returnPath, '/coordinator/students?search=Fixture', `${label} preserves the original directory search`);
     } finally { release(); }
   }
   assert.deepEqual(errors, []);
   console.log(`PASS ${width}px: no redundant action column; row reaches Student Details and original routes with filtered return`);
 }
 await page.setViewportSize({ width: 1440, height: 900 });
 if (withoutNavbar) {
   const pendingWork = '/coordinator/pending-work?groupBy=none';
   const detail = '/advising/students/61-00001';
   const startFromPendingWork = async () => {
     await page.goto(origin + pendingWork);
     await page.getByRole('link', { name: 'Fixture Student', exact: true }).click();
     await page.waitForURL(origin + detail);
     const back = page.locator('.coordinator-student-info-panel a.page-back-button');
     assert.equal(await back.getAttribute('href'), pendingWork);
     return back;
   };
   for (const [label, path] of [
     ['Academic history', detail + '/academic-history'],
     ['Extra hours history', detail + '/extra-hours-requests/history'],
     ['View current schedule', '/coordinator/students/61-00001/schedule'],
     ['Edit schedule draft', '/coordinator/students/61-00001/draft-schedule'],
   ]) {
     const back = await startFromPendingWork();
     const scope = page.getByRole('region', { name: 'Other student pages' });
     await scope.getByRole('link', { name: label, exact: true }).click();
     await page.waitForURL(origin + path);
     await page.getByRole('button', { name: 'Back', exact: true })
       .or(page.getByRole('link', { name: 'Back', exact: true })).first().click();
     await page.waitForURL(origin + detail);
     const secondBack = await back.getAttribute('href');
     console.log(`AUDIT Pending Work → ${label} → Student Details: second Back leads to ${secondBack}`);
     assert.equal(secondBack, pendingWork);
   }
   const back = await startFromPendingWork();
   await back.click();
   await page.waitForURL(origin + pendingWork);
   await page.getByRole('link', { name: 'Home', exact: true }).click();
   await page.waitForURL(origin + '/home');
   console.log('PASS Home remains reachable via Back → Pending Work → Home');
   student.schedule = { id: 'audit-draft', status: 'DRAFT', version: 1 };
   await startFromPendingWork();
   await page.getByRole('link', { name: 'Edit schedule draft', exact: true }).click();
   await page.getByRole('link', { name: /Open schedule/ }).click();
   await page.waitForURL(origin + detail + '/schedule');
   await page.getByRole('button', { name: 'Back', exact: true }).click();
   await page.waitForURL(origin + '/coordinator/students/61-00001/draft-schedule');
   await page.getByRole('link', { name: /Open schedule/ }).click();
   const continueDraft = page.getByRole('link', { name: 'Continue editing draft' });
   const continueTo = await continueDraft.getAttribute('href');
   assert.equal(continueTo, '/coordinator/students/61-00001/draft-schedule');
   console.log('PASS Open schedule returns to the draft via Back and Continue editing draft');
   await continueDraft.click();
   await page.waitForURL(origin + continueTo);
   student.schedule = null;
 }
 await page.goto(origin + '/coordinator/students');
 const nameLink = page.getByRole('link', { name: 'View details for Fixture Student', exact: true });
 assert.equal(await nameLink.textContent(), 'Fixture Student');
 await nameLink.press('Enter');
 await page.waitForURL(origin + '/advising/students/61-00001');
 directoryStudentType = 'NORMAL';
 await page.goto(origin + '/coordinator/students?search=Fixture');
 const normalSchedule = '/coordinator/students/61-00001/schedule';
 await page.locator('.coordinator-student-directory-row td').first().click();
 const normalDetails = page.getByRole('dialog', { name: 'Fixture Student' });
 const modalSchedule = normalDetails.getByRole('link', { name: /View schedule/ });
 assert.equal(await modalSchedule.getAttribute('href'), normalSchedule);
 await normalDetails.getByRole('button', { name: 'Close', exact: true }).and(page.locator(':focus')).waitFor();
 await page.keyboard.press('Escape');
 await page.getByRole('dialog', { name: 'Fixture Student' }).waitFor({ state: 'hidden' });
 assert(await page.getByRole('button', { name: 'View details for Fixture Student' }).evaluate(action => action === document.activeElement));
 await page.locator('.coordinator-student-directory-row td').first().click();
 await modalSchedule.click();
 await page.waitForURL(origin + normalSchedule);
 await page.getByRole('button', { name: /^(Back|Student directory)$/ }).click();
 await page.waitForURL(origin + '/coordinator/students?search=Fixture');
 selectingBachelor = true;
 for (const width of [1440, 390]) {
   await page.setViewportSize({ width, height: 900 });
   await page.goto(origin + '/advising/students/61-00001');
   await page.getByRole('combobox', { name: 'Student detail view', exact: true }).click();
   await page.getByRole('option', { name: 'Bachelor project', exact: true }).click();
   const bachelorView = page.locator('.coordinator-student-bachelor-panel');
   const winter = bachelorView.getByRole('radio', { name: /Winter/ });
   const spring = bachelorView.getByRole('radio', { name: /Spring/ });
   assert(await winter.isChecked());
   assert(await bachelorView.getByRole('button', { name: 'Add bachelor project to this term', exact: true }).isEnabled());
   await bachelorView.locator('.coordinator-bachelor-allowance-note').getByText('Notes', { exact: true }).waitFor();
   await spring.check();
   assert(await bachelorView.getByRole('button', { name: 'Plan bachelor project for Spring', exact: true }).isEnabled());
   assert.equal(await bachelorView.locator('.coordinator-bachelor-allowance-note').count(), 0);
   await spring.press('ArrowLeft');
   assert(await winter.isChecked());
   assert(await bachelorView.locator('.bachelor-season-name').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16 && Number(getComputedStyle(el).fontWeight) >= 700));
   const action = bachelorView.getByRole('button', { name: 'Add bachelor project to this term', exact: true });
   const actionBox = await action.boundingBox();
   const bodyBox = await bachelorView.locator('.coordinator-student-grid-body').boundingBox();
   const bodyPadding = await bachelorView.locator('.coordinator-student-grid-body').evaluate(el => ({ right: parseFloat(getComputedStyle(el).paddingRight), bottom: parseFloat(getComputedStyle(el).paddingBottom) }));
   assert(actionBox.width < bodyBox.width * .9);
   assert(Math.abs(actionBox.x + actionBox.width - bodyBox.x - bodyBox.width + bodyPadding.right) < 2);
   assert(Math.abs(actionBox.y + actionBox.height - bodyBox.y - bodyBox.height + bodyPadding.bottom) < 2);
   const legendBox = await bachelorView.locator('.bachelor-season legend').boundingBox();
   const titleBox = await bachelorView.locator('#coordinator-student-history-heading').boundingBox();
   assert(legendBox.y >= titleBox.y + titleBox.height + 18);
   assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
   await page.screenshot({ path: `../../artifacts/coordinator-student-details/bachelor-season-options-${width}.png`, fullPage: true });
 }
 selectingBachelor = false;
 bachelorInDraft = true;
 for (const width of [1440, 390]) {
   await page.setViewportSize({ width, height: 900 });
   await page.goto(origin + '/advising/students/61-00001');
   await page.getByRole('combobox', { name: 'Student detail view', exact: true }).click();
   await page.getByRole('option', { name: 'Bachelor project', exact: true }).click();
   const bachelorView = page.locator('.coordinator-student-bachelor-panel');
   await bachelorView.locator('.coordinator-bachelor-in-draft').waitFor();
   const body = bachelorView.locator('.coordinator-student-grid-body');
   const remove = bachelorView.getByRole('button', { name: 'Remove bachelor project', exact: true });
   assert(await remove.isEnabled());
   const emptyCard = bachelorView.getByRole('region', { name: 'Assigned bachelor project', exact: true });
   assert.equal(await emptyCard.getByRole('button', { name: 'Remove bachelor project', exact: true }).count(), 1);
   const choose = emptyCard.getByRole('link', { name: 'Choose a project', exact: true });
   assert.equal(await choose.getAttribute('href'), '/coordinator/students/61-00001/draft-schedule');
   const buttonBox = await remove.boundingBox();
   const cardBox = await emptyCard.boundingBox();
   const summaryBox = await bachelorView.locator('.coordinator-bachelor-draft-summary').boundingBox();
   if (width === 1440) {
     assert(Math.abs(cardBox.width - summaryBox.width) < 2 && cardBox.x < summaryBox.x, 'Empty project card occupies the left half');
     assert(Math.abs(cardBox.height - summaryBox.height) < 2, 'Empty project card fills the height beside the draft details');
   }
   const borderColor = await remove.evaluate(el => getComputedStyle(el).borderTopColor);
   const chooseColor = await choose.evaluate(el => getComputedStyle(el).backgroundColor);
   assert.equal(borderColor, chooseColor, 'Remove button border uses the teal accent');
   const chooseBox = await choose.boundingBox();
   assert(buttonBox.width < cardBox.width * .9);
   assert(Math.abs(buttonBox.x + buttonBox.width - cardBox.x - cardBox.width + 15) < 2);
   assert(chooseBox.x < buttonBox.x && Math.abs(chooseBox.y - buttonBox.y) < 2, 'Choose a project sits to the left of Remove inside the empty card');
   if (width === 1440) assert(await body.evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'In draft details fit without scrolling');
   assert.deepEqual(await bachelorView.locator('.coordinator-bachelor-course-limits dd').allTextContents(), ['0 / 4', '0 / 2', '0 / 2']);
   await page.screenshot({ path: `../../artifacts/coordinator-student-details/bachelor-in-draft-${width}.png`, fullPage: true });
   await choose.click();
   await page.waitForURL(origin + '/coordinator/students/61-00001/draft-schedule');
   await page.getByRole('heading', { name: 'Schedule workspace', exact: true }).waitFor();
   await page.getByRole('button', { name: 'Back', exact: true }).click();
   await page.waitForURL(origin + '/advising/students/61-00001');
 }
 bachelorHasOffering = true;
 for (const width of [1440, 390]) {
   await page.setViewportSize({ width, height: 900 });
   await page.goto(origin + '/advising/students/61-00001');
   await page.getByRole('combobox', { name: 'Student detail view', exact: true }).click();
   await page.getByRole('option', { name: 'Bachelor project', exact: true }).click();
   const bachelorView = page.locator('.coordinator-student-bachelor-panel');
   const project = bachelorView.getByRole('region', { name: 'Assigned bachelor project', exact: true });
   await project.getByRole('heading', { name: 'BP-001 Development of a phase-modulated DCF77 receiver', exact: true }).waitFor();
   await project.getByText('BP-001', { exact: true }).waitFor();
   await project.getByText('Prof. Dr.-Ing. Marc Adrat', { exact: true }).waitFor();
   assert.deepEqual(await project.locator('dt').allTextContents(), ['Supervisor', 'Meetings per week']);
   assert.equal(await project.getByText('Code', { exact: true }).count(), 0);
   const codeWeight = await project.locator('h3 strong').evaluate(el => Number(getComputedStyle(el).fontWeight));
   const titleWeight = await project.locator('h3 span').evaluate(el => Number(getComputedStyle(el).fontWeight));
   assert(codeWeight > titleWeight);
   const factRows = await project.locator('.coordinator-bachelor-project-facts > div').evaluateAll(els => els.map(el => ({ x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y })));
   assert(Math.abs(factRows[0].x - factRows[1].x) < 1 && factRows[1].y > factRows[0].y);
   if (width === 1440) {
     const cardBox = await project.boundingBox();
     const summaryBox = await bachelorView.locator('.coordinator-bachelor-draft-summary').boundingBox();
     assert(cardBox.x < summaryBox.x && Math.abs(cardBox.width - summaryBox.width) < 2);
     assert(Math.abs(cardBox.y - summaryBox.y) < 2);
   }
   const scheduleGroup = bachelorView.getByRole('region', { name: 'Schedule draft', exact: true });
   await scheduleGroup.getByRole('heading', { name: 'Schedule draft & course limits', exact: true }).waitFor();
   await scheduleGroup.getByText('Remove the bachelor project offering from the draft before removing the project.', { exact: true }).waitFor();
   assert.equal(await bachelorView.getByRole('button', { name: 'Remove bachelor project', exact: true }).count(), 0);
   const draftLink = scheduleGroup.getByRole('link', { name: 'Edit schedule draft', exact: true });
   assert.equal(await draftLink.getAttribute('href'), '/coordinator/students/61-00001/draft-schedule');
   const groupBox = await scheduleGroup.boundingBox();
   const linkBox = await draftLink.boundingBox();
   assert(Math.abs(linkBox.x + linkBox.width - groupBox.x - groupBox.width + 13) < 2);
   assert(Math.abs(linkBox.y + linkBox.height - groupBox.y - groupBox.height + 11) < 2);
   await draftLink.hover();
   await draftLink.evaluate(async el => { await Promise.allSettled(el.getAnimations().map(animation => animation.finished)); });
   const hoverBackground = await draftLink.evaluate(el => getComputedStyle(el).backgroundColor);
   assert.notEqual(hoverBackground, 'rgb(64, 93, 189)', 'Draft button never uses the legacy blue hover color');
   await page.mouse.move(0, 0);
   if (width === 1440) assert(await bachelorView.locator('.coordinator-student-grid-body').evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'Assigned project fits without internal scrolling');
   assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
   await page.screenshot({ path: `../../artifacts/coordinator-student-details/bachelor-assigned-project-${width}.png`, fullPage: true });
   await draftLink.click();
   await page.waitForURL(origin + '/coordinator/students/61-00001/draft-schedule');
   await page.getByRole('heading', { name: 'Schedule workspace', exact: true }).waitFor();
   await page.getByRole('button', { name: 'Back', exact: true }).click();
   await page.waitForURL(origin + '/advising/students/61-00001');
 }
 assert.deepEqual(errors, []);
 console.log('PASS navigation, keyboard focus, Bachelor season choices, project hierarchy, grouped draft guidance, and draft navigation');
}finally{await browser?.close();await server.close();}
