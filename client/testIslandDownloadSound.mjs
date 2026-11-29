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


 const downloads=[
  [{id:'normal',role:'STUDENT',studentType:'NORMAL',fullName:'Fixture Student'},'/my/schedule','/api/schedules/me/current/pdf','Download PDF','Schedule downloaded'],
  [{id:'admin',role:'ADMINISTRATOR',fullName:'Fixture Admin'},'/financial-records','/api/financial-records/export.csv','Export CSV','Financial records exported'],
  [{id:'coordinator',role:'COORDINATOR',fullName:'Fixture Coordinator'},'/coordinator/schedule-history','/api/schedule-activities/export','Export CSV','Schedule activity exported'],
 ];
 for(const [user,path,endpoint,buttonName,success]of downloads){
  const width=1440;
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
    :p.includes('/schedules/')?{scheduleId:"fixture-schedule",status:"PROCESSED",type:"STANDARD",courses:[],weeklyActivities:[],daysOff:[]}
    :p.includes('/calendar')?{status:'DISCONNECTED',configured:false}
    :p.includes('graduation-plans')?{students:[],submitted:[]}
    :p.includes('adjustment-counts')?{refunds:0,deferredCancellations:0}
    :p.includes('schedule-activities')?{activities:[]}
    :p.includes('financial-records')?{records:[],page:1,pageSize:10,total:0,totalPages:0}:p.includes('students')?{students:[],total:0,filterOptions:{advisors:[],advisingReasons:[],scheduleStatuses:[],pendingRequestTypes:[]},summary:{assignedToMe:0,waitingOnStep:0,withoutAdvisor:0}}:null;
   return json?r.fulfill({headers,json}):r.fulfill({headers,status:503,json:{message:'Fixture unavailable'}});
  });

  await context.addInitScript(()=>{
    window.__toneStarts=[];window.__audioContexts=[];const Native=window.AudioContext;
    window.AudioContext=new Proxy(Native,{construct(Target,args){const audio=Reflect.construct(Target,args);window.__audioContexts.push(audio);const create=audio.createOscillator.bind(audio);audio.createOscillator=()=>{const tone=create(),start=tone.start.bind(tone);tone.start=(time)=>{window.__toneStarts.push({frequency:tone.frequency.value,time});return start(time);};return tone;};return audio;}});
  });

  let release,fast=false;
  await context.route(url=>url.pathname===endpoint,async route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
    if(!fast)await new Promise(resolve=>{release=resolve;});
    await route.fulfill({headers:{'access-control-allow-origin':'*'},contentType:endpoint.endsWith('pdf')?'application/pdf':'text/csv',body:endpoint.endsWith('pdf')?'%PDF-1.4\n%%EOF':'column\nfixture'});
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+path);const button=page.getByRole('button',{name:buttonName,exact:true});await button.waitFor();
  for(let attempt=1;attempt<=3;attempt++){
    fast=attempt===3;const download=page.waitForEvent('download');await button.click();await page.waitForFunction(count=>window.__toneStarts.length===count,attempt*3);
    if(!fast){await page.waitForFunction(()=>document.querySelector('.advisor-navigation-island')?.dataset.state==='loading');release();}
    await download;await page.locator('.advisor-island-message').getByText(success,{exact:true}).waitFor();await page.waitForTimeout(250);
    assert.equal(await page.evaluate(()=>window.__toneStarts.length),attempt*3,'Completion does not play a second bell');
    const timestamps=await page.evaluate(()=>window.__toneStarts.slice(-3).map(t=>t.time));assert(timestamps.every(t=>t===timestamps[0]),'Single bell strike, without a second note');
  }
  console.log(`PASS ${path}: one bell at preparation, silent success, repeated downloads and immediate responses`);await context.close();
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
