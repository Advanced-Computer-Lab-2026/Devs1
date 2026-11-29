import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const baseline = [{"width":1440,"height":900,"nav":{"x":14.5,"y":14.5,"width":482.609375,"height":46}},{"width":1280,"height":720,"nav":{"x":11.796875,"y":11.796875,"width":475.390625,"height":46}},{"width":1024,"height":768,"nav":{"x":12.515625,"y":12.515625,"width":460.015625,"height":46}},{"width":768,"height":900,"nav":{"x":14.5,"y":14.5,"width":352.6875,"height":66}},{"width":390,"height":844,"nav":{"x":13.65625,"y":13.65625,"width":338.6875,"height":64}},{"width":320,"height":568,"nav":{"x":5,"y":5,"width":234,"height":70.390625}}];
const paths = ['/home', '/advising/students', '/advising/graduation-plans', '/advising/slot-change-requests'];
const student = { id:'student', studentId:'61-00001', fullName:'Fixture Student', email:'fixture@student.guc.edu.eg', studentType:'ADVISING', major:'CS', currentSemester:8, academicStanding:'GOOD_ACADEMIC_STANDING', accountStatus:'ACTIVE', gpa:2, faculty:'MET', isMyStudent:true, advisor:{fullName:'Dr Advisor',email:'advisor@guc.edu.eg'}, workflow:{status:'DRAFT',label:'Draft',waitingOn:'ADVISOR',blockingStep:'Complete draft'}, advisingReasons:[],pendingRequestTypes:[],lastUpdatedAt:'2026-11-29T10:00:00Z' };
const draft = { id:'draft', studentId:student.studentId, studentName:student.fullName, updatedAt:student.lastUpdatedAt };
const request = { id:'request', student, assignedAdvisor:student.advisor, course:{code:'CSEN 501',name:'Database Systems'}, componentType:'LAB', currentSlot:{groupNumber:1,day:'MONDAY',startTime:'08:15',endTime:'09:45',room:'C2.109'}, preferenceNote:'Prefer Tuesday',status:'PENDING',submittedAt:student.lastUpdatedAt };
let notifications=[{_id:'initial',title:'Existing notification',message:'Earlier message',isRead:false}];
let deleted=false,deleteMode='success',deleteGate,notificationCalls=0;
const errors=[],calls=[];
const vite=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}});await vite.listen();
const browser=await chromium.launch({channel:'msedge',headless:true});
await mkdir('../../artifacts/advisor-navigation-island',{recursive:true});
try {
 const context=await browser.newContext({reducedMotion:'reduce'});
 await context.addInitScript(()=>{localStorage.setItem('gucToken','fixture');localStorage.setItem('gucUser',JSON.stringify({id:'advisor',role:'ADVISOR',fullName:'Dr Advisor'}));});
 await context.route('https://fonts.googleapis.com/**',route=>route.fulfill({body:'',contentType:'text/css'}));
 await context.route(url=>url.pathname.startsWith('/api/'),async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  calls.push(path+url.search);
  let json={};
  if(path==='/api/notifications'){notificationCalls++;json={notifications};}
  else if(path==='/api/advising-students')json={students:[student],total:1,academicTerm:{season:'WINTER',academicYear:'2026/2027'},summary:{assignedToMe:1,waitingOnStep:1,withoutAdvisor:0},filterOptions:{advisors:[{id:'advisor',fullName:'Dr Advisor',isMe:true}],advisingReasons:[],scheduleStatuses:[{value:'DRAFT',label:'Draft'}],pendingRequestTypes:[]}};
  else if(path==='/api/coordinator/students')json={students:[student]};
  else if(path==='/api/advising-students/graduation-plans')json={students:[{id:'student',studentId:student.studentId,studentName:student.fullName,draft:deleted?null:draft}],submitted:[]};
  else if(path==='/api/advising-students/graduation-plans/draft'&&req.method()==='DELETE'){
   await deleteGate;
   if(deleteMode==='error')return route.fulfill({headers,status:409,json:{message:'Draft deletion failed. Try again.'}});
   deleted=true;json={message:'Draft deleted for Fixture Student.'};
  }
  else if(path==='/api/slot-change-requests')json={requests:[request],count:1,filterOptions:{advisors:[],courses:[],statuses:['PENDING','APPROVED','REJECTED','WITHDRAWN']}};
  else if(path.endsWith('/current'))json={scheduleId:'schedule',status:'PROCESSED',type:'ADVISING',courses:[],weeklyActivities:[],studentName:student.fullName,studentGucId:student.studentId,registeredCreditHours:0};
  else return route.fulfill({headers,status:404,json:{message:'Fixture detail unavailable'}});
  return route.fulfill({headers,json});
 });
 const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
 const origin=`http://127.0.0.1:${vite.httpServer.address().port}`;
 const emit=async(type,options)=>page.evaluate(async({type,options})=>{const {operationToast}=await import('/src/utils/operationToast.js');return operationToast[type](options);},{type,options});
 const dismiss=async()=>{await page.getByRole('button',{name:'Dismiss message and restore navigation'}).click();await page.getByRole('navigation',{name:'Advisor pages'}).waitFor();};
 for(const {width,height,nav:oldNav} of baseline){
  await page.setViewportSize({width,height});let homeBox;
  for(const path of paths){
   await page.goto(origin+path);await page.getByRole('navigation',{name:'Advisor pages'}).waitFor();await page.waitForTimeout(250);
   const nav=page.locator('.advisor-navigation-island'),box=await nav.boundingBox();
   
   if(path==='/home')homeBox=box;
   else for(const prop of ['x','y','width','height'])assert(Math.abs(box[prop]-homeBox[prop])<=1,`${path} ${width}x${height} matches Home ${prop}`);
   assert(Math.abs(box.height-oldNav.height)<=1,`${width}x${height} preserves original Home height`);
   assert(Math.abs(box.x-oldNav.x)<=1&&Math.abs(box.y-oldNav.y)<=1,`${width}x${height} preserves Home position`);
   if(width>1100 && ['/advising/students','/advising/slot-change-requests'].includes(path)){
    const heading=await page.locator(path.endsWith('/students')?'#advisor-directory-heading':'#slot-requests-heading').boundingBox();
    const search=await page.locator('.table-header-search').boundingBox();
    for(const item of [heading,search])assert(item.y>=box.y-1&&item.y<box.y+box.height,'Header title/search share navbar row');
    if(path.endsWith('/students')){const summary=await page.getByRole('button',{name:'Summary',exact:true}).boundingBox();assert(summary.y<box.y+box.height);}
   }
   if(path==='/advising/graduation-plans'&&width>760){
    const left=await page.locator('#advisor-drafts-heading').boundingBox(),right=await page.locator('#advisor-submitted-heading').boundingBox();
    assert(Math.abs(left.y-right.y)<1,'Submitted and unsubmitted headings align');
   }
   if(path==='/advising/slot-change-requests'){
    assert.equal(await page.locator('.slot-requests-count').count(),0);
    assert.equal(await page.locator('#slot-requests-heading').evaluate(el=>getComputedStyle(el).textAlign),'left');
   }
   const links=page.getByRole('navigation',{name:'Advisor pages'}).getByRole('link');assert.equal(await links.count(),4);
   assert(await nav.evaluate(el=>[...el.querySelectorAll('a')].every(a=>{const c=a.getBoundingClientRect(),b=el.getBoundingClientRect();return c.top>=b.top-1&&c.bottom<=b.bottom+1&&c.right<=b.right+1;})), 'Link hit areas fit the unchanged capsule height');
   assert.equal(await links.filter({hasText:'Home'}).getAttribute('href'),'/home');
   assert.equal(await page.getByRole('navigation',{name:'Advisor pages'}).locator('[aria-current="page"]').getAttribute('href'),path);
   const filter=page.getByRole('button',{name:'Open filters',exact:true});
   if(await filter.count()){const f=await filter.boundingBox();assert(f.x>=box.x+box.width-1||f.y>=box.y+box.height-1,'Filter button does not overlap navigation');}
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${path} ${width}px page overflow`);
   assert(await nav.evaluate(el=>el.scrollWidth<=el.clientWidth+1),`${path} ${width}px navbar overflow`);
   if(path!=='/home')assert.equal(await page.locator('a.page-back-button').filter({hasText:/Home|Back/}).count(),0);
   if([1440,390,320].includes(width))await page.screenshot({path:`../../artifacts/advisor-navigation-island/${width}-${height}-${path.split('/').at(-1)}.png`,fullPage:true});
  }
  console.log(`PASS ${width}x${height}: identical advisor navbar placement/size, original height, four links and no page overflow`);
 }
 await page.setViewportSize({width:1440,height:900});await page.goto(origin+'/home');
 await page.getByRole('link',{name:'Home',exact:true}).focus();
 await emit('loading',{key:'test-operation',title:'Saving changes',description:'Waiting for the server'});
 await page.locator('.advisor-navigation-island[data-state="loading"]').waitFor();
 assert.equal(await page.getByRole('navigation',{name:'Advisor pages'}).count(),0);
 assert.equal(await page.locator('.app-toast-layer').getByText('Saving changes',{exact:true}).count(),0);
 await emit('success',{key:'test-operation',title:'Changes saved',description:'Updated successfully'});
 await page.locator('.advisor-island-message').getByText('Changes saved',{exact:true}).waitFor();
 await page.screenshot({path:'../../artifacts/advisor-navigation-island/success.png'});
 await dismiss();assert(await page.getByRole('link',{name:'Home',exact:true}).evaluate(el=>document.activeElement===el));
 await emit('success',{title:'First result',duration:null});await emit('error',{title:'Second result',description:'Try again',duration:null});
 await page.locator('.advisor-island-message').getByText('First result',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Dismiss message and restore navigation'}).click();
 await page.locator('.advisor-island-message').getByText('Second result',{exact:true}).waitFor();await dismiss();
 console.log('PASS loading-to-success morph, hidden navigation, queued messages, dismiss, no duplicate toast and focus return');

 await page.goto(origin+'/advising/graduation-plans');await page.getByRole('button',{name:'Delete draft for Fixture Student'}).click();
 assert(await page.getByRole('alertdialog').isVisible());deleteMode='error';
 await page.getByRole('alertdialog').getByRole('button',{name:'Delete draft',exact:true}).click();
 await page.getByRole('alertdialog').getByRole('alert').filter({hasText:'Draft deletion failed'}).waitFor();
 assert.equal(await page.locator('.advisor-island-message').count(),0,'Messages wait while a modal is open');
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await page.locator('.advisor-island-message').getByText('Unable to delete draft',{exact:true}).waitFor();await dismiss();
 await page.getByRole('button',{name:'Delete draft for Fixture Student'}).click();deleteMode='success';
 let finishDelete;deleteGate=new Promise(resolve=>{finishDelete=resolve;});
 await page.getByRole('alertdialog').getByRole('button',{name:'Delete draft',exact:true}).click();
 await page.getByRole('button',{name:'Deleting...',exact:true}).waitFor();finishDelete();
 await page.getByRole('alertdialog').waitFor({state:'detached'});
 await page.locator('.advisor-island-message').getByText('Draft plan deleted',{exact:true}).waitFor();await dismiss();
 console.log('PASS real graduation-draft error/retry/success flows and modal-safe feedback');

 await page.goto(origin+'/advising/students');await page.getByRole('button',{name:'Open filters',exact:true}).click();
 await page.getByLabel(/^Major/).selectOption('CS');await page.waitForURL('**major=CS');
 assert(await page.getByRole('navigation',{name:'Advisor pages'}).isVisible());
 await page.goto(origin+'/advising/slot-change-requests');await page.getByRole('button',{name:'Open filters',exact:true}).click();
 await page.getByRole('button',{name:'APPROVED',exact:true}).click();await page.waitForURL('**status=APPROVED');
 assert(await page.getByRole('navigation',{name:'Advisor pages'}).isVisible());
 for(const path of ['/advising/students','/advising/slot-change-requests']){
  await page.setViewportSize({width:390,height:844});await page.goto(origin+path);
  await page.getByRole('button',{name:'Open filters',exact:true}).click();
  assert(await page.getByRole('button',{name:'Close filters',exact:true}).isVisible());
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.getByRole('button',{name:'Close filters',exact:true}).click();
 }
 await page.setViewportSize({width:1280,height:720});await page.goto(origin+'/advising/students');
 await page.getByRole('button',{name:'Summary',exact:true}).click();
 assert.equal(await page.locator('#coordinator-directory-summary').getAttribute('aria-hidden'),'true');
 await page.getByRole('button',{name:'Summary',exact:true}).click();
 await page.getByRole('button',{name:'Search students',exact:true}).click();
 await page.getByRole('searchbox').fill('Fixture');
 assert(await page.getByRole('searchbox').isVisible());
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.goto(origin+'/advising/slot-change-requests');
 await page.getByRole('button',{name:'Search slot-change requests',exact:true}).click();
 await page.getByRole('searchbox').fill('Fixture');await page.getByRole('searchbox').press('Enter');
 await page.waitForURL('**search=Fixture');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log('PASS desktop/mobile filters, summary toggle and expanded searches preserve queries and navigation');
 await page.setViewportSize({width:1440,height:900});await page.goto(origin+'/home');
 await page.emulateMedia({reducedMotion:'no-preference'});await page.mouse.move(1200,880);
 const fullWidth=(await page.locator('.advisor-navigation-shell').boundingBox()).width;
 await emit('success',{title:'Animated result',duration:1100});
 await page.waitForTimeout(400);
 assert((await page.locator('.advisor-navigation-shell').boundingBox()).width<fullWidth-20);
 await page.getByRole('navigation',{name:'Advisor pages'}).waitFor();await page.waitForTimeout(350);
 assert(Math.abs((await page.locator('.advisor-navigation-shell').boundingBox()).width-fullWidth)<1);
 for(const label of ['Advising students','Graduation plans','Slot-change requests','Home']){
  await page.getByRole('navigation',{name:'Advisor pages'}).getByRole('link',{name:label,exact:true}).click();
  await page.getByRole('navigation',{name:'Advisor pages'}).locator('[aria-current="page"]').filter({hasText:label}).waitFor();
 }
 await page.emulateMedia({reducedMotion:'reduce'});
 console.log('PASS width animation, automatic navigation restoration and all four navigation links');

 await page.clock.install();await page.goto(origin+'/home');await page.getByRole('navigation',{name:'Advisor pages'}).waitFor();await page.mouse.move(1200,880);
 const initialCalls=notificationCalls;
 notifications=[{_id:'new',title:'New advisor notification',message:'Review this update',isRead:false},...notifications];
 await page.clock.fastForward(30010);await page.locator('.advisor-island-message').getByText('New notification',{exact:true}).waitFor();
 assert(notificationCalls>initialCalls);
 await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});document.dispatchEvent(new Event('visibilitychange'));});
 const hiddenCalls=notificationCalls;await page.clock.fastForward(60000);assert.equal(notificationCalls,hiddenCalls);
 await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'visible'});document.dispatchEvent(new Event('visibilitychange'));});
 await page.getByRole('button',{name:'View notification',exact:true}).click();await page.waitForURL('**/notifications');await page.locator('.advisor-navigation-shell').waitFor({state:'detached'});
 await emit('success',{title:'Existing deeper-page toast'});await page.locator('.app-toast-layer').getByText('Existing deeper-page toast',{exact:true}).waitFor();
 await page.goto(origin+`/advising/students/${student.studentId}/schedule`);await page.locator('.advisor-navigation-shell').waitFor({state:'detached'});
 await emit('success',{title:'Schedule page toast'});await page.locator('.app-toast-layer').getByText('Schedule page toast',{exact:true}).waitFor();
 console.log('PASS new notifications, hidden-tab polling, View action and no island on deeper pages');
 assert.deepEqual(errors,[]);await context.close();
 for(const [role,path] of [['COORDINATOR','/advising/slot-change-requests'],['ADMINISTRATOR','/admin/students']]){
  const other=await browser.newContext();await other.addInitScript(role=>{localStorage.setItem('gucToken','fixture');localStorage.setItem('gucUser',JSON.stringify({id:'other',role,fullName:'Other Staff'}));},role);
  await other.route(url=>url.pathname.startsWith('/api/'),r=>r.fulfill({headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},...(r.request().method()==='OPTIONS'?{status:204}:{json:path.includes('slot-change')?{requests:[],count:0}:{students:[]}})}));
  const check=await other.newPage();await check.goto(origin+path);assert.equal(await check.locator('.advisor-island-links').count(),0);assert.equal(await check.locator('.advisor-navigation-shell').count(),1);await other.close();
 }
 console.log('PASS role-specific islands remain isolated; no live database writes');
}finally{await browser.close();await vite.close();}
