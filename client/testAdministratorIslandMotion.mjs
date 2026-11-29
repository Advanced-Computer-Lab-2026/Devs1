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


 await page.setViewportSize({width:1440,height:900});await page.emulateMedia({reducedMotion:'no-preference'});
 const destinations=ADMINISTRATOR_ISLAND_PATHS.slice(1);
 const move=async(path)=>{
  const old=await page.locator('.advisor-navigation-shell').boundingBox();
  const frames=await page.evaluate(async(path)=>{
   const previousElement=document.querySelector('.administrator-island-page .advisor-navigation-shell');
   document.querySelector(`nav[aria-label="Admin pages"] a[href="${path}"]`).click();
   const frames=[];let keyframes,arrived;const started=performance.now();
   await new Promise(resolve=>{function sample(){
    const el=document.querySelector('.administrator-island-page .advisor-navigation-shell');
    if(el&&el!==previousElement&&location.pathname===path){arrived??=performance.now();const b=el.getBoundingClientRect();const animation=el.getAnimations()[0];if(animation&&!keyframes)keyframes=animation.effect.getKeyframes();
      frames.push({x:b.x,y:b.y,width:b.width,height:b.height,items:[...el.querySelectorAll('.admin-nav-item')].map(i=>{const r=i.getBoundingClientRect();return{x:r.x-b.x,y:r.y-b.y};})});}
    if((!arrived||performance.now()-arrived<650)&&performance.now()-started<5000)requestAnimationFrame(sample);else resolve();
   }requestAnimationFrame(sample);});return{frames,keyframes};
  },path);
  assert(frames.keyframes,'Route change uses real translation animation');
  const final=frames.frames.at(-1),first=frames.keyframes[0].transform;
  const values=first.match(/translate\(([-.\d]+)px, ([-.\d]+)px\)/);assert(values,first);
  assert(Math.abs(Number(values[1])+final.x-old.x)<1,`Animation starts at previous navbar x ${JSON.stringify({path,first,old,final})}`);
  assert(Math.abs(Number(values[2])+final.y-old.y)<1,`Animation starts at previous navbar y ${JSON.stringify({path,first,old,final})}`);
  assert(Math.abs(final.width-old.width)<1&&Math.abs(final.height-old.height)<1,'Dimensions stay unchanged between Home and subpages');
  for(const f of frames.frames)for(let i=0;i<f.items.length;i++)for(const axis of ['x','y'])assert(Math.abs(f.items[i][axis]-final.items[i][axis])<1,'Menu items never wrap or move during translation');
  return final;
 };
 for(const path of destinations){
  await page.goto(origin+'/home');await page.getByRole('navigation',{name:'Admin pages'}).waitFor();
  for(const [group,links]of ADMINISTRATOR_NAVIGATION_GROUPS)if(links.some(([,p])=>p===path))await page.getByRole('navigation',{name:'Admin pages'}).locator('summary').filter({hasText:group}).click();
  const target=await move(path);assert(target.x<20,'Subpage navbar ends at top left');
  const home=await move('/home');assert(Math.abs(home.x+home.width/2-720)<1,'Home navbar returns to center');
 }
 console.log('PASS all eight actual destinations: translate from centered Home to top left and back, constant item positions and dimensions');
 await page.goBack();await page.getByRole('navigation',{name:'Admin pages'}).waitFor();await page.waitForTimeout(500);assert((await page.locator('.advisor-navigation-shell').boundingBox()).x<20,'Browser Back restores subpage position');
 await page.goForward();await page.getByRole('navigation',{name:'Admin pages'}).waitFor();await page.waitForTimeout(500);const historyHome=await page.locator('.advisor-navigation-shell').boundingBox();assert(Math.abs(historyHome.x+historyHome.width/2-720)<1,'Browser Forward restores Home center');
 console.log('PASS browser Back/Forward keep correct navbar positions');
 await page.emulateMedia({reducedMotion:'reduce'});await page.getByRole('navigation',{name:'Admin pages'}).locator('summary').filter({hasText:'Academic'}).click();await page.getByRole('link',{name:'Academic Terms',exact:true}).click();
 assert.equal(await page.locator('.advisor-navigation-shell').evaluate(el=>el.getAnimations().length),0,'Reduced motion skips translation');
 await page.goto(origin+'/home');await page.emulateMedia({reducedMotion:'no-preference'});await page.mouse.move(1400,850);
 const before=await page.locator('.advisor-navigation-shell').boundingBox();
 await page.evaluate(async()=>{const{operationToast}=await import('/src/utils/operationToast.js');operationToast.success({title:'Administrator preview',duration:1200});});
 await page.waitForTimeout(400);const during=await page.locator('.advisor-navigation-shell').boundingBox();assert(during.width<before.width-20&&Math.abs(during.height-before.height)<1,JSON.stringify({before,during}));
 await page.getByRole('navigation',{name:'Admin pages'}).waitFor();await page.waitForTimeout(500);const after=await page.locator('.advisor-navigation-shell').boundingBox();assert(Math.abs(after.x-before.x)<1&&Math.abs(after.width-before.width)<1,'Feedback restores centered Home geometry');
 assert.deepEqual(errors,[]);console.log('PASS reduced motion and Home feedback morph/restore without layout jumps');
}finally{await browser.close();await server.close();}
