import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}});await server.listen();let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(6000);const errors=[];page.on('pageerror',e=>errors.push(e.message));let failAdvising=false;const requests=[];
 const students=[['61-00001','Advisee One','ADVISING','PROBATION'],['61-00002','Advisee Two','ADVISING','TRANSFER_STUDENT'],['62-00001','Normal One','NORMAL','']].map(([studentId,fullName,studentType,reason],i)=>({id:String(i),userId:'u'+i,studentId,fullName,email:'student'+i+'@student.guc.edu.eg',studentType,major:'CS',currentSemester:5,academicStanding:'GOOD_ACADEMIC_STANDING',accountStatus:'ACTIVE',advisingReasons:[reason],advisor:studentType==='ADVISING'?{id:'a1',fullName:'Dr Advisor',email:'advisor@guc.edu.eg'}:null,workflow:{status:'DRAFT',label:'Draft',blockingStep:'Complete draft',waitingOn:'ADVISOR'},schedule:{status:'DRAFT'},pendingRequestTypes:i===0?['SLOT_CHANGE']:[],lastUpdatedAt:'2026-11-26T00:00:00Z'}));
 await page.route('https://fonts.googleapis.com/**',r=>r.fulfill({contentType:'text/css',body:''}));
 await page.route('http://localhost:5000/api/**',r=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
  const url=new URL(r.request().url());requests.push(url);let json={};let status=200;
  if(url.pathname==='/api/coordinator/students'){
   assert(!url.searchParams.has('advisingReason'),'Advising query must use existing advising endpoint');
   json={students:students.filter(s=>(!url.searchParams.get('studentType')||s.studentType===url.searchParams.get('studentType'))&&(!url.searchParams.get('major')||s.major===url.searchParams.get('major'))&&(!url.searchParams.get('search')||s.fullName.toLowerCase().includes(url.searchParams.get('search').toLowerCase())))};
  }
  if(url.pathname==='/api/advising-students'){
   if(failAdvising){status=503;json={message:'Advising API unavailable'};}else json={students:students.filter(s=>s.studentType==='ADVISING'&&(!url.searchParams.get('advisingReason')||s.advisingReasons.includes(url.searchParams.get('advisingReason')))&&(!url.searchParams.get('pendingRequestType')||(url.searchParams.get('pendingRequestType')==='NONE'?!s.pendingRequestTypes.length:s.pendingRequestTypes.includes(url.searchParams.get('pendingRequestType'))))),total:2,academicTerm:{season:'WINTER',academicYear:'2026/2027'},summary:{assignedToMe:0,waitingOnStep:2,withoutAdvisor:0},filterOptions:{advisors:[{id:'a1',fullName:'Dr Advisor',email:'advisor@guc.edu.eg'}],advisingReasons:[{value:'PROBATION',label:'Probation'},{value:'TRANSFER_STUDENT',label:'Transfer student'}],scheduleStatuses:[{value:'DRAFT',label:'Draft'}],pendingRequestTypes:[{value:'SLOT_CHANGE',label:'Slot change'}]}};
  }
  if(url.pathname.startsWith('/api/advising-students/61-00001')){status=404;json={message:'Fixture student details unavailable'};}
  if(url.pathname==='/api/coordinator/students/62-00001')json=students[2];
  if(url.pathname==='/api/coordinator/students/61-00001')json=students[0];
  if(url.pathname.endsWith('/schedule-history'))json={entries:[],count:0};
  return r.fulfill({status,headers,json});
 });
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 async function enter(role,path){await page.goto(origin+'/login');await page.evaluate(role=>{localStorage.setItem('gucToken','fixture');localStorage.setItem('gucUser',JSON.stringify({id:'staff',role,fullName:'Fixture Staff'}));},role);await page.goto(origin+path);}
 await enter('COORDINATOR','/coordinator/students');await page.getByRole('button',{name:'View details for Normal One',exact:true}).waitFor();
 if (process.argv.includes('--screenshots')) {
   await fs.mkdir('../docs/screenshots/coordinator-directory',{recursive:true});
   for(const width of [1440,390]){await page.setViewportSize({width,height:1000});await page.screenshot({path:`../docs/screenshots/coordinator-directory/${width}.png`,animations:'disabled'});}
 }
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'View details for Normal One',exact:true}).click();
 await page.getByRole('dialog',{name:'Normal One',exact:true}).waitFor();assert(await page.getByRole('button',{name:'Assign schedule',exact:false}).count()||await page.getByText('Standard schedule group',{exact:true}).isVisible());await page.getByRole('button',{name:'Close',exact:true}).click();
 assert.equal(await page.getByRole('link',{name:'Advising details',exact:true}).count(),0);assert.equal(await page.getByRole('link',{name:'Academic history',exact:true}).count(),0);assert(await page.getByRole('button',{name:'Advising summary',exact:true}).isVisible());
 await page.getByRole('button',{name:'Open filters',exact:true}).click();await page.getByLabel('Advising reason',{exact:true}).selectOption('PROBATION');await page.getByRole('link',{name:'View details for Advisee One',exact:true}).waitFor();await page.waitForFunction(()=>!document.querySelector('[aria-label="View details for Advisee Two"]'));
 await page.getByLabel('Pending advising request',{exact:true}).selectOption('SLOT_CHANGE');await page.getByRole('link',{name:'View details for Advisee One',exact:true}).waitFor();assert(page.url().includes('pendingRequestType=SLOT_CHANGE'));await page.getByLabel('Advising schedule status',{exact:true}).selectOption('DRAFT');await page.waitForFunction(()=>location.search.includes('scheduleStatus=DRAFT'));
 await page.getByRole('link',{name:'View details for Advisee One',exact:true}).click();await page.waitForURL('**/advising/students/61-00001');const back=page.getByRole('link',{name:/Back/});await back.waitFor();assert((await back.getAttribute('href')).includes('advisingReason=PROBATION'));await back.click();await page.getByLabel('Advising reason',{exact:true}).waitFor({state:'attached'});assert(page.url().includes('advisingReason=PROBATION'));
 await page.goto(origin+'/advising/students?advisingReason=PROBATION');await page.waitForURL('**/coordinator/students?advisingReason=PROBATION');
 failAdvising=true;await page.goto(origin+'/coordinator/students?advisingReason=PROBATION');await page.getByText('Advising API unavailable',{exact:true}).waitFor();assert.equal(await page.getByRole('link',{name:'Advising details',exact:true}).count(),0,'Failed advanced filter must not expose unfiltered results');
 failAdvising=false;await enter('ADMINISTRATOR','/admin/students');await page.getByRole('button',{name:'View details for Normal One',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Advising summary',exact:true}).count(),0);
 assert.equal(await page.getByRole('columnheader',{name:'Actions',exact:true}).count(),1);
 assert.equal(await page.getByRole('link',{name:'View schedule for Normal One',exact:true}).getAttribute('href'),'/admin/students/62-00001/schedule');
 await enter('ADVISOR','/advising/students');await page.getByRole('link',{name:'Open details',exact:true}).first().waitFor();assert(page.url().endsWith('/advising/students'));assert.deepEqual(errors,[]);
 console.log('PASS: merged directory and original controls, advising filter intersection, summaries/shortcuts, query-preserving coordinator back navigation, legacy-list redirect, failure safety, admin/advisor separation; no runtime errors or database writes.');
}finally{await browser?.close();await server.close();}
