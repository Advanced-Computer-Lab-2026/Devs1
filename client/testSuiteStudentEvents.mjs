import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
let browser;
try {
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage({reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));

  let studentType='ADVISING';
  let calendarStatus='CONNECTED';
  let scheduleStatus='DRAFT';
  let nextId=2;
  let events=[
    {
      id:'evt1',
      title:'CSEN 401 Quiz 1',
      category:'QUIZ',
      description:'Chapters 1 to 3',
      location:'C7.204',
      isAllDay:false,
      startDate:'2026-12-20',
      startTime:'09:00',
      endDate:'2026-12-20',
      endTime:'10:00',
      reminderMinutes:30,
      course:{id:'course0',code:'CSEN401',name:'Programming Lab'},
      syncStatus:'SYNCED',
      syncError:'',
      googleEventLink:'https://calendar.google.com/calendar/event?eid=evt1',
    },
  ];
  const createdPayloads=[];

  await page.addInitScript(()=>{
    localStorage.setItem('gucToken','test');
  });

  await page.route('http://localhost:5000/api/**',route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    const url=new URL(route.request().url());
    const path=url.pathname;
    const method=route.request().method();

    if(path==='/api/events' && method==='GET') {
      return route.fulfill({headers,json:{events,calendarStatus}});
    }
    if(path==='/api/events' && method==='POST') {
      const body=route.request().postDataJSON();
      createdPayloads.push(body);
      const created={
        id:`evt${nextId++}`,
        ...body,
        course:body.courseId?{id:body.courseId,code:'CSEN401',name:'Programming Lab'}:null,
        syncStatus:calendarStatus==='CONNECTED'?'SYNCED':'NOT_SYNCED',
        syncError:'',
        googleEventLink:calendarStatus==='CONNECTED'?`https://calendar.google.com/calendar/event?eid=evt${nextId}`:'',
      };
      events=[...events,created];
      return route.fulfill({status:201,headers,json:{event:created,message:calendarStatus==='CONNECTED'?'Event saved and added to Google Calendar.':'Event saved.'}});
    }
    if(path.startsWith('/api/events/') && method==='DELETE') {
      const id=path.split('/')[3];
      events=events.filter(e=>e.id!==id);
      return route.fulfill({headers,json:{deletedId:id,googleRemoved:calendarStatus==='CONNECTED',message:'Event deleted.'}});
    }
    if(path==='/api/calendar' && method==='GET') {
      return route.fulfill({headers,json:{configured:true,status:calendarStatus,lastSynchronizedAt:calendarStatus==='CONNECTED'?'2026-12-05T10:00:00Z':null}});
    }
    if(path.includes('/schedules/')) {
      return route.fulfill({headers,json:{
        scheduleId:'sched1',
        status:scheduleStatus,
        type:studentType==='NORMAL'?'STANDARD':'ADVISING',
        registeredCreditHours:4,
        courses:[{courseId:'course0',code:'CSEN401',name:'Programming Lab',creditHours:4}],
        weeklyActivities:[],
      }});
    }
    if(path.includes('academic-terms')) {
      return route.fulfill({headers,json:{term:{season:'WINTER',academicYear:'2026/2027'}}});
    }
    return route.fulfill({headers,json:{notifications:[]}});
  });

  const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
  const setUser=async (type)=>{
    studentType=type;
    await page.goto(origin);
    await page.evaluate((t)=>localStorage.setItem('gucUser',JSON.stringify({id:'u1',role:'STUDENT',studentType:t,fullName:'Maya Student'})),type);
  };

  // 1. Advising Student Home Dashboard: shows Upcoming events + GoogleTimePicker modal
  await setUser('ADVISING');
  await page.setViewportSize({width:1440,height:900});
  await page.goto(`${origin}/home`);
  await page.getByRole('heading',{name:'Upcoming events',exact:true}).waitFor();
  await page.getByText('CSEN 401 Quiz 1',{exact:true}).waitFor();

  // Open Add Event modal and verify Google Calendar-style time picker
  await page.getByRole('button',{name:'+ Add event',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Add event'});
  await dialog.waitFor();

  // Start time combobox opens listbox on click and allows typing custom time
  const startTimeInput=dialog.getByRole('combobox',{name:'Start time',exact:true});
  assert.equal(await startTimeInput.inputValue(),'9:00 AM');
  await startTimeInput.click();
  const startListbox=page.getByRole('listbox',{name:'Start time options'});
  await startListbox.waitFor();
  // Press Escape -> closes listbox ONLY, keeping Add event modal open!
  await page.keyboard.press('Escape');
  assert.equal(await startListbox.count(),0,'Escape should close time listbox');
  assert.equal(await dialog.count(),1,'Escape on open time listbox must NOT close modal');

  // Type "1:30pm" + Enter -> commits 13:30 and displays "1:30 PM"
  await startTimeInput.click();
  await startTimeInput.fill('1:30pm');
  await page.keyboard.press('Enter');
  assert.equal(await startTimeInput.inputValue(),'1:30 PM');

  // End time combobox shows Google-style duration badges relative to 1:30 PM
  const endTimeInput=dialog.getByRole('combobox',{name:'End time',exact:true});
  assert.equal(await endTimeInput.inputValue(),'');
  await endTimeInput.click();
  const endListbox=page.getByRole('listbox',{name:'End time options'});
  await endListbox.waitFor();
  await endListbox.getByRole('option',{name:/No end time/}).waitFor();
  await endListbox.getByRole('option',{name:/2:30 PM.*1 hr/}).click();
  assert.equal(await endTimeInput.inputValue(),'2:30 PM');

  // Shifting start time from 1:30 PM to 2:00 PM auto-shifts end time to 3:00 PM (preserving 1 hr duration)
  await startTimeInput.click();
  await startTimeInput.fill('2:00pm');
  await page.keyboard.press('Enter');
  assert.equal(await startTimeInput.inputValue(),'2:00 PM');
  assert.equal(await endTimeInput.inputValue(),'3:00 PM');

  // Clear end time button clears optional end time cleanly
  await dialog.getByRole('button',{name:'Clear End time',exact:true}).click();
  assert.equal(await endTimeInput.inputValue(),'');

  // Pick 2:45 PM (45 mins) and submit
  await endTimeInput.click();
  await page.getByRole('listbox',{name:'End time options'}).getByRole('option',{name:/2:45 PM.*45 mins/}).click();
  await dialog.getByLabel('Event name').fill('Midterm Exam');
  await dialog.getByLabel('Category').selectOption('EXAM');
  await dialog.getByLabel('Location (optional)').fill('Hall H12');
  await dialog.getByRole('button',{name:'Save event',exact:true}).click();
  await dialog.waitFor({state:'detached'});

  assert.equal(createdPayloads.length,1);
  assert.equal(createdPayloads[0].title,'Midterm Exam');
  assert.equal(createdPayloads[0].category,'EXAM');
  assert.equal(createdPayloads[0].startTime,'14:00');
  assert.equal(createdPayloads[0].endTime,'14:45');
  await page.getByText('Midterm Exam',{exact:true}).waitFor();
  console.log('PASS GoogleTimePicker typing, duration badges, duration-preserving shift, Escape handling, and dashboard event creation');

  // 2. Navigate to /my/events, test filter/search/delete AND Google Calendar Connect button enabled even when scheduleStatus === DRAFT
  calendarStatus='DISCONNECTED';
  scheduleStatus='DRAFT';
  await page.goto(`${origin}/my/events`);
  await page.getByRole('heading',{name:'My events',exact:true}).waitFor();
  const connectBtn=page.getByRole('button',{name:'Connect Google Calendar',exact:true});
  await connectBtn.waitFor();
  assert.equal(await connectBtn.isDisabled(),false,'Connect Google Calendar must be enabled even when schedule is DRAFT');

  // Filter by Exam shows Midterm Exam and hides CSEN 401 Quiz 1
  await page.getByRole('button',{name:'Exam',exact:true}).click();
  assert.equal(await page.getByText('Midterm Exam',{exact:true}).count(),1);
  assert.equal(await page.getByText('CSEN 401 Quiz 1',{exact:true}).count(),0);

  // Delete Midterm Exam via ConfirmDialog
  await page.getByRole('button',{name:'Delete',exact:true}).click();
  const confirmDialog=page.getByRole('alertdialog');
  await confirmDialog.waitFor();
  await confirmDialog.getByRole('button',{name:'Delete event',exact:true}).click();
  await confirmDialog.waitFor({state:'detached'});
  assert.equal(await page.getByText('Midterm Exam',{exact:true}).count(),0);
  console.log('PASS /my/events filtering, delete confirmation, and Connect Google Calendar enabled before schedule is PROCESSED');

  // 3. Normal Student Home & /my/events at mobile width (390x844) with zero horizontal overflow
  await setUser('NORMAL');
  await page.setViewportSize({width:390,height:844});
  await page.goto(`${origin}/home`);
  await page.getByRole('heading',{name:'Upcoming events',exact:true}).waitFor();
  await page.getByRole('link',{name:'Events',exact:true}).waitFor();
  const homeOverflow=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
  assert(homeOverflow[0]<=homeOverflow[1],`Normal home mobile overflow: ${JSON.stringify(homeOverflow)}`);

  await page.goto(`${origin}/my/events`);
  await page.getByRole('heading',{name:'My events',exact:true}).waitFor();
  const eventsOverflow=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
  assert(eventsOverflow[0]<=eventsOverflow[1],`/my/events mobile overflow: ${JSON.stringify(eventsOverflow)}`);
  assert.deepEqual(errors,[]);
  console.log('PASS normal student nav/dashboard + mobile responsiveness + zero runtime errors');
} finally {await browser?.close();await server.close();}
