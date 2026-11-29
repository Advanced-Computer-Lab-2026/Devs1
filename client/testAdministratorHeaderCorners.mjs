import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { ADMINISTRATOR_NAVIGATION_GROUPS, ADMINISTRATOR_ISLAND_PATHS } from './src/components/administratorNavigation.js';
const server = await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}}); await server.listen();
const browser = await chromium.launch({channel:'msedge',headless:true});
const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
const output='../../artifacts/administrator-islands'; await mkdir(output,{recursive:true}); const errors=[];
try {
 const context=await browser.newContext({reducedMotion:'reduce'});
 await context.addInitScript(()=>{localStorage.setItem('gucToken','fixture');localStorage.setItem('gucUser',JSON.stringify({id:'coordinator',role:'ADMINISTRATOR',fullName:'System Coordinator'}));});
 await context.route('https://fonts.googleapis.com/**',r=>r.fulfill({body:'',contentType:'text/css'}));
 await context.route(url=>url.pathname.startsWith('/api/'),r=>{
 const path=new URL(r.request().url()).pathname,headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
 if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
 assert.equal(r.request().method(),'GET','Read-only fixtures');
 const json=path.includes('notifications')?{notifications:[],unreadCount:0}
 :path.includes('adjustment-counts')?{refunds:0,deferredCancellations:0}
 :path.includes('academic-terms')?{terms:[],term:null}
 :path.includes('bachelor-projects')?{projects:[]}
 :path.includes('bachelor-offerings')||path.includes('course-offerings')?{offerings:[]}
 :path.includes('financial-records')?{records:[],page:1,pageSize:10,total:0,totalPages:0}
 :path.includes('schedule-activities')?{activities:[]}
 :path.includes('courses')?{courses:[]}
 :path.includes('students')?{students:[{id:'fixture-student',studentId:'61-00001',fullName:'Fixture Student',currentSemester:6,major:'CS',studentType:'NORMAL',academicStanding:'GOOD_STANDING',advisor:null,workflow:{status:'UNDER_REVIEW',label:'Under review'},lastUpdatedAt:'2026-11-27T08:44:00Z',accountStatus:'ACTIVE'}],total:1,filterOptions:{}}:null;
 return json?r.fulfill({headers,json}):r.fulfill({headers,status:503,json:{message:'Fixture data unavailable'}});
 });
  const page = await context.newPage(); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000); page.on('pageerror', e => errors.push(e.message));


for(const width of [1440,390]){
 await page.setViewportSize({width,height:900});
 for(const path of ADMINISTRATOR_ISLAND_PATHS.slice(1)){
  await page.goto(origin+path);await page.getByRole('navigation',{name:'Admin pages'}).waitFor();
  const radius=await page.locator('.coordinator-plan-list').evaluate(el=>parseFloat(getComputedStyle(el).borderTopRightRadius));assert(radius>=18,`${path}: rounded content top-right corner`);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.locator('.coordinator-plans-card[aria-busy="true"]').waitFor({state:'detached'});await page.waitForTimeout(300);
  const table=page.locator('.coordinator-plan-list table').first();
  if(await table.count()){
    const status=page.locator('.coordinator-plans-card[aria-busy="true"]');await status.waitFor({state:'detached'}).catch(()=>{});
    await page.waitForTimeout(200);
    const clip=await table.evaluate(el=>{const h=el.querySelector('thead').getBoundingClientRect(),w=el.closest('.advisor-plans-table-wrap').getBoundingClientRect();const x=Math.max(0,h.x,w.x),y=Math.max(0,h.y,w.y);return{x,y,width:Math.min(innerWidth,h.right,w.right)-x,height:Math.min(innerHeight,h.bottom,w.bottom)-y};});
    const before=await page.screenshot({clip});
    const override=await page.addStyleTag({content:'.administrator-island-directory-header > .coordinator-filter-slot::after { visibility: hidden !important; }'});
    const withoutJoin=await page.screenshot({clip});if(!before.equals(withoutJoin)){const fs=await import('node:fs/promises');await fs.writeFile(`${output}/corner-table-before.png`,before);await fs.writeFile(`${output}/corner-table-without.png`,withoutJoin);}
    assert(before.equals(withoutJoin),`${path}: corner join must not paint over table header`);await override.evaluate(el=>el.remove());
  }
  const nav=page.getByRole('navigation',{name:'Admin pages'});await nav.locator('summary').filter({hasText:'Academic'}).click();
  for(const link of await nav.locator('details[open] a').all())assert(await link.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));}),'Menu remains above table content');
  await page.keyboard.press('Escape');
  if(path==='/admin/students')await page.screenshot({path:`${output}/${width}-students-rounded.png`,clip:{x:Math.max(0,width-320),y:0,width:320,height:180}});
 }
 console.log(`PASS ${width}px: rounded corners, table header pixels unchanged by join, menus above tables and no overflow`);
}
assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
