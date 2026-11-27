import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
let browser;
try {
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    localStorage.setItem('gucToken','test');
    localStorage.setItem('gucUser',JSON.stringify({id:'test',role:'STUDENT',studentType:'ADVISING',fullName:'Test Student'}));
  });
  let mode='populated';
  await page.route('http://localhost:5000/api/**',route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    const path=new URL(route.request().url()).pathname;
    if(mode==='error' && (path.includes('/schedules/') || path.includes('notifications')))return route.fulfill({status:500,headers,json:{message:'Unavailable'}});
    const json=path.includes('/schedules/')?{scheduleId:mode==='populated'?'schedule1':null,status:mode==='populated'?'PROCESSED':'NOT_STARTED',registeredCreditHours:mode==='populated'?4:0,courses:mode==='populated'?Array.from({length:6},(_,i)=>({courseId:`course${i}`,code:`CSEN${101+i}`,name:`Computing ${i+1}`,creditHours:3})):[],weeklyActivities:mode==='populated'?[{dayName:'SUNDAY',startTime:'08:15',endTime:'09:45',courseCode:'CSEN101',courseName:'Computing',type:'LECTURE',room:'C6.203'}]:[]}:
      path.includes('academic-terms')?{term:{season:'WINTER',academicYear:'2026/2027'}}:
        {notifications:mode==='empty'?[]:Array.from({length:5},(_,i)=>({_id:`n${i}`,title:`Notice ${i+1}`,message:'An important update about your academic advising and scheduling preferences. '.repeat(3),isRead:i===1}))};
    return route.fulfill({headers,json});
  });
  const url=`http://127.0.0.1:${server.httpServer.address().port}/home`;
  for(mode of ['populated','empty','error']) {
    for(const [width,height] of [[1440,1000],[1440,768],[1280,600],[768,600],[390,844],[320,568]]) {
      await page.setViewportSize({width,height});await page.goto(url);
      if(mode==='populated') await page.locator('.student-home-notification-list li').first().waitFor();
      else await page.getByText(mode==='empty'?'You have no notifications.':'Unable to load notifications.',{exact:true}).waitFor();
      const metrics=await page.evaluate(()=>({
        width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,
        shadow:getComputedStyle(document.querySelector('.student-home-table-scroll')).boxShadow,
        panels:[...document.querySelectorAll('.student-home-grid > *')].filter(el=>el.getBoundingClientRect().width).map(el=>({class:el.className,bottom:el.getBoundingClientRect().bottom,scroll:el.scrollHeight,client:el.clientHeight})),
        footer:document.querySelector('.student-home-all-notifications').getBoundingClientRect().bottom,
      }));
      assert(metrics.width<=width && metrics.height<=height,JSON.stringify({width,height,metrics}));
      assert.equal(metrics.shadow,'none');
      assert(metrics.panels.every(panel=>panel.bottom<=height+1),JSON.stringify(metrics));
      assert(metrics.footer<=height,JSON.stringify(metrics));
      assert.equal(await page.getByRole('heading',{name:'Payments & Wallet',exact:true}).count(),0);
      assert.equal(await page.locator('.student-home-payments').count(),0);
      assert.equal(await page.locator('.student-home-schedule, .student-home-academic').count(), 0);
      if(width>1050) {
        const schedule = await page.locator('.student-home-week').boundingBox();
        const greeting = await page.locator('.student-home-greeting-notch').boundingBox();
        const notifications = await page.locator('.student-home-notifications').boundingBox();
        const gap = await page.locator('.student-home-shell').evaluate(shell => parseFloat(getComputedStyle(shell).columnGap));
        assert(Math.abs(schedule.x - greeting.x) < 1, 'The schedule starts at the former shortcut column');
        assert(Math.abs(schedule.x + schedule.width + gap - notifications.x) < 1, 'The schedule fills the width up to Notifications');
        const headerJoin = await page.evaluate(() => {
          const term = document.querySelector('.student-home-term');
          const nav = document.querySelector('.student-home-nav-notch');
          const bridge = getComputedStyle(term, '::after');
          const navEdge = getComputedStyle(nav, '::before');
          return {
            gap: nav.getBoundingClientRect().left - term.getBoundingClientRect().right,
            bridgeWidth: parseFloat(bridge.width),
            sameSurface: bridge.backgroundColor === navEdge.backgroundColor,
            termRadius: getComputedStyle(term).borderTopRightRadius,
            navRadius: navEdge.borderTopLeftRadius,
          };
        });
        assert(headerJoin.bridgeWidth >= headerJoin.gap && headerJoin.sameSurface, 'The header surface fills the gap beside the term');
        assert.deepEqual([headerJoin.termRadius, headerJoin.navRadius], ['0px', '0px']);
        if (mode === 'populated' && process.argv.includes('--measure-panels')) {
          console.log('PANELS', width, height, JSON.stringify({ notifications, schedule }));
        }
        const topEdges=await page.evaluate(()=>{
          const top=selector=>document.querySelector(selector).getBoundingClientRect().top;
          return {navbar:top('.advising-home-navigation'),surround:top('.student-home-nav-notch'),notifications:top('.student-home-notifications'),greeting:top('.student-home-greeting-notch')};
        });
        assert(Math.abs(topEdges.navbar-topEdges.surround)<1,JSON.stringify(topEdges));
        assert(Math.abs(topEdges.notifications-topEdges.greeting)<1,JSON.stringify(topEdges));
        const bottomEdges=await page.evaluate(()=>({
          notifications:document.querySelector('.student-home-notifications').getBoundingClientRect().bottom,
          schedule:document.querySelector('.student-home-week').getBoundingClientRect().bottom,
        }));
        assert(Math.abs(bottomEdges.notifications-bottomEdges.schedule)<1,JSON.stringify(bottomEdges));
        console.log('PASS navbar and notification panel align with their surrounding top edges');
      }
      if(process.argv.includes('--screenshots') && mode==='populated' && width===1440 && height===768) {
        await mkdir('../docs/screenshots/advising-home',{recursive:true});
        await page.screenshot({path:'../docs/screenshots/advising-home/loaded.png'});
      }
      if(mode==='error')await page.getByText('Unable to load your schedule.',{exact:true}).waitFor();
      assert.equal(await page.getByRole('table').count(),1);
      assert.equal(await page.getByLabel('Schedule details').count(),0);
      assert.equal(await page.locator('.student-home-week > .student-home-panel-heading h2').count(),0);
      await page.getByRole('heading',{name:'Registered courses',exact:true}).waitFor();
      if(mode==='populated') {
        assert.equal(await page.locator('.student-home-notification-list li').count(),5);
        assert.equal(await page.locator('.standard-student-footer-preview').count(),0);
        const noticeRows=await page.locator('.student-home-notification-list li').evaluateAll(rows=>rows.map(row=>({top:row.getBoundingClientRect().top,bottom:row.getBoundingClientRect().bottom})));
        for(let i=1;i<noticeRows.length;i++) assert(Math.abs(noticeRows[i].top-noticeRows[i-1].bottom-8)<1,'Notifications must remain in one continuous list with an 8px gap');
        assert.equal(await page.locator('.standard-student-course-list li').count(),6);
        assert.equal(await page.locator('.standard-student-course-list').evaluate(element=>getComputedStyle(element).display),'flex');
        assert.equal(await page.locator('.standard-student-courses').evaluate(element=>getComputedStyle(element,'::-webkit-scrollbar-button').display),'none');
        const cards=await page.locator('.standard-student-course-list li').evaluateAll(elements=>elements.slice(0,2).map(element=>({x:element.getBoundingClientRect().x,y:element.getBoundingClientRect().y})));
        assert(cards[1].x>cards[0].x && Math.abs(cards[1].y-cards[0].y)<1,'Course cards should appear side by side');
        assert.equal(await page.locator('.standard-student-course-list li').first().innerText(),'CSEN101\nComputing 1\n3 credits');
      } else if(mode==='empty') {
        await page.getByText('No registered courses for this schedule.',{exact:true}).waitFor();
      }
      const courseBounds=await page.locator('.standard-student-courses').boundingBox();
      const tableBounds=await page.locator('.student-home-table-scroll').boundingBox();
      assert(courseBounds.y>=tableBounds.y+tableBounds.height-1);
      assert(courseBounds.y+courseBounds.height<=height);
      console.log(`PASS ${mode} ${width}x${height}: one-screen layout, shadow-free timetable and notification footer`);
    }
  }
  const navigation = page.getByRole('navigation', { name: 'Student pages' });
  for (const [menu, links] of [
    ['Schedule', [
      ['My Schedule', '/my/schedule'],
      ['Scheduling Preferences', '/my/scheduling-preferences'],
      ['My Slot-Change Requests', '/my/slot-change-requests'],
    ]],
    ['Academic', [
      ['My Academic History', '/my/academic-history'],
      ['Graduation Plans & Exit Exams', '/my/graduation-plans-and-exit-exams'],
    ]],
  ]) {
    await navigation.locator('summary').filter({ hasText: menu }).press('Enter');
    for (const [name, path] of links) {
      const link = navigation.getByRole('link', { name, exact: true });
      await link.waitFor();
      assert.equal(await link.getAttribute('href'), path);
    }
    await page.keyboard.press('Escape');
    assert.equal(await navigation.locator('details[open]').count(), 0);
  }
  console.log('PASS all five Schedule and Academic destinations are available through the navbar');
  assert.equal(await page.getByRole('link',{name:'Exit-Exam Requests',exact:true}).count(),0);
  await page.getByText('Payments',{exact:true}).click();
  const paymentNavigation=page.getByRole('navigation',{name:'Student pages'});
  for(const [name,path] of [['Extra-Hours Requests','/my/extra-hours-requests'],['Payments & Deferred Charges','/my/payment-history'],['My Wallet','/my/wallet']]) {
    const link=paymentNavigation.getByRole('link',{name,exact:true});
    assert.equal(await link.count(),1);
    assert(await link.isVisible());
    assert.equal(await link.getAttribute('href'),path);
  }
  await page.getByRole('link',{name:'My Wallet',exact:true}).waitFor({state:'visible'});
  await page.getByRole('heading',{name:'Welcome back, Test'}).click();
  assert.equal(await page.locator('.advising-home-navigation details[open]').count(),0);
  await page.getByLabel('Open profile menu').click();
  assert.equal((await page.getByLabel('Open profile menu').boundingBox()).height,38);
  await page.getByRole('link',{name:'My profile',exact:true}).waitFor({state:'visible'});
  assert.equal(await page.getByRole('link',{name:'All notifications',exact:true}).getAttribute('href'),'/notifications');
  assert.deepEqual(errors,[]);
  console.log('PASS grouped navigation, Escape/outside close, profile and notifications link; no runtime errors');
} finally {await browser?.close();await server.close();}
