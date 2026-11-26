import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}});await server.listen();let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();page.setDefaultTimeout(7000);const errors=[];page.on('pageerror',e=>errors.push(e.message));let fail=true,mutations=0;
 const student={studentId:'61-00001',fullName:'Fixture Student',email:'fixture@student.guc.edu.eg',studentType:'ADVISING',accountStatus:'INACTIVE',major:'CS',faculty:'MET',currentSemester:5,gpa:2.5,academicStanding:'GOOD_ACADEMIC_STANDING',enrollmentStatus:'ACTIVE',advisor:null,lastUpdatedAt:null,schedule:null,advisingReasons:[],pendingRequests:[],workflow:{status:'DRAFT',label:'Draft',blockingStep:'Complete draft'}};
 await page.route('https://fonts.googleapis.com/**',r=>r.fulfill({body:''}));
 await page.route('http://localhost:5000/api/**',r=>{
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,PUT,OPTIONS'};if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});const path=new URL(r.request().url()).pathname;let json={},status=200;
 if(path==='/api/advising-students/61-00001')json={student,academicTerm:null,labels:{advisingReasons:{}},bachelorProject:null};
 else if(path==='/api/coordinator/students/61-00001')json=student;
 else if(path.endsWith('/schedule-history'))json={entries:[],count:0};
 else if(path.endsWith('/advisor-assignment')&&r.request().method()==='PUT'){mutations++;assert.equal(JSON.parse(r.request().postData()).email,'advisor@guc.edu.eg');if(fail){status=400;json={message:'Advisor not found.'};}else {student.advisor={id:'a1',fullName:'Fixture Advisor',email:'advisor@guc.edu.eg'};json={advisor:student.advisor};}}
 else {status=503;json={message:'Fixture data unavailable'};}
 return r.fulfill({status,headers,json});});
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;await page.goto(origin+'/login');await page.evaluate(()=>{localStorage.setItem('gucToken','fixture');localStorage.setItem('gucUser',JSON.stringify({id:'staff',role:'COORDINATOR',fullName:'Fixture Coordinator'}));});await page.goto(origin+'/advising/students/61-00001');
 await page.getByRole('heading',{name:'Student information and management',exact:true}).waitFor();await page.getByText('Inactive',{exact:true}).waitFor();await page.getByRole('heading',{name:'Schedule history',exact:false}).waitFor();
 await page.getByLabel('Advisor GUC email',{exact:true}).fill('advisor@guc.edu.eg');await page.getByRole('button',{name:'Assign advisor',exact:true}).click();await page.getByText('Advisor not found.',{exact:true}).waitFor();assert.equal(await page.getByLabel('Advisor GUC email').inputValue(),'advisor@guc.edu.eg');fail=false;
 await page.getByRole('button',{name:'Assign advisor',exact:true}).click();await page.getByRole('button',{name:'Reassign advisor',exact:true}).waitFor();assert.equal(mutations,2);await page.getByRole('region',{name:'Student profile',exact:true}).getByText('Fixture Advisor',{exact:true}).waitFor();await page.getByText('Current advisor: Fixture Advisor · advisor@guc.edu.eg',{exact:true}).waitFor();assert.equal(await page.getByRole('dialog').count(),0);assert.deepEqual(errors,[]);
 console.log('PASS: direct full page, account status, local history, assignment failure/retry, assignment updates both page sections; no live writes.');
}finally{await browser?.close();await server.close();}
