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
    localStorage.setItem('gucToken','test');
    localStorage.setItem('gucUser',JSON.stringify({id:'test',role:'STUDENT',studentType:window.name==='normal-schedule'?'NORMAL':'ADVISING',fullName:'Test Student'}));
  });
  let mode='populated', deadlineMode='open', calendarMode='DISCONNECTED', scheduleStatus='PROCESSED';
  const course={courseId:'course1',code:'CSEN 401',name:'Computer programming',creditHours:4,isMandatory:true};
  await page.route('http://localhost:5000/api/**',route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/academic-terms/active')return route.fulfill({status:deadlineMode==='error'?500:200,headers,json:deadlineMode==='error'?{message:'Deadline unavailable'}:{term:{wholeScheduleSwapDeadline:deadlineMode==='expired'?'2020-01-01T00:00:00Z':'2099-01-01T00:00:00Z'}}});
    if(path==='/api/calendar')return route.fulfill({status:calendarMode==='failure'?500:200,headers,json:calendarMode==='failure'?{message:'Calendar temporarily unavailable'}:{status:calendarMode,configured:true}});
    if(path.endsWith('/pdf'))return route.fulfill({headers:{...headers,'content-type':'application/pdf'},body:'%PDF-1.4 test'});
    if(path.includes('/courses/'))return route.fulfill({headers,json:{...course,lectureHours:2,tutorialHours:0,labHours:0,lectures:[{groupNumber:2,day:'SUNDAY',startTime:'08:15',endTime:'09:45',room:'C6.203',assignedStudentCount:20,maximumCapacity:30}],tutorials:[],labs:[]}});
    if(mode==='error')return route.fulfill({status:500,headers,json:{message:'Schedule unavailable'}});
    return route.fulfill({headers,json:{scheduleId:'schedule1',studentName:'Test Student',status:scheduleStatus,type:'ADVISING',registeredCreditHours:mode==='empty'?0:28,daysOff:['FRIDAY'],courses:mode==='empty'?[]:[course],weeklyActivities:mode==='empty'?[]:[
      {courseId:'course1',courseCode:course.code,courseName:course.name,dayName:'SUNDAY',type:'LECTURE',startTime:'08:15',endTime:'09:45',room:'C6.203',lectureGroupNumber:2},
      {courseId:'course1',courseCode:course.code,courseName:course.name,dayName:'MONDAY',type:'TUTORIAL',startTime:'09:00',endTime:'10:00',room:'C5.101',tutorialGroupNumber:3},
    ]}});
  });
  const url=`http://127.0.0.1:${server.httpServer.address().port}/my/schedule`;
  const checkCalendarModal=async()=>{
    const trigger=page.getByRole('button',{name:'Google Calendar',exact:true});
    await trigger.waitFor();
    assert.equal(await page.getByRole('dialog').count(),0,'Calendar starts closed');
    assert.equal(await page.locator('.schedule-page-content > .calendar-connection').count(),0);
    const credit=await page.locator('.schedule-page-tags > li').nth(2).boundingBox();
    const button=await trigger.boundingBox();
    assert(button.x>=credit.x+credit.width && Math.abs(button.y+button.height/2-credit.y-credit.height/2)<2,
      'Google Calendar sits directly to the right of registered credit hours');
    await trigger.focus();
    await page.keyboard.press('Enter');
    const modal=page.getByRole('dialog',{name:'Google Calendar',exact:true});
    await modal.waitFor();
    await modal.getByRole('button',{name:'Connect Google Calendar',exact:true}).waitFor();
    const bounds=await modal.boundingBox();
    const viewport=page.viewportSize();
    assert(bounds.x>=0 && bounds.y>=0 && bounds.x+bounds.width<=viewport.width && bounds.y+bounds.height<=viewport.height);
    await page.keyboard.press('Escape');
    assert.equal(await modal.count(),0);
    assert(await trigger.evaluate(el=>el===document.activeElement),'Closing returns focus to trigger');
    await trigger.click();
    await page.getByRole('button',{name:'Close Google Calendar',exact:true}).click();
    assert.equal(await modal.count(),0);
    await trigger.click();
    await page.mouse.click(1,1);
    assert.equal(await modal.count(),0,'Backdrop dismisses calendar');
  };
  for(const student of ['advising-schedule','normal-schedule']) {
    await page.evaluate(name=>window.name=name,student);
    for(const [width,height] of [[1440,900],[1280,720],[768,900],[390,844],[320,568]]) {
      await page.setViewportSize({width,height});
      await page.goto(url);
      await page.getByRole('heading',{name:'Registered courses',exact:true}).waitFor();
      assert.equal(await page.locator('.schedule-page-tags > li').nth(2).innerText(),'28 credit hours');
      const statusFit=await page.locator('.schedule-page-tags > li').first().evaluate(el=>{
        const range=document.createRange();
        range.selectNodeContents(el);
        const css=getComputedStyle(el);
        return Math.abs(el.getBoundingClientRect().width-range.getBoundingClientRect().width-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight))<2;
      });
      assert(statusFit,'Processed tag fits its content');
      assert.equal(await page.locator('.schedule-page-grid').evaluate(el=>getComputedStyle(el).flexGrow),'1');
      assert.equal(await page.locator('.student-home-table-scroll').evaluate(el=>getComputedStyle(el).flexGrow),'1');
      await checkCalendarModal();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow');
      if(student==='normal-schedule' && [1440,390].includes(width)) {
        await page.screenshot({path:`../docs/screenshots/calendar-button-${width}.png`});
        await page.getByRole('button',{name:'Google Calendar',exact:true}).click();
        await page.screenshot({path:`../docs/screenshots/calendar-modal-${width}.png`});
        await page.keyboard.press('Escape');
      }
      console.log(`PASS ${student} ${width}px: placement, keyboard, focus return, close, backdrop, modal bounds`);
    }
  }
  await page.setViewportSize({width:1440,height:900});
  await page.goto(url);
  await page.getByRole('heading',{name:'Registered courses',exact:true}).waitFor();
  const initialHeight=(await page.locator('.student-home-table-scroll').boundingBox()).height;
  await page.setViewportSize({width:1440,height:1200});
  const expandedHeight=(await page.locator('.student-home-table-scroll').boundingBox()).height;
  assert(expandedHeight>initialHeight+250,'Timetable expands with available page height');
  console.log('PASS credit label, content-sized Processed tag, timetable flex growth');
  calendarMode='CONNECTED';
  await page.goto(url);
  await page.getByRole('button',{name:'Google Calendar',exact:true}).click();
  for(const name of ['Open Google Calendar','Synchronize processed schedule','Disconnect Google Calendar']) {
    assert(await page.getByRole('dialog').getByRole('button',{name,exact:true}).isEnabled());
  }
  calendarMode='failure';
  await page.goto(url);
  await page.getByRole('button',{name:'Google Calendar',exact:true}).click();
  await page.getByRole('dialog').getByRole('alert').filter({hasText:'Calendar temporarily unavailable'}).waitFor();
  calendarMode='DISCONNECTED';
  await page.getByRole('button',{name:'Refresh calendar connection',exact:true}).click();
  await page.getByRole('button',{name:'Connect Google Calendar',exact:true}).waitFor();
  scheduleStatus='DRAFT';
  await page.goto(url);
  await page.getByRole('button',{name:'Google Calendar',exact:true}).click();
  assert(await page.getByRole('button',{name:'Connect Google Calendar',exact:true}).isDisabled());
  await page.getByText('Your schedule must be processed before you can connect or synchronize it with Google Calendar.',{exact:true}).waitFor();
  await page.goto(`${url}?calendar=denied`);
  await page.getByRole('dialog',{name:'Google Calendar',exact:true}).waitFor();
  await page.getByText('Google Calendar access was not granted. You can try connecting again.',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  console.log('PASS connected controls, error recovery, unprocessed schedule restriction, OAuth return feedback');
  assert.deepEqual(errors,[]);
  console.log('PASS no browser runtime errors');
} finally {
  await browser?.close();
  await server.close();
}
