import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { channels } from '../src/core/research-options.js';
import { LoginGate, Vault, sites, official, loginPage } from '../desktop/electron/accounts.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'st-accounts-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // Simulate an opaque OS vault and unavailable keychain without a real login.
  const table = new Map();
  const storage = {
    async encryptStringAsync(data) {
      const token = 'opaque-' + table.size;
      table.set(token, data);
      return Buffer.from(token);
    },
    async decryptStringAsync(token) {
      return { result: table.get(token.toString()) };
    },
  };
  return { root, vault: new Vault(root, storage), storage };
}
const fake = { account: 'test-only', password: 'sample-only', automatic: true };
test('平台页面限制在指定 HTTPS 主机，凭据填充限制在 Instagram 登录路径', () => {
  assert.deepEqual([...sites.keys()], channels);
  for (const [channel, [host]] of sites) {
    assert.ok(official(channel, 'https://' + host + '/'));
    assert.ok(!official(channel, 'https://' + host + '.example.com/'));
    assert.ok(!official(channel, 'https://' + host + ':8080/'));
    assert.ok(!official(channel, 'http://' + host + '/'));
  }
  assert.ok(loginPage('https://www.instagram.com/accounts/login/?next=/'));
  for (const url of [
    'https://instagram.com/challenge/',
    'https://www.instagram.com@evil.invalid',
    'file:///',
    'https://www.tiktok.com/',
    'https://instagram.com/accounts/password/reset/',
  ])
    assert.ok(!loginPage(url));
});
test('密文可重启读取，加密失败不覆盖原记录，清除同时禁用自动登录', async (t) => {
  const { root, vault, storage } = fixture(t);
  await vault.save(fake);
  assert.equal(readFileSync(vault.file, 'utf8'), 'opaque-0');
  assert.equal((await new Vault(root, storage).read()).password, fake.password);
  storage.encryptStringAsync = async () => {
    throw Error('locked');
  };
  await assert.rejects(() => vault.save({ ...fake, password: 'changed' }), /locked/);
  assert.equal((await vault.read()).password, fake.password);
  assert.ok(vault.automatic);
  vault.clear();
  assert.ok(!vault.saved && !vault.automatic);
  await assert.rejects(() => vault.read());
});
test('登录授权默认关闭，错误后不重试，只有新的授权周期可以再次执行', async (t) => {
  const { root, vault } = fixture(t);
  const gate = new LoginGate(root);
  const url = 'https://www.instagram.com/accounts/login/';
  await vault.save({ ...fake, automatic: false });
  assert.equal(gate.claim(vault, url), false);
  vault.setAuto(true);
  assert.equal(gate.claim(vault, url + 'two_factor/'), false);
  assert.equal(gate.claim(vault, url), true);
  assert.equal(new LoginGate(root).claim(vault, url), false);
  gate.reset();
  assert.equal(gate.claim(vault, url), true);
});
