// Standalone, non-destructive room seed. No SQLite or campus.db dependency.
const path = require("node:path");
const mongoose = require("mongoose");
const Room = require("../src/models/Room");
const { parseRoomCode } = require("../src/utils/roomCode");
const { importRooms } = require("../src/services/roomService");
const names = require("../data/campusRooms.json");

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--dry-run")) throw new Error("Usage: npm run seed:rooms -- [--dry-run]");
  for (const name of names) await new Room(parseRoomCode(name)).validate();
  if (args.includes("--dry-run")) {
    console.log(`Validated ${names.length} room names from the bundled seed. No database connection or changes.`);
    return;
  }
  require("dotenv").config({ path: path.resolve(__dirname, "../.env"), quiet: true });
  if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI in server/.env or the environment before seeding rooms.");
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    const result = await importRooms(names);
    console.log(`Room seed complete: ${result.inserted} inserted, ${result.existing} already existed. Existing settings preserved.`);
  } finally { await mongoose.disconnect(); }
}
main().catch(() => {
  // Do not print connection strings or driver diagnostics containing credentials.
  console.error("Room seed failed. Check the seed data, arguments and MONGODB_URI configuration. Rerunning is safe.");
  process.exitCode = 1;
});
