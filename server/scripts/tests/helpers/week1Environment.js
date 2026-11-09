const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const express = require('express');
const cors = require('cors');
const { seedWeek1 } = require('./week1Fixtures');

async function startWeek1({ manual = false, ui = false } = {}) {
  // Deliberately do not load .env. No remote DB, SMTP, payment or scheduled jobs.
  process.env.JWT_SECRET = 'week1-local-isolated-test-secret';
  process.env.EMAIL_MODE = 'console';
  const dbName = manual ? 'devs1_week1_manual' : `devs1_week1_test_${Date.now()}`;
  const dbPath = manual ? path.join(os.tmpdir(), 'devs1-week1-manual-v1') : undefined;
  if (dbPath) fs.mkdirSync(dbPath, { recursive: true });
  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: dbPath ? [{ dbPath, port: 27028 }] : [{}] });
  let server, vite;
  const close = async () => {
    if (vite) await vite.close();
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await repl.stop({ doCleanup: !manual, force: false });
  };
  try {
    const uri = repl.getUri(dbName);
    await mongoose.connect(uri);
    const mount = require('../../../src/routes');
    await Promise.all(Object.values(mongoose.models).map(Model => Model.init()));
    const fixtures = await seedWeek1();
    const app = express();
    app.use(cors()); app.use(express.json());
    const catalog = { database: dbName, accounts: fixtures.accounts,
      term: String(fixtures.term._id), previous: String(fixtures.previous._id),
      courses: Object.fromEntries(Object.entries(fixtures.courses).map(([key, value]) => [key, {id:String(value._id),code:value.code,name:value.name,hours:value.creditHours}])),
      schedules: Object.fromEntries(Object.entries(fixtures.schedules).map(([key,value])=>[key,String(value._id)])),
      filterRequests: Object.fromEntries(Object.entries(fixtures.filterRequests).map(([key,value])=>[key,String(value._id)])) };
    app.get('/__week1/fixtures', (_req,res) => res.json(catalog));
    mount(app);
    server = await new Promise(resolve => { const s = app.listen(manual ? 5101 : 0, '127.0.0.1', () => resolve(s)); });
    const api = `http://127.0.0.1:${server.address().port}`;
    if (ui) {
      const root = path.resolve(__dirname, '../../../../client');
      const { createServer } = await import(pathToFileURL(path.join(root, 'node_modules/vite/dist/node/index.js')).href);
      vite = await createServer({ root, configFile: path.join(root, 'vite.config.js'), cacheDir: path.join(os.tmpdir(), `devs1-week1-vite-${manual ? 'manual' : 'test'}`),
        server: { host: '127.0.0.1', port: manual ? 5174 : 5175, strictPort: true },
        plugins: [{ name: 'week1-isolated-api', enforce: 'pre', transform(source, filename) {
          if (filename.replaceAll('\\', '/').endsWith('/src/api/axios.js')) return source.replace('http://localhost:5000', api);
        } }] });
      await vite.listen();
    }
    return { fixtures, catalog, api, ui: ui ? `http://127.0.0.1:${manual ? 5174 : 5175}` : null, dbName, uri, dbPath, close };
  } catch (error) { await close(); throw error; }
}
module.exports = { startWeek1 };
