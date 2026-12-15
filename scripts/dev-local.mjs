import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function hasConfiguredMongoUri() {
  const envFile = path.join(ROOT, 'subscription-server', '.env');
  if (!fs.existsSync(envFile)) return false;
  const text = fs.readFileSync(envFile, 'utf8');
  const match = text.match(/^MONGODB_URI=(.*)$/m);
  return Boolean(match && match[1].trim());
}

const children = [];
function track(name, proc) {
  children.push(proc);
  proc.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[dev-local] ${name} exited with code ${code}`);
    }
  });
  return proc;
}

function shutdown() {
  for (const child of children) {
    try {
      child.kill('SIGTERM');
    } catch {}
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

async function startLocalMongoIfNeeded() {
  if (hasConfiguredMongoUri()) {
    console.log('[dev-local] Using MONGODB_URI from subscription-server/.env');
    return undefined;
  }

  const dbDir = '/tmp/chicken-stall-local-mongo';
  fs.mkdirSync(dbDir, { recursive: true });
  console.log('[dev-local] MONGODB_URI not set locally; starting local mongod on 127.0.0.1:27098...');

  const mongod = track(
    'mongod',
    spawn('mongod', ['--dbpath', dbDir, '--port', '27098', '--bind_ip', '127.0.0.1', '--nounixsocket'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  );

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for local mongod')), 15000);
    mongod.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('Waiting for connections')) {
        clearTimeout(timer);
        resolve();
      }
    });
    mongod.stderr.on('data', (chunk) => process.stderr.write(`[mongod] ${chunk}`));
    mongod.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  console.log('[dev-local] Local mongod ready on 127.0.0.1:27098');
  return 'mongodb://127.0.0.1:27098/chicken_stall_saas_dev';
}

async function main() {
  const fallbackMongoUri = await startLocalMongoIfNeeded();

  track(
    'subscription-server',
    spawn('node', ['dist/server.js'], {
      cwd: path.join(ROOT, 'subscription-server'),
      env: {
        ...process.env,
        ...(fallbackMongoUri ? { MONGODB_URI: fallbackMongoUri } : {}),
      },
      stdio: 'inherit',
    })
  );

  track(
    'backup-server',
    spawn('node', ['index.js'], {
      cwd: path.join(ROOT, 'server'),
      stdio: 'inherit',
    })
  );

  track(
    'vite',
    spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '5173'], {
      cwd: ROOT,
      stdio: 'inherit',
    })
  );
}

main().catch((err) => {
  console.error('[dev-local] Startup error:', err);
  shutdown();
});

