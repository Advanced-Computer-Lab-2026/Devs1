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
  let categories=[], tasks=[], counter=0, failSave=false, failList=false, failCategorySave=false;
  let saveGate=null, eventsGate=null, tasksGate=null;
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
      if(failCategorySave)return send({message:'Category could not be saved. Try again.'},500);
      const category={_id:String(++counter),...body,revision:0}; categories.push(category); return send({category},201);
    }
    if(path.startsWith('/api/planner/categories/')) {
      if(method==='PATCH' && failCategorySave)return send({message:'Category could not be saved. Try again.'},500);
      const id=path.split('/').at(-1), item=categories.find(cat=>cat._id===id);
      if(method==='DELETE') {categories=categories.filter(cat=>cat._id!==id);tasks=tasks.map(task=>task.category===id?{...task,category:null,revision:task.revision+1}:task);return send({message:'Deleted'});}
      Object.assign(item,body,{revision:item.revision+1}); return send({category:item});
    }
    if(path==='/api/planner/tasks') {
      if(method==='GET') {
        if(tasksGate)await tasksGate;
        if(failList)return send({message:'Tasks temporarily unavailable'},500);
        const filtered=tasks.filter(task=>(!url.searchParams.get('search')||task.title.toLowerCase().includes(url.searchParams.get('search').toLowerCase()))&&(!url.searchParams.get('category')||(url.searchParams.get('category')==='none'?!task.category:task.category===url.searchParams.get('category'))));
        const selected=filtered.filter(task=>getBucket(task)===url.searchParams.get('bucket'));
        return send({tasks:selected.map(normalize),counts:Object.fromEntries(['pending','todo','done'].map(bucket=>[bucket,filtered.filter(task=>getBucket(task)===bucket).length])),total:selected.length,page:1,pageSize:50});
      }
      if(failSave)return send({message:'Task could not be saved. Try again.'},500);
      const task={id:String(++counter),createdAt:new Date().toISOString(),completed:false,scheduledStart:null,...body,revision:0};syncTiming(task,body);tasks.push(task);return send({task:normalize(task)},201);
    }
    if(path.startsWith('/api/planner/tasks/')) {
      if(method==='GET' && path.endsWith('/sessions')) {
        return send({sessions:[],total:0,page:Number(url.searchParams.get('page') || 1),pageSize:50});
      }
      if(method==='PATCH' && saveGate)await saveGate;
      if(failSave)return send({message:'Task could not be saved. Try again.'},500);
      const id=path.split('/').at(-1), task=tasks.find(item=>item.id===id);
      if(!task)return send({message:'Task not found.'},404);
      if(method==='DELETE') {tasks=tasks.filter(item=>item.id!==id);return send({message:'Deleted'});}
      if(task.revision!==body.revision)return send({message:'This task changed in another window. Refresh and try again.'},409);
      Object.assign(task,body,{revision:task.revision+1});syncTiming(task,body); return send({task:normalize(task)});
    }
    if(path==='/api/planner/events') {
      if(eventsGate)await eventsGate;
      return send({classMessage:'',events:[
      {id:'class-readonly',title:'CSEN 401 · Lecture',start:classStart.toISO(),end:classStart.plus({hours:1}).toISO(),editable:false,extendedProps:{kind:'class',location:'C6.203',description:'Computer programming\nRoom: C6.203'}},
      ...tasks.filter(task=>task.scheduledStart && task.durationMinutes!==null).map(task=>({id:task.id,title:task.title,start:task.scheduledStart,end:DateTime.fromISO(task.scheduledStart).plus({minutes:task.durationMinutes}).toISO(),editable:!task.completed,extendedProps:{kind:'task',task:normalize(task)}}))
      ]});
    }
    return send({notifications:[],unreadCount:0,student:{studentType:'NORMAL'},status:'PROCESSED',type:'STANDARD',courses:[],weeklyActivities:[],registeredCreditHours:0});
  });
  const url=`http://127.0.0.1:${server.httpServer.address().port}/my/planner`;
  await page.goto(url);
  await page.getByRole('group',{name:'Calendar controls',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Planner',exact:true}).count(),0);
  assert.equal(await page.getByText('Cairo time',{exact:true}).count(),0);
  assert.equal(await page.getByText('Drag a pending task onto the calendar, or choose a date to add one.',{exact:true}).count(),0);
  await page.getByRole('heading',{name:'A little space to start',exact:true}).waitFor();
  await page.getByRole('button',{name:'New task',exact:true}).click();
  let pendingDialog=page.getByRole('dialog',{name:'New task',exact:true});
  await pendingDialog.getByRole('textbox',{name:'Title',exact:true}).fill('Dated pending task');
  const pendingDate=pendingDialog.getByRole('textbox',{name:'Pending task date',exact:true});
  assert.equal(await pendingDate.evaluate(el=>el.required),false,'Pending date is optional');
  await pendingDate.fill('01/12/2026');
  for(const width of [1440,390,320]) {
    await page.setViewportSize({width,height:900});
    assert(await pendingDate.isVisible(),'Pending date is visible on desktop and mobile');
    assert(await pendingDialog.evaluate(el=>el.scrollWidth<=el.clientWidth),'Pending date fits the dialog');
  }
  await page.setViewportSize({width:1440,height:900});
  await pendingDialog.getByRole('button',{name:'Save task',exact:true}).click();
  const datedCard=page.locator('.planner-task-list .planner-task-title').filter({hasText:'Dated pending task'});
  await datedCard.waitFor();
  assert.equal(tasks[0].scheduledDate,'2026-12-01');
  assert.equal(tasks[0].scheduledTime,null);
  assert.equal(tasks[0].scheduledStart,null,'A date alone keeps the task Pending');
  await page.reload({waitUntil:'domcontentloaded'});
  await datedCard.click();
  pendingDialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert.equal(await pendingDialog.getByRole('textbox',{name:'Pending task date',exact:true}).inputValue(),'01/12/2026','Date survives reload and reopening');
  await pendingDialog.getByRole('textbox',{name:'Pending task date',exact:true}).fill('02/12/2026');
  await pendingDialog.getByRole('button',{name:'Save task',exact:true}).click();
  await datedCard.click();
  pendingDialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert.equal(await pendingDialog.getByRole('textbox',{name:'Pending task date',exact:true}).inputValue(),'02/12/2026','Existing pending date can be changed');
  await pendingDialog.getByRole('textbox',{name:'Pending task date',exact:true}).fill('');
  await pendingDialog.getByRole('button',{name:'Save task',exact:true}).click();
  await datedCard.click();
  pendingDialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert.equal(await pendingDialog.getByRole('textbox',{name:'Pending task date',exact:true}).inputValue(),'','Pending date can be cleared');
  assert.equal(tasks[0].scheduledDate,null);
  await pendingDialog.getByRole('button',{name:'Delete task',exact:true}).click();
  await pendingDialog.getByRole('button',{name:'Confirm delete',exact:true}).click();
  await page.getByRole('heading',{name:'A little space to start',exact:true}).waitFor();
  console.log('PASS optional pending date create, persist, edit, clear and mobile layouts');
  await page.getByRole('button',{name:'Manage categories',exact:true}).first().click();
  let dialog=page.getByRole('dialog',{name:'Categories',exact:true});
  assert.equal(await dialog.getByRole('textbox').count(),0,'The categories modal contains only the category list and add button');
  await dialog.getByRole('button',{name:'New category',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'New category',exact:true});
  await dialog.getByLabel('Category name', {exact:true}).fill('Discard this');
  await page.keyboard.press('Escape');
  dialog=page.getByRole('dialog',{name:'Categories',exact:true});
  await dialog.waitFor();
  assert.equal(categories.length,0,'Canceling category creation makes no changes');
  assert(await dialog.getByRole('button',{name:'New category',exact:true}).evaluate(el=>el===document.activeElement),'Canceling restores focus to the plus button');
  await dialog.getByRole('button',{name:'New category',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'New category',exact:true});
  await dialog.getByLabel('Category name', {exact:true}).fill('Study');
  assert.equal(await dialog.getByText('Choose a name and color. Categories are private to your Planner.',{exact:true}).count(),0,'Settings omits the category hint');
  assert(await dialog.locator('.planner-color-picker-panel').isVisible(),'New category opens with the palette expanded');
  await dialog.getByRole('textbox',{name:'Hex color',exact:true}).fill('#ff0000');
  assert.equal(await dialog.getByRole('spinbutton',{name:'Red',exact:true}).inputValue(),'255','Hex updates the RGB values');
  assert.equal(await dialog.getByRole('spinbutton',{name:'Green',exact:true}).inputValue(),'0');
  assert.equal(await dialog.getByRole('button',{name:'Close color picker',exact:true}).count(),0,'The new category palette stays open');
  failCategorySave=true;
  await dialog.getByRole('button',{name:'Add category',exact:true}).click();
  await dialog.getByRole('alert').filter({hasText:'Category could not be saved'}).waitFor();
  assert.equal(await dialog.getByLabel('Category name',{exact:true}).inputValue(),'Study','A failed save retains category input');
  failCategorySave=false;
  await dialog.getByRole('button',{name:'Add category',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  dialog=page.getByRole('dialog',{name:'Categories',exact:true});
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
  await page.locator('.planner-task-list .planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  assert.equal(tasks.length,1);
  assert.equal(tasks[0].scheduledStart,null,'Pending saves without a schedule even after entering one');
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'New task','Modal restores focus after saving');
  await page.reload();
  await page.locator('.planner-task-list .planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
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
  await page.locator('.planner-task-list .planner-task-title').filter({hasText:'Optional completed task'}).waitFor();
  let optionalTask=tasks.find(task=>task.title==='Optional completed task');
  assert.equal(optionalTask.completed,true);
  assert.equal(optionalTask.scheduledDate,null);
  assert.equal(optionalTask.scheduledTime,null);
  assert.equal(optionalTask.durationMinutes,null,'Done saves with all timing details empty or N/A');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('tab',{name:/Done/}).click();
  await page.locator('.planner-task-list .planner-task-title').filter({hasText:'Optional completed task'}).click();
  optionalDialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert.equal(await optionalDialog.getByRole('spinbutton',{name:/ hour$/}).getAttribute('aria-valuetext'),'N/A');
  assert.equal(await optionalDialog.getByRole('spinbutton',{name:/ minute$/}).getAttribute('aria-valuetext'),'N/A');
  assert.equal(await optionalDialog.getByRole('spinbutton',{name:'Duration',exact:true}).getAttribute('aria-valuetext'),'N/A');
  assert.equal(await optionalDialog.locator('.planner-duration-unit').textContent(),'min','Duration keeps its unit when N/A');
  await optionalDialog.getByRole('textbox',{name:'Scheduled Start date',exact:true}).fill(DateTime.fromISO(today).toFormat('dd/LL/yyyy'));
  await optionalDialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.locator('.planner-task-list .planner-task-title').filter({hasText:'Optional completed task'}).click();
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
  await page.locator('.planner-task-list .planner-task-title').filter({hasText:'Optional completed task'}).click();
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
  await page.locator('.planner-task-list .planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  console.log('PASS optional completed details, N/A persistence, date-only editing and required active scheduling');

  for(const title of ['Queue follow-up A','Queue follow-up B'])tasks.push({id:String(++counter),title,description:'',createdAt:new Date().toISOString(),completed:false,scheduledStart:null,durationMinutes:30,category:null,revision:0});
  await page.reload();
  await page.locator('.planner-task-list .planner-task-card').nth(2).waitFor();
  await page.evaluate(()=>{
    window.plannerListSlides=[];
    for(const element of document.querySelectorAll('.planner-task-list .planner-task-card')) {
      const animate=element.animate.bind(element);
      element.animate=(frames,options)=>{
        if(frames[0]?.translate)window.plannerListSlides.push({id:element.dataset.plannerTaskId,from:frames[0].translate,to:frames.at(-1).translate});
        return animate(frames,options);
      };
    }
  });
  const queueCards=page.locator('.planner-task-list .planner-task-card');
  const follower=queueCards.nth(1);
  const followerId=await follower.getAttribute('data-planner-task-id');
  const queueOrder=await page.locator('.planner-task-list .planner-task-title').allTextContents();
  await page.evaluate(()=>{
    window.plannerReturnCopies=0;
    new MutationObserver(records=>{
      for(const record of records)for(const element of record.addedNodes) {
        if(element instanceof HTMLElement && element.matches('.planner-task-returning'))window.plannerReturnCopies++;
      }
    }).observe(document.body,{childList:true});
  });
  for(const reduce of [false,true]) {
    await page.emulateMedia({reducedMotion:reduce?'reduce':'no-preference'});
    await page.evaluate(()=>{window.plannerListSlides=[];});
    const before=await follower.evaluate(el=>el.offsetTop);
    const grab=await queueCards.first().locator('.planner-task-title').boundingBox();
    await page.mouse.move(grab.x+15,grab.y+5);await page.mouse.down();
    await page.mouse.move(grab.x-25,grab.y+10,{steps:5});
    await page.locator('body > .planner-calendar-drag').waitFor();
    assert((await follower.evaluate(el=>el.offsetTop))<before,'The next task occupies the removed card slot while dragging');
    const upward=await page.evaluate(id=>window.plannerListSlides.filter(slide=>slide.id===id),followerId);
    assert.equal(upward.length>0,!reduce,'Following cards animate upward unless reduced motion is enabled');
    if(!reduce)assert(parseFloat(upward[0].from.split(' ')[1])>0,'Upward movement starts at the previous lower position');
    const pendingArea=await page.locator('.planner-task-list').boundingBox();
    await page.mouse.move(pendingArea.x+pendingArea.width/2,grab.y+35,{steps:10});
    await page.evaluate(()=>{
      window.plannerPreviewVisibleAtRelease=null;
      document.addEventListener('pointerup',()=>{
        const mirror=document.querySelector('body > .planner-calendar-drag');
        window.plannerPreviewVisibleAtRelease=!!mirror && getComputedStyle(mirror).visibility!=='hidden' && getComputedStyle(mirror).display!=='none';
      },{capture:true,once:true});
    });
    await page.mouse.up();
    assert.equal(await page.evaluate(()=>window.plannerPreviewVisibleAtRelease),false,'Releasing inside Pending hides the floating preview before drag cleanup can move it');
    await page.waitForFunction(()=>!document.querySelector('.planner-task-in-flight, .planner-task-return-destination'));
    await queueCards.evaluateAll(async elements=>{await Promise.all(elements.flatMap(el=>el.getAnimations().map(animation=>animation.finished)));});
    assert.equal(await follower.evaluate(el=>el.offsetTop),before,'Canceling restores the original slot for every following card');
    assert.deepEqual(await page.locator('.planner-task-list .planner-task-title').allTextContents(),queueOrder);
    assert.equal(await page.evaluate(()=>window.plannerReturnCopies),0,'Canceled drags restore in place without a flying return copy');
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>{window.plannerListSlides=[];});
  const lastCard=queueCards.nth(2);
  const lastId=await lastCard.getAttribute('data-planner-task-id');
  const lastTop=await lastCard.evaluate(el=>el.offsetTop);
  for(const title of ['Queue follow-up A','Queue follow-up B']) {
    await page.locator('.planner-task-list .planner-task-title').filter({hasText:title}).click();
    const details=page.getByRole('dialog',{name:'Task details',exact:true});
    await details.getByRole('button',{name:'Delete task',exact:true}).click();
    await details.getByRole('button',{name:'Confirm delete',exact:true}).click();
    await details.waitFor({state:'hidden'});
    await page.locator('.planner-task-list .planner-task-title').filter({hasText:title}).waitFor({state:'hidden'});
    if(title==='Queue follow-up A') {
      const remaining=page.locator(`[data-planner-task-id="${lastId}"]`);
      assert((await remaining.evaluate(el=>el.offsetTop))<lastTop,'Deleting a card closes the gap');
      assert(await page.evaluate(id=>window.plannerListSlides.some(slide=>slide.id===id && parseFloat(slide.from.split(' ')[1])>0),lastId),'The surviving card slides upward after deletion');
      await remaining.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
    }
  }
  console.log('PASS Pending list upward slides, canceled-drag restoration, middle-card deletion and reduced motion');

  const card=page.locator('.planner-task-card').first();
  let origin=await card.locator('.planner-task-title').boundingBox();
  const col=await page.locator('.fc-timegrid-col[data-date]').nth(2).boundingBox();
  const slot=await page.locator('.fc-timegrid-slot[data-time="10:00:00"]').last().boundingBox();
  const sourceCard=page.locator('.planner-task-list .planner-task-card').first();
  const sourcePosition=await sourceCard.boundingBox();
  const pendingOrder=await page.locator('.planner-task-list .planner-task-title').allTextContents();
  const pendingRevision=tasks[0].revision;
  for(const reduce of [false,true]) {
    await page.emulateMedia({reducedMotion:reduce?'reduce':'no-preference'});
    await page.mouse.move(origin.x+20,origin.y+5);
    await page.mouse.down();
    await page.mouse.move(origin.x-15,origin.y+10,{steps:5});
    await page.locator('body > .planner-calendar-drag').waitFor();
    assert.equal(await sourceCard.evaluate(el=>getComputedStyle(el).visibility),'hidden','The pending source disappears while dragging');
    await page.mouse.move(20,20,{steps:10});
    await page.mouse.up();
    await page.waitForFunction(()=>!document.querySelector('.planner-task-in-flight, .planner-task-return-destination'));
    assert(await sourceCard.isVisible(),'Canceling restores the pending card');
    assert.deepEqual(await page.locator('.planner-task-list .planner-task-title').allTextContents(),pendingOrder,'Canceling preserves the original task order');
    assert.equal(await sourceCard.evaluate(el=>el.getAnimations().length>0),!reduce,'Return feedback respects reduced motion');
    await sourceCard.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
    assert(Math.abs((await sourceCard.boundingBox()).y-sourcePosition.y)<1,'The task returns to its original position');
    assert.equal(tasks[0].revision,pendingRevision,'Canceled drops do not save changes');
    assert.equal(tasks[0].scheduledStart,null,'Canceled drops leave the task pending');
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
  console.log('PASS pending source hiding, animated cancellation, original placement and reduced motion');
  failSave=true;
  let releaseFailedSave;
  saveGate=new Promise(resolve=>{releaseFailedSave=resolve;});
  await page.mouse.move(origin.x+20,origin.y+5);await page.mouse.down();
  await page.mouse.move(col.x+col.width/2,slot.y+slot.height/2,{steps:20});
  await page.waitForTimeout(250);await page.mouse.up();
  const droppedCard=page.locator('.fc-timegrid-event:not(.fc-event-mirror)').filter({hasText:'Revise algorithms'});
  await droppedCard.waitFor();
  assert.equal(tasks[0].scheduledStart,null,'The dropped card is visible before the save response');
  assert.equal(await sourceCard.count(),0,'The pending source is removed while saving');
  releaseFailedSave();saveGate=null;
  await page.getByRole('alert').filter({hasText:'Task could not be saved'}).waitFor();
  await sourceCard.waitFor();
  assert.equal(await droppedCard.count(),0,'A failed save removes the optimistic calendar card');
  assert.equal(tasks[0].scheduledStart,null,'A failed drop preserves the pending task');
  await sourceCard.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
  failSave=false;
  origin=await sourceCard.locator('.planner-task-title').boundingBox();
  console.log('PASS immediate calendar placement before save and rollback after failed save');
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
  assert.equal(await sourceCard.evaluate(el=>getComputedStyle(el).visibility),'hidden','Pending has no visible duplicate during a calendar drag');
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
  let releaseSave, releaseEvents, releaseScheduledList;
  saveGate=new Promise(resolve=>{releaseSave=resolve;});
  eventsGate=new Promise(resolve=>{releaseEvents=resolve;});
  tasksGate=new Promise(resolve=>{releaseScheduledList=resolve;});
  await page.mouse.up();
  await droppedCard.waitFor();
  assert.equal(tasks[0].scheduledStart,null,'The calendar card appears while the save is still blocked');
  assert.equal(await sourceCard.count(),0,'The dropped task is absent from Pending while saving');
  const scheduleSaved=page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===`/api/planner/tasks/${tasks[0].id}`);
  releaseSave();saveGate=null;
  await scheduleSaved;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await sourceCard.count(),0,'The task never reappears in Pending after save while the task list refresh is blocked');
  assert(tasks[0].scheduledStart,'Dragging a task schedules it');
  assert.equal(await droppedCard.count(),1,'The calendar card stays visible while the event refresh is blocked');
  releaseScheduledList();tasksGate=null;
  await page.waitForFunction(()=>document.querySelector('[role="tab"][aria-selected="true"]')?.textContent==='Pending0');
  releaseEvents();eventsGate=null;
  await page.getByRole('tab',{name:/To do/}).click();
  await page.locator('.planner-task-list .planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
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
  await page.locator('.planner-task-list .planner-task-title').waitFor();
  const shifted=page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===`/api/planner/tasks/${tasks[0].id}` && response.status()===200);
  await shiftEvent();
  await shifted;
  assert.notEqual(tasks[0].scheduledStart,oldTime,'Moving an event persists a new time');
  const completedStart=tasks[0].scheduledStart;
  await page.locator('.planner-task-list .planner-task-title').click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  await dialog.getByText('Mark as done',{exact:true}).click();
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.getByRole('tab',{name:/Done/}).click();
  await page.locator('.planner-task-list .planner-task-title').filter({hasText:'Revise algorithms'}).waitFor();
  await page.locator('.planner-completed-event').waitFor();
  assert(tasks[0].completed);
  assert.equal(tasks[0].scheduledStart,completedStart,'Marking a scheduled task done preserves its calendar time');
  const doneOrigin=await page.locator('.planner-task-list .planner-task-card').boundingBox();
  await page.locator('.planner-task-list .planner-task-title').click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert(await dialog.getByRole('radio',{name:'Mark as done',exact:true}).isChecked(),'Completed tasks reopen with Done selected');
  await dialog.getByText('Schedule task',{exact:true}).click();
  failSave=true;
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await dialog.getByRole('alert').filter({hasText:'Task could not be saved'}).waitFor();
  assert(tasks[0].completed,'A failed Done-to-To-do save keeps the task completed');
  assert.equal(await page.locator('.planner-calendar-transfer').count(),0,'A failed reopening does not start an animation');
  assert.equal(await page.locator('.planner-completed-event').count(),1,'The completed calendar block remains after a failed reopening');
  failSave=false;
  let releaseDoneTasks,releaseDoneEvents;
  tasksGate=new Promise(resolve=>{releaseDoneTasks=resolve;});
  eventsGate=new Promise(resolve=>{releaseDoneEvents=resolve;});
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(tasks[0].completed,false,'Selecting Schedule reopens a completed task');
  const doneFlight=page.locator('.planner-calendar-transfer');
  await doneFlight.waitFor();
  await page.waitForFunction(()=>document.querySelector('.planner-calendar-transfer')?.getAnimations().length>0);
  const doneFlightOrigin=await doneFlight.evaluate(el=>({left:parseFloat(el.style.left),top:parseFloat(el.style.top)}));
  assert(Math.abs(doneFlightOrigin.left-doneOrigin.x)<4 && Math.abs(doneFlightOrigin.top-doneOrigin.y)<4,'Reopening a task animates from its Done card');
  assert.equal(await page.locator('.planner-completed-event').count(),0,'The old completed calendar block is removed before the new one lands');
  assert.equal(await page.locator('.fc-timegrid-event').filter({hasText:'Revise algorithms'}).count(),1,'Reopening creates a single calendar event');
  await doneFlight.waitFor({state:'detached'});
  assert(await timedEvent.isVisible(),'The reopened calendar event is visible before refresh completes');
  assert.equal(tasks[0].scheduledStart,completedStart,'Reopening preserves the existing schedule');
  assert.equal(await page.getByRole('tab',{name:/Done/}).getAttribute('aria-selected'),'true','Reopening keeps the right container on Done');
  releaseDoneTasks();tasksGate=null;releaseDoneEvents();eventsGate=null;
  console.log('PASS Done-to-To-do animation, original schedule, no duplicate events and failed-save recovery');
  await page.getByRole('tab',{name:/To do/}).click();
  await page.locator('.planner-task-card').waitFor();
  for(const shouldFail of [true,false]) {
    await page.emulateMedia({reducedMotion:shouldFail?'reduce':'no-preference'});
    if(!shouldFail) {
      await page.getByRole('tab',{name:/Pending/}).click();
      await page.getByRole('heading',{name:'A little space to start',exact:true}).waitFor();
    }
    const backEvent=await timedEvent.boundingBox();
    const pending=await (shouldFail?page.getByRole('tab',{name:/Pending/}):page.locator('.planner-task-list')).boundingBox();
    const scheduledBeforeDrop=tasks[0].scheduledStart;
    let releaseUnschedule, releaseTasks, releaseCalendar;
    saveGate=new Promise(resolve=>{releaseUnschedule=resolve;});
    tasksGate=new Promise(resolve=>{releaseTasks=resolve;});
    eventsGate=new Promise(resolve=>{releaseCalendar=resolve;});
    failSave=shouldFail;
    await page.mouse.move(backEvent.x+backEvent.width/2,backEvent.y+18);await page.mouse.down();
    await page.mouse.move(pending.x+pending.width/2,pending.y+pending.height/2,{steps:20});await page.waitForTimeout(250);
    await page.evaluate(id=>{
      window.calendarVisibleAtPendingRelease=null;
      document.addEventListener('pointerup',()=>{
        window.calendarVisibleAtPendingRelease=[...document.querySelectorAll('[data-planner-event-id]')].some(element=>element.dataset.plannerEventId===id && getComputedStyle(element).visibility!=='hidden' && getComputedStyle(element).display!=='none');
      },{capture:true,once:true});
    },tasks[0].id);
    await page.mouse.up();
    assert.equal(await page.evaluate(()=>window.calendarVisibleAtPendingRelease),false,'The calendar source and all drag mirrors disappear synchronously on release');
    const arriving=page.locator('.planner-task-list .planner-task-arriving');
    await arriving.waitFor({state:'attached'});
    const transferCopy=page.locator('.planner-pending-transfer');
    if(shouldFail)assert.equal(await transferCopy.count(),0,'Reduced motion returns directly to Pending');
    else {
      await transferCopy.waitFor();
      const frames=await transferCopy.evaluate(el=>el.getAnimations()[0].effect.getKeyframes());
      assert(parseFloat(frames.at(-1).width)>parseFloat(frames[0].width),'The calendar card grows to the actual Pending card width');
      assert.notEqual(frames.at(-1).transform,'matrix(1, 0, 0, 1, 0, 0)','The transfer moves into the Pending destination');
      const origin=await transferCopy.evaluate(el=>({left:parseFloat(el.style.left),top:parseFloat(el.style.top)}));
      assert(Math.abs(origin.left-backEvent.x)<3 && Math.abs(origin.top-backEvent.y)<3,'The transfer begins at the original calendar card, not at the Pending tab');
      await transferCopy.evaluate(el=>{const animation=el.getAnimations()[0];animation.pause();animation.currentTime=240;});
      await page.screenshot({path:'../docs/screenshots/planner-transfer-to-pending-1440.png'});
      await transferCopy.evaluate(el=>el.getAnimations()[0].play());
      await transferCopy.waitFor({state:'detached'});
      assert(await arriving.isVisible(),'The destination is revealed when the transfer lands');
    }
    assert.equal(await page.evaluate(()=>window.plannerReturnCopies),0,'Returning to Pending never creates a flying return copy');
    assert.equal(await timedEvent.count(),0,'Dropping on Pending removes the calendar event before the save');
    assert.equal(tasks[0].scheduledStart,scheduledBeforeDrop,'Pending appears before the backend changes');
    assert.equal(await page.getByRole('tab',{name:/Pending/}).getAttribute('aria-selected'),'true','The Pending tab opens immediately');
    assert.equal(await page.getByRole('tab',{name:/Pending/}).textContent(),'Pending1','The Pending count updates immediately');
    assert.equal(await arriving.evaluate(el=>getComputedStyle(el).animationName),'none','The landing does not restart a second arrival animation');
    const unscheduled=page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===`/api/planner/tasks/${tasks[0].id}`);
    releaseUnschedule();saveGate=null;
    await unscheduled;
    if(shouldFail) {
      await page.getByRole('alert').filter({hasText:'Task could not be saved'}).waitFor();
      await timedEvent.waitFor();
      assert.equal(await arriving.count(),0,'A failed save removes the temporary Pending card');
      assert.equal(tasks[0].scheduledStart,scheduledBeforeDrop,'A failed move preserves the saved calendar time');
    } else {
      assert.equal(tasks[0].scheduledStart,null,'The task is saved in Pending');
      assert.equal(await arriving.count(),1,'Pending stays visible while the list refresh is blocked');
      assert.equal(await timedEvent.count(),0,'The event stays off the calendar while refresh is blocked');
    }
    failSave=false;
    releaseTasks();tasksGate=null;
    releaseCalendar();eventsGate=null;
    if(shouldFail) {
      await page.getByRole('button',{name:'Refresh tasks',exact:true}).click();
      await page.getByRole('tab',{name:/To do/}).click();
      await page.locator('.planner-task-list .planner-task-title').waitFor();
    } else {
      await page.waitForFunction(()=>!document.querySelector('.planner-task-arriving'));
      assert.equal(await page.locator('.planner-task-list .planner-task-card').count(),1,'Refresh does not duplicate the Pending card');
    }
  }
  assert.equal(tasks[0].scheduledStart,null);
  console.log('PASS instant calendar-to-Pending transfer, counts, animation, slow refresh and failed-save rollback');
  console.log('PASS external drag, Pending/To do/Done transitions, completed calendar visibility and unscheduling');

  const schedulingOrigin=await page.locator('.planner-task-list .planner-task-card').first().boundingBox();
  await page.locator('.planner-task-list .planner-task-title').click();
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
  failSave=true;
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await dialog.getByRole('alert').filter({hasText:'Task could not be saved'}).waitFor();
  assert.equal(tasks[0].scheduledStart,null,'A failed form scheduling save leaves the task Pending');
  assert.equal(await page.locator('.planner-calendar-transfer').count(),0,'Failed scheduling does not animate an unsaved calendar card');
  failSave=false;
  let releaseSchedulingTasks,releaseSchedulingEvents;
  tasksGate=new Promise(resolve=>{releaseSchedulingTasks=resolve;});
  eventsGate=new Promise(resolve=>{releaseSchedulingEvents=resolve;});
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert(tasks[0].scheduledStart,'Task details provide the keyboard scheduling path');
  const schedulingFlight=page.locator('.planner-calendar-transfer');
  await schedulingFlight.waitFor();
  await page.waitForFunction(()=>document.querySelector('.planner-calendar-transfer')?.getAnimations().length>0);
  const schedulingFrom=await schedulingFlight.evaluate(el=>({left:parseFloat(el.style.left),top:parseFloat(el.style.top)}));
  assert(Math.abs(schedulingFrom.left-schedulingOrigin.x)<4 && Math.abs(schedulingFrom.top-schedulingOrigin.y)<4,'Form scheduling animates from the original Pending card');
  await schedulingFlight.waitFor({state:'detached'});
  const schedulingTarget=page.locator('.fc-timegrid-event').filter({hasText:'Revise algorithms'});
  assert(await schedulingTarget.isVisible(),'The calendar task is visible before the event refresh completes');
  assert.equal(await schedulingTarget.count(),1,'The scheduled task has a single calendar card');
  releaseSchedulingTasks();tasksGate=null;releaseSchedulingEvents();eventsGate=null;
  assert.equal(await page.getByRole('tab',{name:/Pending/}).getAttribute('aria-selected'),'true','Scheduling a Pending task keeps the right container on Pending');
  await page.getByRole('heading',{name:'A little space to start',exact:true}).waitFor();
  await page.getByRole('button',{name:'Day',exact:true}).click();
  const classBox=await page.locator('.planner-class-event').boundingBox();
  const taskBox=await page.locator('.fc-timegrid-event').filter({hasText:'Revise algorithms'}).boundingBox();
  assert(classBox.x+classBox.width<=taskBox.x+2 || taskBox.x+taskBox.width<=classBox.x+2,'Overlapping class/task blocks sit side by side');
  await page.locator('.planner-class-event').click();
  await page.getByRole('dialog',{name:'University class',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  const formCalendarTask=page.locator('.fc-timegrid-event').filter({hasText:'Revise algorithms'});
  const formCalendarPosition=await formCalendarTask.boundingBox();
  const beforeFormMove=tasks[0].scheduledStart;
  await formCalendarTask.click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  await dialog.getByText('Place in Pending',{exact:true}).click();
  await page.keyboard.press('Escape');
  assert.equal(tasks[0].scheduledStart,beforeFormMove,'Canceling the placement form keeps the calendar schedule');
  assert.equal(await page.locator('.planner-pending-transfer').count(),0,'Canceling the form does not start a transfer');
  await formCalendarTask.click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  await dialog.getByText('Place in Pending',{exact:true}).click();
  failSave=true;
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await dialog.getByRole('alert').filter({hasText:'Task could not be saved'}).waitFor();
  assert.equal(tasks[0].scheduledStart,beforeFormMove,'A failed form save preserves the calendar schedule');
  assert.equal(await page.locator('.planner-pending-transfer').count(),0,'A failed form save does not animate a successful move');
  assert(await formCalendarTask.isVisible(),'The calendar card remains after a failed save');
  failSave=false;
  let releaseFormTasks, releaseFormEvents;
  tasksGate=new Promise(resolve=>{releaseFormTasks=resolve;});
  eventsGate=new Promise(resolve=>{releaseFormEvents=resolve;});
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  const formTransfer=page.locator('.planner-pending-transfer');
  await formTransfer.waitFor();
  assert.equal(await formCalendarTask.count(),0,'Saving Place in Pending immediately removes the calendar card');
  const formFlightOrigin=await formTransfer.evaluate(el=>({left:parseFloat(el.style.left),top:parseFloat(el.style.top)}));
  assert(Math.abs(formFlightOrigin.left-formCalendarPosition.x)<3 && Math.abs(formFlightOrigin.top-formCalendarPosition.y)<3,'The form transfer animates from the calendar card that opened it');
  assert.equal(tasks[0].scheduledStart,null,'The form saves the task in Pending');
  await formTransfer.evaluate(el=>{const animation=el.getAnimations()[0];animation.pause();animation.currentTime=240;});
  const confirmedFormList=page.waitForResponse(response=>response.request().method()==='GET' && new URL(response.url()).pathname==='/api/planner/tasks' && new URL(response.url()).searchParams.get('bucket')==='pending');
  releaseFormTasks();tasksGate=null;releaseFormEvents();eventsGate=null;
  await confirmedFormList;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.getByRole('tab',{name:/Pending/}).textContent(),'Pending1','A fast list refresh does not double-count the task during its flight');
  await formTransfer.evaluate(el=>el.getAnimations()[0].play());
  await formTransfer.waitFor({state:'detached'});
  const formArrival=page.locator(`.planner-task-list [data-planner-task-id="${tasks[0].id}"]`);
  assert(await formArrival.isVisible(),'The form transfer lands in Pending while refresh is blocked');
  assert.equal(await formArrival.evaluate(el=>JSON.parse(el.dataset.task).revision),tasks[0].revision,'The transfer uses the saved revision');
  assert.equal(await formArrival.evaluate(el=>JSON.parse(el.dataset.task).scheduledDate),tasks[0].scheduledDate,'Moving to Pending through the form preserves the optional date during refresh');
  await page.waitForFunction(()=>!document.querySelector('.planner-task-arriving'));
  const formPending=await page.locator('.planner-task-list .planner-task-title').boundingBox();
  const formDay=await page.locator('.fc-timegrid-col[data-date]').first().boundingBox();
  const formSlot=await page.locator('.fc-timegrid-slot[data-time="10:00:00"]').last().boundingBox();
  await page.mouse.move(formPending.x+15,formPending.y+5);await page.mouse.down();
  await page.mouse.move(formDay.x+formDay.width/2,formSlot.y+formSlot.height/2,{steps:20});
  await page.waitForTimeout(250);await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('[role="tab"][aria-selected="true"]')?.textContent==='Pending0');
  await page.getByRole('tab',{name:/To do/}).click();
  await page.locator('.planner-task-list .planner-task-title').waitFor();
  console.log('PASS calendar form-to-Pending animation, saved revision, failed save and cancellation');
  await page.getByRole('button',{name:'Month',exact:true}).click();
  await page.locator('.planner-task-list .planner-task-title').click();
  dialog=page.getByRole('dialog',{name:'Task details',exact:true});
  assert(await dialog.getByRole('radio',{name:'Schedule task',exact:true}).isChecked(),'Scheduled tasks reopen in scheduling mode');
  await dialog.getByText('Place in Pending',{exact:true}).click();
  await dialog.getByRole('button',{name:'Save task',exact:true}).click();
  await page.getByRole('tab',{name:/Pending/}).click();
  await page.locator('.planner-task-list .planner-task-title').waitFor();
  assert.equal(tasks[0].scheduledStart,null,'Switching an existing task to Pending removes its schedule on save');
  const monthOrigin=await page.locator('.planner-task-list .planner-task-title').boundingBox();
  const monthCell=await page.locator(`.fc-daygrid-day[data-date="${today}"]`).boundingBox();
  await page.mouse.move(monthOrigin.x+15,monthOrigin.y+5);await page.mouse.down();
  await page.mouse.move(monthOrigin.x-15,monthOrigin.y+10,{steps:5});await page.waitForTimeout(150);
  await page.mouse.move(monthCell.x+monthCell.width/2,monthCell.y+monthCell.height/2,{steps:20});await page.waitForTimeout(350);await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('[role="tab"][aria-selected="true"]')?.textContent==='Pending0');
  assert.equal(await page.getByRole('dialog').count(),0,'Month drops schedule directly without opening a form');
  assert.equal(DateTime.fromISO(tasks[0].scheduledStart,{zone:'Africa/Cairo'}).toFormat('yyyy-LL-dd HH:mm'),`${today} 09:00`,'Month drops use 9 AM on the selected day');
  assert.equal(tasks[0].durationMinutes,90,'Month drops preserve the task duration');
  const returnToPending=async()=>{
    await page.getByRole('tab',{name:/To do/}).click();
    await page.locator('.planner-task-list .planner-task-title').click();
    const details=page.getByRole('dialog',{name:'Task details',exact:true});
    await details.getByText('Place in Pending',{exact:true}).click();
    await details.getByRole('button',{name:'Save task',exact:true}).click();
    await details.waitFor({state:'hidden'});
    await page.getByRole('tab',{name:/Pending/}).click();
    await page.locator('.planner-task-list .planner-task-title').waitFor();
  };
  await returnToPending();
  tasks[0].durationMinutes=null;
  await page.reload();
  await page.locator('.planner-task-duration').filter({hasText:'N/A min'}).waitFor();
  const noDuration=await page.locator('.planner-task-list .planner-task-title').boundingBox();
  const dropColumn=await page.locator('.fc-timegrid-col[data-date]').nth(2).boundingBox();
  const dropSlot=await page.locator('.fc-timegrid-slot[data-time="10:00:00"]').last().boundingBox();
  await page.mouse.move(noDuration.x+15,noDuration.y+5);await page.mouse.down();
  await page.mouse.move(dropColumn.x+dropColumn.width/2,dropSlot.y+dropSlot.height/2,{steps:20});
  await page.waitForTimeout(250);await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('[role="tab"][aria-selected="true"]')?.textContent==='Pending0');
  assert.equal(await page.getByRole('dialog').count(),0,'Tasks without a duration drop directly without a form');
  assert.equal(tasks[0].durationMinutes,60,'A task without a duration uses the 60-minute drag preview duration');
  assert(tasks[0].scheduledStart,'The task without a duration is scheduled');
  await returnToPending();
  console.log('PASS keyboard scheduling, overlaps, read-only classes, direct month drops and default duration');

  await page.setViewportSize({width:390,height:900});
  const futureDate=DateTime.fromISO(today,{zone:'Africa/Cairo'}).plus({days:19});
  for(const reduce of [false,true]) {
    await page.emulateMedia({reducedMotion:reduce?'reduce':'no-preference'});
    if(reduce) {
      await page.locator('.planner-task-list .planner-task-title').click();
      const completed=page.getByRole('dialog',{name:'Task details',exact:true});
      await completed.getByText('Mark as done',{exact:true}).click();
      await completed.getByRole('button',{name:'Save task',exact:true}).click();
      await completed.waitFor({state:'hidden'});
      await page.locator('.planner-task-list .planner-task-card').waitFor();
      assert(tasks[0].completed && !tasks[0].scheduledStart,'A completed task without a schedule can be reopened through the form');
    }
    await page.getByRole('button',{name:'Month',exact:true}).click();
    const pendingCard=page.locator('.planner-task-list .planner-task-card');
    await pendingCard.scrollIntoViewIfNeeded();
    await pendingCard.locator('.planner-task-open').click();
    const details=page.getByRole('dialog',{name:'Task details',exact:true});
    await details.getByText('Schedule task',{exact:true}).click();
    await details.getByRole('textbox',{name:'Scheduled Start date',exact:true}).fill(futureDate.toFormat('dd/LL/yyyy'));
    const clock=details.locator('.planner-time-control .editable-time-input');
    await clock.getByRole('spinbutton',{name:/ hour$/}).press('Enter');
    await clock.getByRole('textbox',{name:/^Type .* hour$/}).fill('10');
    await clock.getByRole('textbox',{name:/^Type .* hour$/}).press('Enter');
    await clock.getByRole('spinbutton',{name:/ minute$/}).press('Enter');
    await clock.getByRole('textbox',{name:/^Type .* minute$/}).fill('45');
    await clock.getByRole('textbox',{name:/^Type .* minute$/}).press('Enter');
    await clock.getByRole('button',{name:/AM, switch to PM/}).click();
    await details.getByRole('spinbutton',{name:'Duration',exact:true}).press('Enter');
    await details.getByRole('textbox',{name:'Type Duration',exact:true}).fill('45');
    await details.getByRole('textbox',{name:'Type Duration',exact:true}).press('Enter');
    await details.getByRole('button',{name:'Save task',exact:true}).click();
    await details.waitFor({state:'hidden'});
    if(!reduce) {
      const flight=page.locator('.planner-calendar-transfer');
      await flight.waitFor();
      await page.waitForFunction(()=>document.querySelector('.planner-calendar-transfer')?.getAnimations().length>0);
      await flight.evaluate(el=>{const animation=el.getAnimations()[0];animation.pause();animation.currentTime=240;});
      await page.screenshot({path:'../docs/screenshots/planner-form-schedule-390.png'});
      await flight.evaluate(el=>el.getAnimations()[0].play());
      await flight.waitFor({state:'detached'});
    } else assert.equal(await page.locator('.planner-calendar-transfer').count(),0,'Reduced motion reveals the destination without a flight');
    const destination=page.locator('.fc-timegrid-event').filter({hasText:'Revise algorithms'});
    await destination.waitFor();
    assert.equal(await page.getByRole('tab',{name:reduce?/Done/:/Pending/}).getAttribute('aria-selected'),'true','Scheduling keeps the right container on its original task section');
    assert.equal(await page.getByRole('button',{name:'Week',exact:true}).getAttribute('aria-pressed'),'true','Scheduling from Month reveals a time-grid slot');
    const visibleSlot=await destination.evaluate(el=>{
      const rect=el.getBoundingClientRect(),scroll=el.closest('.fc-scroller').getBoundingClientRect(),outer=el.closest('.planner-calendar-scroll').getBoundingClientRect();
      return {date:el.closest('.fc-timegrid-col').dataset.date,top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right,scrollTop:scroll.top,scrollBottom:scroll.bottom,outerLeft:outer.left,outerRight:outer.right,screenHeight:innerHeight};
    });
    assert.equal(visibleSlot.date,futureDate.toISODate(),'The calendar navigates to the saved future date');
    assert(visibleSlot.top>=visibleSlot.scrollTop-2 && visibleSlot.bottom<=visibleSlot.scrollBottom+2,'The calendar scrolls vertically to reveal the late-night task');
    assert(visibleSlot.left>=visibleSlot.outerLeft-2 && visibleSlot.right<=visibleSlot.outerRight+2,'The calendar scrolls horizontally to reveal the selected weekday on mobile');
    assert(visibleSlot.top>=0 && visibleSlot.bottom<=visibleSlot.screenHeight,'The scheduled task is visible on screen');
    assert.equal(DateTime.fromISO(tasks[0].scheduledStart,{zone:'Africa/Cairo'}).toFormat('HH:mm'),'22:45');
    assert.equal(tasks[0].durationMinutes,45);
    await returnToPending();
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('button',{name:'Today',exact:true}).click();
  console.log('PASS Pending form-to-calendar flight, future-date navigation, late-night and mobile scrolling, reduced motion');

  await page.getByRole('searchbox',{name:'Search tasks',exact:true}).fill('no match');
  await page.getByRole('heading',{name:'No matching tasks',exact:true}).waitFor();
  await page.getByRole('searchbox',{name:'Search tasks',exact:true}).fill('');
  await page.locator('.planner-task-list .planner-task-title').waitFor();
  await page.getByRole('button',{name:'Manage categories',exact:true}).first().click();
  dialog=page.getByRole('dialog',{name:'Categories',exact:true});
  await dialog.getByRole('button',{name:'Edit Study',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'Edit category',exact:true});
  assert.equal(await dialog.getByLabel('Category name',{exact:true}).inputValue(),'Study','Editing starts with the saved category name');
  assert(await dialog.locator('.planner-color-picker-panel').isVisible(),'Edit category opens with the palette expanded');
  assert.equal(await dialog.getByRole('textbox',{name:'Hex color',exact:true}).inputValue(),'#ff0000','Editing retains the existing color');
  await dialog.getByLabel('Category name',{exact:true}).fill('Coursework');
  await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  dialog=page.getByRole('dialog',{name:'Categories',exact:true});
  await dialog.getByText('Coursework',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Delete Coursework',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirm delete category',exact:true}).click();
  await dialog.getByText('No categories yet. Use + to add one.',{exact:true}).waitFor();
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
  await page.locator('.planner-task-list .planner-task-title').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'New task',exact:true}).click();
  assert.equal(await page.getByRole('dialog',{name:'New task',exact:true}).evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.getByRole('dialog',{name:'New task',exact:true}).getByText('Schedule task',{exact:true}).click();
  assert.equal(await page.locator('.planner-schedule-reveal').evaluate(el=>getComputedStyle(el).transitionDuration),'0s','Scheduling respects reduced motion');
  await page.keyboard.press('Escape');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.planner-task-list .planner-task-title').click();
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
