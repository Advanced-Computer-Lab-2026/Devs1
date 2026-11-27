import assert from 'node:assert/strict';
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
 await page.route('http://localhost:5000/api/**',async r=>{
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,PUT,OPTIONS'};if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});const path=new URL(r.request().url()).pathname;let json={},status=200;
 if (gate) await gate;
 if(path==='/api/advising-students/61-00001')json={student,academicTerm:null,labels:{advisingReasons:{}},bachelorProject:null};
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
 await page.getByRole('heading',{name:'Student info',exact:true}).waitFor();await page.getByText('Inactive',{exact:true}).waitFor();await page.getByRole('heading',{name:'Schedule history',exact:false}).waitFor();
 await page.getByLabel('Advisor GUC email',{exact:true}).fill('advisor@guc.edu.eg');await page.getByRole('button',{name:'Assign advisor',exact:true}).click();await page.getByText('Advisor not found.',{exact:true}).waitFor();assert.equal(await page.getByLabel('Advisor GUC email').inputValue(),'advisor@guc.edu.eg');fail=false;
 await page.getByRole('button',{name:'Assign advisor',exact:true}).click();await page.getByRole('button',{name:'Reassign advisor',exact:true}).waitFor();assert.equal(mutations,2);await page.getByRole('region',{name:'Student profile',exact:true}).getByText('Fixture Advisor',{exact:true}).waitFor();await page.getByText('Current advisor: Fixture Advisor · advisor@guc.edu.eg',{exact:true}).waitFor();assert.equal(await page.getByRole('dialog').count(),0);assert.deepEqual(errors,[]);
 console.log('PASS: direct full page, account status, local history, assignment failure/retry, assignment updates both page sections; no live writes.');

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
   release();
   await page.getByText('Inactive', { exact: true }).waitFor();
   const detailsMessage = page.getByRole('region', { name: 'Advising summary' }).getByText(student.workflow.blockingStep, { exact: true });
   await detailsMessage.waitFor();
   assert.equal(await detailsMessage.evaluate(el => getComputedStyle(el).fontSize), '15px');
   assert.equal(await detailsMessage.evaluate(el => getComputedStyle(el).lineHeight), '22.5px');
   assert(await detailsMessage.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
   if (withoutNavbar) assert.equal(await page.locator('.student-details-navigation').isVisible(), false);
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
       const back = page.locator('a.page-back-button[href="/advising/students/61-00001"]');
       await back.first().click();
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
     ['Manage schedule', '/coordinator/students/61-00001/draft-schedule'],
   ]) {
     const back = await startFromPendingWork();
     const scope = label === 'Manage schedule' ? page : page.getByRole('region', { name: 'Other student pages' });
     await scope.getByRole('link', { name: label, exact: true }).click();
     await page.waitForURL(origin + path);
     await page.locator(`a.page-back-button[href="${detail}"]`).first().click();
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
   await page.getByRole('link', { name: 'Manage schedule', exact: true }).click();
   await page.getByRole('link', { name: /Open schedule/ }).click();
   await page.waitForURL(origin + detail + '/schedule');
   const scheduleBack = await page.locator('a.page-back-button').first().getAttribute('href');
   const continueDraft = page.getByRole('link', { name: 'Continue editing draft' });
   const continueTo = await continueDraft.getAttribute('href');
   console.log(`AUDIT Manage schedule → Open schedule: Back leads to ${scheduleBack}; Continue editing draft leads to ${continueTo}`);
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
 await page.getByRole('link', { name: 'Student directory', exact: true }).click();
 await page.waitForURL(origin + '/coordinator/students?search=Fixture');
 assert.deepEqual(errors, []);
 console.log('PASS row hover, keyboard name link, normal-student dialog schedule, filtered return, and keyboard focus');
}finally{await browser?.close();await server.close();}
