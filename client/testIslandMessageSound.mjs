import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}}); await server.listen();
const browser = await chromium.launch({channel:'msedge',headless:true});
const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
const output='../../artifacts/island-message-sound'; await mkdir(output,{recursive:true}); const errors=[];

try {
 const cases=[
  [{id:'admin',role:'ADMINISTRATOR',fullName:'Fixture Admin'},'/admin/students'],
  [{id:'advising',role:'STUDENT',studentType:'ADVISING',fullName:'Fixture Student'},'/my/scheduling-preferences'],
  [{id:'normal',role:'STUDENT',studentType:'NORMAL',fullName:'Fixture Student'},'/my/schedule'],
  [{id:'coordinator',role:'COORDINATOR',fullName:'Fixture Coordinator'},'/coordinator/students'],
  [{id:'advisor',role:'ADVISOR',fullName:'Fixture Advisor'},'/advising/students'],
 ];

 for(const [user]of cases){
  const width=1440,path='/home';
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

  await context.addInitScript(()=>{
    window.__toneStarts=[];window.__audioContexts=[];const Native=window.AudioContext;
    window.AudioContext=new Proxy(Native,{construct(Target,args){const audio=Reflect.construct(Target,args);window.__audioContexts.push(audio);const create=audio.createOscillator.bind(audio);audio.createOscillator=()=>{const tone=create(),start=tone.start.bind(tone);tone.start=(time)=>{window.__toneStarts.push({frequency:tone.frequency.value,time});return start(time);};return tone;};return audio;}});
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+path);await page.locator('.advisor-navigation-shell').waitFor();
  const emit=async(type,options)=>page.evaluate(async({type,options})=>{const{operationToast}=await import('/src/utils/operationToast.js');operationToast[type](options);},{type,options:{duration:null,...options}});
  const toneCount=()=>page.evaluate(()=>window.__toneStarts.length);
  await emit('info',{title:'Before interaction'});await page.locator('.advisor-island-message').waitFor();assert.equal(await toneCount(),0,'No attempted autoplay before user interaction');
  await page.evaluate(()=>document.querySelector('.advisor-island-dismiss').click());
  if(user.id==='advising')await page.keyboard.press('Shift');else await page.mouse.click(2,2);
  await page.waitForFunction(()=>window.__audioContexts[0]?.state==='running');
  await emit('loading',{key:'sound-test',title:'Loading action'});await page.waitForFunction(()=>window.__toneStarts.length===3);
  await page.locator('.advisor-island-message').hover();await page.locator('.advisor-island-dismiss').focus();await page.waitForTimeout(150);assert.equal(await toneCount(),3,'Hover/focus do not replay the bell');
  await emit('success',{key:'sound-test',title:'Action saved'});await page.waitForFunction(()=>window.__toneStarts.length===6);
  await emit('warning',{title:'Queued warning'});await page.waitForTimeout(150);assert.equal(await toneCount(),6,'Queued messages wait until displayed');
  await page.getByRole('button',{name:'Dismiss message and restore navigation'}).click();await page.waitForFunction(()=>window.__toneStarts.length===9);
  await page.evaluate(()=>{const dialog=document.createElement('div');dialog.id='sound-test-modal';dialog.setAttribute('aria-modal','true');document.body.append(dialog);});await page.locator('.advisor-island-message').waitFor({state:'detached'});
  await emit('error',{title:'Queued error'});assert.equal(await toneCount(),9,'Dialog blocks queued sound');
  await page.evaluate(()=>document.querySelector('#sound-test-modal').remove());await page.locator('.advisor-island-message').getByText('Queued warning',{exact:true}).waitFor();assert.equal(await toneCount(),9,'Resuming the same message does not ring again');
  await page.getByRole('button',{name:'Dismiss message and restore navigation'}).click();await page.waitForFunction(()=>window.__toneStarts.length===12);
  await page.getByRole('button',{name:'Dismiss message and restore navigation'}).click();await emit('info',{key:'new-notifications',title:'New notification'});await page.waitForFunction(()=>window.__toneStarts.length===15);
  assert.deepEqual(await page.evaluate(()=>window.__toneStarts.slice(0,3).map(t=>t.frequency)),[659,1318,2175]);
  console.log(`PASS ${user.id}: audio unlock, one bell per displayed message/update, queue/modal behavior and no hover/focus replay`);await context.close();
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
