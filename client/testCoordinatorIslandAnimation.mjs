import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { COORDINATOR_NAVIGATION_GROUPS, COORDINATOR_ISLAND_PATHS } from './src/components/coordinatorNavigation.js';
const server = await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}}); await server.listen();
const browser = await chromium.launch({channel:'msedge',headless:true});
const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
const output='../../artifacts/coordinator-islands'; await mkdir(output,{recursive:true}); const errors=[];
try {
 const context=await browser.newContext({reducedMotion:'reduce'});
 await context.addInitScript(()=>{localStorage.setItem('gucToken','fixture');localStorage.setItem('gucUser',JSON.stringify({id:'coordinator',role:'COORDINATOR',fullName:'System Coordinator'}));});
 await context.route('https://fonts.googleapis.com/**',r=>r.fulfill({body:'',contentType:'text/css'}));
 await context.route(url=>url.pathname.startsWith('/api/'),r=>{
 const path=new URL(r.request().url()).pathname,headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
 if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
 assert.equal(r.request().method(),'GET','Read-only fixtures');
 const json=path.includes('notifications')?{notifications:[],unreadCount:0}
 :path.includes('pending-work')?{summary:{studentCount:12,withPendingWork:8,requestsAwaitingAction:4,waitingOn:{ADVISOR:3,COORDINATOR:2,STUDENT:3}},students:[],groups:{byAdvisor:[],byRequestType:[]}}
 :path.includes('graduation-plans')?{plans:[],advisors:[],total:0}
 :path.includes('mandatory-course-removal')?{requests:[],total:0,filterOptions:{advisors:[]}} :(path.includes('/students')||path.includes('advising-students'))?{students:[],total:0,filterOptions:{},summary:{assignedToMe:0,waitingOnStep:0,withoutAdvisor:0}} :path.includes('academic-terms')?{terms:[],term:null}:path.includes('standard-schedules')?{templates:[]}:path.includes('schedule-history')?{activities:[]}:path.includes('financial-records')?{records:[],page:1,pageSize:10,total:0,totalPages:0}:path.includes('requests')?{requests:[]}:null;
 return json?r.fulfill({headers,json}):r.fulfill({headers,status:503,json:{message:'Fixture data unavailable'}});
 });
  const page = await context.newPage(); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000); page.on('pageerror', e => errors.push(e.message));

  await page.emulateMedia({reducedMotion:'no-preference'});
  for(const width of [1440,390]) for(const path of ['/home','/advising/slot-change-requests','/coordinator/graduation-plans']) {
    await page.setViewportSize({width,height:900});await page.goto(origin+path);
    const nav=page.getByRole('navigation',{name:'Coordinator pages'});await nav.waitFor();await page.waitForTimeout(500);await page.mouse.move(width-5,890);
    const baseline=await nav.evaluate(el=>{const n=el.getBoundingClientRect();return {width:n.width,height:el.closest('.advisor-navigation-shell').getBoundingClientRect().height,items:[...el.querySelectorAll('.admin-nav-item')].map(i=>{const b=i.getBoundingClientRect();return {x:b.x-n.x,y:b.y-n.y};})};});
    await page.evaluate(async()=>{const{operationToast}=await import('/src/utils/operationToast.js');operationToast.success({title:'Animation check',duration:120000});});
    await page.locator('.advisor-island-message').waitFor();await page.waitForTimeout(400);
    const frames=await page.evaluate(async()=>{
      document.querySelector('.advisor-island-dismiss').click();
      const frames=[],start=performance.now();
      await new Promise(resolve=>{function sample(){const n=document.querySelector('nav[aria-label="Coordinator pages"]'),b=n.getBoundingClientRect(),shell=n.closest('.advisor-navigation-shell').getBoundingClientRect();frames.push({elapsed:performance.now()-start,opacity:Number(getComputedStyle(n).opacity),width:b.width,shellWidth:shell.width,height:shell.height,items:[...n.querySelectorAll('.admin-nav-item')].map(i=>{const r=i.getBoundingClientRect();return{x:r.x-b.x,y:r.y-b.y};})});if(performance.now()-start<600)requestAnimationFrame(sample);else resolve();}requestAnimationFrame(sample);});return frames;
    });
    assert(frames.length>=5,'Animation sampled across frames');
    for(const frame of frames){
      assert(Math.abs(frame.height-baseline.height)<1,`${width}px ${path}: capsule height remains stable ${JSON.stringify(frame)}`);
      assert(Math.abs(frame.width-baseline.width)<1,`${path}: menu width stays fixed during morph`);
      for(let i=0;i<frame.items.length;i++)for(const axis of ['x','y'])assert(Math.abs(frame.items[i][axis]-baseline.items[i][axis])<1,`${width}px ${path}: item ${i} does not move or wrap`);
      if(frame.opacity>0.01)assert(frame.shellWidth>=baseline.width-1,`${path}: menu only fades in after capsule expansion`);
    }
    assert(frames.at(-1).opacity>0.99,'Navigation fades fully back in');
    console.log(`PASS ${width}px ${path}: every frame keeps Extra Hours in place, constant height and smooth delayed fade`);
  }
  await page.emulateMedia({reducedMotion:'reduce'});await page.goto(origin+'/home');await page.getByRole('navigation',{name:'Coordinator pages'}).waitFor();
  const focusTarget=page.getByRole('link',{name:'Home',exact:true});await focusTarget.focus();
  await page.evaluate(async()=>{const{operationToast}=await import('/src/utils/operationToast.js');operationToast.success({title:'Reduced motion check',duration:120000});});
  await page.getByRole('button',{name:'Dismiss message and restore navigation'}).click();
  assert(await focusTarget.evaluate(el=>el===document.activeElement));assert.deepEqual(errors,[]);
  console.log('PASS reduced motion and keyboard focus restoration; no runtime errors');
}finally{await browser.close();await server.close();}
