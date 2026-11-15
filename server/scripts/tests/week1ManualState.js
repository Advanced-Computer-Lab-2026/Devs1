// Controlled setup for exceptional manual cases. Local test DB and named records only.
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { models: M, id } = require('./helpers/week1Fixtures');
const command = process.argv[2];
const allowed = ['expire-swaps','open-swaps','close-advising','open-advising','reject-graduation-plan','accept-graduation-plan','probation-extra','restore-extra'];
async function run() {
  assert.ok(allowed.includes(command), `Choose one: ${allowed.join(', ')}`);
  await mongoose.connect('mongodb://127.0.0.1:27028/devs1_week1_manual?replicaSet=testset',{serverSelectionTimeoutMS:5000});
  try {
    assert.equal(mongoose.connection.name,'devs1_week1_manual');
    assert.equal((await M.User.findById(id('user:advisor')))?.email,'week1.advisor@guc.edu.eg');
    let doc;
    if(command.endsWith('swaps')||command.endsWith('advising')) {
      doc=await M.AcademicTerm.findById(id('term'));
      const field=command.endsWith('swaps')?'wholeScheduleSwapDeadline':'advisingDeadline';
      doc[field]=new Date(Date.now()+(command.startsWith('open')?7*86400000:-1000));
      if(command==='close-advising'&&doc.advisingStartDate>=doc.advisingDeadline) doc.advisingStartDate=new Date(Date.now()-86400000);
    } else if(command.endsWith('graduation-plan')) {
      doc=await M.GraduationPlan.findById(id('graduate-plan'));doc.status=command.startsWith('reject')?'REJECTED':'ACCEPTED';
    } else {
      doc=await M.Student.findById(id('student:extra'));doc.academicStanding=command==='probation-extra'?'PROBATION':'GOOD_ACADEMIC_STANDING';
    }
    await doc.save();
    const saved=await doc.constructor.findById(doc._id);assert.ok(saved);
    console.log(`${command}: saved and reread ${doc.constructor.modelName} ${doc._id} in devs1_week1_manual`);
  } finally {await mongoose.disconnect();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
