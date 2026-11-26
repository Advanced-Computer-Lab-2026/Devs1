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
  let mode='populated', deadlineMode='open';
  const course={courseId:'course1',code:'CSEN 401',name:'Computer programming',creditHours:4,isMandatory:true};
  await page.route('http://localhost:5000/api/**',route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/academic-terms/active')return route.fulfill({status:deadlineMode==='error'?500:200,headers,json:deadlineMode==='error'?{message:'Deadline unavailable'}:{term:{wholeScheduleSwapDeadline:deadlineMode==='expired'?'2020-01-01T00:00:00Z':'2099-01-01T00:00:00Z'}}});
    if(path==='/api/calendar')return route.fulfill({headers,json:{status:'DISCONNECTED',configured:true}});
    if(path.endsWith('/pdf'))return route.fulfill({headers:{...headers,'content-type':'application/pdf'},body:'%PDF-1.4 test'});
    if(path.includes('/courses/'))return route.fulfill({headers,json:{...course,lectureHours:2,tutorialHours:0,labHours:0,lectures:[{groupNumber:2,day:'SUNDAY',startTime:'08:15',endTime:'09:45',room:'C6.203',assignedStudentCount:20,maximumCapacity:30}],tutorials:[],labs:[]}});
    if(mode==='error')return route.fulfill({status:500,headers,json:{message:'Schedule unavailable'}});
    return route.fulfill({headers,json:{scheduleId:'schedule1',studentName:'Test Student',status:'PROCESSED',type:'ADVISING',registeredCreditHours:mode==='empty'?0:4,daysOff:['FRIDAY'],courses:mode==='empty'?[]:[course],weeklyActivities:mode==='empty'?[]:[
      {courseId:'course1',courseCode:course.code,courseName:course.name,dayName:'SUNDAY',type:'LECTURE',startTime:'08:15',endTime:'09:45',room:'C6.203',lectureGroupNumber:2},
      {courseId:'course1',courseCode:course.code,courseName:course.name,dayName:'MONDAY',type:'TUTORIAL',startTime:'09:00',endTime:'10:00',room:'C5.101',tutorialGroupNumber:3},
    ]}});
  });
  const url=`http://127.0.0.1:${server.httpServer.address().port}/my/schedule`;
  for(const [width,height] of [[1440,900],[1280,720],[768,900],[390,844],[320,568]]) {
    await page.setViewportSize({width,height});
    await page.goto(url);
    await page.getByRole('heading',{name:'Registered courses',exact:true}).waitFor();
    await page.getByRole('region',{name:'Calendar connection'}).waitFor();
    assert.equal(await page.getByRole('region',{name:'Calendar connection'}).count(),1,
      'The advising student schedule must show one calendar panel beneath the schedule');
    assert.equal(await page.locator('.schedule-page-content > .calendar-connection').count(),1,
      'Calendar connection must be available beneath the schedule content');
    assert.equal(await page.locator('.schedule-swap-footer').count(),0);
    assert.equal(await page.getByRole('table').count(),1);
    assert.equal(await page.locator('.schedule-days-off').count(),0);
    assert.equal(await page.locator('.schedule-workspace-panel > header .schedule-page-heading').count(),1);
    assert.equal(await page.locator('.schedule-page-heading p').count(),0);
    assert.equal(await page.locator('.schedule-details-panel .schedule-page-actions button').count(),2);
    assert.equal(await page.locator('.schedule-workspace-panel .schedule-page-actions').count(),0);
    const bounds=await page.evaluate(()=>({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,shadow:getComputedStyle(document.querySelector('.student-home-table-scroll')).boxShadow}));
    assert(bounds.width<=width,JSON.stringify({width,height,bounds}));
    assert(bounds.height<=height,JSON.stringify({width,height,bounds}));
    assert.equal(bounds.shadow,'none');
    await page.getByRole('button',{name:'View details for CSEN 401',exact:true}).first().click();
    await page.getByRole('heading',{name:'Assigned Lecture',exact:true}).waitFor();
    assert.equal(await page.locator('.schedule-details-panel').evaluate(panel=>panel.getAnimations().length),0);
    const lifted=await page.locator('.schedule-details-panel').evaluate(async panel=>{
      const elements=[...panel.querySelectorAll('.group-detail, .course-details-summary, .schedule-course-title-row, .modal-subtitle, .schedule-details-clear')];
      const animations=elements.flatMap(element=>element.getAnimations());
      if(elements.length!==5 || elements.some(element=>!element.getAnimations().length))return false;
      await Promise.all(animations.map(animation=>animation.finished));
      return elements.every(element=>getComputedStyle(element).transform==='none');
    });
    assert(lifted,'Course title, name, close button, hours and assigned sessions must float and return to rest');
    await page.getByRole('heading',{name:'Assigned Lecture',exact:true}).waitFor();
    assert.equal(await page.getByRole('heading',{name:'Assigned Tutorial',exact:true}).count(),0);
    assert.equal(await page.getByRole('heading',{name:'Assigned Lab',exact:true}).count(),0);
    assert.equal(await page.locator('.group-detail').getByRole('heading',{name:'Assigned Lecture',exact:true}).count(),1);
    assert.equal(await page.locator('.student-home-timetable button').first().innerText(),'CSEN 401\nLecture\nC6.203');
    const cards=await page.locator('.student-home-cell-cards').evaluateAll(elements=>elements.map(el=>({height:el.clientHeight,scroll:el.scrollHeight})));
    assert(cards.every(el=>el.scroll<=el.height),'Timetable cards must not scroll internally');
    assert.equal(await page.locator('.schedule-course-details .modal-header').getByRole('heading',{name:'CSEN 401',exact:true}).count(),1);
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.equal(await page.locator('.schedule-course-details .modal-content').evaluate(el=>getComputedStyle(el).boxShadow),'none');
    await page.getByRole('button',{name:'Clear selected course'}).hover();
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.schedule-details-clear')).color==='rgb(198, 40, 40)');
    const closeStyle=await page.locator('.schedule-details-clear').evaluate(el=>({background:getComputedStyle(el).backgroundColor,weight:getComputedStyle(el).fontWeight}));
    assert.equal(closeStyle.background,'rgba(0, 0, 0, 0)');
    assert.equal(closeStyle.weight,'800');
    assert.equal(await page.getByRole('button',{name:'Print',exact:true}).evaluate(el=>getComputedStyle(el).cursor),'pointer');
    assert.equal(await page.getByRole('button',{name:'Download PDF'}).evaluate(el=>getComputedStyle(el).cursor),'pointer');
    await page.getByRole('button',{name:'Clear selected course'}).click();
    await page.locator('.schedule-details-placeholder').waitFor();
    await page.locator('button.schedule-course-card').focus();
    await page.keyboard.press('Enter');
    await page.getByRole('heading',{name:'Assigned Lecture',exact:true}).waitFor();
    assert.equal(await page.getByRole('dialog').count(),0);
    await page.getByRole('button',{name:'Clear selected course'}).click();
    await page.locator('.student-home-other-times button').click();
    await page.getByRole('heading',{name:'Assigned Lecture',exact:true}).waitFor();
    assert.equal(await page.getByRole('dialog').count(),0);
    await page.getByRole('button',{name:'Clear selected course'}).click();
    const tags=await page.getByLabel('Schedule details').boundingBox();
    const title=await page.locator('.schedule-page-heading').boundingBox();
    assert(tags.y>=title.y && tags.y+tags.height<=title.y+title.height,'Tags belong in the header');
    if(width>900) {
      const heading=await page.getByRole('heading',{name:'My schedule',exact:true}).boundingBox();
      assert(Math.abs((heading.y+heading.height/2)-(tags.y+tags.height/2))<2,'Title and status tags share a horizontal line');
      assert(tags.x>heading.x,'Status tags sit to the right of the title');
      const left=await page.locator('.schedule-workspace-panel').boundingBox();
      const right=await page.locator('.schedule-details-panel').boundingBox();
      assert(right.x>=left.x+left.width,'Course details must be in a distinct container to the right');
    }
    await page.locator('.advisor-plans-board').evaluate(el=>el.scrollTop=0);
    await page.locator('.schedule-page-content').evaluate(el=>el.scrollTop=0);
    await page.locator('.student-home-table-scroll').evaluate(el=>el.scrollTop=0);
    const header=await page.locator('.student-home-timetable thead').boundingBox();
    assert(header.height>25,'Weekday headings must remain visible');
    const table=await page.locator('.student-home-table-scroll').boundingBox();
    const lastSlot=await page.locator('.student-home-timetable tbody th').last().boundingBox();
    assert(lastSlot.height>=64,'Slots must provide room for compact cards');
    assert(lastSlot.width>80,'Slot labels must use the full column width');
    if(process.argv.includes('--screenshots') && [1440,390].includes(width)) {
      await page.getByRole('button',{name:'View details for CSEN 401',exact:true}).first().click();
      await page.getByRole('heading',{name:'Assigned Lecture',exact:true}).waitFor();
      await page.locator('.schedule-course-details').getByText('20 / 30',{exact:true}).waitFor();
      if(width>900)await page.locator('.schedule-page-content').evaluate(el=>el.scrollTop=0);
      await page.screenshot({path:`../.tmp-schedule-${width}.png`});
    }
    console.log(`PASS ${width}x${height}: contained scrolling, timetable and inline keyboard course details`);
  }
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download PDF'}).click();
  assert((await download).suggestedFilename().endsWith('.pdf'));
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('.schedule-page-actions').isVisible(),false);
  await page.emulateMedia({media:'screen'});
  for(mode of ['empty','error']) {
    await page.goto(url);
    await page.getByText(mode==='empty'?'No classes scheduled for this academic term.':'Schedule unavailable',{exact:true}).waitFor();
    if(mode==='empty')assert.equal(await page.getByRole('table').count(),1);
    console.log(`PASS ${mode} schedule feedback`);
  }
  mode='populated';
  await page.evaluate(()=>{window.name='normal-schedule';});
  for(const [width,height] of [[1440,900],[1024,768],[768,900],[390,844],[320,568]]) {
    await page.setViewportSize({width,height});
    await page.goto(url);
    const submit=page.getByRole('link',{name:'New swap request'});
    const view=page.getByRole('link',{name:'View swap requests'});
    await submit.waitFor();
    assert.equal(await page.getByRole('region',{name:'Calendar connection'}).count(),1,
      'The normal student schedule must show one calendar panel');
    assert.equal(await page.locator('.schedule-page-content > .calendar-connection').count(),1,
      'Normal students must find calendar controls beneath the schedule');
    assert.equal(await submit.getAttribute('href'),'/schedule/swap-groups');
    assert.equal(await view.getAttribute('href'),'/schedule/swap-requests');
    assert.equal(await page.locator('.swap-options-panel, .swap-options-action').count(),0);
    assert.equal(await page.getByRole('heading',{name:'Schedule options',exact:true}).count(),0);
    assert.equal(await page.locator('.schedule-page-grid.has-controls').count(),0);
    await page.getByRole('region',{name:'Calendar connection'}).getByRole('button',{name:'Connect Google Calendar'}).waitFor();
    const details=await page.locator('.schedule-details-panel').boundingBox();
    const a=await submit.boundingBox(), b=await view.boundingBox();
    assert(a.y>=details.y+details.height && b.y>=details.y+details.height,'Swap buttons must sit below the details container');
    assert(Math.abs(a.y-b.y)<1 && b.x>=a.x+a.width,`Swap buttons must share one row at ${width}px: ${JSON.stringify({a,b,details})}`);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal page overflow');
    if(width>900)assert(b.y+b.height<=height,'Desktop actions must remain visible');
    if(width===1440) {
      const style=el=>({font:getComputedStyle(el).font,borderRadius:getComputedStyle(el).borderRadius});
      assert.deepEqual(await submit.evaluate(style),await view.evaluate(style));
      assert.equal(await view.evaluate(el=>getComputedStyle(el).fontSize),'14px');
      assert.equal(await view.evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(8, 127, 140)');
      assert.equal(await view.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
      for(const control of [submit,view]) {
        const restingShadow=await control.evaluate(el=>getComputedStyle(el).boxShadow);
        assert.notEqual(restingShadow,'none');
        await control.hover();
        await page.waitForTimeout(220);
        assert.notEqual(await control.evaluate(el=>getComputedStyle(el).boxShadow),restingShadow);
        assert.equal(await control.evaluate(el=>getComputedStyle(el).backgroundColor),control===submit?'rgb(6, 103, 115)':'rgb(255, 255, 255)');
        assert.equal(await control.evaluate(el=>getComputedStyle(el).color),control===submit?'rgb(255, 255, 255)':'rgb(6, 103, 115)');
        assert.equal(await control.evaluate(el=>getComputedStyle(el).transform),'matrix(1, 0, 0, 1, 0, -2)');
      }
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await view.evaluate(el=>getComputedStyle(el).transform),'none');
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.mouse.move(0,0);
      console.log('PASS matching larger fonts, teal border, distinct hover backgrounds, lift animation and reduced motion');
    }
    if(process.argv.includes('--screenshots') && width===1440) {
      await page.locator('.schedule-page-content').evaluate(el=>el.scrollTop=el.scrollHeight);
      await page.screenshot({path:'../.tmp-calendar-schedule.png'});
    }
    console.log(`PASS normal student ${width}px: two swap buttons below details, no options section`);
  }
  for(deadlineMode of ['expired','error']) {
    await page.goto(url);
    await page.getByRole(deadlineMode==='error'?'alert':'status').filter({hasText:deadlineMode==='error'?'Deadline unavailable':'deadline has passed'}).waitFor();
    assert(await page.getByRole('button',{name:'New swap request'}).isDisabled());
    assert.equal(await page.getByRole('link',{name:'View swap requests'}).getAttribute('href'),'/schedule/swap-requests');
  }
  console.log('PASS expired and unavailable deadlines disable submission while keeping request history available');
  course.kind='BACHELOR_PROJECT';
  deadlineMode='open';
  await page.goto(url);
  await page.getByRole('heading',{name:'Registered courses',exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'New swap request',exact:true}).count(),0,'Bachelor-project schedules must not offer new whole-schedule swaps');
  assert.equal(await page.getByRole('button',{name:'New swap request',exact:true}).count(),0);
  assert.equal(await page.getByRole('link',{name:'View swap requests',exact:true}).getAttribute('href'),'/schedule/swap-requests');
  console.log('PASS bachelor-project swap restriction survives the UI merge');
  assert.deepEqual(errors,[]);
  console.log('PASS PDF download, print controls and no browser runtime errors');
} finally {
  await browser?.close();
  await server.close();
}
