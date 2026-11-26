import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {studentHistoryCsv} from './src/utils/studentHistoryCsv.js';
const entry={id:'a1',occurredAt:'2026-11-16T10:00:00Z',action:'REOPENED',scheduleVersion:3,academicTerm:'Winter 2026/2027',staff:{fullName:'Dr. Sara Advisor',email:'sara.advisor@guc.edu.eg',role:'ADVISOR'},reopeningReason:'=1+1, "review"\nNext line'};
assert(studentHistoryCsv([entry]).includes('"\'=1+1, ""review""\nNext line"'));assert.equal(studentHistoryCsv([]).split('\r\n').length,1);
const fixture=`import React from 'react';import{createRoot}from'react-dom/client';import App from '/src/App.jsx';import{AuthProvider}from'/src/context/AuthContext.jsx';import StudentScheduleHistory from '/src/pages/StudentScheduleHistory.jsx';document.documentElement.dataset.theme='light';localStorage.setItem('gucUser',JSON.stringify({role:new URLSearchParams(location.search).get('role')||'ADMINISTRATOR'}));createRoot(document.getElementById('root')).render(<AuthProvider><div className="modal-overlay"><section className="admin-panel student-detail-panel student-detail-modal"><StudentScheduleHistory studentId="61-00001"/></section></div></AuthProvider>);`;
const server=await createServer({logLevel:'error',plugins:[{name:'local-history-review',configureServer(s){s.middlewares.use('/__local-review',async(q,r)=>{r.setHeader('Content-Type','text/html');r.end(await s.transformIndexHtml('/__local-review','<div id="root"></div><script type="module" src="/__local-history.jsx"></script>'))})},resolveId(id){if(id==='/__local-history.jsx')return id},load(id){if(id==='/__local-history.jsx')return fixture}}],server:{host:'127.0.0.1',port:0}});await server.listen();let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();page.setDefaultTimeout(5000);let query;let empty=false;const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://fonts.googleapis.com/**',r=>r.fulfill({contentType:'text/css',body:''}));
 await page.route('http://localhost:5000/api/**',r=>{const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});query=new URL(r.request().url()).searchParams;return r.fulfill({headers,json:{entries:empty?[]:[entry],count:empty?0:1}})});
 await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__local-review`);
 await page.getByRole('button',{name:'Export CSV',exact:true}).waitFor();await page.getByText('Dr. Sara Advisor',{exact:true}).waitFor();
 assert(await page.locator('.coordinator-table-scroll').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'No local horizontal scroll');
 assert(!await page.getByRole('button',{name:'Apply filters',exact:true}).isVisible());
 await page.getByText('Search and filters',{exact:true}).click();await page.getByRole('button',{name:'Search history',exact:true}).click();
 const search=page.getByPlaceholder('Staff name or GUC email');await search.fill('Sara');await page.getByRole('button',{name:'Apply filters',exact:true}).click();await page.getByText('Dr. Sara Advisor',{exact:true}).waitFor();assert.equal(query.get('search'),'Sara');
 await page.getByText('Search and filters',{exact:true}).click();assert(!await search.isVisible());await page.getByText('Search and filters',{exact:true}).click();assert.equal(await search.inputValue(),'Sara');
 const downloadEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Export CSV',exact:true}).click();const download=await downloadEvent;assert.equal(download.suggestedFilename(),'schedule-history-61-00001.csv');const csv=await fs.readFile(await download.path(),'utf8');assert(csv.includes('sara.advisor@guc.edu.eg'));assert(csv.includes('Winter 2026/2027'));assert(csv.includes("'=1+1"));
 await page.setViewportSize({width:390,height:844});assert(await page.locator('.coordinator-table-scroll').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'No mobile local horizontal scroll');assert(await page.getByRole('button',{name:'Export CSV',exact:true}).isVisible());
 empty=true;await page.getByRole('button',{name:'Clear filters',exact:true}).click();await page.getByText("This student's schedule has not been processed or reopened yet.",{exact:true}).waitFor();assert(await page.getByRole('button',{name:'Export CSV',exact:true}).isDisabled());assert.deepEqual(errors,[]);
 for(const role of ['ADMINISTRATOR','COORDINATOR'])for(const width of [1440,390]){
  empty=false;await page.setViewportSize({width,height:1000});
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__local-review?role=${role}`);
  await page.getByText('Dr. Sara Advisor',{exact:true}).waitFor();
  const summary=page.getByText('Search and filters',{exact:true}), exp=page.getByRole('button',{name:'Export CSV',exact:true});
  await page.mouse.move(0,0);await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
  const a=await summary.boundingBox(),b=await exp.boundingBox();assert(Math.abs(a.y-b.y)<1,role+' controls aligned '+JSON.stringify({a,b}));assert(Math.abs(a.height-b.height)<1,role+' controls equal height');
  await summary.click();const opened=await summary.boundingBox(),exported=await exp.boundingBox();assert(Math.abs(opened.y-exported.y)<1,'Expanded controls aligned');
  assert(await page.locator('.coordinator-table-scroll').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 }
 console.log('PASS: administrator/coordinator student-details modal controls aligned, equal height, collapsed/expanded at desktop/mobile widths.');
 console.log('PASS: collapsed controls, staff query, collapse/reopen preservation, real CSV download/escaping, mobile controls, empty export disabled; no runtime errors.');
}finally{await browser?.close();await server.close();}
