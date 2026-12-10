import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
let browser;
try {
  browser=await chromium.launch({channel:'chrome',headless:true});
  const tasks=['First task','Second task','Last task'].map((title,index)=>({id:String(index+1),title,completed:false,scheduledStart:null,durationMinutes:60,category:null,revision:0}));
  for(const width of [1440,768,390]) {
    const page=await browser.newPage({viewport:{width,height:730}});
    page.on('pageerror',error=>console.log('PAGEERROR',error.message));
    page.on('requestfailed',request=>console.log('REQUESTFAILED',request.url(),request.failure()));
    page.on('console',message=>{if(message.type()==='error')console.log('CONSOLE',message.text());});
    await page.addInitScript(()=>{
      localStorage.setItem('gucToken','planner-drag-test');
      localStorage.setItem('gucUser',JSON.stringify({id:'drag-test',role:'STUDENT',studentType:'NORMAL',fullName:'Planner Student'}));
    });
    await page.route('**/api/**',route=>{
      const path=new URL(route.request().url()).pathname;
      if(!path.startsWith('/api/'))return route.continue();
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS'};
      if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
      let json={notifications:[],unreadCount:0,student:{studentType:'NORMAL'},status:'PROCESSED',type:'STANDARD',courses:[],weeklyActivities:[],registeredCreditHours:0};
      if(path==='/api/planner/tasks')json={tasks,counts:{pending:tasks.length,todo:0,done:0},total:tasks.length,page:1,pageSize:50};
      if(path==='/api/planner/categories')json={categories:[]};
      if(path==='/api/planner/events')json={events:[],classMessage:''};
      return route.fulfill({json,headers});
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/my/planner`);
    const cards=page.locator('.planner-task-list .planner-task-card');
    await cards.last().waitFor({timeout:12000}).catch(async error=>{console.log('PAGE',page.url(),await page.locator('body').innerText());throw error;});
    for(const index of [0,1,2])for(const quick of [false,true]) {
      const source=cards.nth(index);
      await source.scrollIntoViewIfNeeded();
      const initial=await source.boundingBox();
      await page.evaluate(id=>{
        window.dragFrames=[];window.dragAnimations=[];window.dragRecording=true;
        const animate=Element.prototype.animate;
        if(!window.originalDragAnimate) {
          window.originalDragAnimate=animate;
          Element.prototype.animate=function(frames,options) {
            if(this.matches('.planner-task-card'))window.dragAnimations.push({id:this.dataset.plannerTaskId,mirror:this.classList.contains('fc-event-dragging'),frames});
            return animate.call(this,frames,options);
          };
        }
        const sample=()=>{
          const card=document.querySelector(`.planner-task-list [data-planner-task-id="${id}"]`);
          const list=document.querySelector('.planner-task-list').getBoundingClientRect();
          const rect=card.getBoundingClientRect(),style=getComputedStyle(card);
          const mirror=document.querySelector('body > .planner-calendar-drag');
          const ghost=mirror?.getBoundingClientRect(),ghostStyle=mirror&&getComputedStyle(mirror);
          window.dragFrames.push({x:rect.x,y:rect.y,width:rect.width,visible:style.display!=='none'&&style.visibility!=='hidden',listX:list.x,listY:list.y,scroll:window.scrollY,translate:style.translate,transform:style.transform,ghost:ghost&&{x:ghost.x,y:ghost.y,visible:ghostStyle.visibility!=='hidden'&&ghostStyle.display!=='none',left:mirror.style.left,top:mirror.style.top}});
          if(window.dragRecording)requestAnimationFrame(sample);
        };requestAnimationFrame(sample);
      },tasks[index].id);
      await page.mouse.move(initial.x+35,initial.y+20);await page.mouse.down();
      await page.mouse.move(initial.x+60,initial.y+30,{steps:quick?1:6});
      if(!quick)await page.waitForTimeout(350);
      await page.mouse.up();
      await page.waitForTimeout(420);
      const trace=await page.evaluate(()=>{window.dragRecording=false;return {frames:window.dragFrames,animations:window.dragAnimations};});
      const jumps=trace.frames.filter(frame=>frame.visible&&(frame.x<frame.listX-5 || frame.y<frame.listY-20));
      const ghostJumps=trace.frames.filter(frame=>frame.ghost?.visible&&(frame.ghost.x<initial.x-20 || frame.ghost.y<initial.y-20));
      console.log(JSON.stringify({width,index,quick,initial,jumps,ghostJumps}));
      assert.equal(ghostJumps.length,0,'The floating preview must not jump away from the grab position');
      assert.equal(jumps.length,0,'The restored card must stay within Pending throughout the animation');
    }
    await page.close();
  }
} finally {await browser?.close();await server.close();}
