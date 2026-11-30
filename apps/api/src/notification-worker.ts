import { writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { notifications } from './app.js';
import { pool } from './db.js';
import { deliverNotifications } from './notification-delivery.js';
import { pushExpiryHours, retentionDays } from './services/notifications.js';
import { pushConfiguration } from './push.js';

retentionDays();
pushExpiryHours();
await pushConfiguration();
const heartbeat = join(tmpdir(), 'pensa-notification-worker');
let stopped = false;
const controller = new AbortController();
const stop = () => { stopped = true; controller.abort(); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
try {
  while (!stopped) {
    let stage = 'schedule';
    try {
      const now = new Date();
      await notifications.schedule(now);
      stage = 'materialize';
      await notifications.materialize(now);
      stage = 'prune';
      await notifications.prune(now);
      stage = 'deliver';
      await deliverNotifications(notifications, now);
      stage = 'heartbeat';
      await writeFile(heartbeat, new Date().toISOString());
    } catch (error) {
      // Payloads and push endpoints must not appear in operator logs.
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;
      console.error('Notification worker iteration failed', { stage, code, error: error instanceof Error ? error.name : 'unknown' });
    }
    if (!stopped) {
      try { await setTimeout(30_000, undefined, { signal: controller.signal }); }
      catch (error) { if (!stopped) throw error; }
    }
  }
} finally {
  await unlink(heartbeat).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
  await pool.end();
}
