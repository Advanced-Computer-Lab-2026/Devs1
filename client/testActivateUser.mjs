import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}});await server.listen();let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();let active=false,patches=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://fonts.googleapis.com/**',r=>r.fulfill({body:''}));
 await page.route('http://localhost:5000/api/**',r=>{const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,PATCH,OPTIONS'};if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});const url=new URL(r.request().url());let json={notifications:[]};if(url.pathname.endsWith('/users/lookup')){assert.equal(url.searchParams.get('email'),'fixture@guc.edu.eg');assert(!url.searchParams.has('username'));}if(url.pathname.endsWith('/users/lookup'))json={user:{_id:'fixture',username:'fixture',fullName:'Fixture User',email:'fixture@guc.edu.eg',role:'ADVISOR',accountStatus:active?'ACTIVE':'INACTIVE'}};if(r.request().method()==='PATCH'){patches++;active=JSON.parse(r.request().postData()).accountStatus==='ACTIVE';}return r.fulfill({headers,json});});
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;await page.goto(origin+'/login');await page.evaluate(()=>{localStorage.setItem('gucToken','fixture');localStorage.setItem('gucUser',JSON.stringify({id:'admin',role:'ADMINISTRATOR',fullName:'Fixture Admin'}));});await page.goto(origin+'/home');
 await page.getByRole('button',{name:'Activate / deactivate user Find an account by GUC email',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.waitFor();assert(await dialog.getByRole('button',{name:'Find user',exact:true}).isDisabled());
 await page.getByLabel('GUC email',{exact:true}).fill('fixture@guc.edu.eg');await dialog.getByRole('button',{name:'Find user',exact:true}).click();await dialog.getByText('Fixture User',{exact:true}).waitFor();await page.getByLabel('GUC email',{exact:true}).fill('changed@guc.edu.eg');assert.equal(await dialog.getByText('Fixture User',{exact:true}).count(),0);
 await page.getByLabel('GUC email',{exact:true}).fill('fixture@guc.edu.eg');await dialog.getByRole('button',{name:'Find user',exact:true}).click();await dialog.getByRole('button',{name:'Activate user',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(patches,1);
 await page.getByRole('button',{name:'Activate / deactivate user Find an account by GUC email',exact:true}).click();await page.getByLabel('GUC email',{exact:true}).fill('fixture@guc.edu.eg');await dialog.getByRole('button',{name:'Find user',exact:true}).click();await dialog.getByText('Deactivating this account prevents login.',{exact:false}).waitFor();assert(await dialog.getByRole('button',{name:'Deactivate user',exact:true}).isEnabled());
 for(const width of [1440,390]){await page.setViewportSize({width,height:900});const box=await dialog.boundingBox();assert(box.x>=0&&box.x+box.width<=width);}
 await dialog.getByRole('button',{name:'Deactivate user',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(patches,2);assert.equal(active,false);
 await page.getByRole('button',{name:'Activate / deactivate user Find an account by GUC email',exact:true}).click();
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.deepEqual(errors,[]);console.log('PASS: lookup, preview reset, activation/close, deactivation, Escape, desktop/mobile containment; API fixtures only.');
}finally{await browser?.close();await server.close();}

