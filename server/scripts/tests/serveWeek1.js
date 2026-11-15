const fs = require('node:fs');
const path = require('node:path');
const { startWeek1 } = require('./helpers/week1Environment');
const { password } = require('./helpers/week1Fixtures');

startWeek1({ manual: true, ui: true }).then(env => {
  const manifest = { database: env.dbName, uri: env.uri, dbPath: env.dbPath, ui: env.ui, api: env.api,
    password, ...env.catalog, created: env.fixtures.created };
  const output = path.resolve(__dirname, '../../../docs/testing/week1-manual-fixtures.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(manifest, null, 2));
  console.log(`Week 1 manual UI: ${env.ui}\nAPI: ${env.api}\nDatabase: ${env.dbName}\nPersistent data: ${env.dbPath}\nManifest: ${output}\nAdded ${env.fixtures.created.length} records. Existing records preserved.`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await env.close(); process.exit(); });
}).catch(error => { console.error(error); process.exitCode = 1; });
