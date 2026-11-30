import { generateVAPIDKeys, sendNotification } from 'web-push';
import { createECDH } from 'node:crypto';
import { Agent } from 'node:https';
import { lookup } from 'node:dns';
import type { LookupFunction } from 'node:net';
import { publicAddress } from './metadata.js';
import { pool } from './db.js';

type VapidKeys = { publicKey: string; privateKey: string };
let automaticKeys: VapidKeys | undefined;

function validateKeys(keys: VapidKeys) {
  const invalid = () => new Error('Invalid VAPID key pair; provide matching P-256 public and private keys');
  if (!/^[A-Za-z0-9_-]{87}$/.test(keys.publicKey) || !/^[A-Za-z0-9_-]{43}$/.test(keys.privateKey)) throw invalid();
  const curve = createECDH('prime256v1');
  try { curve.setPrivateKey(Buffer.from(keys.privateKey, 'base64url')); }
  catch { throw invalid(); }
  if (curve.getPublicKey().toString('base64url') !== keys.publicKey) throw invalid();
}

export async function pushConfiguration() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'https://github.com/aileo/pensa';
  let contact: URL;
  try { contact = new URL(subject); }
  catch { throw new Error('VAPID_SUBJECT must be an HTTPS URL or mailto address'); }
  if (!(contact.protocol === 'https:' || (contact.protocol === 'mailto:' && contact.pathname.includes('@')))) {
    throw new Error('VAPID_SUBJECT must be an HTTPS URL or mailto address');
  }
  if (publicKey || privateKey) {
    if (!publicKey || !privateKey) throw new Error('Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither');
    const keys = { publicKey, privateKey };
    validateKeys(keys);
    return { ...keys, subject };
  }
  if (!automaticKeys) {
    const generated = generateVAPIDKeys();
    // Concurrent API/worker starts must return the same persisted winner.
    const saved = await pool.query<VapidKeys>(`INSERT INTO push_configuration(id,public_key,private_key)
      VALUES(1,$1,$2) ON CONFLICT(id) DO UPDATE SET id=EXCLUDED.id
      RETURNING public_key AS "publicKey",private_key AS "privateKey"`, [generated.publicKey, generated.privateKey]);
    validateKeys(saved.rows[0]);
    automaticKeys = saved.rows[0];
  }
  return { ...automaticKeys, subject };
}

const providers = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com', 'notify.windows.com', 'push.apple.com'];
export function validPushEndpoint(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash && (!url.port || url.port === '443')
      && providers.some(provider => url.hostname === provider || url.hostname.endsWith(`.${provider}`));
  } catch { return false; }
}

const safeLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { all: true }, (error, addresses) => {
    if (error) { callback(error, [], 0); return; }
    if (!addresses.length || addresses.some(address => !publicAddress(address.address))) {
      callback(new Error('Push endpoint resolved to a non-public address'), [], 0);
      return;
    }
    if (typeof options === 'object' && options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
};
const agent = new Agent({ lookup: safeLookup });
export type PushDevice = { endpoint: string; p256dh: string; auth: string };
export async function sendPush(device: PushDevice, payload: string, ttl: number) {
  const vapidDetails = await pushConfiguration();
  if (!validPushEndpoint(device.endpoint)) throw new Error('Push endpoint is not allowed');
  return sendNotification({
    endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth },
  }, payload, {
    vapidDetails,
    TTL: Math.max(0, Math.floor(ttl)), timeout: 10_000, agent,
  });
}
