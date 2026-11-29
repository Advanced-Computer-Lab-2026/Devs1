import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}}); await server.listen();
const browser = await chromium.launch({channel:'msedge',headless:true});
const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
const output='../../artifacts/notification-islands'; await mkdir(output,{recursive:true}); const errors=[];

try {
 const cases=[
  [{id:'admin',role:'ADMINISTRATOR',fullName:'Fixture Admin'},'/admin/students'],
  [{id:'advising',role:'STUDENT',studentType:'ADVISING',fullName:'Fixture Student'},'/my/scheduling-preferences'],
  [{id:'normal',role:'STUDENT',studentType:'NORMAL',fullName:'Fixture Student'},'/my/schedule'],
  [{id:'coordinator',role:'COORDINATOR',fullName:'Fixture Coordinator'},'/coordinator/students'],
  [{id:'advisor',role:'ADVISOR',fullName:'Fixture Advisor'},'/advising/students'],
 ];
 for(const width of [1440,320])for(const [user,subpage]of cases)for(const path of ['/home',subpage]){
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
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(`${user.id} ${path}: ${e.message}`));await page.clock.install();
  const initial=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/notifications');await page.goto(origin+path);await initial;await page.clock.runFor(350);
  await page.locator('.advisor-navigation-shell').waitFor();assert.equal(await page.locator('.advisor-island-message.is-notification').count(),0,'Existing unread notices do not replay');
  notifications=[{_id:'new',title:'Private fixture title',message:'Full notification content',isRead:false},...notifications];
  await page.clock.fastForward(30010);const message=page.locator('.advisor-island-message.is-notification');await message.waitFor();
  assert.equal(await message.locator('.advisor-island-notification-bell').count(),1);
  await message.getByText('New notification',{exact:true}).waitFor();const button=message.getByRole('button',{name:'View notification',exact:true});await button.waitFor();
  const title=message.locator('strong');assert(await title.evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1),'Full title remains readable');
  const bounds=await page.locator('.advisor-navigation-island').boundingBox();
  for(const el of [title,button,message.locator('.advisor-island-status-icon'),message.locator('.advisor-island-dismiss')]){const b=await el.boundingBox();assert(b.x>=bounds.x-1&&b.y>=bounds.y-1&&b.x+b.width<=bounds.x+bounds.width+1&&b.y+b.height<=bounds.y+bounds.height+1,`${user.id} ${width}px ${path}: notification controls fit ${JSON.stringify({b,bounds})}`);}
  if(path==='/home'&&width===320)await page.screenshot({path:`${output}/${user.id}-mobile.png`});
  await message.getByRole('button',{name:'Dismiss message and restore navigation'}).click();await page.clock.fastForward(30010);assert.equal(await page.locator('.advisor-island-message.is-notification').count(),0,'Unchanged notifications never repeat');
  notifications=[{_id:'batch-a',isRead:false},{_id:'batch-b',isRead:false},...notifications];await page.clock.fastForward(30010);await message.getByText('New notification',{exact:true}).waitFor();
  await message.getByRole('button',{name:'View notification',exact:true}).click();await page.waitForURL('**/notifications');await page.locator('.advisor-navigation-shell').waitFor({state:'detached'});
  console.log(`PASS ${user.id} ${width}px ${path}: bell + New notification + View notification, fit, deduplication and destination`);await context.close();
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
