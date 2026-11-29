import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}}); await server.listen();
const browser = await chromium.launch({channel:'msedge',headless:true});
const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
const output='../../artifacts/island-message-borders'; await mkdir(output,{recursive:true}); const errors=[];

try {
 const cases=[
  [{id:'admin',role:'ADMINISTRATOR',fullName:'Fixture Admin'},'/admin/students'],
  [{id:'advising',role:'STUDENT',studentType:'ADVISING',fullName:'Fixture Student'},'/my/scheduling-preferences'],
  [{id:'normal',role:'STUDENT',studentType:'NORMAL',fullName:'Fixture Student'},'/my/schedule'],
  [{id:'coordinator',role:'COORDINATOR',fullName:'Fixture Coordinator'},'/coordinator/students'],
  [{id:'advisor',role:'ADVISOR',fullName:'Fixture Advisor'},'/advising/students'],
 ];

 for(const width of [1440,320])for(const [user]of cases){
  const path='/home';
  let notifications=[{_id:'old',title:'Earlier notification',message:'Already present',isRead:false}];
  const context=await browser.newContext({reducedMotion:'reduce',viewport:{width,height:900}});
  await context.addInitScript(user=>{localStorage.setItem('gucToken','fixture');localStorage.setItem('gucUser',JSON.stringify(user));},user);
  await context.route('https://fonts.googleapis.com/**',r=>r.fulfill({body:'',contentType:'text/css'}));
  await context.route(url=>url.pathname.startsWith('/api/'),r=>{
   const req=r.request(),p=new URL(req.url()).pathname,headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
   if(req.method()==='OPTIONS')return r.fulfill({headers,status:204});assert.equal(req.method(),'GET','Read-only fixture');
   const term={season:'WINTER',academicYear:'2026/2027',advisingDeadline:'2099-01-01T00:00:00Z'};
   const json=p.includes('notifications')?{notifications}
    :p.includes('pending-work')?{summary:{studentCount:0,withPendingWork:0,requestsAwaitingAction:0,waitingOn:{ADVISOR:0,COORDINATOR:0,STUDENT:0}},students:[],groups:{byAdvisor:[],byRequestType:[]}}
    :p.includes('academic-terms')?{terms:[],term}
    :p.includes('scheduling-preferences')?{preferences:[],note:'',academicTerm:term,isDeadlineOpen:true,advisingDeadline:term.advisingDeadline}
    :p.includes('/schedules/')?{scheduleId:null,courses:[],weeklyActivities:[],daysOff:[]}
    :p.includes('/calendar')?{status:'DISCONNECTED',configured:false}
    :p.includes('graduation-plans')?{students:[],submitted:[]}
    :p.includes('adjustment-counts')?{refunds:0,deferredCancellations:0}
    :p.includes('schedule-activities')?{activities:[]}
    :p.includes('students')?{students:[],total:0,filterOptions:{advisors:[],advisingReasons:[],scheduleStatuses:[],pendingRequestTypes:[]},summary:{assignedToMe:0,waitingOnStep:0,withoutAdvisor:0}}:null;
   return json?r.fulfill({headers,json}):r.fulfill({headers,status:503,json:{message:'Fixture unavailable'}});
  });

  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+path);await page.locator('.advisor-navigation-shell').waitFor();await page.waitForTimeout(500);
  const island=page.locator('.advisor-navigation-island');
  assert.equal(await island.evaluate(el=>getComputedStyle(el,'::after').content),'none','Normal navbar has no gradient border');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const types=user.id==='coordinator'&&width===1440?['warning','success','error','loading','info']:['warning'];
  for(const type of types){
   await page.waitForTimeout(750); // Let existing page entrance animations settle.
   await page.evaluate(async(type)=>{const{operationToast}=await import('/src/utils/operationToast.js');operationToast[type]({title:'New island message',duration:null});},type);
   await page.locator('.advisor-island-message').waitFor();await page.waitForTimeout(450);
   const before=await island.evaluate(el=>{const p=getComputedStyle(el,'::after');return{box:el.getBoundingClientRect().toJSON(),angle:parseFloat(p.getPropertyValue('--advisor-island-border-angle')),animation:p.animationName,mask:p.maskComposite,pointer:p.pointerEvents,padding:p.padding,position:p.position};});
   assert.equal(before.animation,'advisor-island-border-turn');assert(before.mask.split(',').every(value=>value.trim()==='exclude'));assert.equal(before.pointer,'none');assert.equal(before.padding,'2px');assert.equal(before.position,'absolute');
   await page.waitForTimeout(200);const after=await island.evaluate(el=>({box:el.getBoundingClientRect().toJSON(),angle:parseFloat(getComputedStyle(el,'::after').getPropertyValue('--advisor-island-border-angle'))}));
   assert(Math.abs(after.angle-before.angle)>1,'Gradient rotates');assert.deepEqual(after.box,before.box,'Rotation never changes island geometry');
   const measure=()=>page.locator('.advisor-navigation-shell,.advisor-navigation-island,.advisor-island-message,.advisor-island-message button,.student-home-grid,.coordinator-panel,.assessment-panel').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
   const decorated=await measure();const override=await page.addStyleTag({content:'.advisor-navigation-shell.is-message .advisor-navigation-island::after { content:none !important; }'});assert.deepEqual(await measure(),decorated,'Border adds zero layout changes');await override.evaluate(el=>el.remove());
   if(type==='warning')await island.screenshot({path:`${output}/${user.id}-${width}.png`});
   await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await island.evaluate(el=>getComputedStyle(el,'::after').animationName),'none','Reduced motion uses static border');
   await page.getByRole('button',{name:'Dismiss message and restore navigation'}).click();await page.locator('.advisor-island-message').waitFor({state:'detached'});assert.equal(await island.evaluate(el=>getComputedStyle(el,'::after').content),'none','Border disappears with message');await page.waitForTimeout(350);await page.emulateMedia({reducedMotion:'no-preference'});
  }
  console.log(`PASS ${user.id} ${width}px: rotating masked border, unchanged geometry, dismissal and reduced motion${types.length>1?', all message types':''}`);await context.close();
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
