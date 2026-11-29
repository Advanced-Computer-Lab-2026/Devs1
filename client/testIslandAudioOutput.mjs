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


 for(const [user]of cases.slice(0,1)){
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

  const page=await context.newPage();await page.goto(origin+'/home');await page.locator('.advisor-navigation-shell').waitFor();await page.mouse.click(2,2);await page.waitForFunction(()=>window.__audioContexts[0]?.state==='running');
  const result=await page.evaluate(async()=>{
   const sound=await import('/src/utils/islandSound.js');const state=globalThis[Symbol.for('guc.islandSound')],original=state.context;
   const reloaded=await import('/src/utils/islandSound.js?audio-reload-test');reloaded.unlockIslandSound();await reloaded.playIslandBell();
   const reused=state.context===original,contexts=window.__audioContexts.length;
   const offline=new OfflineAudioContext(1,57600,48000);
   state.context={state:'running',currentTime:0,createOscillator:offline.createOscillator.bind(offline),createGain:offline.createGain.bind(offline),destination:offline.destination};
   const played=await sound.playIslandBell();const audio=await offline.startRendering(),samples=audio.getChannelData(0);let peak=0,total=0;for(const sample of samples){peak=Math.max(peak,Math.abs(sample));total+=sample*sample;}
   state.context=original;return {played,reused,contexts,peak,rms:Math.sqrt(total/samples.length)};
  });
  assert(result.played&&result.reused);assert.equal(result.contexts,1,'Hot reload reuses the unlocked context');assert(result.peak>0.2&&result.peak<0.95,'Bell is clearly non-silent and has clipping headroom');assert(result.rms>0.03,'Sustained level is audible rather than a near-silent spike');
  console.log('PASS rendered bell output and hot-reload context reuse',JSON.stringify(result));await context.close();
 }
}finally{await browser.close();await server.close();}
