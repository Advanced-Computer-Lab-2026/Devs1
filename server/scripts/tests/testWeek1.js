const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startWeek1 } = require('./helpers/week1Environment');
const { models: M, id, password } = require('./helpers/week1Fixtures');
const Notification = require('../../src/models/Notification');
const output = path.resolve(__dirname, '../../../docs/testing/week1-results.json');
const results = [];
const json = value => JSON.parse(JSON.stringify(value));

async function run() {
  const env = await startWeek1({ ui: process.argv.includes('--ui') });
  const f = env.fixtures, tokens = {}, requests = {};
  let observed = [];
  async function api(actor, method, route, body, expected) {
    const response = await fetch(`${env.api}/api${route}`, { method, headers: {
      ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}), 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    observed.push({ actor, method, route, status: response.status, message: data.message });
    if (expected !== undefined) assert.equal(response.status, expected, JSON.stringify(data));
    return { status: response.status, data };
  }
  async function check(key, title, expected, fn) {
    observed = [];
    try { await fn(); results.push({ key, title, expected, status: 'PASS', actual: observed.length ? json(observed)
      : key.includes('UI') ? 'Browser assertions passed; screenshot evidence retained' : 'Database assertions passed' }); }
    catch (error) { results.push({ key, title, expected, status: 'FAIL', error: error.message, actual: json(observed) }); }
    console.log(`${results.at(-1).status} ${key} ${title}${results.at(-1).error ? ': ' + results.at(-1).error : ''}`);
  }
  const swap = '/schedules/me/swap-requests';
  const extra = key => `/advising-students/${f.accounts[key].studentId}/extra-hours-requests`;
  const remove = (key, course = 'base1') => `/advising-students/${f.accounts[key].studentId}/draft-schedule/courses/${id(`course:${course}`)}`;
  const choice = request => `/advising-students/me/extra-hours-requests/${request}/settlement-choice`;
  const decision = request => `/coordinator/extra-hours-requests/${request}/decision`;
  const body = (course = 'new3', hours = 3) => ({ academicTerm: String(f.term._id), version: 1, items: [{ course: id(`course:${course}`), requestedHours: hours }] });
  const draftBody = { academicTerm: String(f.term._id), version: 1 };
  const schedule = key => M.Schedule.findById(id(`schedule:${key}`)).lean();
  const signature = s => json({ entries: s.entries, hours: s.registeredCreditHours, template: s.standardScheduleTemplate, version: s.version });
  const createSwap = async (key, groups) => (await api(key, 'POST', swap, { desiredGroupNumbers: groups }, 201)).data.requestId;
  const createExtra = async (key, course = 'new3', hours = 3) => (await api('advisor', 'POST', extra(key), body(course, hours), 201)).data.request.requestId;
  async function temporary(Model, key, patch, fn) {
    const doc = await Model.findById(key), original = Object.fromEntries(Object.keys(patch).map(k => [k, doc.get(k)]));
    await Model.updateOne({ _id: key }, { $set: patch }, { runValidators: true });
    try { await fn(); } finally { await Model.updateOne({ _id: key }, { $set: original }, { runValidators: true }); }
  }
  try {
    await check('SETUP', 'All named accounts log in; fixtures and relationships validate', '200 for every login; second seed adds zero', async () => {
      for (const [key, account] of Object.entries(f.accounts)) {
        const { data } = await api(null, 'POST', '/auth/login', { email: account.email, password }, 200);
        assert.ok(data.token); tokens[key] = data.token;
      }
      const repeated = await require('./helpers/week1Fixtures').seedWeek1();
      assert.equal(repeated.created.length, 0);
    });
    await check('35-NEG', 'Invalid swap payloads and server-owned fields', '400, no request inserted', async () => {
      for (const value of [{}, { desiredGroupNumbers: [] }, { desiredTemplateIds: [] }, { desiredTemplateIds: ['invalid'] },
        { desiredGroupNumbers: [2], desiredTemplateIds: [String(f.templates.g2._id)] }, { desiredGroupNumbers: [2,2] }, { desiredGroupNumbers: [0] },
        { desiredGroupNumbers: [1000] }, { desiredGroupNumbers: [2.5] }, { desiredGroupNumbers: [2], currentGroupNumber: 9 },
        { desiredGroupNumbers: [1] }, { desiredGroupNumbers: [999] }]) await api('swap-a','POST',swap,value,400);
      assert.equal(await M.WholeScheduleSwapRequest.countDocuments(),0);
    });
    await check('35-AUTH', 'Anonymous, staff, advising and unprocessed students cannot submit', '401/403/409; no insert', async () => {
      for (const [actor,status] of [[null,401],['advisor',403],['extra',403],['swap-draft',409],['swap-old',409]])
        await api(actor,'POST',swap,{desiredGroupNumbers:[2]},status);
    });
    await check('35-POS', 'Submit multiple destinations and lock source schedule', '201; OPEN; source group 1 and complete component snapshot', async () => {
      const eligibleBeforeSubmission=await api('swap-a','GET','/schedules/me/swap-groups',undefined,200);
      assert.equal(eligibleBeforeSubmission.data.eligibleGroups.filter(group=>group.groupNumber===2).length,1);
      assert.ok(new Date(eligibleBeforeSubmission.data.academicTerm.wholeScheduleSwapDeadline).getTime()>Date.now());
      const createdSwap = await api('swap-a','POST',swap,{
        desiredTemplateIds:[String(f.templates.g2._id),String(f.templates.g3._id)],
      },201);
      requests.swap = createdSwap.data.requestId;
      assert.deepEqual([...createdSwap.data.desiredOptionLabels].sort(), ['Lecture 2 · Tutorial 2', 'Lecture 3 · Tutorial 3']);
      const r = await M.WholeScheduleSwapRequest.findById(requests.swap).lean();
      assert.equal(r.status,'OPEN'); assert.equal(r.currentGroupNumber,1); assert.deepEqual(r.desiredGroupNumbers,[2,3]);
      assert.equal(r.currentScheduleSnapshot.length,1);
      for (const field of ['lectureGroupNumber','tutorialGroupNumber','labGroupNumber']) assert.equal(r.currentScheduleSnapshot[0][field],1);
      const ownHistory=await api('swap-a','GET',swap,undefined,200);
      const openCard=ownHistory.data.requests.find(item=>item.requestId===requests.swap);
      assert.equal(openCard.currentOptionLabel, 'Lecture 1 · Tutorial 1');
      assert.deepEqual([...openCard.desiredOptionLabels].sort(), ['Lecture 2 · Tutorial 2', 'Lecture 3 · Tutorial 3']);
      assert.deepEqual(openCard.displaySchedules.map(item=>item.groupNumber).sort(),[2,3]);
      assert.ok(openCard.displaySchedules.every(item=>item.description.includes('Requested destination')));
      assert.ok(openCard.displaySchedules.every(item=>item.optionStatus==='OPEN'));
      const oldNotification = await Notification.create({
        recipient: f.accounts['swap-a'].userId, type: 'SWAP_REQUEST_OPEN',
        title: 'Schedule Swap Request Opened', message: 'Your schedule swap request from Lecture 1 to lecture(s) 2, 3 is now open.',
        channels: ['IN_APP'], relatedEntity: { entityType: 'WholeScheduleSwapRequest', entityId: requests.swap },
      });
      const notificationList = await api('swap-a', 'GET', '/notifications', undefined, 200);
      assert.equal(notificationList.data.notifications.find(item=>item._id===String(oldNotification._id)).message,
        `Your schedule swap request from Lecture 1 · Tutorial 1 to ${openCard.desiredOptionLabels.join(' or ')} is now open.`);
      assert.match((await Notification.findById(oldNotification._id).lean()).message, /from Lecture 1 to lecture/);
      await api('swap-a','POST',swap,{desiredGroupNumbers:[2]},409);
      assert.equal(await M.WholeScheduleSwapRequest.countDocuments({requester:f.students['swap-a']._id,status:'OPEN'}),1);
    });
    await check('36-POS', 'Eligible viewers see anonymous complete request', '200; source, desired groups and all three component types; no requester identity', async () => {
      const {data} = await api('swap-b','GET',`${swap}/open`,undefined,200);
      assert.equal(data.requests.length,1); const r=data.requests[0];
      assert.equal(r.currentGroupNumber,1); assert.deepEqual(r.desiredGroupNumbers,[2,3]);
      const serialized=JSON.stringify(r);
      for(const secret of [f.accounts['swap-a'].email,'Week1 swap-a',String(f.students['swap-a']._id),f.accounts['swap-a'].userId,f.accounts['swap-a'].studentId]) assert.ok(!serialized.includes(secret));
      for(const type of ['LECTURE','TUTORIAL','LAB']) assert.ok(serialized.includes(type));
    });
    await check('36-NEG', 'Wrong group, subjects, term and draft schedules are hidden', '200 with empty list; advising role 403', async () => {
      for(const actor of ['swap-a','swap-same','swap-mismatch','swap-draft','swap-old']) {
        const {data}=await api(actor,'GET',`${swap}/open`,undefined,200); assert.equal(data.requests.length,0);
      }
      await api('extra','GET',`${swap}/open`,undefined,403);
    });
    await check('37-NEG', 'Completion revalidates actor, groups, subjects, term and state', '400/403/409; both schedules unchanged and request OPEN', async () => {
      const before = signature(await schedule('swap-a'));
      for(const [actor,status] of [['swap-a',400],['swap-same',403],['swap-mismatch',409],['swap-draft',409],['swap-old',409]])
        await api(actor,'POST',`${swap}/${requests.swap}/complete`,undefined,status);
      await temporary(M.Schedule,id('schedule:swap-a'),{status:'DRAFT'},async()=>{await api('swap-b','POST',`${swap}/${requests.swap}/complete`,undefined,409);});
      assert.deepEqual(signature(await schedule('swap-a')),before);
      assert.equal((await M.WholeScheduleSwapRequest.findById(requests.swap)).status,'OPEN');
    });
    await check('37-ROLLBACK', 'Failure after first schedule write rolls back the transaction', '500 sanitized; no schedule/group/request changes', async () => {
      const beforeA=signature(await schedule('swap-a')),beforeB=signature(await schedule('swap-b'));
      const original=M.Schedule.prototype.save;
      M.Schedule.prototype.save=async function(options){if(String(this._id)===id('schedule:swap-b')&&options?.session) throw new Error('Week1 injected second-save failure');return original.call(this,options);};
      try {const {data}=await api('swap-b','POST',`${swap}/${requests.swap}/complete`,undefined,500);assert.ok(!JSON.stringify(data).includes('injected'));}
      finally {M.Schedule.prototype.save=original;}
      assert.deepEqual(signature(await schedule('swap-a')),beforeA);assert.deepEqual(signature(await schedule('swap-b')),beforeB);
      assert.equal((await M.WholeScheduleSwapRequest.findById(requests.swap)).status,'OPEN');
    });
    await check('37-STALE', 'Changes after listing are revalidated at completion', '409 for changed source assignments, recipient processing state or request term; OPEN remains',async()=>{
      const source=await schedule('swap-a');
      await temporary(M.Schedule,source._id,{entries:source.entries.map(entry=>({...entry,lectureGroupNumber:3}))},async()=>{
        await api('swap-b','POST',`${swap}/${requests.swap}/complete`,undefined,409);
      });
      await temporary(M.Schedule,id('schedule:swap-b'),{status:'DRAFT'},async()=>{
        await api('swap-b','POST',`${swap}/${requests.swap}/complete`,undefined,409);
      });
      await temporary(M.WholeScheduleSwapRequest,requests.swap,{academicTerm:f.previous._id},async()=>{
        await api('swap-b','POST',`${swap}/${requests.swap}/complete`,undefined,409);
      });
      assert.equal((await M.WholeScheduleSwapRequest.findById(requests.swap)).status,'OPEN');
    });
    await check('37-POS', 'Concurrent completion: exactly one winner, full atomic swap', '200 and 409; all slots swapped, course set preserved', async () => {
      const beforeA=await schedule('swap-a'),beforeB=await schedule('swap-b');
      const responses=await Promise.all(['swap-b','swap-c'].map(actor=>api(actor,'POST',`${swap}/${requests.swap}/complete`)));
      assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
      const winner=responses[0].status===200?'swap-b':'swap-c',loser=winner==='swap-b'?'swap-c':'swap-b';requests.winner=winner;
      const afterA=await schedule('swap-a'),afterB=await schedule(winner);
      assert.deepEqual(json(afterA.entries),json(beforeB.entries));assert.deepEqual(json(afterB.entries),json(beforeA.entries));
      assert.equal(String(afterA.standardScheduleTemplate),String(f.templates.g2._id));
      assert.equal((await M.Student.findById(f.students[winner]._id)).studyGroup,'1');
      assert.equal((await M.Student.findById(f.students['swap-a']._id)).studyGroup,'2');
      assert.equal((await schedule(loser)).version,1);
      await api(loser,'POST',`${swap}/${requests.swap}/complete`,undefined,409);
    });
    await check('38-POS', 'Both participants see completion and unrelated users cannot see it', '200; COMPLETED and participant group details, private history', async () => {
      for(const actor of ['swap-a',requests.winner]) {const {data}=await api(actor,'GET',swap,undefined,200);assert.ok(data.requests.some(r=>r.status==='COMPLETED'));}
      const requesterHistory=await api('swap-a','GET',swap,undefined,200);
      const completedCard=requesterHistory.data.requests.find(item=>item.requestId===requests.swap);
      assert.equal(completedCard.myResultingOptionLabel, 'Lecture 2 · Tutorial 2');
      const winnerHistory=await api(requests.winner,'GET',swap,undefined,200);
      assert.equal(winnerHistory.data.requests.find(item=>item.requestId===requests.swap).myResultingOptionLabel,
        'Lecture 1 · Tutorial 1');
      const oldCompletedNotification = await Notification.create({
        recipient: f.accounts['swap-a'].userId, type: 'SWAP_REQUEST_COMPLETED',
        title: 'Schedule Swap Completed', message: 'Your whole-schedule swap was completed. Your schedule changed from Lecture 1 to Lecture 2.',
        channels: ['IN_APP'], relatedEntity: { entityType: 'WholeScheduleSwapRequest', entityId: requests.swap },
      });
      const completedNotifications = await api('swap-a', 'GET', '/notifications', undefined, 200);
      assert.equal(completedNotifications.data.notifications.find(item=>item._id===String(oldCompletedNotification._id)).message,
        'Your whole-schedule swap was completed. Your schedule changed from Lecture 1 · Tutorial 1 to Lecture 2 · Tutorial 2.');
      assert.equal(completedCard.completedOptionLabel, 'Lecture 2 · Tutorial 2');
      assert.equal(completedCard.displaySchedules.length,1);
      const selected=completedCard.displaySchedules[0];
      assert.equal(selected.groupNumber,2);
      assert.equal(selected.optionStatus,'COMPLETED');
      assert.ok(selected.description.includes('Schedule selected and received'));
      assert.equal(completedCard.displaySchedules.some(item=>item.groupNumber===3),false);
      const storedRequest=await M.WholeScheduleSwapRequest.findById(requests.swap).lean();
      assert.equal(storedRequest.desiredScheduleSnapshots.find(option=>option.groupNumber===3).status,'WITHDRAWN');
      const nonWinningRecipient=requests.winner==='swap-b'?'swap-c':'swap-b';
      const nonWinnerHistory=await api(nonWinningRecipient,'GET',swap,undefined,200);
      const nonWinnerCard=nonWinnerHistory.data.requests.find(item=>item.requestId===requests.swap);
      assert.equal(nonWinnerCard,undefined);
      const {data}=await api('swap-same','GET',swap,undefined,200);assert.equal(data.requests.length,0);
    });
    await check('39-POS', 'Only owner withdraws OPEN; terminal states cannot withdraw', 'foreign 404; owner 200 WITHDRAWN; repeats/completed 404', async () => {
      requests.withdraw=await createSwap('swap-a',[1]);
      await api('swap-same','DELETE',`${swap}/${requests.withdraw}`,undefined,404);
      await api('swap-a','DELETE',`${swap}/${requests.withdraw}`,undefined,200);
      const withdrawn=await M.WholeScheduleSwapRequest.findById(requests.withdraw).lean();
      assert.equal(withdrawn.status,'WITHDRAWN');
      assert.ok(withdrawn.desiredScheduleSnapshots.every(option=>option.status==='WITHDRAWN'));
      await api('swap-a','DELETE',`${swap}/${requests.withdraw}`,undefined,404);
      await api('swap-a','DELETE',`${swap}/${requests.swap}`,undefined,404);
      await api('swap-a','DELETE',`${swap}/invalid`,undefined,400);
    });
    await check('35-39-DEADLINE', 'Deadline blocks creation/completion, expires history and prevents withdrawal', '403; EXPIRED; histories include COMPLETED/WITHDRAWN/EXPIRED', async () => {
      requests.expired=await createSwap('swap-a',[1]);
      await temporary(M.AcademicTerm,f.term._id,{wholeScheduleSwapDeadline:new Date(Date.now()-1000)},async()=>{
        await api('swap-same','POST',swap,{desiredGroupNumbers:[2]},403);
        await api('swap-same','POST',`${swap}/${requests.expired}/complete`,undefined,403);
        await api('swap-a','DELETE',`${swap}/${requests.expired}`,undefined,404);
        const {data}=await api('swap-a','GET',swap,undefined,200);
        for(const status of ['COMPLETED','WITHDRAWN','EXPIRED']) assert.ok(data.requests.some(r=>r.status===status));
        const expired=data.requests.find(r=>r.requestId===requests.expired);
        assert.equal(expired.status,'EXPIRED');
        assert.ok(expired.expiredAt);
        const storedExpired=await M.WholeScheduleSwapRequest.findById(requests.expired).lean();
        assert.equal(storedExpired.status,'EXPIRED');
        assert.ok(storedExpired.expiredAt);
        const eligibleAfterDeadline=await api('swap-a','GET','/schedules/me/swap-groups',undefined,200);
        assert.ok(new Date(eligibleAfterDeadline.data.academicTerm.wholeScheduleSwapDeadline).getTime()<Date.now());
      });
    });
    await check('35-39-EXTEND', 'Extending the deadline restores the latest expired request', 'OPEN with cleared expiredAt; duplicate submission rejected; terminal requests unchanged', async () => {
      const {data}=await api('swap-a','GET',swap,undefined,200);
      const restored=data.requests.find(r=>r.requestId===requests.expired);
      assert.equal(restored.status,'OPEN');
      assert.equal(restored.expiredAt,null);
      const saved=await M.WholeScheduleSwapRequest.findById(requests.expired).lean();
      assert.equal(saved.status,'OPEN');
      assert.equal(saved.expiredAt,undefined);
      const available=await api(requests.winner,'GET',`${swap}/open`,undefined,200);
      assert.ok(available.data.requests.some(r=>r.requestId===requests.expired));
      await api('swap-a','POST',swap,{desiredGroupNumbers:[1]},409);
      assert.equal((await M.WholeScheduleSwapRequest.findById(requests.swap).lean()).status,'COMPLETED');
      assert.equal((await M.WholeScheduleSwapRequest.findById(requests.withdraw).lean()).status,'WITHDRAWN');
      await temporary(M.AcademicTerm,f.term._id,{wholeScheduleSwapDeadline:new Date(Date.now()-1000)},async()=>{
        const history=await api('swap-a','GET',swap,undefined,200);
        assert.equal(history.data.requests.find(r=>r.requestId===requests.expired).status,'EXPIRED');
      });
      const reopenedAgain=await api('swap-a','GET',swap,undefined,200);
      assert.equal(reopenedAgain.data.requests.find(r=>r.requestId===requests.expired).status,'OPEN');
      await api('swap-a','DELETE',`${swap}/${requests.expired}`,undefined,200);
    });
    await check('72-NEG', 'Mandatory, stale, missing, malformed, unknown-field and unauthorized removal', '400/401/403/404/409; draft unchanged', async()=>{
      const before=signature(await schedule('remove'));
      await api('advisor','DELETE',remove('remove','base2'),draftBody,409);
      await api('advisor','DELETE',remove('remove'),{...draftBody,version:2},409);
      await api('advisor','DELETE',remove('remove','new3'),draftBody,404);
      for(const invalid of [{},{...draftBody,version:'1'},{...draftBody,unexpected:true}]) await api('advisor','DELETE',remove('remove'),invalid,400);
      await api(null,'DELETE',remove('remove'),draftBody,401);await api('extra','DELETE',remove('remove'),draftBody,403);
      await api('admin','DELETE',remove('remove'),draftBody,403);
      await temporary(M.Schedule,id('schedule:remove'),{status:'PROCESSED'},async()=>{await api('advisor','DELETE',remove('remove'),draftBody,409);});
      assert.deepEqual(signature(await schedule('remove')),before);
    });
    await check('72-POS', 'Advisor and Coordinator remove nonmandatory draft course', '200; 12 to 6 hours; mandatory retained; version 2; repeat stale 409', async()=>{
      for(const [actor,key] of [['advisor','remove'],['coordinator','remove-coordinator']]) {
        await api(actor,'DELETE',remove(key),draftBody,200);const s=await schedule(key);
        assert.equal(s.entries.length,1);assert.equal(String(s.entries[0].course),id('course:base2'));assert.equal(s.registeredCreditHours,6);assert.equal(s.version,2);
        await api(actor,'DELETE',remove(key),draftBody,409);
      }
      const offering=await M.CourseOffering.findById(id('offering:base1'));
      assert.ok(offering.groups.every(group=>group.assignedStudentCount===0),'All three lecture meetings release the Coordinator removal seat');
    });
    await check('83-NEG', 'Invalid request input, excessive hours, probation and wrong role', '400/401/403/409; no current-term requests', async()=>{
      for(const invalid of [{}, {...body(),items:[]},body('new3',0),body('new3',9),body('new3','3'),{...body(),price:1}])
        await api('advisor','POST',extra('extra'),invalid,400);
      await api('advisor','POST',extra('extra'),body('new4',4),409);
      await api('advisor','POST',extra('graduate'),body('new5',5),409);
      await api('advisor','POST',extra('probation'),body(),409);
      await api('advisor','POST',extra('extra'),{...body(),version:2},409);
      await api('advisor','POST',extra('extra'),body('new3',2),409);
      await api('advisor','POST',extra('extra'),{...body(),items:[...body().items,...body().items]},409);
      for(const [actor,status] of [[null,401],['coordinator',403],['extra',403]]) await api(actor,'POST',extra('extra'),body(),status);
      assert.equal(await M.ExtraHoursRequest.countDocuments({academicTerm:f.term._id}),0);
    });
    await check('72-83-DEADLINE','Closed advising period rejects removal and extra-hours submission','409; no extra-hours request inserted',async()=>{
      await temporary(M.AcademicTerm,f.term._id,{advisingDeadline:new Date(Date.now()-1000)},async()=>{
        await api('advisor','POST',extra('extra'),body(),409);
        await api('advisor','DELETE',remove('ui-remove'),draftBody,409);
      });
      assert.equal(await M.ExtraHoursRequest.countDocuments({academicTerm:f.term._id}),0);
    });
    await check('83-POS', 'New-course +3 boundary and duplicate pending request', '201; 33 hours, 3 x EGP800 = EGP2400; pending duplicate 409; draft unchanged', async()=>{
      const before=signature(await schedule('extra'));requests.extra=await createExtra('extra');
      const r=await M.ExtraHoursRequest.findById(requests.extra);assert.equal(r.totalCost,2400);assert.equal(r.totalAllowedCreditHours,33);assert.equal(r.decisionStatus,'PENDING');assert.equal(r.settlementStatus,'NONE');
      assert.deepEqual(signature(await schedule('extra')),before);await api('advisor','POST',extra('extra'),body(),409);
    });
    await check('83-REPEAT', 'Repeated course uses EGP1000 per extra hour', '201; 3 hours, EGP3000, REPEATED_COURSE', async()=>{
      requests.repeat=await createExtra('repeat','repeat',3);const r=await M.ExtraHoursRequest.findById(requests.repeat);
      assert.equal(r.totalCost,3000);assert.equal(r.requestedItems[0].pricingCategory,'REPEATED_COURSE');
    });
    await check('83-GRAD', 'Accepted plan within one year permits 34-hour boundary', '201; 30+4=34; EGP3200',async()=>{
      requests.graduate=await createExtra('graduate','new4',4);const r=await M.ExtraHoursRequest.findById(requests.graduate);
      assert.equal(r.totalAllowedCreditHours,34);assert.equal(r.totalCost,3200);assert.equal(r.eligibilitySnapshot.graduatingWithinOneYear,true);
    });
    await check('89-WALLET', 'Advising student sees own balance and linked credit/debit history', '200; dated refund and payment rows, running balances; other roles denied',async()=>{
      const {data}=await api('extra','GET','/advising-students/me/wallet',undefined,200);
      assert.equal(data.walletBalance,500);assert.equal(data.totals.totalCredits,700);assert.equal(data.totals.totalDebits,200);
      assert.deepEqual(data.transactions.map(row=>[row.type,row.amount,row.balanceAfterTransaction,row.reference]),
        [['PAYMENT_DEBIT',200,500,'week1-payment'],['REFUND_CREDIT',700,700,'week1-refund']]);
      assert.ok(data.transactions.every(row=>row.transactionDate&&row.relatedRequest?.id===String(f.filterRequests.wallet._id)));
      const other=await api('reject','GET','/advising-students/me/wallet',undefined,200);
      assert.equal(other.data.transactions.length,0);assert.equal(other.data.walletBalance,0);
      await api('advisor','GET','/advising-students/me/wallet',undefined,403);
      await api(null,'GET','/advising-students/me/wallet',undefined,401);
    });
    await check('84-LIST', 'Coordinator list exposes complete request details', '200; student, Advisor, item, eligibility, cost, decision, settlement and submission date',async()=>{
      const {data}=await api('coordinator','GET','/coordinator/extra-hours-requests',undefined,200);
      const row=data.requests.find(request=>request.id===requests.extra);
      assert.equal(row.student.studentId,f.accounts.extra.studentId);
      assert.equal(row.requestingAdvisor.email,f.accounts.advisor.email);
      assert.equal(row.requestedItems[0].courseCode,'WONE 521');
      assert.equal(row.requestedItems[0].requestedHours,3);
      assert.equal(row.requestedItems[0].pricePerHour,800);
      assert.equal(row.requestedItems[0].subtotal,2400);
      assert.equal(row.eligibility.eligible,true);
      assert.equal(row.totalCost,2400);
      assert.equal(row.decisionStatus,'PENDING');
      assert.equal(row.settlementStatus,'NONE');
      assert.ok(row.submittedAt);
    });
    await check('86-FILTER', 'Advisor/decision/option/status filters individually and combined', 'Only matching records; empty combinations return zero',async()=>{
      const cases=[['requestingAdvisor=week1.advisor2%40guc.edu.eg',r=>r.requestingAdvisor.email===f.accounts.advisor2.email],
        ['decisionStatus=REJECTED',r=>r.decisionStatus==='REJECTED'],['settlementOption=NOT_SELECTED',r=>r.settlementOption===null],
        ...['WALLET','GATEWAY','DEFERRED'].map(v=>[`settlementOption=${v}`,r=>r.settlementOption===v]),
        ...['NONE','AWAITING_PAYMENT_CHOICE','PAID','FAILED','DEFERRED_TO_NEXT_INSTALLMENT'].map(v=>[`settlementStatus=${v}`,r=>r.settlementStatus===v]),
        ['requestingAdvisor=week1.advisor%40guc.edu.eg&decisionStatus=APPROVED&settlementOption=WALLET&settlementStatus=PAID',r=>r.settlementOption==='WALLET'&&r.decisionStatus==='APPROVED']];
      for(const [query,predicate] of cases){const {data}=await api('coordinator','GET',`/coordinator/extra-hours-requests?${query}`,undefined,200);assert.ok(data.requests.length);assert.ok(data.requests.every(predicate));}
      const {data}=await api('coordinator','GET','/coordinator/extra-hours-requests?decisionStatus=REJECTED&settlementStatus=PAID',undefined,200);assert.equal(data.requests.length,0);
      await api('coordinator','GET','/coordinator/extra-hours-requests?decisionStatus=INVALID',undefined,400);
      await api('advisor','GET','/coordinator/extra-hours-requests',undefined,403);
      await api(null,'GET','/coordinator/extra-hours-requests',undefined,401);
    });
    await check('87-NEG', 'Decision requires Coordinator, valid ID, final status and note', '400/401/403/404; request remains pending',async()=>{
      for(const input of [{status:'APPROVED'},{status:'PENDING',responseNote:'note'},{status:'REJECTED',responseNote:' '},{status:'APPROVED',responseNote:'x'.repeat(2001)},{status:'APPROVED',responseNote:'ok',totalCost:0}])
        await api('coordinator','PATCH',decision(requests.extra),input,400);
      await api('advisor','PATCH',decision(requests.extra),{status:'APPROVED',responseNote:'ok'},403);
      await api(null,'PATCH',decision(requests.extra),{status:'APPROVED',responseNote:'ok'},401);
      await api('coordinator','PATCH',decision('bad'),{status:'APPROVED',responseNote:'ok'},400);
      await api('coordinator','PATCH',decision(id('missing')),{status:'APPROVED',responseNote:'ok'},404);
    });
    await check('87-REVALIDATE', 'New probation blocks approval', '409; pending remains unchanged',async()=>{
      await temporary(M.Student,f.students.extra._id,{academicStanding:'PROBATION'},async()=>{
        await api('coordinator','PATCH',decision(requests.extra),{status:'APPROVED',responseNote:'Recheck eligibility'},409);
      });assert.equal((await M.ExtraHoursRequest.findById(requests.extra)).decisionStatus,'PENDING');
    });
    await check('87-POS', 'Approve once with note; no activation or draft changes', '200; APPROVED/AWAITING_PAYMENT_CHOICE; second decision409; unchanged schedule',async()=>{
      const before=signature(await schedule('extra'));
      await api('coordinator','PATCH',decision(requests.extra),{status:'APPROVED',responseNote:'Week1 verified 33 hours and EGP2400'},200);
      const r=await M.ExtraHoursRequest.findById(requests.extra);assert.equal(r.decisionStatus,'APPROVED');assert.equal(r.settlementStatus,'AWAITING_PAYMENT_CHOICE');assert.equal(String(r.decidedBy),f.accounts.coordinator.userId);
      assert.deepEqual(signature(await schedule('extra')),before);assert.equal(await M.FinancialRecord.countDocuments(),0);
      await api('coordinator','PATCH',decision(requests.extra),{status:'REJECTED',responseNote:'Second decision'},409);
    });
    await check('87-REJECT', 'Reject with note keeps settlement locked', '200; REJECTED/NONE; student awaiting list excludes request',async()=>{
      requests.reject=await createExtra('reject');await api('coordinator','PATCH',decision(requests.reject),{status:'REJECTED',responseNote:'Week1 rejected for test'},200);
      const r=await M.ExtraHoursRequest.findById(requests.reject);assert.equal(r.decisionStatus,'REJECTED');assert.equal(r.settlementStatus,'NONE');
      const {data}=await api('reject','GET','/advising-students/me/extra-hours-requests',undefined,200);assert.equal(data.requests.length,0);
    });
    await check('87-STALE-GRAD', 'Approval rechecks graduation eligibility after accepted plan is withdrawn', '409: no accepted graduation plan remains, so 34 exceeds the 33-hour limit',async()=>{
      await temporary(M.GraduationPlan,id('graduate-plan'),{status:'REJECTED'},async()=>{
        await api('coordinator','PATCH',decision(requests.graduate),{status:'APPROVED',responseNote:'Week1 stale graduation eligibility check'},409);
      });
    });
    await check('90-POS', 'Choose each path, reload and preserve awaiting status without financial side effects', '200; PAY_NOW then NEXT_INSTALLMENT persist; no charges, wallet/draft changes',async()=>{
      const before=signature(await schedule('extra')),wallet=(await M.Student.findById(f.students.extra._id)).walletBalance;
      for(const intent of ['PAY_NOW','NEXT_INSTALLMENT']) {
        await api('extra','PATCH',choice(requests.extra),{settlementIntent:intent},200);
        const {data}=await api('extra','GET','/advising-students/me/extra-hours-requests',undefined,200);const row=data.requests.find(r=>r.requestId===requests.extra);
        assert.equal(row.settlementIntent,intent);assert.equal(row.settlementStatus,'AWAITING_PAYMENT_CHOICE');assert.equal(row.totalCost,2400);
      }
      assert.deepEqual(signature(await schedule('extra')),before);assert.equal((await M.Student.findById(f.students.extra._id)).walletBalance,wallet);
      assert.equal(await M.FinancialRecord.countDocuments(),0);assert.equal(await M.Installment.countDocuments(),0);
    });
    await check('90-NEG', 'Cross-user, pending/rejected, invalid and wrong-role choices', '404/409/400/403/401, no state changes',async()=>{
      await api('reject','PATCH',choice(requests.extra),{settlementIntent:'PAY_NOW'},404);
      await api('repeat','PATCH',choice(requests.repeat),{settlementIntent:'PAY_NOW'},409);
      await api('reject','PATCH',choice(requests.reject),{settlementIntent:'PAY_NOW'},409);
      for(const input of [{},{settlementIntent:'WALLET'},{settlementIntent:'PAY_NOW',amount:1}]) await api('extra','PATCH',choice(requests.extra),input,400);
      await api('extra','PATCH',choice('bad'),{settlementIntent:'PAY_NOW'},400);
      for(const [actor,status] of [['advisor',403],['swap-a',403],[null,401]]) await api(actor,'PATCH',choice(requests.extra),{settlementIntent:'PAY_NOW'},status);
    });
    await check('SCHEMA', 'Mongoose rejects invalid swap groups, request totals and enum updates', 'Validation errors; saved data unchanged',async()=>{
      const original=await M.WholeScheduleSwapRequest.findById(requests.swap).lean();
      await assert.rejects(new M.WholeScheduleSwapRequest({...original,desiredGroupNumbers:[2,2]}).validate(),/unique/i);
      const r=await M.ExtraHoursRequest.findById(requests.extra).lean();
      await assert.rejects(new M.ExtraHoursRequest({...r,totalCost:1}).validate());
      await assert.rejects(M.ExtraHoursRequest.updateOne({_id:requests.extra},{$set:{settlementIntent:'BOGUS'}},{runValidators:true}),/enum/i);
    });
    if (process.argv.includes('--ui')) {
      const { runWeek1Ui } = await import('../../../client/testWeek1Ui.mjs');
      await runWeek1Ui({ env, check, api, requests, password });
    }
  } finally {
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.writeFileSync(output,JSON.stringify({executedAt:new Date().toISOString(),database:env.dbName,scope:[35,36,37,38,39,72,83,86,87,90],
      accounts:f.accounts,created:f.created,requests,results},null,2));
    await env.close();
  }
  const failed=results.filter(r=>r.status==='FAIL');console.log(`${results.length-failed.length}/${results.length} cases passed. ${output}`);
  if(failed.length)process.exitCode=1;
}
run().catch(error=>{console.error(error);process.exitCode=1;});
