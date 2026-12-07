import 'dotenv/config';
import { createApp } from './app.js';
import { env } from './lib/env.js';

createApp().listen(env.port, () => {
  console.log(`Pawn ERP control plane listening on http://localhost:${env.port}`);
});
