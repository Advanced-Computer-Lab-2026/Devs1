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
    const preferences=mode==='empty'
      ? []
      : mode==='custom-times'
        ? [
            {type:'PREFERRED_TIME_RANGE',value:{day:'TUESDAY',start:'13:42',end:'15:07'},priority:1},
          ]
        : fixture.preferences;
    return route.fulfill({headers,json:{...fixture,isDeadlineOpen:mode!=='locked',preferences}});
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

  // Whole-time From/To single-select verification (PREFERRED_TIME_RANGE & AVOIDED_TIME_RANGE)
  mode='normal';
  posts=[];
  await page.goto(url);
  await page.locator('.pref-card-row').first().waitFor();
  const timeCard=page.locator('.pref-card-row').nth(1);
  assert.equal(await timeCard.locator('.time-input-12').count(),0,'TimeInput split dropdowns must not be rendered');
  assert.equal(await timeCard.locator('.time-range-fields select').count(),3,'Expected From, To, and Preset selects only');
  const fromSelect=page.getByRole('combobox',{name:'Preference 2 preferred start time',exact:true});
  const toSelect=page.getByRole('combobox',{name:'Preference 2 preferred end time',exact:true});
  const presetSelect=page.getByRole('combobox',{name:'Preference 2 preset time slots',exact:true});
  assert.equal(await fromSelect.inputValue(),'08:30');
  assert.equal(await toSelect.inputValue(),'13:30');
  assert.equal(await presetSelect.inputValue(),'');
  const fromOptions=await fromSelect.locator('option').allTextContents();
  const toOptions=await toSelect.locator('option').allTextContents();
  assert.equal(fromOptions.length,96);
  assert.equal(toOptions.length,96);
  assert(fromOptions.every(label=>/^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/.test(label)),'All From options must show hour, minutes, and AM/PM at once');
  assert(toOptions.every(label=>/^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/.test(label)),'All To options must show hour, minutes, and AM/PM at once');
  assert.equal(fromOptions[0],'12:00 AM');
  assert.equal(fromOptions[48],'12:00 PM');
  assert.equal(fromOptions[95],'11:45 PM');

  // Preset updates From/To; modifying From clears preset selection
  await presetSelect.selectOption('Slot 2 (10:15 AM \u2013 11:45 AM)');
  assert.equal(await fromSelect.inputValue(),'10:15');
  assert.equal(await toSelect.inputValue(),'11:45');
  assert.equal(await presetSelect.inputValue(),'Slot 2 (10:15 AM \u2013 11:45 AM)');
  await fromSelect.selectOption('09:15');
  assert.equal(await presetSelect.inputValue(),'');
  await toSelect.selectOption('14:45');

  // Invalid time range (end <= start) must block save with clear validation message
  await toSelect.selectOption('09:15');
  await page.getByRole('button',{name:'Save preferences',exact:true}).click();
  await page.getByText('Choose a time range with an end after the start for preference #2.',{exact:true}).waitFor();
  assert.equal(posts.length,0,'Invalid equal time range must not submit');
  await toSelect.selectOption('08:30');
  await page.getByRole('button',{name:'Save preferences',exact:true}).click();
  await page.getByText('Choose a time range with an end after the start for preference #2.',{exact:true}).waitFor();
  assert.equal(posts.length,0,'Invalid reversed time range must not submit');

  // Fix range and also add AVOIDED_TIME_RANGE via UI
  await toSelect.selectOption('14:45');
  await page.getByRole('button',{name:'+ Add preference',exact:true}).click();
  await page.locator('#pref-type-3').selectOption('AVOIDED_TIME_RANGE');
  const avoidedFrom=page.getByRole('combobox',{name:'Preference 4 avoided start time',exact:true});
  const avoidedTo=page.getByRole('combobox',{name:'Preference 4 avoided end time',exact:true});
  assert.equal(await avoidedFrom.inputValue(),'08:30');
  assert.equal(await avoidedTo.inputValue(),'13:30');
  await avoidedFrom.selectOption('16:00');
  await avoidedTo.selectOption('18:30');
  await page.getByRole('button',{name:'Save preferences',exact:true}).click();
  await page.getByText('Preferences saved',{exact:true}).waitFor();
  assert.equal(posts.length,1);
  assert.deepEqual(posts[0].preferences[1].value,{start:'09:15',end:'14:45'});
  assert.equal(posts[0].preferences[3].type,'AVOIDED_TIME_RANGE');
  assert.deepEqual(posts[0].preferences[3].value,{start:'16:00',end:'18:30'});

  // Existing non-15-minute stored times and optional day field stay intact
  mode='custom-times';
  posts=[];
  await page.goto(url);
  await page.locator('.pref-card-row').first().waitFor();
  const customFrom=page.getByRole('combobox',{name:'Preference 1 preferred start time',exact:true});
  const customTo=page.getByRole('combobox',{name:'Preference 1 preferred end time',exact:true});
  assert.equal(await customFrom.inputValue(),'13:42');
  assert.equal(await customTo.inputValue(),'15:07');
  assert(await customFrom.locator('option[value="13:42"]').textContent()==='1:42 PM');
  assert(await customTo.locator('option[value="15:07"]').textContent()==='3:07 PM');
  await customFrom.selectOption('12:00');
  await page.getByRole('button',{name:'Save preferences',exact:true}).click();
  await page.getByText('Preferences saved',{exact:true}).waitFor();
  assert.deepEqual(posts[0].preferences[0].value,{day:'TUESDAY',start:'12:00',end:'15:07'});

  // 24-hour locale (en-GB) must still display AM/PM whole-time options
  const gbContext=await browser.newContext({locale:'en-GB'});
  const gbPage=await gbContext.newPage();
  await gbPage.addInitScript(()=>{
    localStorage.setItem('gucToken','test');
    localStorage.setItem('gucUser',JSON.stringify({id:'test',role:'STUDENT',studentType:'ADVISING'}));
  });
  await gbPage.route('http://localhost:5000/api/**',route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    return route.fulfill({headers,json:fixture});
  });
  await gbPage.goto(url);
  await gbPage.locator('.pref-card-row').nth(1).waitFor();
  const gbSelectedText=await gbPage.getByRole('combobox',{name:'Preference 2 preferred end time',exact:true}).locator('option:checked').textContent();
  assert.equal(gbSelectedText,'1:30 PM');
  await gbContext.close();
  console.log('PASS unified From/To whole-time selectors, presets, validation, legacy times, and en-GB locale');

  mode='normal';
  for(mode of ['empty','locked','error']) {
    await page.goto(url);
    if(mode==='empty')await page.getByText('No scheduling preferences added yet.',{exact:false}).waitFor();
    if(mode==='locked') {
      await page.getByText('Advising deadline has passed.',{exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Save preferences',exact:true}).count(),0);
      assert.equal(await page.locator('#pref-type-0').isDisabled(),true);
      assert.equal(await page.locator('#pref-val-start-1').isDisabled(),true);
      assert.equal(await page.locator('#pref-val-end-1').isDisabled(),true);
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
  // Commit 6f1736d changed advisor back link text from "Advising details" to "Back" (preferHistory=true);
  // the href still navigates correctly to the advising student detail page.
  assert.equal(await page.getByRole('link',{name:'Back',exact:true}).getAttribute('href'),'/advising/students/student1');
  assert.deepEqual(errors,[]);
  console.log('PASS advisor read-only view and no runtime errors');
} finally {await browser?.close();await server.close();}
