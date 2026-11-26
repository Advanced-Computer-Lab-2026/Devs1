import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}});
await server.listen();let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage();page.setDefaultTimeout(6000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{localStorage.setItem('gucToken','fixture');if(!localStorage.getItem('gucUser'))localStorage.setItem('gucUser',JSON.stringify({role:'ADVISOR',fullName:'Test Advisor'}));});
 await page.route('https://fonts.googleapis.com/**',r=>r.fulfill({contentType:'text/css',body:''}));
 let fail=false;
 await page.route('http://localhost:5000/api/**',r=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};
  const method=r.request().method(),url=new URL(r.request().url()),p=url.pathname;
  if(method==='OPTIONS')return r.fulfill({status:204,headers});
  if(['PUT','POST'].includes(method))return r.fulfill({status:fail?503:200,headers,json:fail?{message:'Please retry saving'}:{message:'Saved',id:'p1',status:'SUBMITTED'}});
  let json={};
  if(p.endsWith('/s1/graduation-plan'))json={student:{fullName:'Test Student'},plan:null,remainingCourses:[],terms:[],approvedExitExams:[]};
  if(p.endsWith('/graduation-plans'))json={students:[],submitted:[]};
  if(p==='/api/financial-records/f1')json={id:'f1',amount:100,availableActions:['REFUND'],student:{fullName:'Test Student',studentId:'61-00001'},extraHoursRequest:{},adjustmentHistory:[]};
  if(p==='/api/financial-records')json={records:[],pagination:{page:1,pageSize:10,total:0,totalPages:1}};
  return r.fulfill({headers,json});
 });
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 for(const label of ['Save draft','Submit plan']){
  await page.goto(origin+'/advising/students/s1/graduation-plan');
  await page.getByRole('button',{name:label,exact:true}).click();
  await page.waitForURL('**/advising/graduation-plans');
  assert(await page.locator('main').isVisible());
 }
 console.log('PASS Advisor: draft save and submit leave editor; plans list remains accessible');
 await page.evaluate(()=>localStorage.setItem('gucUser',JSON.stringify({role:'COORDINATOR',fullName:'Test Coordinator'})));
 await page.goto(origin+'/financial-records/f1?status=SETTLED');
 await page.locator('.financial-adjustment-open').click();
 await page.getByLabel('Reason',{exact:true}).fill('Correction requested');
 fail=true;await page.getByRole('button',{name:'Refund to wallet',exact:true}).click();
 await page.getByText('Please retry saving',{exact:true}).waitFor();
 assert(page.url().includes('/financial-records/f1'));
 assert.equal(await page.getByLabel('Reason',{exact:true}).inputValue(),'Correction requested');
 fail=false;await page.getByRole('button',{name:'Refund to wallet',exact:true}).click();
 await page.waitForURL('**/financial-records?status=SETTLED');
 await page.getByRole('heading',{name:'Extra-hours Financial Records',exact:true}).waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS Coordinator: failed refund retains dialog/input; successful refund returns to filtered list; no runtime errors');
}finally{await browser?.close();await server.close();}
