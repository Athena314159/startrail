import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRuntime } from './src/runtime.js';
import { createApp } from './src/server/app.js';

const stateDir = process.argv[2];
const resourceDir = path.dirname(fileURLToPath(import.meta.url));
const libraryDir = path.join(stateDir, 'library');

fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
if (!fs.existsSync(libraryDir)) {
  const staging = fs.mkdtempSync(path.join(stateDir, '.library-'));
  try {
    fs.cpSync(path.join(resourceDir, 'library'), staging, { recursive: true });
    fs.renameSync(staging, libraryDir);
  } finally {
    fs.rmSync(staging, { force: true, recursive: true });
  }
}

const runtime = createRuntime({ dataDir: path.join(stateDir, 'data'), cwd: stateDir });
runtime.cwd = stateDir;
runtime.libraryDir = libraryDir;
runtime.localOrigin = () => `http://127.0.0.1:${server.address().port}`;
const server = createApp(runtime);
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`${server.address().port}\n`);
});

process.stdin.resume();
process.stdin.once('end', () => process.exit(0));
