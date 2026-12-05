import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {DateTime} from 'luxon';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
let browser, page;
const errors=[];
const holdShakes=async (dialog,selector)=>dialog.locator(selector).evaluateAll(elements=>{
  for(const element of elements) {
    const animate=element.animate.bind(element);
    element.animate=(...args)=>{const animation=animate(...args);animation.pause();animation.currentTime=60;return animation;};
  }
});
const finishShakes=async (dialog,selector)=>dialog.locator(selector).evaluateAll(elements=>{
  for(const element of elements) {element.getAnimations().forEach(animation=>animation.finish());delete element.animate;}
});
const timingFields='.date-time-input-inline .rounded-date-trigger, .planner-time-control > .editable-time-input, .planner-duration-input';
try {
  browser=await chromium.launch({channel:'msedge',headless:true});
  page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.exposeFunction('reportPlannerResizeError',message=>errors.push(message));
  await page.addInitScript(()=>{
    window.addEventListener('error',event=>{if(event.message?.includes('ResizeObserver'))void window.reportPlannerResizeError(event.message);});
    localStorage.setItem('gucToken','planner-test');
    localStorage.setItem('gucUser',JSON.stringify({id:'normal-test',role:'STUDENT',studentType:'NORMAL',fullName:'Planner Student'}));
  });
  let categories=[], tasks=[], counter=0, failSave=false, failList=false;
  const today=DateTime.now().setZone('Africa/Cairo').toISODate();
  const getBucket=task=>task.completed?'done':task.scheduledStart?'todo':'pending';
  const normalize=task=>({...task,bucket:getBucket(task)});
  const syncTiming=(task,body)=>{
    if('scheduledDate' in body || 'scheduledTime' in body) {
      task.scheduledStart=task.scheduledDate && task.scheduledTime ? DateTime.fromISO(`${task.scheduledDate}T${task.scheduledTime}`,{zone:'Africa/Cairo'}).toUTC().toISO() : null;
    } else if('scheduledStart' in body) {
      const start=task.scheduledStart && DateTime.fromISO(task.scheduledStart,{zone:'Africa/Cairo'});
      task.scheduledDate=start ? start.toISODate() : null;
      task.scheduledTime=start ? start.toFormat('HH:mm') : null;
    }
  };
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
      const task={id:String(++counter),createdAt:new Date().toISOString(),completed:false,scheduledStart:null,...body,revision:0};syncTiming(task,body);tasks.push(task);return send({task:normalize(task)},201);
    }
    if(path.startsWith('/api/planner/tasks/')) {
      if(failSave)return send({message:'Task could not be saved. Try again.'},500);
      const id=path.split('/').at(-1), task=tasks.find(item=>item.id===id);
      if(method==='DELETE') {tasks=tasks.filter(item=>item.id!==id);return send({message:'Deleted'});}
      if(task.revision!==body.revision)return send({message:'This task changed in another window. Refresh and try again.'},409);
      Object.assign(task,body,{revision:task.revision+1});syncTiming(task,body); return send({task:normalize(task)});
    }
    if(path==='/api/planner/events')return send({classMessage:'',events:[
      {id:'class-readonly',title:'CSEN 401 · Lecture',start:classStart.toISO(),end:classStart.plus({hours:1}).toISO(),editable:false,extendedProps:{kind:'class',location:'C6.203',description:'Computer programming\nRoom: C6.203'}},
      ...tasks.filter(task=>task.scheduledStart && task.durationMinutes!==null).map(task=>({id:task.id,title:task.title,start:task.scheduledStart,end:DateTime.fromISO(task.scheduledStart).plus({minutes:task.durationMinutes}).toISO(),editable:!task.completed,extendedProps:{kind:'task',task:normalize(task)}}))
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
  await dialog.getByLabel('Color',{exact:true}).fill('#ff0000');
  await dialog.getByRole('button',{name:'Add category',exact:true}).click();
  await dialog.getByText('Study',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Close Categories',exact:true}).click();
  await page.getByRole('button',{name:'New task',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'New task',exact:true});
  assert(await dialog.getByRole('radio',{name:'Place in Pending',exact:true}).isChecked());
  assert.equal(await dialog.getByRole('radio').count(),3,'Placement has Pending, Schedule and Done choices');
  assert.equal(await dialog.getByRole('checkbox').count(),0,'Completion is handled by the toggle');
  await dialog.getByText('Mark as done',{exact:true}).click();
  assert(await dialog.getByRole('radio',{name:'Mark as done',exact:true}).isChecked());
  assert.equal(await dialog.getByRole('spinbutton',{name:'Duration',exact:true}).count(),1,'Done shows optional scheduling controls');
  assert.equal(await dialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).evaluate(el=>el.required),false,'Done date is optional');
  await dialog.getByText('Place in Pending',{exact:true}).click();
  assert.equal(await dialog.getByRole('spinbutton',{name:'Duration',exact:true}).count(),0,'Pending hides schedule controls from accessibility and focus');
  const titleField=dialog.getByRole('textbox',{name:'Title',exact:true});
  await titleField.evaluate(el=>el.addEventListener('invalid',event=>{
    queueMicrotask(()=>{el.dataset.validationPopupSuppressed=String(event.defaultPrevented);});
  },{once:true}));
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  assert.equal(tasks.length,0,'An empty Title cannot be saved');
  assert.equal(await titleField.getAttribute('data-validation-popup-suppressed'),'true','Empty Title validation suppresses the browser popup');
  assert.equal(await titleField.evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(201, 54, 69)','Empty Title keeps its red error border');
  await dialog.getByRole('radio',{name:'Place in Pending',exact:true}).focus();
  await page.keyboard.press('ArrowRight');
  assert(await dialog.getByRole('radio',{name:'Schedule task',exact:true}).isChecked(),'Placement toggle supports keyboard selection');
  await dialog.locator('.date-time-input-12 .editable-time-input').waitFor();
  await page.waitForFunction(()=>{
    const wheel=document.querySelector('.planner-dialog .date-time-input-12 [role="spinbutton"]');
    return wheel && wheel.getAttribute('aria-valuetext')==='N/A' && Math.abs(wheel.scrollTop)<1;
  });
  for(const name of [/ hour$/,/ minute$/,'Duration']) {
    assert.equal(await dialog.getByRole('spinbutton',{name,exact:typeof name==='string'}).getAttribute('aria-valuetext'),'N/A','New timing wheels default to N/A');
  }
  await dialog.getByRole('spinbutton',{name:/ hour$/}).press('Enter');
  await dialog.getByRole('textbox',{name:/^Type .* hour$/}).fill('12');
  await dialog.getByRole('textbox',{name:/^Type .* hour$/}).press('Enter');
  await dialog.getByRole('spinbutton',{name:/ minute$/}).press('Enter');
  await dialog.getByRole('textbox',{name:/^Type .* minute$/}).fill('00');
  await dialog.getByRole('textbox',{name:/^Type .* minute$/}).press('Enter');
  await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Revise algorithms');
  assert.equal(await dialog.locator('.planner-required-label').innerText(),'Title *');
  assert(await dialog.getByRole('textbox',{name:'Title',exact:true}).evaluate(el=>el.required),'Title remains required');
  assert.equal(await dialog.getByText('Due date (optional)',{exact:true}).count(),0);
  assert.equal(await dialog.getByRole('textbox',{name:'Due date',exact:true}).evaluate(el=>el.required),false,'Due date remains optional');
  await dialog.getByLabel('Description',{exact:true}).fill('Trees and graphs');
  assert.equal(await dialog.locator('textarea[name="description"]').evaluate(el=>getComputedStyle(el).resize),'vertical');
  assert.equal(await dialog.getByText('Schedule (Cairo time)',{exact:true}).count(),0);
  await dialog.getByText('Date *',{exact:true}).waitFor();
  const minuteWheel=dialog.getByRole('spinbutton',{name:/ minute$/});
  await dialog.getByRole('button',{name:/^Increase .* minute$/}).click();
  assert.equal(await minuteWheel.getAttribute('aria-valuenow'),'15','Minute arrows advance by 15');
  await minuteWheel.press('ArrowUp');
  assert.equal(await minuteWheel.getAttribute('aria-valuenow'),'30','Keyboard minutes advance by 15');
  await minuteWheel.press('Enter');
  await dialog.getByRole('textbox',{name:/^Type .* minute$/}).fill('44');
  await dialog.getByRole('textbox',{name:/^Type .* minute$/}).press('Enter');
  assert.equal(await minuteWheel.getAttribute('aria-valuenow'),'45','Typed minutes snap to a quarter hour');
  await minuteWheel.press('ArrowUp');
  assert.equal(await minuteWheel.getAttribute('aria-valuetext'),'N/A','Minute wheel wraps through N/A before 00');
  await minuteWheel.press('ArrowUp');
  assert.equal(await minuteWheel.getAttribute('aria-valuenow'),'0');
  assert.deepEqual(await minuteWheel.locator('.time-wheel-value').allTextContents(),['N/A','00','15','30','45']);
  const hourWheel=dialog.getByRole('spinbutton',{name:/ hour$/});
  assert.deepEqual(await hourWheel.locator('.time-wheel-value').allTextContents(),['N/A',...Array.from({length:12},(_,index)=>String(index+1).padStart(2,'0'))]);
  await hourWheel.press('ArrowUp');
  assert.equal(await hourWheel.getAttribute('aria-valuetext'),'N/A','Hours wrap to the first N/A option');
  assert.equal(await minuteWheel.getAttribute('aria-valuenow'),'0','An unknown hour preserves the selected minutes');
  await dialog.locator('.editable-time-period').click();
  assert.equal(await dialog.locator('.editable-time-period').textContent(),'PM','The AM/PM button is restored');
  assert.equal(await hourWheel.getAttribute('aria-valuetext'),'N/A','Changing AM/PM does not fill a missing hour');
  await dialog.locator('.editable-time-period').click();
  await hourWheel.press('ArrowUp');
  assert.equal(await hourWheel.getAttribute('aria-valuenow'),'1','Hour N/A wraps to 1');
  await hourWheel.press('ArrowDown');
  await hourWheel.press('ArrowDown');
  assert.equal(await hourWheel.getAttribute('aria-valuenow'),'12');
  const duration=dialog.getByRole('spinbutton',{name:'Duration',exact:true});
  const typeDuration=async value=>{
    await duration.press('Enter');
    await dialog.getByRole('textbox',{name:'Type Duration',exact:true}).fill(String(value));
    await dialog.getByRole('textbox',{name:'Type Duration',exact:true}).press('Enter');
  };
  await typeDuration(60);
  await dialog.getByRole('button',{name:'Increase Duration',exact:true}).click();
  assert.equal(await duration.getAttribute('aria-valuenow'),'75');
  await duration.press('ArrowDown');
  assert.equal(await duration.getAttribute('aria-valuenow'),'60');
  await typeDuration(0);
  assert.equal(await duration.getAttribute('aria-valuenow'),'15');
  await dialog.getByRole('button',{name:'Decrease Duration',exact:true}).click();
  assert.equal(await duration.getAttribute('aria-valuetext'),'N/A','Duration offers N/A before the numeric values');
  assert(await dialog.getByRole('button',{name:'Decrease Duration',exact:true}).isDisabled());
  await typeDuration(1440);
  assert.equal(await duration.getAttribute('aria-valuenow'),'1440');
  assert(await dialog.getByRole('button',{name:'Increase Duration',exact:true}).isDisabled());
  await typeDuration(62);
  assert.equal(await duration.getAttribute('aria-valuenow'),'60');
  await minuteWheel.press('ArrowDown');
  await duration.press('Enter');
  await dialog.getByRole('textbox',{name:'Type Duration',exact:true}).fill('');
  await dialog.getByRole('textbox',{name:'Type Duration',exact:true}).press('Enter');
  await holdShakes(dialog,timingFields);
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  assert.equal(tasks.length,0,'Scheduling requires a date');
  assert(await dialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).evaluate(el=>el.validity.valueMissing));
  const dateBorder=()=>dialog.locator('.date-time-input-inline .rounded-date-trigger').evaluate(el=>getComputedStyle(el).borderTopColor);
  assert.equal(await dateBorder(),'rgb(201, 54, 69)','Required empty Date field has a red border after submit');
  for(const selector of ['.planner-time-control > .editable-time-input','.planner-duration-input']) {
    const invalidField=dialog.locator(selector);
    assert.equal(await invalidField.evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(201, 54, 69)','N/A fields turn red even when native date validation blocks submission');
    assert(await invalidField.evaluate(el=>el.getAnimations().some(animation=>animation.effect.getKeyframes().some(frame=>frame.transform))),'Each missing field shakes');
  }
  const dateShake=await dialog.locator('.date-time-input-inline .rounded-date-trigger').evaluate(el=>{
    const animation=el.getAnimations()[0];
    if(!animation)return null;
    animation.pause();animation.currentTime=60;
    const bounds=el.getBoundingClientRect(), clip=el.closest('.planner-schedule-clip').getBoundingClientRect();
    const shifted=bounds.left<el.parentElement.getBoundingClientRect().left;
    const contained=bounds.left>=clip.left && bounds.right<=clip.right;
    animation.finish();
    return {shifted,contained};
  });
  assert(dateShake?.shifted && dateShake.contained,'Date border remains inside the clipping area during a leftward shake');
  await finishShakes(dialog,timingFields);
  await minuteWheel.press('ArrowUp');
  await typeDuration(60);
  for(const selector of ['.planner-time-control > .editable-time-input','.planner-duration-input']) {
    assert.notEqual(await dialog.locator(selector).evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(201, 54, 69)','Correcting the field clears its error border');
  }
  assert.equal(await dialog.getByText('Enter a date in dd/mm/yyyy format.',{exact:true}).count(),0,'An empty required Date shows no message');
  await dialog.getByRole('textbox',{name:'Title',exact:true}).focus();
  assert.equal(await dateBorder(),'rgb(201, 54, 69)','Required Date border stays red when focus moves away');
  await dialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).fill(DateTime.fromISO(today).toFormat('dd/LL/yyyy'));
  assert.notEqual(await dateBorder(),'rgb(201, 54, 69)','Date error border clears after entering a valid date');
  await dialog.getByText('Place in Pending',{exact:true}).click();
  await dialog.getByText('Schedule task',{exact:true}).click();
  assert.equal(await dialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).inputValue(),DateTime.fromISO(today).toFormat('dd/LL/yyyy'),'Toggling preserves the entered schedule');
  await dialog.getByText('Place in Pending',{exact:true}).click();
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
  assert.equal(await dialog.getByRole('textbox',{name:'Title',exact:true}).inputValue(),'Revise algorithms');
  failSave=false;
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.locator('.planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  assert.equal(tasks.length,1);
  assert.equal(tasks[0].scheduledStart,null,'Pending saves without a schedule even after entering one');
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'New task','Modal restores focus after saving');
  await page.reload();
  await page.locator('.planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  console.log('PASS task creation, category selection, failed save recovery and reload persistence');
  const compactCard=page.locator('.planner-task-card').first();
  assert.equal((await compactCard.innerText()).replace(/\s+/g,' ').trim(),'Revise algorithms 60 min','Cards show only title and duration');
  assert.equal(await compactCard.getByRole('button').count(),1,'The whole card opens task details');
  assert.equal(await compactCard.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 0, 0)','Card background uses its red category color');
  assert.equal(await compactCard.locator('.planner-task-open').evaluate(el=>getComputedStyle(el).color),'rgb(0, 0, 0)','Red category cards use readable black text');
  const restingCard=await compactCard.boundingBox();
  const restingBorder=await compactCard.evaluate(el=>getComputedStyle(el).borderTopColor);
  await compactCard.hover();
  await compactCard.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
  assert(Math.abs((await compactCard.boundingBox()).y-restingCard.y+3)<1,'Hover lifts the card');
  assert.equal(await compactCard.evaluate(el=>getComputedStyle(el).borderTopColor),restingBorder,'Hover preserves the card border');
  assert.equal(await compactCard.locator('.planner-task-open').evaluate(el=>getComputedStyle(el).boxShadow),'none','Hover adds no inset border');
  assert.notEqual(await compactCard.evaluate(el=>getComputedStyle(el).boxShadow),'none','Hover adds a floating shadow');
  await page.mouse.move(0,0);
  await compactCard.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
  await compactCard.getByRole('button').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog',{name:'Task details',exact:true}).waitFor();
  await page.keyboard.press('Escape');

  await page.getByRole('button',{name:'New task',exact:true}).click();
  let optionalDialog=page.getByRole('dialog',{name:'New task',exact:true});
  await optionalDialog.getByRole('textbox',{name:'Title',exact:true}).fill('Optional completed task');
  await optionalDialog.getByText('Mark as done',{exact:true}).click();
  assert.equal(await optionalDialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).evaluate(el=>el.required),false);
  for(const name of [/ hour$/,/ minute$/,'Duration']) {
    assert.equal(await optionalDialog.getByRole('spinbutton',{name,exact:typeof name==='string'}).getAttribute('aria-valuetext'),'N/A','New completed tasks retain the N/A defaults');
  }
  await optionalDialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.locator('.planner-task-title').filter({hasText:'Optional completed task'}).waitFor();
  let optionalTask=tasks.find(task=>task.title==='Optional completed task');
  assert.equal(optionalTask.completed,true);
  assert.equal(optionalTask.scheduledDate,null);
  assert.equal(optionalTask.scheduledTime,null);
  assert.equal(optionalTask.durationMinutes,null,'Done saves with all timing details empty or N/A');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('tab',{name:/Done/}).click();
  await page.locator('.planner-task-title').filter({hasText:'Optional completed task'}).click();
  optionalDialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert.equal(await optionalDialog.getByRole('spinbutton',{name:/ hour$/}).getAttribute('aria-valuetext'),'N/A');
  assert.equal(await optionalDialog.getByRole('spinbutton',{name:/ minute$/}).getAttribute('aria-valuetext'),'N/A');
  assert.equal(await optionalDialog.getByRole('spinbutton',{name:'Duration',exact:true}).getAttribute('aria-valuetext'),'N/A');
  assert.equal(await optionalDialog.locator('.planner-duration-unit').textContent(),'min','Duration keeps its unit when N/A');
  await optionalDialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).fill(DateTime.fromISO(today).toFormat('dd/LL/yyyy'));
  await optionalDialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.locator('.planner-task-title').filter({hasText:'Optional completed task'}).click();
  optionalDialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert.equal(await optionalDialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).inputValue(),DateTime.fromISO(today).toFormat('dd/LL/yyyy'),'Date-only completion survives reopening');
  for(const width of [1440,390,320]) {
    await page.setViewportSize({width,height:900});
    await optionalDialog.evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished));});
    await optionalDialog.locator('.planner-task-footer').scrollIntoViewIfNeeded();
    assert(await optionalDialog.evaluate(el=>el.scrollWidth<=el.clientWidth),'N/A controls fit inside the dialog');
    if(width!==320)await page.screenshot({path:`../docs/screenshots/planner-completed-optional-${width}.png`});
  }
  await page.setViewportSize({width:1440,height:900});
  await optionalDialog.getByRole('spinbutton',{name:/ hour$/}).press('ArrowUp');
  await optionalDialog.getByRole('spinbutton',{name:/ minute$/}).press('ArrowUp');
  await optionalDialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.locator('.planner-task-title').filter({hasText:'Optional completed task'}).click();
  optionalDialog=page.getByRole('dialog',{name:'Task details',exact:true});
  optionalTask=tasks.find(task=>task.title==='Optional completed task');
  assert(optionalTask.scheduledStart);
  assert.equal(optionalTask.durationMinutes,null);
  assert.equal(await page.locator('.fc-event').filter({hasText:'Optional completed task'}).count(),0,'N/A duration creates no calendar block');
  const optionalRevision=optionalTask.revision;
  await optionalDialog.getByText('Schedule task',{exact:true}).click();
  await holdShakes(optionalDialog,'.planner-duration-input');
  await optionalDialog.getByRole('button',{name:'Save task',exact:true}).click();
  await optionalDialog.getByRole('alert').filter({hasText:'Choose a date, time and duration'}).waitFor();
  assert.equal(await optionalDialog.locator('.planner-duration-input').evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(201, 54, 69)');
  assert(await optionalDialog.locator('.planner-duration-input').evaluate(el=>el.getAnimations().length>0),'Missing duration shakes on submit');
  await finishShakes(optionalDialog,'.planner-duration-input');
  assert.equal(optionalTask.revision,optionalRevision,'Scheduling rejects N/A duration');
  await optionalDialog.getByText('Mark as done',{exact:true}).click();
  await optionalDialog.getByRole('spinbutton',{name:/ minute$/}).press('ArrowDown');
  await optionalDialog.getByText('Schedule task',{exact:true}).click();
  await optionalDialog.getByRole('button',{name:'Increase Duration',exact:true}).click();
  await holdShakes(optionalDialog,'.planner-time-control > .editable-time-input');
  await optionalDialog.getByRole('button',{name:'Save task',exact:true}).click();
  await optionalDialog.getByRole('alert').filter({hasText:'Choose a date, time and duration'}).waitFor();
  assert.equal(optionalTask.revision,optionalRevision,'Scheduling rejects N/A time');
  assert.equal(await optionalDialog.locator('.planner-time-control > .editable-time-input').evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(201, 54, 69)');
  assert(await optionalDialog.locator('.planner-time-control > .editable-time-input').evaluate(el=>el.getAnimations().length>0),'Missing time shakes on submit');
  await finishShakes(optionalDialog,'.planner-time-control > .editable-time-input');
  await optionalDialog.getByText('Mark as done',{exact:true}).click();
  await optionalDialog.getByRole('button',{name:'Delete task',exact:true}).click();
  await optionalDialog.getByRole('button',{name:'Confirm delete',exact:true}).click();
  await page.getByRole('tab',{name:/Pending/}).click();
  await page.locator('.planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  console.log('PASS optional completed details, N/A persistence, date-only editing and required active scheduling');

  const card=page.locator('.planner-task-card').first();
  const origin=await card.locator('.planner-task-title').boundingBox();
  const col=await page.locator('.fc-timegrid-col[data-date]').nth(2).boundingBox();
  const slot=await page.locator('.fc-timegrid-slot[data-time="10:00:00"]').last().boundingBox();
  await page.evaluate(()=>{
    window.plannerGrabAnimation=null;
    const observer=new MutationObserver(()=>{
      const ghost=document.querySelector('.planner-calendar-drag');
      const animation=ghost?.getAnimations().find(item=>item.effect.getKeyframes().some(frame=>frame.width));
      if(animation) {
        const frames=animation.effect.getKeyframes();
        window.plannerGrabAnimation={duration:animation.effect.getTiming().duration,fromWidth:parseFloat(frames[0].width),toWidth:parseFloat(frames.at(-1).width)};
        observer.disconnect();
      }
    });
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
  });
  await page.mouse.move(origin.x+20,origin.y+5);
  await page.mouse.down();
  await page.mouse.move(origin.x-15,origin.y+10,{steps:5});
  await page.waitForTimeout(150);
  const floatingCard=page.locator('.planner-task-card.fc-event-dragging');
  await floatingCard.waitFor();
  assert.equal(await floatingCard.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 0, 0)','The floating card keeps its red category color before reaching the calendar');
  assert.equal(await floatingCard.evaluate(el=>getComputedStyle(el).opacity),'1','The floating card keeps its full color opacity');
  await page.waitForFunction(()=>window.plannerGrabAnimation!==null);
  const morph=await page.evaluate(()=>window.plannerGrabAnimation);
  assert(morph.duration>=200 && morph.fromWidth>morph.toWidth,'Grabbing animates the panel card into the calendar width');
  await floatingCard.evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished));});
  assert.equal(await floatingCard.evaluate(el=>getComputedStyle(el).listStyleType),'none','The floating preview has no list bullet');
  assert.equal(await floatingCard.locator('button').count(),0,'The floating preview has calendar content instead of a native button');
  assert.equal(await floatingCard.locator('.planner-event-copy strong').textContent(),'Revise algorithms');
  const floatingSize=await floatingCard.boundingBox();
  await page.screenshot({path:'../docs/screenshots/planner-grab-calendar-shape-1440.png'});
  await page.mouse.move(col.x+col.width/2,slot.y+slot.height/2,{steps:20});
  await page.waitForTimeout(350);
  const preview=page.locator('.fc .fc-event-mirror').filter({hasText:'Revise algorithms'});
  await preview.waitFor();
  assert.equal(await preview.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 0, 0)','The pre-drop calendar preview is red rather than default blue');
  assert.equal(await preview.evaluate(el=>getComputedStyle(el).opacity),'1','The preview does not fade the category color');
  assert.equal(await preview.locator('.fc-event-main').evaluate(el=>getComputedStyle(el).color),'rgb(0, 0, 0)','Drag preview keeps readable text');
  const calendarSize=await preview.boundingBox();
  assert(Math.abs(floatingSize.width-calendarSize.width)<3 && Math.abs(floatingSize.height-calendarSize.height)<3,'Grabbed preview matches the calendar event dimensions');
  await page.mouse.move(col.x+col.width*1.5,slot.y+slot.height/2+26,{steps:8});
  assert.equal(await preview.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 0, 0)','Preview stays red while moving across the calendar');
  await page.screenshot({path:'../docs/screenshots/planner-drag-category-1440.png'});
  await page.mouse.move(col.x+col.width/2,slot.y+slot.height/2,{steps:8});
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
  await page.waitForFunction(()=>document.querySelector('.planner-task-duration')?.textContent.includes('90 min'));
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
  const shifted=page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===`/api/planner/tasks/${tasks[0].id}` && response.status()===200);
  await shiftEvent();
  await shifted;
  assert.notEqual(tasks[0].scheduledStart,oldTime,'Moving an event persists a new time');
  const completedStart=tasks[0].scheduledStart;
  await page.locator('.planner-task-title').click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  await dialog.getByText('Mark as done',{exact:true}).click();
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.getByRole('tab',{name:/Done/}).click();
  await page.locator('.planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  await page.locator('.planner-completed-event').waitFor();
  assert(tasks[0].completed);
  assert.equal(tasks[0].scheduledStart,completedStart,'Marking a scheduled task done preserves its calendar time');
  await page.locator('.planner-task-title').click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert(await dialog.getByRole('radio',{name:'Mark as done',exact:true}).isChecked(),'Completed tasks reopen with Done selected');
  await dialog.getByText('Schedule task',{exact:true}).click();
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  assert.equal(tasks[0].completed,false,'Selecting Schedule reopens a completed task');
  await page.getByRole('tab',{name:/To do/}).click();
  await page.locator('.planner-task-card').waitFor();
  const backEvent=await timedEvent.boundingBox(), pending=await page.getByRole('tab',{name:/Pending/}).boundingBox();
  await page.mouse.move(backEvent.x+backEvent.width/2,backEvent.y+18);await page.mouse.down();
  await page.mouse.move(pending.x+pending.width/2,pending.y+pending.height/2,{steps:20});await page.waitForTimeout(250);await page.mouse.up();
  await page.getByRole('tab',{name:/Pending/}).click();
  await page.locator('.planner-task-title').waitFor();
  assert.equal(tasks[0].scheduledStart,null);
  console.log('PASS external drag, Pending/To do/Done transitions, completed calendar visibility and unscheduling');

  await page.locator('.planner-task-title').click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  await dialog.getByText('Schedule task',{exact:true}).click();
  await dialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).fill(DateTime.fromISO(today).toFormat('dd/LL/yyyy'));
  const time=dialog.locator('.editable-time-input');
  await time.getByRole('spinbutton',{name:/ hour$/}).press('Enter');
  await time.getByRole('textbox',{name:/^Type .* hour$/}).fill('10');
  await time.getByRole('textbox',{name:/^Type .* hour$/}).press('Enter');
  await time.getByRole('spinbutton',{name:/ minute$/}).press('Enter');
  await time.getByRole('textbox',{name:/^Type .* minute$/}).fill('00');
  await time.getByRole('textbox',{name:/^Type .* minute$/}).press('Enter');
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert(tasks[0].scheduledStart,'Task details provide the keyboard scheduling path');
  await page.getByRole('button',{name:'Day',exact:true}).click();
  const classBox=await page.locator('.planner-class-event').boundingBox();
  const taskBox=await page.locator('.fc-timegrid-event').filter({hasText:'Revise algorithms'}).boundingBox();
  assert(classBox.x+classBox.width<=taskBox.x+2 || taskBox.x+taskBox.width<=classBox.x+2,'Overlapping class/task blocks sit side by side');
  await page.locator('.planner-class-event').click();
  await page.getByRole('dialog',{name:'University class',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Month',exact:true}).click();
  await page.locator('.planner-task-title').click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert(await dialog.getByRole('radio',{name:'Schedule task',exact:true}).isChecked(),'Scheduled tasks reopen in scheduling mode');
  await dialog.getByText('Place in Pending',{exact:true}).click();
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.getByRole('tab',{name:/Pending/}).click();
  await page.locator('.planner-task-title').waitFor();
  assert.equal(tasks[0].scheduledStart,null,'Switching an existing task to Pending removes its schedule on save');
  const monthOrigin=await page.locator('.planner-task-title').boundingBox();
  const monthCell=await page.locator(`.fc-daygrid-day[data-date="${today}"]`).boundingBox();
  await page.mouse.move(monthOrigin.x+15,monthOrigin.y+5);await page.mouse.down();
  await page.mouse.move(monthOrigin.x-15,monthOrigin.y+10,{steps:5});await page.waitForTimeout(150);
  await page.mouse.move(monthCell.x+monthCell.width/2,monthCell.y+monthCell.height/2,{steps:20});await page.waitForTimeout(350);await page.mouse.up();
  await page.getByRole('dialog',{name:'Task details',exact:true}).waitFor();
  assert(await page.getByRole('dialog',{name:'Task details',exact:true}).getByRole('radio',{name:'Schedule task',exact:true}).isChecked(),'Calendar drops open in scheduling mode');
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
      await taskDialog.evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished));});
      await page.screenshot({path:`../docs/screenshots/planner-pending-${width}.png`});
      await taskDialog.getByText('Schedule task',{exact:true}).click();
      await taskDialog.locator('.date-time-input-12 .editable-time-input').waitFor();
      await taskDialog.evaluate(async element=>{await Promise.all(element.getAnimations({subtree:true}).map(animation=>animation.finished));});
      const scheduleDate=await taskDialog.locator('.date-time-input-inline .rounded-date-trigger').boundingBox();
      const scheduleTime=await taskDialog.locator('.date-time-input-inline .editable-time-input').boundingBox();
      const durationField=await taskDialog.locator('.planner-duration-input').boundingBox();
      if(width===1440) {
        assert(Math.abs(scheduleDate.y-scheduleTime.y)<1 && Math.abs(scheduleTime.y-durationField.y)<1,'Schedule, time and duration share one row');
        assert(scheduleDate.x<scheduleTime.x && scheduleTime.x<durationField.x,'Schedule, time and duration appear in order');
      } else {
        assert(scheduleDate.y<scheduleTime.y && scheduleTime.y<durationField.y,'Schedule fields stack on narrow screens');
      }
      assert(await taskDialog.evaluate(el=>el.scrollWidth<=el.clientWidth),'Task fields fit inside the dialog');
      assert.equal(await taskDialog.getByRole('button',{name:'Cancel',exact:true}).count(),0,'Task dialog has no Cancel button');
      const saveButton=await taskDialog.getByRole('button',{name:'Save task',exact:true}).boundingBox();
      const footer=await taskDialog.locator('.planner-task-footer').boundingBox();
      assert(Math.abs(saveButton.x+saveButton.width-footer.x-footer.width)<1,'Save task stays at the right of the footer');
      assert.equal(await taskDialog.getByRole('checkbox').count(),0,'No separate completion checkbox remains');
      const close=taskDialog.getByRole('button',{name:'Close New task',exact:true});
      const closeBackground=await close.evaluate(el=>getComputedStyle(el).backgroundColor);
      await close.hover();
      assert.equal(await close.evaluate(el=>getComputedStyle(el).color),'rgb(180, 35, 24)','Close icon turns red on hover');
      assert.equal(await close.evaluate(el=>getComputedStyle(el).backgroundColor),closeBackground,'Close hover preserves the background');
      const descriptionField=taskDialog.locator('textarea[name="description"]');
      const originalDescriptionHeight=await descriptionField.evaluate(el=>el.style.height);
      const resizeHandle=await descriptionField.boundingBox();
      await page.mouse.move(resizeHandle.x+resizeHandle.width-6,resizeHandle.y+resizeHandle.height-6);
      await page.mouse.down();
      await page.mouse.move(resizeHandle.x+resizeHandle.width-6,Math.min(880,resizeHandle.y+resizeHandle.height+700),{steps:12});
      await page.mouse.up();
      await page.waitForTimeout(100);
      assert((await descriptionField.boundingBox()).height<=160,'Native description resizing stops at the height cap');
      if(width===1440)assert((await descriptionField.boundingBox()).height>resizeHandle.height+20,'Native textarea drag actually resizes the description');
      await taskDialog.getByText('Place in Pending',{exact:true}).click();
      await taskDialog.evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished));});
      await descriptionField.evaluate(el=>{el.style.height='2000px';});
      await taskDialog.getByText('Schedule task',{exact:true}).click();
      await taskDialog.evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished));});
      await page.waitForTimeout(100);
      const descriptionLayout=await taskDialog.evaluate(el=>({scroll:el.scrollHeight,client:el.clientHeight,height:el.querySelector('textarea').offsetHeight,max:el.querySelector('textarea').style.maxHeight}));
      assert(descriptionLayout.scroll<=descriptionLayout.client+1,`Description growth cannot create a dialog scrollbar: ${JSON.stringify(descriptionLayout)}`);
      await descriptionField.evaluate((el,height)=>{el.style.height=height;},originalDescriptionHeight);
      await page.mouse.move(0,0);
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
  failList=true;await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('alert').filter({hasText:'Tasks temporarily unavailable'}).waitFor();
  failList=false;await page.getByRole('button',{name:'Retry tasks',exact:true}).click();
  await page.locator('.planner-task-title').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'New task',exact:true}).click();
  assert.equal(await page.getByRole('dialog',{name:'New task',exact:true}).evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.getByRole('dialog',{name:'New task',exact:true}).getByText('Schedule task',{exact:true}).click();
  assert.equal(await page.locator('.planner-schedule-reveal').evaluate(el=>getComputedStyle(el).transitionDuration),'0s','Scheduling respects reduced motion');
  await page.keyboard.press('Escape');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.planner-task-title').click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  for(const width of [1440,390,320]) {
    await page.setViewportSize({width,height:900});
    await dialog.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
    const heading=await dialog.getByRole('heading',{name:'Task details',exact:true}).boundingBox();
    const created=await dialog.locator('header .planner-dialog-subtitle').boundingBox();
    assert(Math.abs(created.x-heading.x)<1 && Math.abs(created.y-heading.y-heading.height-2)<1,'Created date sits directly beneath Task details with a 2px gap');
    assert.equal(await dialog.locator('form').getByText(/^Created /).count(),0,'Created date is removed from the form body');
    await dialog.locator('.planner-task-footer').scrollIntoViewIfNeeded();
    const deleteButton=await dialog.getByRole('button',{name:'Delete task',exact:true}).boundingBox();
    const saveButton=await dialog.getByRole('button',{name:'Save task',exact:true}).boundingBox();
    assert(Math.abs(deleteButton.y-saveButton.y)<1 && Math.abs(deleteButton.x+deleteButton.width+8-saveButton.x)<1,'Delete task sits next to Save task');
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),'Task details actions fit the dialog');
    assert.equal(await dialog.getByRole('radio',{name:'Mark as done',exact:true}).count(),1,'Completion remains available in the toggle');
    const deleteAction=dialog.getByRole('button',{name:'Delete task',exact:true});
    await deleteAction.hover();
    assert.equal(await deleteAction.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(180, 35, 24)','Delete task has a solid red hover background');
    assert.equal(await deleteAction.evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)','Delete task text is white on hover');
    await deleteAction.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
    if(width!==320)await page.screenshot({path:`../docs/screenshots/planner-task-details-${width}.png`});
    await page.mouse.move(0,0);
    await deleteAction.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
  }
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
