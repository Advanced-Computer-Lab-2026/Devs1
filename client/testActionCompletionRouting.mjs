import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parse} from '@babel/parser';
import traverseModule from '@babel/traverse';
const traverse=traverseModule.default;
const noop=()=>{};
function handler(file,name,overrides={}) {
 const source=fs.readFileSync(`src/pages/${file}.jsx`,'utf8');
 const ast=parse(source,{sourceType:'module',plugins:['jsx']});
 let node;
 traverse(ast,{VariableDeclarator(p){if(p.node.id.name===name)node=p.node.init;}});
 assert(node,`${file}: ${name} exists`);
 const calls=[];
 const context={console,Set,Date,Number,Object,Error,encodeURIComponent,
  operationToast:{success:noop,error:noop,warning:noop,loading:noop},
  navigate:(...args)=>calls.push(['navigate',...args]),
  onClose:()=>calls.push(['close']),onDecided:()=>calls.push(['refresh']),
  getApiErrorMessage:()=> 'Request failed',getCourseOfferingErrorMessage:()=> 'Request failed',getSlotChangeErrorMessage:()=> 'Request failed',
  ...overrides};
 traverse(ast,{Identifier(p){if(p.node.start>=node.start&&p.node.end<=node.end&&/^set[A-Z]/.test(p.node.name)&&!(p.node.name in context))context[p.node.name]=(...args)=>calls.push([p.node.name,...args]);}});
 return {run:vm.runInNewContext(`(${source.slice(node.start,node.end)})`,context),calls,context};
}
const event={preventDefault:noop,currentTarget:{querySelector:()=>null}};
let tests=0;
async function verify(file,name,args,vars,api,destination){
 for(const fail of [false,true]){
  const fixture=handler(file,name,{...vars,[api]:async()=>{if(fail)throw Error('offline');return {data:{message:'Saved',status:'ACCEPTED',offering:{academicTerm:'t1'},request:{}}};}});
  await fixture.run(...args);
  const nav=fixture.calls.find(c=>c[0]==='navigate');
  const close=fixture.calls.find(c=>c[0]==='close');
  if(fail){assert(!nav&&!close,`${file}: failure must remain open`);}else if(destination==='close'){assert(close,`${file}: success closes dialog`);}else{assert.equal(nav?.[1],destination,`${file}: success route`);}
  tests++;
 }
}
const courseVars={saving:false,cardsChanging:false,submitErrors:[],getInvalidFieldErrors:()=>[],findSlotClashes:()=>[],form:{groups:[],academicTerm:'t1'},structureErrors:[],isEdit:true,offeringId:'o1',buildPayload:()=>({course:'c1',academicTerm:'t1',groups:[]}),location:{state:null}};
await verify('CourseOfferingFormPage','handleSubmit',[event],courseVars,'updateCourseOffering','/admin/course-offerings');
await verify('CourseOfferingFormPage','handleSubmit',[event],{...courseVars,isEdit:false,modal:false},'createCourseOffering','/admin/course-offerings');
const listState={filters:{academicTerm:'t1',major:'CS'},page:3,pageSize:25,searchQuery:'CSEN'};
const edit=handler('CourseOfferingFormPage','handleSubmit',{...courseVars,location:{state:{courseOfferingList:listState}},updateCourseOffering:async()=>({data:{}})});
await edit.run(event);assert.deepEqual(edit.calls.find(c=>c[0]==='navigate')[2].state.courseOfferingList,listState);tests++;
for(const action of ['DRAFT','SUBMIT']) await verify('GraduationPlanBuilderPage','handleSave',[action],{saving:false,workspace:{plan:null},remainingCourses:[],assignments:{},canUseExam:false,studentId:'s1',buildPayload:()=>[]},'saveGraduationPlan','/advising/graduation-plans');
await verify('EligibleSwapGroupsPage','submitRequest',[],{submitting:false,swapDeadline:null,selectedTemplates:['t1'],swapData:{eligibleGroups:[{templateId:'t1'}]},formatGroupSummary:()=> 'Lecture 1'},'createSwapRequest','/schedule/swap-requests');
await verify('SlotChangeRequestForm','handleSubmit',[event],{canSubmit:true,submittingRef:{current:false},selected:{key:'c1:LECTURE',course:{courseId:'c1',courseOfferingId:'o1',code:'CSEN 1'},componentType:'LECTURE',componentLabel:'Lecture',groupNumber:1,meetings:[{day:'MONDAY',startTime:'08:15',endTime:'09:45',room:'H1'}]},note:'Test'},'createSlotChangeRequest','/my/slot-change-requests');
await verify('SlotChangeRequestDetails','handleDecision',[{decision:'APPROVED'}],{savingRef:{current:false},requestId:'r1',slotText:()=>''},'decideSlotChangeRequest','close');
await verify('MandatoryRemovalRequestDetails','handleDecision',['r1','APPROVED','Reason'],{savingRef:{current:false}},'decideMandatoryCourseRemoval','close');
for(const planStatus of ['ACCEPTED','REJECTED'])await verify('CoordinatorGraduationPlanDetail','submitReview',[],{saving:false,canSubmit:true,planId:'p1',planStatus,planNote:'Reason',active:{current:true},listLocation:'/coordinator/graduation-plans?status=SUBMITTED'},'decideCoordinatorGraduationPlan','/coordinator/graduation-plans?status=SUBMITTED');
for(const action of ['REFUND','CANCEL_DEFERRED'])await verify('FinancialRecordsPage','handleAdjustment',[event],{savingRef:{current:false},record:{availableActions:[action]},recordId:'f1',reason:'Reason',suffix:'?status=SETTLED'},action==='REFUND'?'refundFinancialRecord':'cancelDeferredCharge','/financial-records?status=SETTLED');
// Navigation must wait for actual confirmation, not merely the click.
let release;const pending=handler('CourseOfferingFormPage','handleSubmit',{...courseVars,updateCourseOffering:()=>new Promise(resolve=>{release=resolve;})});
const done=pending.run(event);assert(!pending.calls.some(c=>c[0]==='navigate'));release({data:{}});await done;assert(pending.calls.some(c=>c[0]==='navigate'));tests++;
// Existing validation guards still prevent requests/navigation.
const invalid=handler('CourseOfferingFormPage','handleSubmit',{...courseVars,cardsChanging:true,updateCourseOffering:()=>{throw Error('Should not call API');}});await invalid.run(event);assert.equal(invalid.calls.length,0);tests++;
// Bulk forms close only when there are no unresolved row errors/conflicts.
for (const fail of [false,true]) {
 const f=handler('DuplicateOfferingsModal','handleSubmit',{
  sourceTermId:'t1',targetTermId:'t2',onDuplicated:noop,
  duplicateCourseOfferings:async()=>{if(fail)throw Error('offline');return {data:{copied:[],message:'Copied'}};}
 });
 await f.run(event);assert.equal(f.calls.some(c=>c[0]==='close'),!fail);tests++;
}
const conflicts=handler('DuplicateOfferingsModal','handleSubmit',{sourceTermId:'t1',targetTermId:'t2',onDuplicated:noop,duplicateCourseOfferings:async()=>({data:{copied:[{conflictFlags:['OVERLAP']}]}})});
await conflicts.run(event);assert(!conflicts.calls.some(c=>c[0]==='close'));tests++;
for(const kind of ['success','failure','rowErrors']){
 const f=handler('CourseImportModal','handleConfirm',{
  busy:false,fileName:'courses.csv',outcome:{dryRun:true,result:{errors:[]}},importErrorDescription:()=> 'Request failed',fileInputRef:{current:{files:[{}]}},readFile:async()=> 'csv',onImported:noop,
  handleClose:()=>f.calls.push(['close']),
  importCourses:async()=>{if(kind==='failure')throw Error('offline');return {data:{result:{errors:kind==='rowErrors'?['Invalid course']:[]}}};}
 });
 await f.run();assert.equal(f.calls.some(c=>c[0]==='close'),kind==='success');tests++;
}
// Check destinations against real registered routes and role guards.
const routes=parse(fs.readFileSync('src/App.jsx','utf8'),{sourceType:'module',plugins:['jsx']});
const registered=new Map();
traverse(routes,{JSXElement(p){
 if(p.node.openingElement.name.name!=='Route')return;
 const attrs=p.node.openingElement.attributes;
 const route=attrs.find(a=>a.name?.name==='path')?.value?.value;
 const el=attrs.find(a=>a.name?.name==='element')?.value?.expression;
 if(!route||!el)return;
 const guard=el.openingElement?.name.name;
 const roles=el.openingElement?.attributes.find(a=>a.name?.name==='roles')?.value?.expression?.elements?.map(e=>e.value);
 registered.set(route,guard==='AdminRoute'?['ADMINISTRATOR']:roles||[]);
}});
for(const [route,role] of [['/admin/course-offerings','ADMINISTRATOR'],['/advising/graduation-plans','ADVISOR'],['/schedule/swap-requests','STUDENT'],['/my/slot-change-requests','STUDENT'],['/coordinator/graduation-plans','COORDINATOR'],['/financial-records','ADMINISTRATOR'],['/financial-records','COORDINATOR'],['/advising/slot-change-requests','ADVISOR'],['/advising/slot-change-requests','COORDINATOR'],['/coordinator/mandatory-course-removal-requests','COORDINATOR']]){
 assert(registered.has(route),route+' must exist');assert(registered.get(route).includes(role),role+' must access '+route);tests++;
}
console.log(`PASS: ${tests} completion/failure/context/pending/validation handler checks; no database writes.`);
