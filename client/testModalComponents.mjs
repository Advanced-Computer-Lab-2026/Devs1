import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const fixture=`import React from 'react';import{createRoot}from'react-dom/client';import{BrowserRouter}from'react-router-dom';import App from '/src/App.jsx';import ConfirmDialog from '/src/pages/ConfirmDialog.jsx';import SwapDialog from '/src/pages/SwapDialog.jsx';import SwapRequestDetails from '/src/pages/SwapRequestDetails.jsx';import SwapCourseDetails from '/src/pages/SwapCourseDetails.jsx';import ExtraHoursPaymentWindow from '/src/pages/ExtraHoursPaymentWindow.jsx';import SubmittedGraduationPlanDetails from '/src/pages/SubmittedGraduationPlanDetails.jsx';
const name=new URLSearchParams(location.search).get('case');const close=()=>{document.body.dataset.closed='true'};const term={id:'t1',academicYear:'2026/2027',season:'WINTER'};const activities=['LECTURE','TUTORIAL','LAB'].map((type,i)=>({type,courseCode:'CSEN 501',dayName:['Saturday','Monday','Tuesday'][i],startTime:'08:15',endTime:'09:45',room:'H1',lectureGroupNumber:1,tutorialGroupNumber:2,labGroupNumber:3}));
let content;
if(name==='confirm')content=<ConfirmDialog isOpen title="Delete draft?" description="Fixture draft information" onCancel={close} onConfirm={close}/>;
if(name.startsWith('payment'))content=<ExtraHoursPaymentWindow request={{requestId:'r1',academicTerm:term,totalCost:800,totalRequestedHours:1,requestedItems:[{code:'DMET 502',name:'Computer Graphics',requestedHours:1,subtotal:800}]}} onClose={close} onPayWithWallet={close} onPayWithCard={close} insufficientBalance={name==='payment-failed'} onCloseInsufficientBalance={close}/>;
if(name.startsWith('swap-request'))content=<SwapDialog title="Swap request" onClose={close}><SwapRequestDetails request={{requestId:'r1',status:name.endsWith('expired')?'EXPIRED':'OPEN',academicTerm:term,desiredOptionLabels:['Lecture 2 · Tutorial 3'],fromGroupNumber:1,submittedByMe:true,submittedAt:'2026-11-10T12:00:00Z'}} kind="submitted" activeTermId="t1" available onWithdraw={close} onComplete={close}/></SwapDialog>;
if(name==='swap-course')content=<SwapDialog title="CSEN 501 Database I" caption="6 credit hours" courseDetails onClose={close}><SwapCourseDetails selection={{activity:activities[0],activities}}/></SwapDialog>;
if(name==='preview')content=<dialog ref={node=>{if(node&&!node.open)node.showModal()}} className="graduation-plan-preview-dialog"><SubmittedGraduationPlanDetails onClose={close} plan={{detailsAvailable:true,student:{fullName:'Fixture Student',studentId:'61-00001',major:'CS'},status:'SUBMITTED',terms:[{academicTerm:term,totalCreditHours:0,courses:[]}]}}/></dialog>;
document.documentElement.dataset.theme='light';createRoot(document.getElementById('root')).render(<BrowserRouter>{content}</BrowserRouter>);`;
const server=await createServer({logLevel:'error',plugins:[{name:'modal-review-fixtures',configureServer(s){s.middlewares.use('/__modal-review',async(q,r)=>{r.setHeader('Content-Type','text/html');r.end(await s.transformIndexHtml('/__modal-review','<div id="root"></div><script type="module" src="/__modal-fixtures.jsx"></script>'))})},resolveId(id){if(id==='/__modal-fixtures.jsx')return id},load(id){if(id==='/__modal-fixtures.jsx')return fixture}}],server:{host:'127.0.0.1',port:0}});await server.listen();let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();page.setDefaultTimeout(5000);await page.emulateMedia({reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('https://fonts.googleapis.com/**',r=>r.fulfill({contentType:'text/css',body:''}));
 fs.mkdirSync('../docs/screenshots/modal-components',{recursive:true});
 for(const width of [1440,390]){
 await page.setViewportSize({width,height:1000});
 for(const name of ['confirm','payment','payment-failed','swap-request','swap-request-expired','swap-course','preview']){
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/__modal-review?case='+name);
  await page.locator('[role="dialog"],[role="alertdialog"],dialog').first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({animations:'disabled',path:'../docs/screenshots/modal-components/'+name+'-'+width+'.png'});
  const modal=page.locator('[role="dialog"],[role="alertdialog"],dialog').last();
  assert((await modal.locator('h2,h3').first().evaluate(e=>getComputedStyle(e).fontFamily)).includes('DM Sans'),name+' uses shared typography');
  const bounds=await modal.boundingBox();assert(bounds.width<=width+1,name+' fits viewport');
  if(name==='swap-course'&&width===390){await page.getByRole('button',{name:'Tutorial',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Tutorial',exact:true}).getAttribute('aria-pressed'),'true');}
  if(name==='payment'){await page.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await page.locator('body').getAttribute('data-closed'),'true');}
 }
 }
 assert.deepEqual(errors,[]);console.log('PASS: 7 actual modal component variants at desktop/mobile; screenshot capture, viewport fit, session tab and close callback checks. No account login or database access.');
}finally{await browser?.close();await server.close();}
