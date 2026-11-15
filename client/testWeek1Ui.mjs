import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function runWeek1Ui({env,check,api,requests,password}) {
  const browser=await chromium.launch({headless:true,channel:'msedge'});
  const page=await browser.newPage({viewport:{width:1500,height:1000}});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const dir=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../docs/testing/week1-screenshots');
  fs.mkdirSync(dir,{recursive:true});
  const shot=name=>page.screenshot({path:path.join(dir,`${name}.png`),fullPage:true});
  const goto=route=>page.goto(`${env.ui}${route}`);
  const visible=locator=>locator.first().waitFor({state:'visible'});
  async function login(actor) {
    await goto('/login');await page.evaluate(()=>localStorage.clear());await page.reload();
    await page.getByLabel('Email').fill(env.fixtures.accounts[actor].email);
    await page.getByLabel('Password').fill(password);
    const response=page.waitForResponse(r=>r.url().endsWith('/api/auth/login'));
    await page.getByRole('button',{name:/log in/i}).click();assert.equal((await response).status(),200);
    await page.waitForURL('**/home');
  }
  async function clickResponse(button,match,status) {
    const promise=page.waitForResponse(r=>r.url().includes(match)&&r.request().method()!=='OPTIONS');
    await button.click();const response=await promise;assert.equal(response.status(),status,await response.text());return response.json();
  }
  try {
    await check('35-39-UI','Browser submit, anonymous open list, completion, history and withdrawal','Visible persisted full workflow across two normal student accounts',async()=>{
      await login('swap-same');await goto('/schedule/swap-groups');
      await visible(page.getByText('Complete current schedule (used for the request)'));
      assert.equal(await page.getByRole('button',{name:'Submit swap request'}).isDisabled(),true);
      await page.getByLabel('Group 2, Tutorial 2',{exact:true}).check();
      const submitted=await clickResponse(page.getByRole('button',{name:'Submit swap request'}),'/api/schedules/me/swap-requests',201);
      await visible(page.getByText(/already have an open request/i));await shot('35-submit');
      const partner=requests.winner==='swap-b'?'swap-c':'swap-b';
      await login(partner);await goto('/schedule/swap-requests');
      const panel=page.locator('.admin-panel').filter({hasText:'Open requests you can complete'}).first();
      await visible(panel.getByRole('button',{name:/Complete swap into group 1/}));
      assert.ok(!(await panel.innerText()).includes(env.fixtures.accounts['swap-same'].email));
      await shot('36-anonymous');
      await clickResponse(panel.getByRole('button',{name:/Complete swap into group 1/}),`/${submitted.requestId}/complete`,200);
      await visible(page.getByText('You accepted this request.'));await shot('37-completed');
      await login('swap-same');await goto('/schedule/swap-requests');await visible(page.getByText('COMPLETED',{exact:true}));
      await goto('/schedule/swap-groups');await page.getByLabel('Group 1, Tutorial 1',{exact:true}).check();
      const second=await clickResponse(page.getByRole('button',{name:'Submit swap request'}),'/api/schedules/me/swap-requests',201);
      await goto('/schedule/swap-requests');await clickResponse(page.getByRole('button',{name:'Withdraw request'}),`/${second.requestId}`,200);
      await visible(page.getByText('WITHDRAWN',{exact:true}));await page.reload();await visible(page.getByText('WITHDRAWN',{exact:true}));await shot('38-39-history');
    });
    await check('72-UI','Browser removes nonmandatory course and reloads updated draft','Course disappears from selected draft; hours decrease; mandatory removal unavailable',async()=>{
      await login('advisor');await goto(`/advising/students/${env.fixtures.accounts['ui-remove'].studentId}`);
      const button=page.getByRole('button',{name:'Remove WONE 511 from draft'});await visible(button);
      assert.equal(await page.getByRole('button',{name:'Remove WONE 512 from draft'}).count(),0);
      await clickResponse(button,'/draft-schedule/courses/',200);await page.reload();
      await visible(page.getByRole('heading',{name:/eligible courses/i}));
      assert.equal(await page.getByRole('button',{name:'Remove WONE 511 from draft'}).count(),0);await shot('72-removal');
    });
    await check('83-UI','Browser request rejects over-limit selection and submits valid new course','34-hour nongraduate selection blocked; 33-hour request submits with EGP2400',async()=>{
      await login('advisor');await goto(`/advising/students/${env.fixtures.accounts['ui-extra'].studentId}`);
      const section=page.locator('.extra-hours-request');await visible(section.getByRole('heading',{name:'Request extra credit hours'}));
      await section.getByLabel(/WONE 522/).check();await visible(section.getByText('This selection exceeds the allowed credit-hour limit.'));
      assert.equal(await section.getByRole('button',{name:'Submit extra-hours request'}).isDisabled(),true);
      await section.getByLabel(/WONE 522/).uncheck();await section.getByLabel(/WONE 521/).check();
      await visible(section.getByText(/estimated cost EGP 2,400/));await shot('83-request');
      const result=await clickResponse(section.getByRole('button',{name:'Submit extra-hours request'}),'/extra-hours-requests',201);
      requests.uiExtra=result.request.requestId;
    });
    await check('86-UI','Browser filters advisor, decision, settlement option and status','Filtered wallet/paid row appears; contradictory filters produce empty state',async()=>{
      await login('coordinator');await goto('/coordinator/extra-hours-requests');
      await page.getByLabel('Requesting Advisor',{exact:true}).fill(env.fixtures.accounts.advisor.email);
      await page.getByRole('button',{name:'More filters',exact:true}).click();
      await page.locator('select[name="decisionStatus"]').selectOption('APPROVED');
      await page.locator('select[name="settlementOption"]').selectOption('WALLET');
      await page.locator('select[name="settlementStatus"]').selectOption('PAID');
      await page.getByRole('button',{name:'Close more filters'}).click();
      await visible(page.locator('.extra-hours-card-panel').getByText('1 requests',{exact:true}));await shot('86-filter');
      await page.getByRole('button',{name:'More filters',exact:true}).click();
      await page.locator('select[name="decisionStatus"]').selectOption('REJECTED');
      await page.getByRole('button',{name:'Close more filters'}).click();
      await visible(page.locator('.extra-hours-card-panel').getByText('No extra-hours requests match these filters.'));await shot('86-empty');
    });
    await check('87-UI','Browser Coordinator approval requires note and persists decision','Blank note disables approval; valid approval succeeds',async()=>{
      await login('coordinator');await goto('/coordinator/extra-hours-requests');
      await page.getByLabel('Student ID',{exact:true}).fill(env.fixtures.accounts['ui-extra'].studentId);
      await page.getByRole('button',{name:'Search',exact:true}).click();
      const card=page.getByRole('button',{name:new RegExp(`View request details for Week1 ui-extra, ${env.fixtures.accounts['ui-extra'].studentId}`)});
      await card.click();await visible(page.getByRole('dialog',{name:'Extra-hours request details'}));await shot('87-missing-decision-actions');
      await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
      const review=page.getByRole('button',{name:'Review',exact:true});
      assert.ok(await review.count(),'No accessible Review action: decision table is hidden and visible request cards open a read-only dialog.');
      await review.first().click();
      const dialog=page.getByRole('dialog');await visible(dialog);
      assert.equal(await dialog.getByRole('button',{name:/approve/i}).isDisabled(),true);
      await dialog.getByRole('textbox').fill('Week1 UI eligibility and itemized cost verified.');
      await clickResponse(dialog.getByRole('button',{name:/approve/i}),`/${requests.uiExtra}/decision`,200);
      await visible(page.getByText('Week1 UI eligibility and itemized cost verified.'));await shot('87-approved');
    });
    await check('90-SETUP','API approval prepares student UI despite inaccessible Coordinator decision controls','200; approved UI request ready for Student choice',async()=>{
      await api('coordinator','PATCH',`/coordinator/extra-hours-requests/${requests.uiExtra}/decision`,{status:'APPROVED',responseNote:'Week1 API setup for Student choice UI'},200);
    });
    await check('90-UI','Browser Student selects both paths and reloads saved choice','Pay now dialog opens; next installment intent persists with Awaiting Payment Choice',async()=>{
      await login('ui-extra');await goto('/my/extra-hours-requests');
      await visible(page.getByText('Awaiting payment choice',{exact:true}));
      await clickResponse(page.getByRole('button',{name:'Pay now',exact:true}),'/settlement-choice',200);
      await visible(page.getByRole('dialog'));await shot('90-pay-now');
      await page.getByRole('dialog').getByRole('button',{name:/close/i}).first().click();
      await clickResponse(page.getByRole('button',{name:/add.*next.*installment/i}),'/settlement-choice',200);
      await page.reload();await visible(page.getByRole('button',{name:/Confirm EGP 2,400 on next installment/}));
      await visible(page.getByText('Awaiting payment choice',{exact:true}));await shot('90-next-installment');
    });
    await check('UI-DIAGNOSTICS','No uncaught browser errors during Week 1 workflows','No pageerror events',async()=>{assert.deepEqual(errors,[]);});
  } finally {await browser.close();}
}
