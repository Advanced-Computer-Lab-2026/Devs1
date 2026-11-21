import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
let browser;
try {
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    if(!localStorage.getItem('gucToken')) {
      localStorage.setItem('gucToken','test');
      localStorage.setItem('gucUser',JSON.stringify({id:'test',role:'STUDENT',studentType:'ADVISING'}));
    }
  });
  let mode='normal';
  let posts=[];
  const fixture={studentName:'Test Student',studentGucId:'61-10002',academicTerm:{season:'WINTER',academicYear:'2026/2027'},advisingDeadline:'2027-01-15T12:00:00Z',isDeadlineOpen:true,note:'Work commitments on Thursdays.',preferences:[
    {type:'PREFERRED_DAY',value:'SUNDAY',priority:1},
    {type:'PREFERRED_TIME_RANGE',value:{start:'08:30',end:'13:30'},priority:2},
    {type:'PREFERRED_GROUP',value:{courseCode:'MATH 401',componentType:'LECTURE',groupNumber:2},priority:3},
  ]};
  await page.route('http://localhost:5000/api/**',route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(mode==='error')return route.fulfill({status:500,headers,json:{message:'Preferences unavailable'}});
    if(route.request().method()==='POST') {
      const body=route.request().postDataJSON();posts.push(body);
      if(mode==='save-error')return route.fulfill({status:500,headers,json:{message:'Unable to save preferences'}});
      return route.fulfill({headers,json:{...fixture,...body,lastSubmittedAt:'2026-11-22T10:00:00Z'}});
    }
    return route.fulfill({headers,json:{...fixture,isDeadlineOpen:mode!=='locked',preferences:mode==='empty'?[]:fixture.preferences}});
  });
  const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
  const url=`${origin}/my/scheduling-preferences`;
  for(const [width,height] of [[1440,900],[1280,720],[768,900],[390,844],[320,568]]) {
    await page.setViewportSize({width,height});await page.goto(url);
    await page.locator('.pref-card-row').first().waitFor();
    const metrics=await page.evaluate(()=>({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight}));
    assert(metrics.width<=width && metrics.height<=height,JSON.stringify({width,height,metrics}));
    assert.equal(await page.getByRole('button',{name:'Save preferences',exact:true}).count(),1);
    assert.equal(await page.locator('.pref-card-row').count(),3);
    const summary=page.getByRole('button',{name:'Summary',exact:true});
    await summary.click();
    assert.equal(await summary.getAttribute('aria-expanded'),'false');
    await page.waitForFunction(()=>document.querySelector('#preferences-summary').getBoundingClientRect().height<1);
    await summary.click();
    await page.waitForFunction(()=>document.querySelector('#preferences-summary').getBoundingClientRect().height>70);
    if(width>1000) {
      const title=await page.locator('#preferences-page-title').boundingBox();
      const heading=await page.locator('.preferences-page-heading').boundingBox();
      assert(Math.abs(title.x+title.width/2-heading.x-heading.width/2)<2,'Page title must be centered');
    }
    const policy=page.getByRole('button',{name:'Advisory policy and guarantee rules',exact:true});
    await policy.click();
    await page.getByRole('dialog').waitFor();
    await page.getByRole('dialog').getByText('Preferences are not guaranteed',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.equal(await policy.evaluate(el=>el===document.activeElement),true);
    await page.getByRole('button',{name:'Save preferences',exact:true}).focus();
    await page.locator('#preferences-save-tooltip').waitFor({state:'visible'});
    if(process.argv.includes('--screenshots') && [1440,390].includes(width))await page.screenshot({path:`../.tmp-preferences-${width}.png`});
    console.log(`PASS ${width}x${height}: contained scrolling, curved header, editable day/time/group cards`);
  }
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('button',{name:'+ Add preference',exact:true}).click();
  assert.equal(await page.locator('.pref-card-row').count(),4);
  await page.locator('#pref-val-3').selectOption('THURSDAY');
  await page.getByRole('button',{name:'Move preference 4 up',exact:true}).click();
  const animated=await page.locator('.pref-card-row').evaluateAll(async rows=>{
    const animations=rows.flatMap(row=>row.getAnimations());
    const count=animations.length;
    await Promise.all(animations.map(animation=>animation.finished));
    return count;
  });
  assert.equal(animated,2,'Both swapping rows must animate');
  assert.equal(await page.locator('#pref-val-2').inputValue(),'THURSDAY');
  await page.getByRole('button',{name:'Remove preference 4',exact:true}).click();
  await page.getByRole('textbox',{name:'Optional Note to Advisor',exact:true}).fill('Updated advisor note');
  await page.getByRole('button',{name:'Save preferences',exact:true}).click();
  await page.getByText('Preferences saved',{exact:true}).waitFor();
  assert.equal(posts.length,1);assert.equal(posts[0].note,'Updated advisor note');
  assert.deepEqual(posts[0].preferences.map(p=>p.priority),[1,2,3]);
  assert(posts[0].preferences.every(p=>!('_uiKey' in p)),'Animation keys must stay out of the API payload');
  await page.getByRole('button',{name:'Move preference 3 up',exact:true}).click();
  assert.equal(await page.locator('#pref-val-1').inputValue(),'THURSDAY','Reordering must still work after saving');
  mode='save-error';await page.getByRole('button',{name:'Save preferences',exact:true}).click();
  await page.getByText('Unable to save preferences',{exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Optional Note to Advisor',exact:true}).inputValue(),'Updated advisor note');
  console.log('PASS add, reorder, remove, save payload and failed-save input preservation');
  for(mode of ['empty','locked','error']) {
    await page.goto(url);
    if(mode==='empty')await page.getByText('No scheduling preferences added yet.',{exact:false}).waitFor();
    if(mode==='locked') {
      await page.getByText('Advising deadline has passed.',{exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Save preferences',exact:true}).count(),0);
      assert.equal(await page.locator('#pref-type-0').isDisabled(),true);
    }
    if(mode==='error')await page.getByText('Preferences unavailable',{exact:true}).waitFor();
    console.log(`PASS ${mode} state`);
  }
  mode='normal';
  await page.evaluate(()=>localStorage.setItem('gucUser',JSON.stringify({id:'advisor',role:'ADVISOR'})));
  await page.goto(`${origin}/advising/students/student1/scheduling-preferences`);
  await page.locator('.pref-card-row').first().waitFor();
  assert.equal(await page.getByRole('button',{name:'Save preferences',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'+ Add preference',exact:true}).count(),0);
  assert.equal(await page.locator('#pref-type-0').isDisabled(),true);
  assert.equal(await page.getByRole('link',{name:'Advising details'}).getAttribute('href'),'/advising/students/student1');
  assert.deepEqual(errors,[]);
  console.log('PASS advisor read-only view and no runtime errors');
} finally {await browser?.close();await server.close();}
