import fs from 'node:fs';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { connectDb } from '../db.js';
import { seedData } from './seedData.js';
import { DEMO_PASSWORD, users } from './fixtures.js';
import { ingestDocument } from '../services/docs/documentService.js';
import { localEmbedder } from '../services/docs/embedder.js';

// Resets the database to the demo state. Run with: npm run seed
await connectDb(config.mongoUri);
console.log(`Resetting ${mongoose.connection.name} ...`);
await mongoose.connection.dropDatabase();
await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

const { users: created, candidates } = await seedData();
console.log(`Seeded ${users.length} users and ${Object.keys(candidates).length} candidates.`);

// Index the sample policy so the assistant can answer policy questions straight away.
try {
  console.log('Indexing the sample hiring policy (first run downloads a ~23 MB embedding model) ...');
  const policyPath = new URL('./data/hiring_policy.md', import.meta.url);
  const document = await ingestDocument({
    user: created.admin,
    buffer: fs.readFileSync(policyPath),
    filename: 'hiring_policy.md',
    mimeType: 'text/markdown',
    embedder: localEmbedder,
  });
  console.log(`Indexed ${document.filename} into ${document.chunkCount} passages.`);
} catch (err) {
  console.warn(`Could not index the policy document: ${err.message}. Upload it from the Policy docs page instead.`);
}

console.log(`\nDemo logins (password: ${DEMO_PASSWORD})`);
for (const u of users) console.log(`  ${u.role.padEnd(9)} ${u.email}`);

await mongoose.disconnect();
