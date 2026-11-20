// Requirement 69: controlled model responses for offline application tests.
// This adapter checks transaction usage and failure paths; it does not replace
// the isolated MongoDB tests for real persistence, write conflicts or rollback.
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

// A generated namespace is not sufficient proof of ownership: assert that it
// starts empty before creating any collection, and check it on every cleanup.
const connectOwnedDatabase = async (uri, databaseName) => {
  assert.equal(mongoose.connection.readyState, 0, "Test suite must own its MongoDB connection.");
  assert.match(databaseName, /^devs1_req69_test_[a-f0-9]{20}$/);
  assert.ok(Buffer.byteLength(databaseName, "utf8") <= 38);
  await mongoose.connect(uri, {
    dbName: databaseName, serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000,
    socketTimeoutMS: 20000, waitQueueTimeoutMS: 10000, maxPoolSize: 20,
    autoCreate: false, autoIndex: false,
  });
  assert.equal(mongoose.connection.name, databaseName);
  assert.deepEqual(await mongoose.connection.db.listCollections({}, { nameOnly: true, maxTimeMS: 10000 }).toArray(), [],
    "Generated test database is not empty; refusing to seed or remove it.");
  const ownership = { databaseName, ownsDatabase: true };
  return ownership;
};

const initializeOwnedDatabase = async (ownership) => {
  assertOwnedDatabase(ownership);
  // Await every command, including failures, so initialization cannot race cleanup.
  const results = await Promise.allSettled(Object.values(mongoose.models).map(async (model) => {
    await model.createCollection({ maxTimeMS: 20000 });
    await model.createIndexes({ maxTimeMS: 20000 });
  }));
  const errors = results.filter((result) => result.status === "rejected").map((result) => result.reason);
  if (errors.length) throw new AggregateError(errors, "Isolated test database initialization failed.");
};

const assertOwnedDatabase = (ownership) => {
  assert.equal(ownership?.ownsDatabase, true, "Refusing cleanup without verified empty initial state.");
  assert.equal(mongoose.connection.readyState, 1, "Owned database disconnected before cleanup could be verified.");
  assert.equal(mongoose.connection.name, ownership.databaseName);
  assert.match(ownership.databaseName, /^devs1_req69_test_[a-f0-9]{20}$/);
};

const cleanupOwnedDatabase = async (ownership) => {
  if (!ownership) return;
  assertOwnedDatabase(ownership);
  try { await mongoose.connection.db.dropDatabase({ maxTimeMS: 20000 }); }
  catch (error) {
    const denied = error.code === 13 || (error.code === 8000 &&
      /not authorized|unauthorized|authorization|not allowed|not permitted/i.test(error.message));
    if (!denied) throw error;
    console.log("dropDatabase denied; removing only this invocation's owned collections.");
    const collections = await mongoose.connection.db.listCollections({}, { nameOnly: true, maxTimeMS: 10000 }).toArray();
    const knownCollections = new Set(Object.values(mongoose.models).map((model) => model.collection.name));
    for (const { name } of collections) {
      assertOwnedDatabase(ownership);
      assert.ok(knownCollections.has(name), `Refusing to remove unexpected collection: ${name}`);
      const collection = mongoose.connection.db.collection(name);
      await collection.deleteMany({}, { maxTimeMS: 10000 });
      assert.equal(await collection.countDocuments({}, { limit: 1, maxTimeMS: 10000 }), 0);
      try { await collection.drop({ maxTimeMS: 10000 }); }
      catch (dropError) { if (dropError.code !== 26) throw dropError; }
    }
  }
  assertOwnedDatabase(ownership);
  assert.deepEqual(await mongoose.connection.db.listCollections({}, { nameOnly: true, maxTimeMS: 10000 }).toArray(), []);
  console.log(`Removed isolated test database collections and verified none remain: ${ownership.databaseName}`);
};

const clone = (value) => JSON.parse(JSON.stringify(value));
const sameValue = (left, right) => {
  const a = String(left);
  const b = String(right);
  return /^[a-f0-9]{24}$/i.test(a) && /^[a-f0-9]{24}$/i.test(b) ? a.toLowerCase() === b.toLowerCase() : a === b;
};
const fieldValues = (document, parts) => {
  if (!parts.length) return Array.isArray(document) ? document : [document];
  if (Array.isArray(document)) return document.flatMap((item) => fieldValues(item, parts));
  return fieldValues(document?.[parts[0]], parts.slice(1));
};
const matches = (document, filter) => Object.entries(filter).every(([key, expected]) => {
  if (key === "$or") return expected.some((branch) => matches(document, branch));
  if (key === "$and") return expected.every((branch) => matches(document, branch));
  const actual = fieldValues(document, key.split("."));
  if (expected instanceof RegExp) return actual.some((value) => expected.test(String(value)));
  if (expected?.$ne !== undefined) return actual.every((value) => !sameValue(value, expected.$ne));
  if (expected?.$in) return actual.some((value) => expected.$in.some((item) => sameValue(item, value)));
  if (expected?.$nin) return actual.every((value) => expected.$nin.every((item) => !sameValue(value, item)));
  if (expected?.$exists !== undefined) return actual.some((value) => (value !== undefined) === expected.$exists);
  if (expected?.$lte || expected?.$gte) {
    return actual.some((value) =>
      (!expected.$lte || +new Date(value) <= +new Date(expected.$lte)) &&
      (!expected.$gte || +new Date(value) >= +new Date(expected.$gte))
    );
  }
  return actual.some((value) => sameValue(value, expected));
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
      async distinct(field) {
        const rows = [...stores.get(model.modelName).values()].filter((row) => matches(row, filter));
        return [...new Map(rows.flatMap((row) => fieldValues(row, field.split(".")))
          .filter((value) => value !== undefined).map((value) => [String(value), value])).values()];
      },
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
    patch(model, "distinct", (field, filter = {}) => makeQuery(model, filter, false).distinct(field));
    patch(model, "estimatedDocumentCount", async () => stores.get(model.modelName).size);
    patch(model, "countDocuments", async (filter = {}) => [...stores.get(model.modelName).values()].filter((row) => matches(row, filter)).length);
    const update = async (filter, changes, options, returnDocument) => {
      if (activeSession) assert.equal(options.session, activeSession, "Every decision write must use its transaction.");
      const row = [...stores.get(model.modelName).values()].find((candidate) => matches(candidate, filter));
      if (!row) return returnDocument ? null : { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
      const document = model.hydrate(clone(row));
      for (const [key, value] of Object.entries(changes.$set || {})) document.set(key, value);
      for (const [key, value] of Object.entries(changes.$inc || {})) document.set(key, Number(document.get(key) || 0) + value);
      for (const key of Object.keys(changes.$unset || {})) document.set(key, undefined);
      if (options.runValidators) await document.validate();
      if (options.timestamps !== false) document.updatedAt = new Date();
      stores.get(model.modelName).set(String(document._id), clone(document.toObject()));
      return returnDocument ? (options.new ? document : model.hydrate(clone(row))) :
        { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    };
    patch(model, "updateOne", (filter, changes, options = {}) => update(filter, changes, options, false));
    patch(model, "findOneAndUpdate", (filter, changes, options = {}) => update(filter, changes, options, true));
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

module.exports = { installControlledModels, connectOwnedDatabase, initializeOwnedDatabase, cleanupOwnedDatabase };
