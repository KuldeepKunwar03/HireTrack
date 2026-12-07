import { config } from './config.js';
import { connectDb } from './db.js';
import { createApp } from './app.js';

await connectDb(config.mongoUri);
const app = createApp();

app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}`);
  if (!config.gemini.apiKey) {
    console.warn('GEMINI_API_KEY is not set: the chat assistant will be unavailable.');
  }
});
