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
  const tasks=[
    {id:'short',title:'Road',time:'07:30',durationMinutes:15},
    {id:'long',title:'Read chapter fifteen and summarize the important examples',time:'08:00',durationMinutes:15},
    {id:'completed',title:'Call',time:'08:30',durationMinutes:15,completed:true},
    {id:'normal',title:'Revision',time:'09:00',durationMinutes:60},
    {id:'half',title:'Half',time:'11:00',durationMinutes:30},
  ].map(task=>({...task,completed:task.completed||false,category:null,revision:0,scheduledStart:DateTime.fromISO(`${today}T${task.time}`,{zone:'Africa/Cairo'}).toISO()}));
  const events=tasks.map(task=>({id:task.id,title:task.title,start:task.scheduledStart,end:DateTime.fromISO(task.scheduledStart).plus({minutes:task.durationMinutes}).toISO(),extendedProps:{kind:'task',task}}));
  events.push({id:'class',title:'Lecture',start:`${today}T10:00:00+02:00`,end:`${today}T11:00:00+02:00`,editable:false,extendedProps:{kind:'class',location:'C6.203'}});
  for(const width of [1440,390]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      localStorage.setItem('gucToken','planner-label-test');
      localStorage.setItem('gucUser',JSON.stringify({id:'label-test',role:'STUDENT',studentType:'NORMAL',fullName:'Planner Student'}));
    });
    await page.route('**/api/**',route=>{
      const path=new URL(route.request().url()).pathname;
      if(!path.startsWith('/api/'))return route.continue();
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,OPTIONS'};
      if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
      let json={notifications:[],unreadCount:0,student:{studentType:'NORMAL'},status:'PROCESSED',type:'STANDARD',courses:[],weeklyActivities:[],registeredCreditHours:0};
      if(path==='/api/planner/tasks')json={tasks:[],counts:{pending:0,todo:4,done:1},total:0,page:1,pageSize:50};
      if(path==='/api/planner/categories')json={categories:[]};
      if(path==='/api/planner/events')json={events,classMessage:''};
      return route.fulfill({json,headers});
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/my/planner`);
    const short=page.locator('.fc-timegrid-event[data-planner-event-id="short"]');
    await short.waitFor();
    await short.scrollIntoViewIfNeeded();
    assert.equal(await short.locator('.planner-task-event-copy').innerText(),'Road, 7:30am','The task title precedes its start time on one line');
    const heights={};
    for(const task of tasks) {
      const event=page.locator(`.fc-timegrid-event[data-planner-event-id="${task.id}"]`);
      const geometry=await event.evaluate(el=>{
        const title=el.querySelector('strong'),rect=el.getBoundingClientRect(),label=title.getBoundingClientRect();
        return {eventHeight:rect.height,top:label.top-rect.top,bottom:label.bottom-rect.top,titleWidth:label.width,first:el.querySelector('.planner-event-copy').firstElementChild.tagName,nowrap:getComputedStyle(title.parentElement).whiteSpace};
      });
      assert.equal(geometry.first,'STRONG','Title is first in the rendered reading order');
      assert.equal(geometry.nowrap,'nowrap','Task labels stay on one line');
      heights[task.id]=geometry.eventHeight;
      assert(geometry.top>=-.5 && geometry.bottom<=geometry.eventHeight+.5,`Even proportional 15-minute events fully contain the title line: ${task.id} ${JSON.stringify(geometry)}`);
      assert(geometry.titleWidth>0,'The title has visible space');
      assert((await event.getAttribute('title')).startsWith(task.title),'The tooltip preserves the full title');
      assert((await event.getAttribute('aria-label')).startsWith(task.title),'The accessible name starts with the full title');
    }
    // FullCalendar leaves the same one-pixel gutter at the end of every event.
    assert(Math.abs((heights.short+1)*2-(heights.half+1))<=1,'A 15-minute event occupies half the height of a 30-minute event');
    assert(Math.abs((heights.short+1)*4-(heights.normal+1))<=1,'A 15-minute event occupies one quarter of an hour');
    assert(Math.abs((heights.half+1)*2-(heights.normal+1))<=1,'A 30-minute event occupies one half of an hour');
    const normal=page.locator('[data-planner-event-id="normal"]');
    assert.equal(await normal.locator('.planner-event-inline-time').isVisible(),false,'Tall cards hide the inline time');
    assert(await normal.locator('.planner-event-time-range').isVisible(),'Tall cards show the full time range');
    const tallLayout=await normal.evaluate(el=>({title:el.querySelector('strong').getBoundingClientRect().bottom,time:el.querySelector('.planner-event-time-range').getBoundingClientRect().top}));
    assert(tallLayout.time>=tallLayout.title,'The time range appears below the title when it fits');
    assert.equal(await short.locator('.planner-event-time-range').isVisible(),false,'Quarter-hour cards retain the compact layout');
    assert.equal(await page.locator('[data-planner-event-id="class"] .planner-event-copy').evaluate(el=>el.firstElementChild.tagName),'STRONG','Class cards also put their title before their time');
    await page.screenshot({path:`../docs/screenshots/planner-calendar-short-label-${width}.png`});
    await page.getByRole('button',{name:'Month',exact:true}).click();
    await page.locator('.fc-daygrid-event[data-planner-event-id="short"]').waitFor();
    assert.equal(await page.locator('.fc-daygrid-event[data-planner-event-id="short"] .planner-event-copy').evaluate(el=>el.firstElementChild.tagName),'STRONG','Month events also put the task title first');
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(`PASS proportional 15/30/60-minute heights, title visibility, tooltips and accessible names at ${width}px`);
  }
} finally {await browser?.close();await server.close();}
