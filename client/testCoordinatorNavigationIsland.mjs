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
  for (const [width, height] of [[1440, 900], [1280, 600], [768, 900], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height }); let home, appearance;
    for (const path of COORDINATOR_ISLAND_PATHS) {
      await page.goto(origin + path); await page.getByRole('navigation', { name: 'Coordinator pages' }).waitFor(); await page.waitForTimeout(250);
      const nav = page.locator('.advisor-navigation-island'), box = await nav.boundingBox();
      const style=await page.locator('.advising-home-navigation .admin-nav-item').first().evaluate(el=>{const s=getComputedStyle(el);return {fontSize:s.fontSize,fontWeight:s.fontWeight,height:el.getBoundingClientRect().height};}); for(const item of await page.locator('.advising-home-navigation .admin-nav-item').all()){const i=await item.boundingBox();assert(i.x>=box.x-1&&i.x+i.width<=box.x+box.width+1&&i.y>=box.y-1&&i.y+i.height<=box.y+box.height+1,`${path}: nav items fit capsule ${JSON.stringify({i,box,text:await item.textContent()})}`);}
      if(path==='/home')appearance=style;else assert.deepEqual(style,appearance,'Items match Home typography/spacing');
      if (path === '/home') home = box; else for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(box[key] - home[key]) <= 1, `${width}px ${path}: ${key} matches Home ${JSON.stringify({ box, home })}`);
      assert.equal(await page.locator('.advising-home-navigation details').count(), 4);
      assert.equal(await page.getByRole('link', { name: 'Home', exact: true }).count(), 1);
      assert.equal(await page.locator('.student-home-greeting-notch').count(), 0);
      assert.equal(await nav.evaluate(el => getComputedStyle(el).boxShadow), 'none', 'Coordinator capsule has no drop shadow');
      assert.equal(await nav.evaluate(el => getComputedStyle(el, '::before').content), 'none', `${path}: no clipped navbar shadow`);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path} ${width}px page overflow`);
      assert.equal(await page.locator('.page-back-button').filter({ hasText: /^(←)?\s*(Home|Back)$/ }).count(), 0, 'No redundant back button');
      for (const action of await page.locator('.coordinator-island-directory-header .page-back-button').all()) {
        if (!await action.isVisible()) continue;
        const a = await action.boundingBox(); assert(a.x >= box.x + box.width - 1 || a.y >= box.y + box.height - 1, 'Header actions do not cover the navbar');
      }
      if (width === 1440 || width === 390) await page.screenshot({ path: `${output}/${width}-${path.split('/').at(-1)}.png`, fullPage: true });
    }
    console.log(`PASS ${width}x${height}: Home and nine subpages share position/dimensions, grouped menu and clean cutouts`);
  }

 for(const width of [1440,390,320]) {
 await page.setViewportSize({width,height:900});
 for(const path of COORDINATOR_ISLAND_PATHS) {
 await page.goto(origin+path); const nav=page.getByRole('navigation',{name:'Coordinator pages'}); await nav.waitFor();
 for(const [group,links] of COORDINATOR_NAVIGATION_GROUPS){
 await nav.locator('summary').filter({hasText:group}).press('Enter');
 const menu=nav.locator('details[open] ul'); const b=await menu.boundingBox();
 assert(b.x>=-1&&b.x+b.width<=width+1,`${path} ${group} menu viewport`);
 assert.equal(await menu.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
 for(const link of await menu.locator('a').all())assert(await link.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));}),`${path} ${group} menu above content`);
 await page.keyboard.press('Escape'); assert.equal(await nav.locator('details[open]').count(),0);
 }
 }
 console.log(`PASS ${width}px: all dropdowns solid, above content, keyboard dismiss and within viewport`);
 }
 await page.setViewportSize({width:1440,height:900});await page.goto(origin+'/home');
 for(const [group,links] of COORDINATOR_NAVIGATION_GROUPS)for(const [title,path] of links){
 await page.goto(origin+'/home');const nav=page.getByRole('navigation',{name:'Coordinator pages'});await nav.locator('summary').filter({hasText:group}).press('Enter');
 await nav.getByRole('link',{name:title,exact:true}).click();await page.waitForURL(origin+path);
 await page.locator('.advising-home-navigation summary.is-current').waitFor();assert.equal(await page.locator('.advising-home-navigation details[open]').count(),0);
 }
 await page.goto(origin+'/home'); await page.emulateMedia({reducedMotion:'no-preference'});await page.mouse.move(1300,850);
 const before=await page.locator('.advisor-navigation-shell').boundingBox();
 await page.evaluate(async()=>{const{operationToast}=await import('/src/utils/operationToast.js');operationToast.success({title:'Coordinator preview',duration:1200});});
 await page.waitForTimeout(400);const during=await page.locator('.advisor-navigation-shell').boundingBox();assert(during.width<before.width-20&&Math.abs(during.height-before.height)<1);
 await page.getByRole('navigation',{name:'Coordinator pages'}).waitFor();assert.deepEqual(errors,[]);
 console.log('PASS nine real links, active group, message morph and restoration, no runtime errors');
}finally{await browser.close();await server.close();}
