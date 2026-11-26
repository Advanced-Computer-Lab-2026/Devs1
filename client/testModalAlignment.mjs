import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0}});await server.listen();let browser;
const classes=['extra-hours-decision-dialog','extra-hours-pay-window','extra-hours-payment-result','advising-course-slots-dialog','extra-hours-request-dialog','financial-adjustment-dialog','graduation-plan-preview-dialog','graduation-editor-exam-dialog','slot-comparison-dialog','template-update-dialog','preferences-policy-dialog','swap-dialog','modal-content'];
try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();
 await page.route('https://fonts.googleapis.com/**',r=>r.fulfill({contentType:'text/css',body:''}));
 await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/login`);
 await page.evaluate(()=>document.documentElement.dataset.theme='light');
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  await page.setViewportSize(viewport);
  for(const cls of classes){
   const state=await page.evaluate(cls=>{
    const dialog=document.createElement('dialog');dialog.className=cls;
    dialog.innerHTML='<h2 class="panel-title">Request details</h2><p class="admin-hint">Review the existing request information.</p><label>Decision note<input value="Existing note"></label><p><button class="primary-button action-text-button">Save changes</button></p>';
    document.body.append(dialog);dialog.showModal();
    const cs=getComputedStyle(dialog),heading=getComputedStyle(dialog.querySelector('h2'));
    const result={radius:cs.borderRadius,font:cs.fontFamily,bg:cs.backgroundColor,title:heading.fontSize,width:dialog.getBoundingClientRect().width};
    dialog.remove();return result;
   },cls);
   assert.equal(state.radius,'18px',cls);assert(state.font.includes('DM Sans'),cls);assert.equal(state.title,'22px',cls);
   assert(state.width<=viewport.width,`${cls} fits viewport`);
  }
 }
 console.log('PASS: 13 modal surface families: consistent radius/font/title and viewport fit at desktop and phone widths.');
 fs.mkdirSync('../docs/screenshots',{recursive:true});
 await page.evaluate(()=>{const d=document.createElement('dialog');d.className='financial-adjustment-dialog';d.innerHTML='<h2 id="financial-adjustment-title">Refund paid charge</h2><p>Review the charge before confirming the refund.</p><label>Reason<textarea>Correction requested by the student.</textarea></label><p><button class="primary-button action-text-button">Refund to wallet</button></p>';document.body.append(d);d.showModal();});
 await page.screenshot({path:'../docs/screenshots/modal-alignment-mobile.png'});
}finally{await browser?.close();await server.close();}
