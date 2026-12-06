import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {DateTime} from 'luxon';

const zone='Africa/Cairo';
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
let browser;
try {
  browser=await chromium.launch({channel:'msedge',headless:true});
  const today=DateTime.now().setZone(zone).toISODate();
  for(const mobile of [false,true]) {
    const context=await browser.newContext({viewport:{width:mobile?390:1440,height:900},hasTouch:mobile,isMobile:mobile});
    const page=await context.newPage();
    const errors=[],tasks=[];
    let failSave=false,posted=null;
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      localStorage.setItem('gucToken','selection-test');
      localStorage.setItem('gucUser',JSON.stringify({id:'selection-test',role:'STUDENT',studentType:'NORMAL',fullName:'Planner Student'}));
    });
    await page.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      if(!path.startsWith('/api/'))return route.continue();
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
      const send=(json,status=200)=>route.fulfill({json,status,headers});
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
      if(path==='/api/planner/categories')return send({categories:[]});
      if(path==='/api/planner/tasks') {
        if(req.method()==='POST') {
          posted=req.postDataJSON();
          if(failSave)return send({message:'Selection save failed. Try again.'},500);
          const task={...posted,id:`selected-${tasks.length}`,revision:0,scheduledStart:DateTime.fromISO(`${posted.scheduledDate}T${posted.scheduledTime}`,{zone}).toISO()};
          tasks.push(task);return send({task},201);
        }
        return send({tasks:[],counts:{pending:0,todo:tasks.length,done:0},total:0,page:1,pageSize:50});
      }
      if(path==='/api/planner/events')return send({classMessage:'',events:[
        {id:'class',title:'Lecture',start:`${today}T07:30:00+02:00`,end:`${today}T08:00:00+02:00`,editable:false,extendedProps:{kind:'class',location:'C6.203'}},
        ...tasks.map(task=>({id:task.id,title:task.title,start:task.scheduledStart,end:DateTime.fromISO(task.scheduledStart).plus({minutes:task.durationMinutes}).toISO(),extendedProps:{kind:'task',task}}))]});
      return send({notifications:[],unreadCount:0,student:{studentType:'NORMAL'},status:'PROCESSED',type:'STANDARD',courses:[],weeklyActivities:[],registeredCreditHours:0});
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/my/planner`);
    await page.locator('.fc-timegrid-slot').first().waitFor();
    const dialog=page.getByRole('dialog',{name:'Schedule task',exact:true});
    const cdp=mobile?await context.newCDPSession(page):null;
    const touch=async(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
    const point=async(time,date=today,scroll=true)=>{
      const [hour,minute]=time.split(':').map(Number);
      const slot=page.locator(`.fc-timegrid-slot-lane[data-time="${String(hour).padStart(2,'0')}:${minute<30?'00':'30'}:00"]`);
      const col=page.locator(`.fc-timegrid-col[data-date="${date}"]`);
      if(scroll) {
        await col.scrollIntoViewIfNeeded();
        await slot.evaluate(el=>{
          const scroller=el.closest('.fc-scroller');
          scroller.scrollTop+=el.getBoundingClientRect().top-scroller.getBoundingClientRect().top-120;
        });
      }
      const s=await slot.boundingBox(),c=await col.boundingBox();
      return {x:c.x+c.width*.6,y:s.y+s.height*(minute%30)/30+3};
    };
    const drag=async(start,end,up=false)=>{
      await point(start);
      const b=await point(end,today,false);
      const first=await point(start,today,false);
      const from=up?b:first,to=up?first:b;
      if(start===end)to.y+=7;
      if(mobile) {
        await touch('touchStart',from.x,from.y);await page.waitForTimeout(600);
        // Cross Chromium's touch slop, then adjust the selection precisely.
        await touch('touchMove',to.x,to.y+35);await page.waitForTimeout(50);
        await touch('touchMove',to.x,to.y);await page.waitForTimeout(100);
      } else {
        await page.mouse.move(from.x,from.y);await page.mouse.down();
        await page.mouse.move(to.x,to.y,{steps:10});
      }
      assert(await page.locator('.fc-highlight').count()>0,'Selection previews before release');
      if(up)await page.screenshot({path:`../docs/screenshots/planner-selection-${mobile?390:1440}.png`});
      if(mobile)await touch('touchEnd');else await page.mouse.up();
      await dialog.waitFor();
      assert.equal(await page.getByRole('dialog').count(),1,'Exactly one form opens');
      assert.equal(await page.locator('.fc-highlight').count(),0,'Selection clears on opening');
    };
    const check=async(minutes,start)=>{
      assert(await dialog.getByRole('radio',{name:'Schedule task',exact:true}).isChecked());
      assert.equal(await dialog.getByRole('spinbutton',{name:'Duration',exact:true}).getAttribute('aria-valuenow'),String(minutes));
      assert.equal(await dialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).inputValue(),DateTime.fromISO(today).toFormat('dd/LL/yyyy'));
      const [h,m]=start.split(':').map(Number);
      assert.equal(await dialog.getByRole('spinbutton',{name:/ hour$/}).getAttribute('aria-valuenow'),String(h%12||12));
      assert.equal(await dialog.getByRole('spinbutton',{name:/ minute$/}).getAttribute('aria-valuenow'),String(m));
    };
    for(const view of ['Week','Day']) {
      await page.getByRole('button',{name:view,exact:true}).click();
      for(const [end,duration,up] of [['07:00',15,false],['07:15',30,false],['08:15',90,true]]) {
        // FullCalendar includes the final 15-minute slot under the pointer.
        await drag('07:00',end,up);await check(duration,'07:00');
        await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
        assert.equal(tasks.length,0,'Canceling never persists a task');
      }
    }
    const clickPoint=await point('09:00');
    if(mobile) { await touch('touchStart',clickPoint.x,clickPoint.y);await touch('touchEnd'); }
    else await page.mouse.click(clickPoint.x,clickPoint.y);
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('spinbutton',{name:'Duration',exact:true}).getAttribute('aria-valuetext'),'N/A','Single click/tap preserves its original duration default');
    await page.keyboard.press('Escape');
    if(mobile) {
      const from=await point('09:00');
      const scroller=page.locator('.fc-timegrid-body').locator('xpath=ancestor::div[contains(@class,"fc-scroller")][1]');
      const before=await scroller.evaluate(el=>el.scrollTop);
      await touch('touchStart',from.x,from.y);
      for(let step=1;step<=5;step++) { await touch('touchMove',from.x,from.y-step*20);await page.waitForTimeout(20); }
      await touch('touchEnd');await page.waitForTimeout(200);
      assert.equal(await page.getByRole('dialog').count(),0,'A normal swipe does not create a task');
      assert(await scroller.evaluate(el=>el.scrollTop)>before,'A normal swipe scrolls the calendar');
    } else {
      await page.getByRole('button',{name:'Week',exact:true}).click();
      const a=await point('09:00');
      const columns=await page.locator('.fc-timegrid-col[data-date]').evaluateAll(els=>els.map(el=>({date:el.dataset.date,x:el.getBoundingClientRect().x+el.getBoundingClientRect().width*.6})));
      const other=columns.find(col=>col.date!==today);
      await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(other.x,a.y+26,{steps:10});await page.mouse.up();
      assert.equal(await page.getByRole('dialog').count(),0,'Cross-day selection is rejected');
      await page.getByRole('button',{name:'Day',exact:true}).click();
    }
    await drag('23:30','23:45');await check(30,'23:30');
    await page.keyboard.press('Escape');
    await drag('07:00','07:15');await check(30,'07:00');
    await dialog.locator('input[name="title"]').fill('Selected range');
    failSave=true;
    await dialog.getByRole('button',{name:'Save task',exact:true}).click();
    await dialog.getByRole('alert').filter({hasText:'Selection save failed'}).waitFor();
    await check(30,'07:00');
    assert.equal(await dialog.locator('input[name="title"]').inputValue(),'Selected range');
    failSave=false;
    await dialog.getByRole('button',{name:'Save task',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    await page.locator('[data-planner-event-id="selected-0"]').waitFor();
    assert.equal(posted.scheduledDate,today);assert.equal(posted.scheduledTime,'07:00');assert.equal(posted.durationMinutes,30);
    assert(await page.getByRole('tab',{name:/Pending/}).getAttribute('aria-selected')==='true','Saving retains Pending');
    await page.getByRole('button',{name:'Month',exact:true}).click();
    const tomorrow=DateTime.fromISO(today).plus({days:1}).toISODate();
    await page.locator(`.fc-daygrid-day[data-date="${tomorrow}"] .fc-daygrid-day-frame`).click({position:{x:10,y:35}});
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('spinbutton',{name:'Duration',exact:true}).getAttribute('aria-valuetext'),'N/A','Month click keeps existing duration behavior');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors,[]);
    console.log(`PASS ${mobile?'touch 390px':'mouse 1440px'} Week/Day selection, overlaps, upward drag, midnight, preview, prefilling, cancel, failure recovery, save, single click, Month click and ${mobile?'swipe scrolling':'cross-day rejection'}`);
    await context.close();
  }
} finally {await browser?.close();await server.close();}
