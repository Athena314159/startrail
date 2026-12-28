import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export function openCloud(host, { acceptance = false, connect } = {}) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$/.test(host))
    throw Error('请指定 SSH 配置中的服务器别名。');
  const space = acceptance ? 'acceptance' : 'team';
  const offline = () =>
    Object.assign(Error('云端连接已中断。请检查 SSH 连接并刷新核对进度，未自动重发。'), {
      status: 503,
    });
  const command =
    process.platform === 'win32'
      ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')
      : '/usr/bin/ssh';
  function start() {
    const child = connect
      ? connect()
      : spawn(
          command,
          [
            '-T',
            '-o',
            'BatchMode=yes',
            '-o',
            'StrictHostKeyChecking=yes',
            '-o',
            'ConnectTimeout=10',
            '-o',
            'ServerAliveInterval=15',
            '-o',
            'ServerAliveCountMax=2',
            '-o',
            'ClearAllForwardings=yes',
            host,
            '/usr/local/bin/node /srv/startrail-studio/current/cloud/relay.mjs',
          ],
          { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
        );
    const pending = new Map();
    let buffer = '';
    function stop() {
      if (current?.child === child) current = null;
      for (const wait of pending.values()) {
        clearTimeout(wait.timer);
        wait.reject(offline());
      }
      pending.clear();
      child.kill();
    }
    child.once('error', stop);
    child.once('close', stop);
    child.stdin.once('error', stop);
    child.stdout.once('error', stop);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > 128 * 1024 * 1024) return stop();
      let index;
      while ((index = buffer.indexOf('\n')) !== -1) {
        let response;
        try {
          response = JSON.parse(buffer.slice(0, index));
        } catch {
          return stop();
        }
        buffer = buffer.slice(index + 1);
        const wait = pending.get(response?.id);
        if (!wait) return stop();
        pending.delete(response.id);
        clearTimeout(wait.timer);
        if (response.error)
          wait.reject(Object.assign(Error(response.error), { status: response.status }));
        else wait.resolve(response.result);
      }
    });
    return { pending, stop, child };
  }
  let current = null,
    counter = 0;
  function request(op, detail = {}) {
    const id = ++counter;
    const message = JSON.stringify({ id, space, op, ...detail });
    if (Buffer.byteLength(message) > 9000000)
      throw Object.assign(Error('请求过大，请分批导入。'), { status: 413 });
    const ch = (current ??= start());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(ch.stop, 30000);
      ch.pending.set(id, { resolve, reject, timer });
      ch.child.stdin.write(message + '\n');
    });
  }
  return {
    close: () => current?.stop(),
    exchange:(base,changes)=>request('sync',{action:{base,changes}}),
    health: () => request('health'),
    workspace: (action, proposal) => request('studio', { action, proposal }),
    claim: (dir, { project, version, rev }) => {
      const file = join(dir, 'cloud-device');
      if (!existsSync(file)) writeFileSync(file, randomUUID(), { mode: 0o600, flag: 'wx' });
      return request('publish', {
        device: readFileSync(file, 'utf8'),
        action: { project, version, rev },
      });
    },
  };
}
