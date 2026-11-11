import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({headless:true, channel:'msedge'});
const page = await browser.newPage({viewport:{width:1440,height:1000}});
let mode = 'success';
const studentRows = [
 {isMyStudent:true,workflow:{waitingOn:'ADVISOR'}},
 {isMyStudent:true,workflow:{waitingOn:'ADVISOR'}},
 {isMyStudent:true,workflow:{waitingOn:'COORDINATOR'}},
 {isMyStudent:true,workflow:{waitingOn:'STUDENT'}},
 {isMyStudent:true,workflow:{waitingOn:null}},
 {isMyStudent:false,workflow:{waitingOn:'ADVISOR'}},
];
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => { localStorage.setItem('gucToken','test'); localStorage.setItem('gucUser', JSON.stringify({id:'test',role:'ADVISOR',fullName:'Dr. Sara Advisor',email:'sara@example.com'})); });
await page.route('http://localhost:5000/api/**', route => {
 const path = new URL(route.request().url()).pathname;
 const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'*'};
 if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
 if(mode === 'error' && path.includes('graduation-plans')) return route.fulfill({status:500,headers,json:{message:'Plans unavailable'}});
 const empty = mode === 'empty';
 const json = path === '/api/advising-students' ? {total:empty?0:42,summary:{assignedToMe:empty?0:12,waitingOnStep:empty?0:7},academicTerm:empty?null:{season:'WINTER',academicYear:'2026/2027'},students:empty?[]:studentRows} : path.includes('graduation-plans') ? {students:empty?[]:[{},{}],submitted:empty?[]:[{}]} : {count:empty?0:4,requests:empty?[]:['PENDING','APPROVED','REJECTED','WITHDRAWN'].map(status=>({status}))};
 return route.fulfill({status:200,headers,json});
});
try {
 const url = `http://127.0.0.1:${server.httpServer.address().port}/home`;
 await page.goto(url);
 await page.getByText('42',{exact:true}).waitFor();
 assert.deepEqual(await page.locator('.advisor-workload-count').allTextContents(), ['2', '1', '1']);
 assert.equal(await page.locator('.advisor-panel-link').count(),3);
 assert.equal(await page.locator('.advisor-nav a').count(),3);
 const left = await page.locator('.advisor-students').boundingBox();
 const plans = await page.locator('.advisor-plans').boundingBox();
 const slots = await page.locator('.advisor-slots').boundingBox();
 assert(left.x < plans.x && plans.y < slots.y && left.height > plans.height);
 assert.equal(await page.getByLabel('Open profile menu').textContent(), 'SA');
 await page.getByLabel('Open profile menu').click();
 await page.getByRole('link',{name:'My profile'}).waitFor();
 assert.equal(await page.getByLabel('My notifications').getAttribute('href'),'/notifications');
 await page.getByLabel('Open profile menu').click();
 await page.screenshot({path:'../docs/screenshots/advisor-home-desktop.png',fullPage:true});
 console.log('PASS desktop layout, real response counts, navigation and profile');
 for (const [width, height] of [[1440, 768], [1280, 600], [768, 600], [320, 568], [390, 844]]) {
   await page.setViewportSize({width, height});
   const bounds = await page.evaluate(() => {
     const links = [...document.querySelectorAll('.advisor-panel-link')];
     return {
       width: document.documentElement.scrollWidth,
       height: document.documentElement.scrollHeight,
       lastLink: Math.max(...links.map(link => link.getBoundingClientRect().bottom)),
     };
   });
   assert(bounds.width <= width && bounds.height <= height && bounds.lastLink <= height,
     `Advisor home must fit inside ${width}×${height}: ${JSON.stringify(bounds)}`);
 }
 await page.screenshot({path:'../docs/screenshots/advisor-home-mobile.png',fullPage:true});
 console.log('PASS desktop and mobile layouts without scrolling');
 mode='empty'; await page.reload(); await page.getByText('No current term',{exact:true}).waitFor();
 assert.equal(await page.locator('.advisor-metric dd').filter({hasText:/^0$/}).count(),10);
 assert.deepEqual(await page.locator('.advisor-workload-count').allTextContents(), ['0', '0', '0']);
 console.log('PASS empty counts and absent term');
 mode='error'; await page.reload(); await page.getByRole('alert').waitFor(); await page.getByText('42',{exact:true}).waitFor();
 assert.equal(await page.locator('.advisor-plan-metrics dd').first().textContent(),'—');
 console.log('PASS independent panel errors without false zero counts');
 assert.deepEqual(errors,[]);
} catch (error) { console.log(await page.locator('body').innerText()); console.log(errors); throw error; } finally { await browser.close(); await server.close(); }




