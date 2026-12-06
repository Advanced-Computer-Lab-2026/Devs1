import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {DateTime} from 'luxon';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
let browser;
try {
  browser=await chromium.launch({channel:'msedge',headless:true});
  const today=DateTime.now().setZone('Africa/Cairo').toISODate();
  const tasks=Array.from({length:12},(_,i)=>({id:`task-${i}`,title:`Task ${String(i).padStart(2,'0')} with a longer title`,durationMinutes:30,completed:i===11,revision:0,category:'study',scheduledStart:`${today}T${String(i+7).padStart(2,'0')}:00:00+02:00`}));
  const events=tasks.map(task=>({id:task.id,title:task.title,start:task.scheduledStart,end:DateTime.fromISO(task.scheduledStart).plus({minutes:30}).toISO(),extendedProps:{kind:'task',task}}));
  events.push({id:'class',title:'University lecture',start:`${today}T06:00:00+02:00`,end:`${today}T07:00:00+02:00`,editable:false,extendedProps:{kind:'class',location:'C6.203',description:'Read-only lecture'}});
  for(const width of [1440,390]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      localStorage.setItem('gucToken','month-test');
      localStorage.setItem('gucUser',JSON.stringify({id:'month-test',role:'STUDENT',studentType:'NORMAL',fullName:'Planner Student'}));
    });
    await page.route('**/api/**',route=>{
      const path=new URL(route.request().url()).pathname;
      if(!path.startsWith('/api/'))return route.continue();
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,OPTIONS'};
      if(route.request().method()==='OPTIONS')return route.fulfill({headers,status:204});
      let json={notifications:[],unreadCount:0,student:{studentType:'NORMAL'},status:'PROCESSED',type:'STANDARD',courses:[],weeklyActivities:[],registeredCreditHours:0};
      if(path==='/api/planner/tasks')json={tasks:[],counts:{pending:0,todo:11,done:1},total:0,page:1,pageSize:50};
      if(path==='/api/planner/categories')json={categories:[{_id:'study',name:'Study',color:'#a979c9'}]};
      if(path==='/api/planner/events')json={events,classMessage:''};
      return route.fulfill({headers,json});
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/my/planner`);
    await page.getByRole('button',{name:'Month',exact:true}).click();
    const day=page.locator(`.fc-daygrid-day[data-date="${today}"]`);
    const more=day.locator('.fc-daygrid-more-link');
    await more.waitFor();
    const sizes=await page.locator('.fc-daygrid-day').evaluateAll(els=>els.map(el=>({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height})));
    assert.equal(sizes.length,42,'Month uses six equal weeks');
    assert(Math.max(...sizes.map(s=>s.h))-Math.min(...sizes.map(s=>s.h))<2,'Busy and empty days keep equal heights');
    assert(Math.max(...sizes.map(s=>s.w))-Math.min(...sizes.map(s=>s.w))<2,'All day columns have equal widths');
    const row=day.locator('.fc-daygrid-event:visible').first();
    const shape=await row.evaluate(el=>({background:getComputedStyle(el).backgroundColor,height:el.getBoundingClientRect().height,text:getComputedStyle(el.querySelector('.fc-event-main')).color,dot:getComputedStyle(el.querySelector('.planner-month-event-copy'),'::before').backgroundColor}));
    assert.equal(shape.background,'rgba(0, 0, 0, 0)','Month rows have transparent backgrounds');
    assert(shape.height<30,'Month cards stay compact');
    assert.notEqual(shape.text,'rgb(255, 255, 255)','Text remains readable on the light month background');
    assert.notEqual(shape.dot,'rgba(0, 0, 0, 0)','Rows display a category dot');
    await page.screenshot({path:`../docs/screenshots/planner-month-${width}.png`});
    await more.focus();await page.keyboard.press('Enter');
    let modal=page.getByRole('dialog');
    await modal.waitFor();
    assert.equal(await modal.locator('.planner-month-day-event').count(),13,'The day modal includes every event, including visible ones');
    assert.equal(await modal.locator('.planner-month-day-event strong').first().innerText(),'University lecture','Events are sorted by start time');
    assert.equal(await page.locator('.fc-popover').count(),0,'Only the shared modal opens');
    await page.screenshot({path:`../docs/screenshots/planner-month-overflow-${width}.png`});
    await modal.getByRole('button',{name:/Task 11/}).click();
    modal=page.getByRole('dialog',{name:'Task details',exact:true});await modal.waitFor();
    assert(await modal.getByRole('radio',{name:'Mark as done',exact:true}).isChecked(),'Completed tasks open with their status intact');
    await page.keyboard.press('Escape');
    await more.click();
    await page.getByRole('dialog').getByRole('button',{name:/University lecture/}).click();
    await page.getByRole('dialog',{name:'University class',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Save task',exact:true}).count(),0,'Classes remain read-only');
    await page.keyboard.press('Escape');
    await more.click();await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(),0,'Escape dismisses the overflow modal');
    assert(await more.evaluate(el=>document.activeElement===el),'Focus returns to the more link');
    assert.deepEqual(errors,[]);
    console.log(`PASS ${width}px equal month cells, compact dots, overflow modal, keyboard access, task editing and read-only classes`);
    await page.close();
  }
} finally {await browser?.close();await server.close();}
