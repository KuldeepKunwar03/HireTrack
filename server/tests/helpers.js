import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { seedData } from '../src/seed/seedData.js';
import { signToken } from '../src/middleware/auth.js';
// Importing the app registers every model with mongoose.
import '../src/app.js';

let mongod;

export async function startDb() {
  // Generous launch timeout: a cold start on Windows (antivirus scanning mongod) can take a while.
  mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
  await mongoose.connect(mongod.getUri());
}

export async function stopDb() {
  await mongoose.disconnect();
  await mongod?.stop();
}

/** Wipes the database and loads the demo fixtures. Returns { users, jobs, candidates } maps. */
export async function resetData() {
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  return seedData({ bcryptRounds: 4 });
}

export const auth = (user) => ({ Authorization: `Bearer ${signToken(user)}` });
