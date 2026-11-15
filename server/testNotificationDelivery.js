const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const Notification = require('./src/models/Notification');
const User = require('./src/models/User');
const Advisor = require('./src/models/Advisor');
const AdvisorAssignment = require('./src/models/AdvisorAssignment');
const ExtraHoursRequest = require('./src/models/ExtraHoursRequest');
const { notifyAffectedUsers, notifyRequestAdvisor, notifyAssignedAdvisorOnScheduleChange } = require('./src/services/notificationService');
const { updateUserAccountStatus } = require('./src/services/coordinatorStudentService');

test('stakeholder delivery excludes the actor, deduplicates recipients, and keeps failures supplemental', async () => {
  const actor = new mongoose.Types.ObjectId();
  const recipient = new mongoose.Types.ObjectId();
  const failingRecipient = new mongoose.Types.ObjectId();
  const originalCreate = Notification.create;
  const originalError = console.error;
  const created = [];
  console.error = () => {};
  Notification.create = async (input) => {
    if (String(input.recipient) === String(failingRecipient)) throw new Error('delivery unavailable');
    created.push(input);
    return input;
  };
  try {
    const result = await notifyAffectedUsers({ actorUserId: actor,
      recipientUserIds: [actor, recipient, recipient, failingRecipient, null, 'not-an-id'],
      type: 'TEST_CHANGE', title: 'Record changed', message: 'A record changed.' });
    assert.equal(created.length, 1);
    assert.equal(String(created[0].recipient), String(recipient));
    assert.equal(result.length, 1);
  } finally {
    Notification.create = originalCreate;
    console.error = originalError;
  }
});

test('account status announces a real change to the affected account only', async () => {
  const actor = new mongoose.Types.ObjectId();
  const recipient = new mongoose.Types.ObjectId();
  const originalFind = User.findById;
  const originalUpdate = User.findByIdAndUpdate;
  const originalCreate = Notification.create;
  const sent = [];
  let previousStatus = 'INACTIVE';
  User.findById = () => ({ select: () => ({ lean: async () => ({ accountStatus: previousStatus }) }) });
  User.findByIdAndUpdate = async () => ({ _id: recipient, accountStatus: 'ACTIVE' });
  Notification.create = async (input) => { sent.push(input); return input; };
  try {
    await updateUserAccountStatus(recipient, 'ACTIVE', actor);
    assert.equal(sent.length, 1);
    assert.equal(String(sent[0].recipient), String(recipient));
    previousStatus = 'ACTIVE';
    await updateUserAccountStatus(recipient, 'ACTIVE', actor);
    assert.equal(sent.length, 1);
  } finally {
    User.findById = originalFind;
    User.findByIdAndUpdate = originalUpdate;
    Notification.create = originalCreate;
  }
});

test('request and schedule notices follow persisted advisor links and exclude the actor', async () => {
  const actor = new mongoose.Types.ObjectId();
  const advisorUser = new mongoose.Types.ObjectId();
  const advisorId = new mongoose.Types.ObjectId();
  const requestId = new mongoose.Types.ObjectId();
  const studentId = new mongoose.Types.ObjectId();
  const scheduleId = new mongoose.Types.ObjectId();
  const originals = {
    request: ExtraHoursRequest.findById,
    advisor: Advisor.findById,
    assignment: AdvisorAssignment.findOne,
    create: Notification.create,
  };
  const sent = [];
  ExtraHoursRequest.findById = () => ({ select: () => ({ lean: async () => ({ requestingAdvisor: advisorId }) }) });
  Advisor.findById = () => ({ select: () => ({ lean: async () => ({ user: advisorUser }) }) });
  AdvisorAssignment.findOne = () => ({ populate: async () => ({ advisor: { user: advisorUser } }) });
  Notification.create = async (input) => { sent.push(input); return input; };
  try {
    await notifyRequestAdvisor({ actorUserId: actor, requestId, type: 'REQUEST_CHANGED', title: 'Request changed', message: 'Changed.' });
    await notifyAssignedAdvisorOnScheduleChange({ actorUserId: actor, studentObjectId: studentId,
      scheduleId, type: 'SCHEDULE_CHANGED', title: 'Schedule changed', message: 'Changed.' });
    assert.equal(sent.length, 2);
    assert(sent.every((notice) => String(notice.recipient) === String(advisorUser)));
    await notifyRequestAdvisor({ actorUserId: advisorUser, requestId, type: 'REQUEST_CHANGED', title: 'Request changed', message: 'Changed.' });
    await notifyAssignedAdvisorOnScheduleChange({ actorUserId: advisorUser, studentObjectId: studentId,
      scheduleId, type: 'SCHEDULE_CHANGED', title: 'Schedule changed', message: 'Changed.' });
    assert.equal(sent.length, 2);
  } finally {
    ExtraHoursRequest.findById = originals.request;
    Advisor.findById = originals.advisor;
    AdvisorAssignment.findOne = originals.assignment;
    Notification.create = originals.create;
  }
});
