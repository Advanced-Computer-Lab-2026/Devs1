import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({server:{host:"127.0.0.1",port:0},logLevel:"error"});
await server.listen();
let browser;
try {
  browser = await chromium.launch({channel:"msedge",headless:true});
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken","isolated-swap-requests");
    localStorage.setItem("gucUser",JSON.stringify({id:"normal",role:"STUDENT",studentType:"NORMAL",fullName:"Test Student"}));
  });
  const term={id:"term1",academicYear:"2026/2027",season:"WINTER"};
  const schedule = room => ({daysOff:["Friday","Saturday"],registeredCreditHours:6,courses:[{courseId:"c1",code:"CSEN 501",name:"Databases",creditHours:6}],weeklyActivities:[{
    courseId:"c1",courseCode:"CSEN 501",courseName:"Databases",type:"LECTURE",dayName:"Sunday",startTime:"08:15",endTime:"09:45",room,lectureGroupNumber:2,
  }]});
  const submittedAt="2026-11-22T08:15:00Z";
  const incoming={requestId:"incoming",currentGroupNumber:2,currentOptionLabel:"Lecture 2 · Tutorial 2",desiredGroupNumbers:[1],desiredOptions:[{groupNumber:1,selectedGroups:[{lectureGroupNumber:1,tutorialGroupNumber:3}]}],academicTerm:term,submittedAt,schedule:schedule("INCOMING-ROOM"),studentName:"Private identity"};
  let mine=[
    {requestId:"mine",currentGroupNumber:1,currentOptionLabel:"Lecture 1 · Tutorial 3",desiredGroupNumbers:[2,3],desiredOptionLabels:["Lecture 2 · Tutorial 2","Lecture 3 · Tutorial 1"],status:"OPEN",submittedByMe:true,academicTerm:term,submittedAt,displaySchedules:[{optionLabel:"Lecture 2 · Tutorial 2",description:"Requested destination · Lecture 2 · Tutorial 2",schedule:schedule("REQUESTED-ROOM")},{optionLabel:"Lecture 3 · Tutorial 1",description:"Requested destination · Lecture 3 · Tutorial 1",schedule:schedule("SECOND-ROOM")} ]},
    {requestId:"received",currentGroupNumber:1,currentOptionLabel:"Lecture 1 · Tutorial 3",desiredGroupNumbers:[2,3],desiredOptionLabels:["Lecture 2 · Tutorial 2","Lecture 3 · Tutorial 1"],completedOptionLabel:"Lecture 3 · Tutorial 1",status:"COMPLETED",submittedByMe:true,myResultingOptionLabel:"Lecture 3 · Tutorial 1",academicTerm:term,submittedAt,completedAt:"2026-11-23T08:00:00Z",schedule:schedule("WRONG-FALLBACK"),displaySchedules:[{description:"Schedule selected and received · Lecture 3 · Tutorial 1",schedule:schedule("RECEIVED-ROOM"),resolutionNote:"You selected this schedule, and the swap was completed with it."}]},
    {requestId:"expired",currentGroupNumber:1,desiredGroupNumbers:[2],status:"EXPIRED",submittedByMe:true,academicTerm:term,submittedAt,expiredAt:"2026-11-23T09:00:00Z"},
    {requestId:"old",currentGroupNumber:1,desiredGroupNumbers:[2],status:"OPEN",submittedByMe:true,academicTerm:{...term,id:"old-term",academicYear:"2025/2026"},submittedAt},
    {requestId:"affected",currentGroupNumber:1,desiredGroupNumbers:[2],status:"COMPLETED",affectedByRequest:true,academicTerm:term,submittedAt},
  ];
  let mode="success",completed=false,conflict=false,writes=0;
  await page.route("http://localhost:5000/api/**",async route => {
    const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,DELETE,OPTIONS"};
    const request=route.request(), path=new URL(request.url()).pathname;
    const reply=(json,status=200)=>route.fulfill({headers,status,json});
    if(request.method()==="OPTIONS")return route.fulfill({headers,status:204});
    if(mode==="loading")await new Promise(resolve=>setTimeout(resolve,400));
    if(mode==="error")return reply({message:"Requests unavailable"},500);
    if(request.method()==="DELETE") { writes++; mine=mine.map(item=>item.requestId==="mine"?{...item,status:"WITHDRAWN"}:item); return reply({message:"Withdrawn"}); }
    if(path.endsWith("/complete")) {
      writes++;
      if(conflict)return reply({message:"Another student completed this swap."},409);
      await new Promise(resolve=>setTimeout(resolve,200));
      completed=true;
      mine.push({...incoming,requestId:"incoming",submittedByMe:false,completedByMe:true,status:"COMPLETED",myResultingOptionLabel:incoming.currentOptionLabel,displaySchedules:[{description:"Schedule you received",schedule:incoming.schedule}]});
      return reply({yourPreviousGroupNumber:1,yourNewGroupNumber:2,yourNewOptionLabel:incoming.currentOptionLabel});
    }
    if(path.endsWith("/swap-requests/open"))return reply({academicTerm:term,requests:mode==="empty"||completed?[]:[incoming]});
    if(path.endsWith("/swap-requests"))return reply({academicTerm:term,requests:mode==="empty"?[]:mode==="many"?Array.from({length:50},(_,index)=>({...mine[0],requestId:`history-${index}`})):mine});
    return reply({});
  });
  const url=`http://127.0.0.1:${server.httpServer.address().port}/schedule/swap-requests`;
  const dialog=page.getByRole("dialog",{name:"Swap request details",exact:true});
  const row=id=>page.locator(`tr[data-request-id="${id}"]`);
  const waitForClose=()=>dialog.waitFor({state:"detached"});
  const showSchedule=async()=>{
    await dialog.waitFor();
    const button=dialog.getByRole('button',{name:'Schedule',exact:true});
    if(await button.isVisible())await button.click();
  };
  const assertNoScroll=async()=>{
    const metrics=await dialog.locator('.swap-dialog-body, .swap-request-detail, .swap-request-summary-pane:visible, .swap-request-detail-schedule:visible, .student-home-table-scroll:visible, .student-home-cell-cards:visible').evaluateAll(items=>items.map(el=>({class:el.className,height:el.clientHeight,scrollHeight:el.scrollHeight,width:el.clientWidth,scrollWidth:el.scrollWidth})));
    for(const item of metrics)assert(item.scrollHeight<=item.height+1 && item.scrollWidth<=item.width+1,`Modal content must fit without scrolling: ${JSON.stringify(item)}`);
    assert(await dialog.locator('.student-home-timetable:visible thead th').evaluateAll(headers=>headers.every(header=>{
      const label=header.querySelector('small');
      if(!label)return true;
      const bounds=header.getBoundingClientRect(), labelBounds=label.getBoundingClientRect();
      return labelBounds.top>=bounds.top && labelBounds.bottom<=bounds.bottom+1;
    })),'Day off labels must fit inside the timetable header');
    for(const button of await dialog.locator('.swap-request-detail-actions button').all()) {
      const bounds=await button.boundingBox(), modalBounds=await dialog.boundingBox();
      assert(bounds.y+bounds.height<=modalBounds.y+modalBounds.height,'Request actions remain inside the modal');
    }
  };
  const viewports=process.argv.includes('--small-only') ? [[320,568]] : [[1440,900],[1280,600],[1024,768],[768,900],[390,844],[320,568]];
  for(const [width,height] of viewports) {
    await page.setViewportSize({width,height});
    await page.goto(url);
    await page.getByRole("heading",{name:"Open requests",exact:true}).waitFor();
    assert.equal(await page.getByRole("table").count(),2);
    for(const name of ["Open requests","Submitted requests"]) {
      assert.deepEqual(await page.getByRole("table",{name,exact:true}).getByRole("columnheader").allTextContents(),["From","To","Status","Term","Submitted"]);
    }
    assert.equal(await page.locator(".swap-request-table-panel .student-home-timetable").count(),0,"Timetables belong in details rather than list rows");
    assert.equal(await row("affected").count(),0,"Preserve submitted/completed filtering");
    assert.equal(await page.getByText("Private identity",{exact:true}).count(),0);
    assert(await row("incoming").textContent().then(text=>text.includes("Winter 2026/2027") && text.includes("22 Nov 2026")));
    const panels=await page.locator(".swap-request-table-panel").evaluateAll(items=>items.map(el=>el.getBoundingClientRect().toJSON()));
    if(width>1000)assert(Math.abs(panels[0].y-panels[1].y)<1 && panels[1].x>panels[0].x && Math.abs(panels[0].height-panels[1].height)<1,"Desktop tables sit side by side at equal height");
    else assert(panels[1].y>=panels[0].y+panels[0].height,"Small screens stack the tables");
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"No page horizontal overflow");
    await row("incoming").focus();
    await page.keyboard.press("Enter");
    await dialog.waitFor();await assertNoScroll();await showSchedule();
    if(width>700) {
      const detailsBounds=await dialog.locator('.swap-request-summary-pane').boundingBox();
      const scheduleBounds=await dialog.locator('.swap-request-detail-schedule').boundingBox();
      assert(Math.abs(detailsBounds.y-scheduleBounds.y)<1 && scheduleBounds.x+scheduleBounds.width<=detailsBounds.x && detailsBounds.width<scheduleBounds.width,'The wider schedule is on the left with a narrow details column on the right');
      const actionBounds=await dialog.locator('.swap-request-detail-actions button').boundingBox();
      assert(Math.abs(actionBounds.width-detailsBounds.width)<1 && Math.abs(actionBounds.x-detailsBounds.x)<1,'Request action matches the details column width');
      assert(Math.abs(scheduleBounds.y+scheduleBounds.height-actionBounds.y-actionBounds.height)<1,'Schedule fills the full height beside the details and action');
    }
    await dialog.getByText("INCOMING-ROOM",{exact:true}).waitFor();
    await assertNoScroll();
    assert.equal(writes,0,"Opening a row must not complete the swap");
    assert(await dialog.getByRole("button",{name:"Swap into Lecture 2 · Tutorial 2",exact:true}).isEnabled());
    const bounds=await dialog.boundingBox();
    assert(bounds.width<=width && bounds.height<=height,"Details stay within the viewport");
    await page.keyboard.press("Escape");await waitForClose();
    assert(await row("incoming").evaluate(el=>el===document.activeElement),"Closing restores focus to the row");
    await row("received").click();
    await dialog.waitFor();await assertNoScroll();await showSchedule();
    await dialog.getByText("RECEIVED-ROOM",{exact:true}).waitFor();
    await assertNoScroll();
    assert.equal(await dialog.getByText("WRONG-FALLBACK",{exact:true}).count(),0,"Show the accepted schedule snapshot");
    assert.equal(await dialog.getByRole("button",{name:"Withdraw request",exact:true}).count(),0);
    await dialog.getByRole("button",{name:"Close modal",exact:true}).click();await waitForClose();
    if(process.argv.includes("--screenshots") && [1440,390].includes(width)) {
      await page.screenshot({path:`../.tmp-swap-requests-${width}.png`});
      await row("received").click();
      await showSchedule();
      await dialog.getByText("RECEIVED-ROOM",{exact:true}).waitFor();
      await page.screenshot({path:`../.tmp-swap-request-details-${width}.png`});
      await page.keyboard.press("Escape");await waitForClose();
    }
    console.log(`PASS ${width}px: request columns, five summary fields, keyboard row opening, received schedule and modal focus`);
  }
  await page.setViewportSize({width:1440,height:900});
  await page.goto(url);
  await row("mine").waitFor();
  const cell=row("mine").locator("td").first();
  const resting=await cell.evaluate(el=>getComputedStyle(el).backgroundColor);
  await row("mine").hover();await page.waitForTimeout(220);
  assert.notEqual(await cell.evaluate(el=>getComputedStyle(el).backgroundColor),resting,"Rows highlight on hover");
  await row("mine").click();
  await showSchedule();
  assert.equal(await dialog.getByRole('table').count(),1,'Only one requested schedule is visible at a time');
  await dialog.getByRole('combobox',{name:'Schedule to view',exact:true}).click();
  await dialog.getByRole('option',{name:'Lecture 3 · Tutorial 1',exact:true}).click();
  await dialog.getByText('SECOND-ROOM',{exact:true}).waitFor();
  assert.equal(await dialog.getByText('REQUESTED-ROOM',{exact:true}).count(),0);
  await assertNoScroll();
  assert.equal(await dialog.getByText('You submitted this request.',{exact:true}).count(),0);
  assert.equal(await dialog.getByRole('button',{name:'Withdraw request',exact:true}).evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(8, 127, 140)');
  await dialog.getByRole("button",{name:"Withdraw request",exact:true}).click();
  await row("mine").getByText("Withdrawn",{exact:true}).waitFor();
  assert.equal(writes,1);
  await row("old").click();
  assert.equal(await dialog.getByRole("button",{name:"Withdraw request",exact:true}).count(),0,"Old term requests cannot be withdrawn");
  await page.keyboard.press("Escape");await waitForClose();
  await row("expired").focus();await page.keyboard.press("Space");
  await dialog.getByRole("status").filter({hasText:"deadline passed"}).waitFor();
  assert.equal(await dialog.getByRole("button",{name:/Swap into|Withdraw request/}).count(),0);
  await page.keyboard.press("Escape");await waitForClose();
  conflict=true;
  await row("incoming").click();
  await dialog.getByRole("button",{name:/Swap into/}).click();
  await page.getByText("Swap no longer available",{exact:true}).waitFor();
  conflict=false;
  await dialog.getByRole("button",{name:/Swap into/}).click();
  await page.getByText("Swap completed",{exact:true}).waitFor();
  await dialog.waitFor({state:"detached"});
  await page.getByRole("table",{name:"Open requests",exact:true}).getByText("No open requests currently match your lecture, term, and registered courses.",{exact:true}).waitFor();
  await row("incoming").click();
  await showSchedule();
  await dialog.getByRole("heading",{name:"Schedule you received",exact:true}).waitFor();
  await dialog.getByText("INCOMING-ROOM",{exact:true}).waitFor();
  await page.keyboard.press("Escape");await waitForClose();
  console.log("PASS row hover, withdraw, old terms, expired requests, completion conflicts and received schedule after completion");
  for(mode of ["empty","loading","error"]) {
    await page.goto(url);
    if(mode==="error") {
      await page.getByRole("alert").filter({hasText:"Requests unavailable"}).waitFor();
      mode="success";await page.getByRole("button",{name:"Try again",exact:true}).click();
    } else if(mode==="loading") await page.getByRole("status").filter({hasText:"Loading swap requests"}).waitFor();
    await page.getByRole("heading",{name:"Open requests",exact:true}).waitFor();
    assert.equal(await page.getByRole("table").count(),2);
    if(mode==="empty") assert.equal(await page.locator(".swap-request-row").count(),0);
  }
  assert.deepEqual(errors,[]);
  console.log("PASS loading, empty tables, failed load and retry; no browser errors");
  mode="many";await page.goto(url);
  const submittedTable=page.getByRole("region",{name:"Submitted requests table",exact:true});
  await page.locator('tr[data-request-id="history-49"]').waitFor({state:"attached"});
  assert(await submittedTable.evaluate(el=>el.scrollHeight>el.clientHeight),"Long lists scroll inside their table container");
  const header=submittedTable.getByRole("columnheader").first();
  const top=(await header.boundingBox()).y;
  await submittedTable.evaluate(el=>{el.scrollTop=500;});
  assert(Math.abs((await header.boundingBox()).y-top)<1,"Table headers stay visible while scrolling");
  await page.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await page.locator('.swap-request-row td').first().evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
  console.log("PASS long-list containment, sticky table headers and reduced motion");
} finally {await browser?.close();await server.close();}
