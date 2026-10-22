// Requirement 71: ownership-checked disposable MongoDB lifecycle.
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const connectOwnedDatabase = async (uri, databaseName) => {
  assert.equal(mongoose.connection.readyState, 0, "Test suite must own its MongoDB connection.");
  assert.match(databaseName, /^devs1_req71_test_[a-f0-9]{20}$/);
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
  assert.match(ownership.databaseName, /^devs1_req71_test_[a-f0-9]{20}$/);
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


module.exports = { connectOwnedDatabase, initializeOwnedDatabase, cleanupOwnedDatabase };

