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
 :path.includes('students')?{students:[],total:0,filterOptions:{}}:null;
 return json?r.fulfill({headers,json}):r.fulfill({headers,status:503,json:{message:'Fixture data unavailable'}});
 });
  const page = await context.newPage(); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000); page.on('pageerror', e => errors.push(e.message));

  const homeBaseline = new Map([[1440,[503.578125,13,432.8125,40]],[1280,[423.578125,13,432.8125,40]],[1101,[356.421875,13,388.140625,73]],[1024,[295.59375,13,432.8125,40]],[768,[167.59375,13,432.8125,40]],[390,[22,26,346,75]],[320,[22,26,276,75]]]);
  for (const width of [1440,1280,1101,1024,768,390,320]) {
    await page.setViewportSize({width,height:900});let home,subpage;
    for(const path of ADMINISTRATOR_ISLAND_PATHS){
      await page.goto(origin+path);const nav=page.getByRole('navigation',{name:'Admin pages',exact:true});await nav.waitFor();await page.waitForTimeout(100);
      const box=await nav.boundingBox();
      if(path==='/home'){
        home=box;const baseline=homeBaseline.get(width);for(const [i,key]of ['x','y','width','height'].entries())assert(Math.abs(box[key]-baseline[i])<1,`${width}px Home retains original ${key}: ${JSON.stringify(box)}`);
      }else{
        for(const key of ['width','height'])assert(Math.abs(box[key]-home[key])<1,`${width}px ${path}: ${key} matches Home ${JSON.stringify({box,home})}`);
        if(subpage)for(const key of ['x','y'])assert(Math.abs(box[key]-subpage[key])<1,`${width}px ${path}: same top left position`);else subpage=box;
        assert(box.x<=17,`${path}: navbar stays top left`);
        assert.equal(await page.locator('.page-back-button').filter({hasText:/^(←)?\s*(Home|Back)$/}).count(),0);
      }
      assert.equal(await nav.locator('details').count(),3);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}px ${path}: no page overflow`);
      for(const item of await nav.locator('.admin-nav-item').all()){const i=await item.boundingBox();assert(i.x>=box.x-1&&i.y>=box.y-1&&i.x+i.width<=box.x+box.width+1&&i.y+i.height<=box.y+box.height+1,`${path}: menu item stays in capsule`);}
      const typography=await nav.locator('.admin-nav-item').first().evaluate(el=>{const s=getComputedStyle(el);return{font:s.font,padding:s.padding,minHeight:s.minHeight};});
      assert.equal(typography.padding,'0px 8px');assert.equal(typography.minHeight,'32px');
      if(width===1440||width===390)await page.screenshot({path:`${output}/${width}-${path.split('/').at(-1)}.png`,fullPage:true});
    }
    console.log(`PASS ${width}px: original centered Home geometry, eight matching top-left subpage navbars, all items fit and no overflow`);
  }
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900});
    for(const path of ADMINISTRATOR_ISLAND_PATHS){
      await page.goto(origin+path);const nav=page.getByRole('navigation',{name:'Admin pages'});await nav.waitFor();
      for(const [group]of ADMINISTRATOR_NAVIGATION_GROUPS){
        await nav.locator('summary').filter({hasText:group}).press('Enter');const menu=nav.locator('details[open] ul'),box=await menu.boundingBox();
        assert(box.x>=-1&&box.x+box.width<=width+1,`${path} menu fits viewport`);assert.equal(await menu.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
        for(const link of await menu.locator('a').all())assert(await link.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));}),`${path}: dropdown above content`);
        await page.keyboard.press('Escape');assert.equal(await nav.locator('details[open]').count(),0);
      }
      const filters=page.getByRole('button',{name:'Open filters',exact:true});if(await filters.count()){await filters.click();await page.getByRole('button',{name:'Close filters',exact:true}).click();}
    }
    console.log(`PASS ${width}px: solid dropdown layering, keyboard dismissal, viewport fit and filters`);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
