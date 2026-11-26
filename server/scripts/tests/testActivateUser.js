const assert = require('node:assert/strict');
const request = require('supertest');
const { startDb, stopDb, buildApp, bearer } = require('./helpers/bachelorStudentDetailsFixtures');
const User = require('../../src/models/User');
(async () => {
 await startDb();
 try {
  const actors = {};
  for (const role of ['ADMINISTRATOR', 'COORDINATOR', 'ADVISOR', 'STUDENT']) {
   const u = await User.create({username:`activation-${role}`,fullName:role,email:`activation-${role}@${role === 'STUDENT' ? 'student.guc.edu.eg' : 'guc.edu.eg'}`,passwordHash:'test-only',role});
   actors[role] = {id:String(u._id),role};
  }
  const target = await User.create({username:'inactive-account',fullName:'Inactive Advisor',email:'inactive-activation@guc.edu.eg',passwordHash:'secret-test',role:'ADVISOR',accountStatus:'INACTIVE'});
  const app=buildApp(); const url='/api/coordinator/users/lookup';
  const get=(query,role='ADMINISTRATOR')=>request(app).get(url).query(query).set('Authorization',bearer(actors[role]));
  assert.equal((await request(app).get(url)).status,401);
  for(const role of ['COORDINATOR','ADVISOR','STUDENT']) assert.equal((await get({email:target.email},role)).status,403);
  for(const query of [{},{email:''},{email:{$ne:''}},{email:target.email,extra:'x'},{email:'x\0'},{email:'user@gmail.com'},{username:target.username}]) assert.equal((await get(query)).status,400);
  assert.equal((await get({email:'missing-user@guc.edu.eg'})).status,404);
  const found=await get({email:' INACTIVE-ACTIVATION@GUC.EDU.EG '}); assert.equal(found.status,200); assert.equal(found.body.user._id,String(target._id)); assert.equal(found.body.user.passwordHash,undefined);
  for(const role of ['COORDINATOR','ADVISOR','STUDENT']) assert.equal((await request(app).patch(`/api/coordinator/users/${target._id}/account-status`).set('Authorization',bearer(actors[role])).send({accountStatus:'ACTIVE'})).status,403);
  const activated=await request(app).patch(`/api/coordinator/users/${target._id}/account-status`).set('Authorization',bearer(actors.ADMINISTRATOR)).send({accountStatus:'ACTIVE'});
  assert.equal(activated.status,200); assert.equal((await User.findById(target._id)).accountStatus,'ACTIVE');
  assert.equal((await get({email:target.email})).body.user.accountStatus,'ACTIVE');
  assert.equal((await get({email:'activation-student@student.guc.edu.eg'})).status,200);
  const deactivated=await request(app).patch(`/api/coordinator/users/${target._id}/account-status`).set('Authorization',bearer(actors.ADMINISTRATOR)).send({accountStatus:'INACTIVE'});
  assert.equal(deactivated.status,200); const retained=await User.findById(target._id).select('+passwordHash'); assert.equal(retained.accountStatus,'INACTIVE'); assert.equal(retained.passwordHash,'secret-test'); assert.equal(retained.username,'inactive-account');
  console.log('PASS: GUC email lookup, validation, role restrictions, safe response and persisted activation/deactivation with retained account (isolated MongoDB).');
 } finally {await stopDb();}
})().catch(e=>{console.error(e);process.exitCode=1;});
