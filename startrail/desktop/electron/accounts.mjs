import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const sites = new Map([
  ['Instagram', ['www.instagram.com', 'instagram.com']],
  ['TikTok', ['www.tiktok.com', 'tiktok.com']],
  ['Pinterest', ['www.pinterest.com', 'pinterest.com', 'accounts.pinterest.com']],
  ['小红书', ['www.xiaohongshu.com', 'xiaohongshu.com']],
  ['抖音', ['www.douyin.com', 'douyin.com']],
  ['YouTube', ['www.youtube.com', 'youtube.com', 'accounts.google.com', 'accounts.youtube.com']],
  ['X', ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com']],
]);
export function official(platform, url) {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      !!sites.get(platform)?.includes(u.hostname)
    );
  } catch {
    return false;
  }
}
export function loginPage(url) {
  return (
    official('Instagram', url) &&
    ['/', '/accounts/login', '/accounts/login/'].includes(new URL(url).pathname)
  );
}
export const isPair = (value) =>
  typeof value?.account === 'string' &&
  value.account.trim().length > 0 &&
  value.account.length <= 320 &&
  typeof value.password === 'string' &&
  value.password.length > 0 &&
  value.password.length <= 1024;
export class Vault {
  constructor(directory, storage) {
    this.storage = storage;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.file = join(directory, 'instagram.bin');
    this.flag = join(directory, 'automatic');
  }
  get saved() {
    return existsSync(this.file);
  }
  get automatic() {
    return this.saved && existsSync(this.flag);
  }
  async save({ account, password, automatic }) {
    if (!isPair({ account, password })) throw Error('账号或密码无效');
    const encrypted = await this.storage.encryptStringAsync(
      JSON.stringify({ account: account.trim(), password }),
    );
    if (!Buffer.isBuffer(encrypted) || !encrypted.length) throw Error('加密失败');
    const temp = this.file + '.new';
    try {
      writeFileSync(temp, encrypted, { flag: 'wx', mode: 0o600 });
      this.setAuto(false);
      renameSync(temp, this.file);
      this.setAuto(automatic === true);
    } finally {
      rmSync(temp, { force: true });
    }
  }
  setAuto(enabled) {
    if (enabled && this.saved) writeFileSync(this.flag, '1', { mode: 0o600 });
    else rmSync(this.flag, { force: true });
  }
  async read() {
    const { result } = await this.storage.decryptStringAsync(readFileSync(this.file));
    const pair = JSON.parse(result);
    if (!isPair(pair)) throw Error('记录不可用');
    return pair;
  }
  clear() {
    this.setAuto(false);
    rmSync(this.file, { force: true });
  }
}
// A failed automatic attempt stays spent, including across application restarts.
export class LoginGate {
  constructor(directory) {
    this.file = join(directory, 'attempt');
  }
  reset() {
    rmSync(this.file, { force: true });
  }
  get spent() {
    return existsSync(this.file);
  }
  claim(vault, url) {
    if (!vault.automatic || !loginPage(url) || this.spent) return false;
    writeFileSync(this.file, '1', { flag: 'wx', mode: 0o600 });
    return true;
  }
}
