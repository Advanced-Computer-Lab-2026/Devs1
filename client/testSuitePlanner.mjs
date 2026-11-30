import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {DateTime} from 'luxon';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
let browser, page;
const errors=[];
try {
  browser=await chromium.launch({channel:'msedge',headless:true});
  page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    localStorage.setItem('gucToken','planner-test');
    localStorage.setItem('gucUser',JSON.stringify({id:'normal-test',role:'STUDENT',studentType:'NORMAL',fullName:'Planner Student'}));
  });
  let categories=[], tasks=[], counter=0, failSave=false, failList=false;
  const today=DateTime.now().setZone('Africa/Cairo').toISODate();
  const getBucket=task=>task.completed?'done':task.scheduledStart?'todo':'pending';
  const normalize=task=>({...task,bucket:getBucket(task)});
  const classStart=DateTime.fromISO(`${today}T10:00`,{zone:'Africa/Cairo'});
  await page.route('**/api/**',async route=>{
    const req=route.request(), url=new URL(req.url()), path=url.pathname, method=req.method();
    if(!path.startsWith('/api/'))return route.continue();
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS'};
    const send=(json,status=200)=>route.fulfill({headers,status,json});
    if(method==='OPTIONS')return route.fulfill({status:204,headers});
    const body=['POST','PATCH','DELETE'].includes(method)?req.postDataJSON():null;
    if(path==='/api/planner/categories') {
      if(method==='GET')return send({categories});
      const category={_id:String(++counter),...body,revision:0}; categories.push(category); return send({category},201);
    }
    if(path.startsWith('/api/planner/categories/')) {
      const id=path.split('/').at(-1), item=categories.find(cat=>cat._id===id);
      if(method==='DELETE') {categories=categories.filter(cat=>cat._id!==id);tasks=tasks.map(task=>task.category===id?{...task,category:null,revision:task.revision+1}:task);return send({message:'Deleted'});}
      Object.assign(item,body,{revision:item.revision+1}); return send({category:item});
    }
    if(path==='/api/planner/tasks') {
      if(method==='GET') {
        if(failList)return send({message:'Tasks temporarily unavailable'},500);
        const filtered=tasks.filter(task=>(!url.searchParams.get('search')||task.title.toLowerCase().includes(url.searchParams.get('search').toLowerCase()))&&(!url.searchParams.get('category')||(url.searchParams.get('category')==='none'?!task.category:task.category===url.searchParams.get('category'))));
        const selected=filtered.filter(task=>getBucket(task)===url.searchParams.get('bucket'));
        return send({tasks:selected.map(normalize),counts:Object.fromEntries(['pending','todo','done'].map(bucket=>[bucket,filtered.filter(task=>getBucket(task)===bucket).length])),total:selected.length,page:1,pageSize:50});
      }
      if(failSave)return send({message:'Task could not be saved. Try again.'},500);
      const task={id:String(++counter),createdAt:new Date().toISOString(),completed:false,scheduledStart:null,...body,revision:0};tasks.push(task);return send({task:normalize(task)},201);
    }
    if(path.startsWith('/api/planner/tasks/')) {
      if(failSave)return send({message:'Task could not be saved. Try again.'},500);
      const id=path.split('/').at(-1), task=tasks.find(item=>item.id===id);
      if(method==='DELETE') {tasks=tasks.filter(item=>item.id!==id);return send({message:'Deleted'});}
      if(task.revision!==body.revision)return send({message:'This task changed in another window. Refresh and try again.'},409);
      Object.assign(task,body,{revision:task.revision+1}); return send({task:normalize(task)});
    }
    if(path==='/api/planner/events')return send({classMessage:'',events:[
      {id:'class-readonly',title:'CSEN 401 · Lecture',start:classStart.toISO(),end:classStart.plus({hours:1}).toISO(),editable:false,extendedProps:{kind:'class',location:'C6.203',description:'Computer programming\nRoom: C6.203'}},
      ...tasks.filter(task=>task.scheduledStart).map(task=>({id:task.id,title:task.title,start:task.scheduledStart,end:DateTime.fromISO(task.scheduledStart).plus({minutes:task.durationMinutes}).toISO(),editable:!task.completed,extendedProps:{kind:'task',task:normalize(task)}}))
    ]});
    return send({notifications:[],unreadCount:0,student:{studentType:'NORMAL'},status:'PROCESSED',type:'STANDARD',courses:[],weeklyActivities:[],registeredCreditHours:0});
  });
  const url=`http://127.0.0.1:${server.httpServer.address().port}/my/planner`;
  await page.goto(url);
  await page.getByRole('group',{name:'Calendar controls',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Planner',exact:true}).count(),0);
  assert.equal(await page.getByText('Cairo time',{exact:true}).count(),0);
  assert.equal(await page.getByText('Drag a pending task onto the calendar, or choose a date to add one.',{exact:true}).count(),0);
  await page.getByRole('heading',{name:'A little space to start',exact:true}).waitFor();
  await page.getByRole('button',{name:'Manage categories',exact:true}).first().click();
  let dialog=page.getByRole('dialog',{name:'Categories',exact:true});
  await dialog.getByLabel('New category', {exact:true}).fill('Study');
  await dialog.getByRole('button',{name:'Add category',exact:true}).click();
  await dialog.getByText('Study',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Close Categories',exact:true}).click();
  await page.getByRole('button',{name:'New task',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'New task',exact:true});
  await dialog.locator('.editable-time-input').waitFor();
  await page.waitForFunction(()=>{
    const wheel=document.querySelector('.planner-dialog .editable-time-input [role="spinbutton"]');
    return wheel && wheel.getAttribute('aria-valuenow')==='12' && Math.abs(wheel.scrollTop-264)<1;
  });
  await dialog.getByLabel('Title',{exact:true}).fill('Revise algorithms');
  await dialog.getByLabel('Description',{exact:true}).fill('Trees and graphs');
  await dialog.getByRole('combobox',{name:/^Category/}).selectOption(categories[0]._id);
  await dialog.getByRole('textbox',{name:'Due date',exact:true}).fill('31/02/2026');
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await dialog.getByText('Enter a valid date in dd/mm/yyyy format.',{exact:true}).waitFor();
  assert.equal(tasks.length,0,'Invalid calendar dates cannot be saved');
  await dialog.getByRole('textbox',{name:'Due date',exact:true}).fill(DateTime.fromISO(today).plus({days:7}).toFormat('dd/LL/yyyy'));
  await dialog.getByRole('button',{name:'Open Due date calendar',exact:true}).click();
  await page.getByRole('dialog',{name:'Due date calendar',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  assert(await dialog.isVisible(),'Escape dismisses the date picker without closing the task dialog');
  failSave=true;
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await dialog.getByRole('alert').waitFor();
  assert.equal(await dialog.getByLabel('Title',{exact:true}).inputValue(),'Revise algorithms');
  failSave=false;
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.locator('.planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  assert.equal(tasks.length,1);
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'New task','Modal restores focus after saving');
  await page.reload();
  await page.locator('.planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  console.log('PASS task creation, category selection, failed save recovery and reload persistence');

  const card=page.locator('.planner-task-card').first();
  const origin=await card.locator('.planner-task-category').boundingBox();
  const col=await page.locator('.fc-timegrid-col[data-date]').nth(2).boundingBox();
  const slot=await page.locator('.fc-timegrid-slot[data-time="10:00:00"]').last().boundingBox();
  await page.mouse.move(origin.x+20,origin.y+5);
  await page.mouse.down();
  await page.mouse.move(origin.x-15,origin.y+10,{steps:5});
  await page.waitForTimeout(150);
  await page.mouse.move(col.x+col.width/2,slot.y+slot.height/2,{steps:20});
  await page.waitForTimeout(350);
  await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('[role="tab"][aria-selected="true"]')?.textContent==='Pending0');
  assert(tasks[0].scheduledStart,'Dragging a task schedules it');
  await page.getByRole('tab',{name:/To do/}).click();
  await page.locator('.planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  const timedEvent=page.locator('.fc-timegrid-event').filter({hasText:'Revise algorithms'});
  await timedEvent.hover();
  const handle=await timedEvent.locator('.fc-event-resizer-end').boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);
  await page.mouse.down();await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2+26,{steps:10});await page.waitForTimeout(250);await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('.planner-task-meta')?.textContent.includes('90 min'));
  assert.equal(tasks[0].durationMinutes,90,'Resizing persists task duration');
  const shiftEvent=async()=>{
    const event=await timedEvent.boundingBox();
    await page.mouse.move(event.x+event.width/2,event.y+18);await page.mouse.down();
    await page.mouse.move(event.x+event.width/2,event.y+44,{steps:12});await page.waitForTimeout(250);await page.mouse.up();
  };
  const oldTime=tasks[0].scheduledStart;
  failSave=true;await shiftEvent();
  await page.getByRole('alert').filter({hasText:'Task could not be saved. Try again.'}).waitFor();
  assert.equal(tasks[0].scheduledStart,oldTime,'Failed drag preserves the saved time');
  failSave=false;
  await page.getByRole('button',{name:'Refresh tasks',exact:true}).click();
  await page.locator('.planner-task-title').waitFor();
  const previousLabel=await page.locator('.planner-task-scheduled').textContent();
  await shiftEvent();
  await page.waitForFunction(old=>document.querySelector('.planner-task-scheduled')?.textContent!==old,previousLabel);
  assert.notEqual(tasks[0].scheduledStart,oldTime,'Moving an event persists a new time');
  await page.getByRole('button',{name:'Complete Revise algorithms',exact:true}).click();
  await page.getByRole('tab',{name:/Done/}).click();
  await page.locator('.planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  await page.locator('.planner-completed-event').waitFor();
  assert(tasks[0].completed);
  await page.getByRole('button',{name:'Reopen Revise algorithms',exact:true}).click();
  await page.getByRole('tab',{name:/To do/}).click();
  await page.getByRole('button',{name:'Return to Pending',exact:true}).waitFor();
  const backEvent=await timedEvent.boundingBox(), pending=await page.getByRole('tab',{name:/Pending/}).boundingBox();
  await page.mouse.move(backEvent.x+backEvent.width/2,backEvent.y+18);await page.mouse.down();
  await page.mouse.move(pending.x+pending.width/2,pending.y+pending.height/2,{steps:20});await page.waitForTimeout(250);await page.mouse.up();
  await page.getByRole('tab',{name:/Pending/}).click();
  await page.locator('.planner-task-title').waitFor();
  assert.equal(tasks[0].scheduledStart,null);
  console.log('PASS external drag, Pending/To do/Done transitions, completed calendar visibility and unscheduling');

  await page.getByRole('button',{name:'Choose a time →',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  await dialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).fill(DateTime.fromISO(today).toFormat('dd/LL/yyyy'));
  const time=dialog.locator('.editable-time-input');
  await time.getByRole('spinbutton',{name:/ hour$/}).press('Enter');
  await time.getByRole('textbox',{name:/^Type .* hour$/}).fill('10');
  await time.getByRole('textbox',{name:/^Type .* hour$/}).press('Enter');
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.locator('.planner-task-scheduled').waitFor();
  await page.getByRole('button',{name:'Day',exact:true}).click();
  const classBox=await page.locator('.planner-class-event').boundingBox();
  const taskBox=await page.locator('.fc-timegrid-event').filter({hasText:'Revise algorithms'}).boundingBox();
  assert(classBox.x+classBox.width<=taskBox.x+2 || taskBox.x+taskBox.width<=classBox.x+2,'Overlapping class/task blocks sit side by side');
  await page.locator('.planner-class-event').click();
  await page.getByRole('dialog',{name:'University class',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Month',exact:true}).click();
  await page.getByRole('button',{name:'Return to Pending',exact:true}).click();
  await page.getByRole('tab',{name:/Pending/}).click();
  await page.locator('.planner-task-title').waitFor();
  const monthOrigin=await page.locator('.planner-task-category').boundingBox();
  const monthCell=await page.locator(`.fc-daygrid-day[data-date="${today}"]`).boundingBox();
  await page.mouse.move(monthOrigin.x+15,monthOrigin.y+5);await page.mouse.down();
  await page.mouse.move(monthOrigin.x-15,monthOrigin.y+10,{steps:5});await page.waitForTimeout(150);
  await page.mouse.move(monthCell.x+monthCell.width/2,monthCell.y+monthCell.height/2,{steps:20});await page.waitForTimeout(350);await page.mouse.up();
  await page.getByRole('dialog',{name:'Task details',exact:true}).waitFor();
  assert.equal(tasks[0].scheduledStart,null,'Month drop awaits confirmation');
  await page.keyboard.press('Escape');
  console.log('PASS keyboard scheduling alternative, side-by-side overlap, read-only class details, month drop confirmation/cancel');

  await page.getByRole('searchbox',{name:'Search tasks',exact:true}).fill('no match');
  await page.getByRole('heading',{name:'No matching tasks',exact:true}).waitFor();
  await page.getByRole('searchbox',{name:'Search tasks',exact:true}).fill('');
  await page.locator('.planner-task-title').waitFor();
  await page.getByRole('button',{name:'Manage categories',exact:true}).first().click();
  dialog=page.getByRole('dialog',{name:'Categories',exact:true});
  await dialog.getByRole('button',{name:'Edit Study',exact:true}).click();
  await dialog.getByLabel('Category name',{exact:true}).fill('Coursework');
  await dialog.getByRole('button',{name:'Save category',exact:true}).click();
  await dialog.getByText('Coursework',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Delete Coursework',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirm delete category',exact:true}).click();
  await dialog.getByText('No categories yet. Add your first one below.',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Close Categories',exact:true}).click();
  assert.equal(tasks[0].category,null);
  for(const width of [1440,1024,768,390,320]) {
    await page.setViewportSize({width,height:900});
    await page.getByRole('button',{name:'Week',exact:true}).click();
    await page.waitForTimeout(150);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`No horizontal page overflow at ${width}px`);
    if(width>850) {
      const nav=await page.locator('.advisor-navigation-island').boundingBox();
      const toolbar=await page.locator('.planner-calendar-toolbar').boundingBox();
      const body=await page.locator('.planner-calendar-body').boundingBox();
      assert(Math.abs((body.y-nav.y-nav.height)-(toolbar.x-nav.x-nav.width))<1,'Navigation bottom and right gaps match');
      assert.equal(Math.round(body.y-nav.y-nav.height),8,'Navigation uses an even 8px notch');
      assert(toolbar.y<=nav.y+1,'Calendar toolbar sits at the top of the container');
    }
    if([1440,390].includes(width))await page.screenshot({path:`../docs/screenshots/planner-${width}.png`,fullPage:true});
    if([1440,390].includes(width)) {
      await page.getByRole('button',{name:'New task',exact:true}).click();
      const taskDialog=page.getByRole('dialog',{name:'New task',exact:true});
      await taskDialog.locator('.editable-time-input').waitFor();
      await taskDialog.evaluate(async element=>{await Promise.all(element.getAnimations().map(animation=>animation.finished));});
      await page.screenshot({path:`../docs/screenshots/planner-fields-${width}.png`});
      await taskDialog.getByRole('button',{name:'Open Due date calendar',exact:true}).click();
      const popup=await page.getByRole('dialog',{name:'Due date calendar',exact:true}).boundingBox();
      assert(popup.x>=0 && popup.x+popup.width<=width,'Calendar popup stays within the viewport');
      await page.keyboard.press('Escape');
      assert(await taskDialog.isVisible());
      await page.keyboard.press('Escape');
    }
    console.log(`PASS ${width}px responsive layout`);
  }
  failList=true;await page.reload();
  await page.getByRole('alert').filter({hasText:'Tasks temporarily unavailable'}).waitFor();
  failList=false;await page.getByRole('button',{name:'Retry tasks',exact:true}).click();
  await page.locator('.planner-task-title').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'New task',exact:true}).click();
  assert.equal(await page.getByRole('dialog',{name:'New task',exact:true}).evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.keyboard.press('Escape');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.planner-task-title').click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  await dialog.getByRole('button',{name:'Delete task',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirm delete',exact:true}).click();
  await page.getByRole('heading',{name:'A little space to start',exact:true}).waitFor();
  assert.equal(tasks.length,0);
  assert.deepEqual(errors,[]);
  console.log('PASS search, category deletion, task-list retry and no browser runtime errors');
} catch(error) {
  console.error('Browser errors:',errors);
  console.error('Page content:',await page?.locator('body').innerText());
  await page?.screenshot({path:'../docs/screenshots/planner-test-failure.png',fullPage:true});
  throw error;
} finally {await browser?.close();await server.close();}
