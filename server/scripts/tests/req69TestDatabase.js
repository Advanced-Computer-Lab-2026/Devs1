// Requirement 69: controlled model responses for offline application tests.
// This adapter checks transaction usage and failure paths; it does not replace
// the isolated MongoDB tests for real persistence, write conflicts or rollback.
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const clone = (value) => JSON.parse(JSON.stringify(value));
const fieldValues = (document, parts) => {
  if (!parts.length) return Array.isArray(document) ? document : [document];
  if (Array.isArray(document)) return document.flatMap((item) => fieldValues(item, parts));
  return fieldValues(document?.[parts[0]], parts.slice(1));
};
const matches = (document, filter) => Object.entries(filter).every(([key, expected]) => {
  const actual = fieldValues(document, key.split("."));
  if (expected?.$ne !== undefined) return actual.every((value) => String(value) !== String(expected.$ne));
  if (expected?.$in) return actual.some((value) => expected.$in.some((item) => String(item) === String(value)));
  if (expected?.$lte || expected?.$gte) {
    return actual.some((value) =>
      (!expected.$lte || +new Date(value) <= +new Date(expected.$lte)) &&
      (!expected.$gte || +new Date(value) >= +new Date(expected.$gte))
    );
  }
  return actual.some((value) => String(value) === String(expected));
});

const installControlledModels = () => {
  const originals = [];
  const stores = new Map();
  const sessions = [];
  let activeSession;
  let transactionQueue = Promise.resolve();
  const patch = (object, key, value) => {
    const original = object[key];
    originals.push(() => { object[key] = original; });
    object[key] = value;
  };
  const populate = (model, row, specification) => {
    const { path, populate: nested } = typeof specification === "string" ? { path: specification } : specification;
    const reference = model.schema.path(path)?.options.ref;
    if (!reference || !row[path]) return;
    const relatedModel = mongoose.model(reference);
    const raw = stores.get(reference).get(String(row[path]._id || row[path]));
    row[path] = raw ? relatedModel.hydrate(clone(raw)).toObject() : null;
    if (row[path] && nested) populate(relatedModel, row[path], nested);
  };
  const makeQuery = (model, filter, single) => {
    let lean = false;
    let order;
    let limit;
    const populations = [];
    const execute = async () => {
      let rows = [...stores.get(model.modelName).values()].filter((row) => matches(row, filter));
      if (order) rows.sort((a, b) => {
        for (const [key, direction] of Object.entries(order)) {
          const left = a[key] ?? "";
          const right = b[key] ?? "";
          if (left !== right) return (left > right ? 1 : -1) * direction;
        }
        return 0;
      });
      if (limit !== undefined) rows = rows.slice(0, limit);
      const documents = rows.map((row) => {
        if (!lean) return model.hydrate(clone(row));
        const document = model.hydrate(clone(row)).toObject();
        for (const specification of populations) populate(model, document, specification);
        return document;
      });
      return single ? documents[0] || null : documents;
    };
    return {
      session() { return this; },
      select() { return this; },
      populate(specification) { populations.push(specification); return this; },
      lean() { lean = true; return this; },
      sort(value) { order = value; return this; },
      limit(value) { limit = value; return this; },
      exec: execute,
      then(resolve, reject) { return execute().then(resolve, reject); },
    };
  };

  for (const model of Object.values(mongoose.models)) {
    stores.set(model.modelName, new Map());
    patch(model, "find", (filter = {}) => makeQuery(model, filter, false));
    patch(model, "findOne", (filter = {}) => makeQuery(model, filter, true));
    patch(model, "findById", (id) => makeQuery(model, { _id: id }, true));
    patch(model, "exists", (filter) => makeQuery(model, filter, true));
    patch(model.prototype, "save", async function (options = {}) {
      if (activeSession) assert.equal(options.session, activeSession, "Every decision write must use its transaction.");
      await this.validate();
      this.createdAt = this.createdAt || new Date();
      this.updatedAt = new Date();
      stores.get(model.modelName).set(String(this._id), clone(this.toObject()));
      return this;
    });
  }
  patch(mongoose, "startSession", async () => {
    const session = {
      ended: false,
      async withTransaction(run) {
        const preceding = transactionQueue;
        let release;
        transactionQueue = new Promise((resolve) => { release = resolve; });
        await preceding;
        const snapshot = new Map([...stores].map(([name, rows]) => [name, new Map([...rows].map(([id, row]) => [id, clone(row)]))]));
        activeSession = session;
        try {
          return await run();
        } catch (error) {
          stores.clear();
          for (const [name, rows] of snapshot) stores.set(name, rows);
          throw error;
        } finally {
          activeSession = undefined;
          release();
        }
      },
      async endSession() { this.ended = true; },
    };
    sessions.push(session);
    return session;
  });
  return () => {
    for (const restore of originals.reverse()) restore();
    assert.ok(sessions.every((session) => session.ended), "All transaction sessions must be closed.");
  };
};

module.exports = { installControlledModels };
