import { createServer } from 'node:net';
import { join } from 'node:path';
import { openWorkspace } from './store.mjs';
process.env.STARTRAIL_ACCOUNT_CENTER = '1';
const directory = process.env.STATE_DIRECTORY;
if (!directory) throw Error('Missing state directory');
const stores = new Map();
function respond(line) {
  let id;
  try {
    const input = JSON.parse(line);
    id = input.id;
    if (!Number.isSafeInteger(id) || !['team', 'acceptance'].includes(input.space)) throw Error();
    if (!stores.has(input.space))
      stores.set(input.space, openWorkspace(join(directory, input.space + '.sqlite')));
    return { id, result: stores.get(input.space).execute(input) };
  } catch (error) {
    const expected = [409, 413, 422].includes(error.status);
    return {
      id,
      status: expected ? error.status : 500,
      error: expected ? error.message : '云端请求未完成，请刷新核对。',
    };
  }
}
const server = createServer((socket) => {
  socket.on('error', () => socket.destroy());
  socket.setEncoding('utf8');
  let pending = '';
  socket.on('data', (chunk) => {
    pending += chunk;
    let end;
    while ((end = pending.indexOf('\n')) !== -1) {
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      if (Buffer.byteLength(line) > 9000000) return socket.destroy();
      if (!socket.write(JSON.stringify(respond(line)) + '\n')) {
        socket.pause();
        socket.once('drain', () => socket.resume());
      }
    }
    if (pending.length > 9000000) socket.destroy();
  });
});
if (process.env.LISTEN_PID === String(process.pid) && process.env.LISTEN_FDS === '1')
  server.listen({ fd: 3 });
else if (process.env.STARTRAIL_TEST_SOCKET) server.listen(process.env.STARTRAIL_TEST_SOCKET);
else throw Error('A private Unix socket is required');
process.on('SIGTERM', () => {
  for (const store of stores.values()) store.close();
  process.exit(0);
});
