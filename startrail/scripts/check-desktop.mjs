// Isolated integration fixture. Never visit a live sign-in page or load a user's project.

import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { windowsPairs } from '../src/core/vision.js';
if (!process.versions.electron) {
  const dir = mkdtempSync(join(tmpdir(), 'startrail-test-'));
  try {
    const executable = createRequire(import.meta.url)('electron');
    const child = spawnSync(executable, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, STARTRAIL_TEST_HOME: dir },
      stdio: 'inherit',
      timeout: 45000,
    });
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
} else {
  const { app, webContents, BrowserWindow, session, nativeImage, safeStorage } =
    await import('electron');
  const home = process.env.STARTRAIL_TEST_HOME;
  assert(home && home.startsWith(join(tmpdir(), 'startrail-test-')));
  process.env.STARTRAIL_DESKTOP_HOME = home;
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  async function wait(check) {
    for (let i = 0; i < 100; i++) {
      const value = await check();
      if (value) return value;
      await delay(100);
    }
    throw Error('Timeout: ' + check);
  }
  let root;
  const run = (wc, code) => wc.executeJavaScript(code, true);
  const page = (code) => run(root.webContents, code);
  const find = (pattern) => webContents.getAllWebContents().find((w) => pattern.test(w.getURL()));
  async function capture(name, wc) {
    if (process.env.STARTRAIL_SCREENSHOTS)
      writeFileSync(
        join(process.env.STARTRAIL_SCREENSHOTS, name + '.png'),
        (await wc.capturePage()).toPNG(),
      );
  }
  async function smoke() {
    try {
      await import('../desktop/electron/main.mjs');
      await app.whenReady();
      if (process.env.STARTRAIL_TEST_VAULT === '1') {
        const { Vault } = await import('../desktop/electron/accounts.mjs');
        const vault = new Vault(join(home, 'fixture-vault'), safeStorage);
        await vault.save({ account: 'nonexistent', password: 'offline-only', automatic: false });
        assert.equal((await vault.read()).password, 'offline-only');
        assert(!readFileSync(vault.file).includes('offline-only'));
        vault.clear();
        console.log('PASS OS safeStorage roundtrip (synthetic data)');
      }
      const profile = session.fromPartition('persist:channel-www.instagram.com');
      const fake =
        '<form method=post><input name="username"><input type="password"><button type="submit">Log in</button></form><script>document.querySelector("form").onsubmit=e=>{e.preventDefault();if(document.querySelectorAll("input")[1].value==="fixture-only") document.body.innerHTML=\'<input autocomplete="one-time-code">\'}</script>';
      profile.protocol.handle(
        'https',
        () => new Response(fake, { headers: { 'Content-Type': 'text/html' } }),
      );
      root = await wait(() => BrowserWindow.getAllWindows()[0]);
      root.webContents.on('preload-error', (_e, _path, err) =>
        console.error('preload failure', err.message),
      );
      await wait(() => page('!!document.querySelector(\'[aria-label="账号管理"]\')'));
      assert.equal((await page('window.startrail.accounts()')).length, 7);
      await page('document.querySelector(\'[aria-label="账号管理"]\').click()');
      await wait(() => page('document.querySelectorAll(".accountRow").length===7'));
      await delay(700);
      await capture('list', root.webContents);
      await page('document.querySelector(\'[aria-label="连接 Instagram"]\').click()');
      const panel = await wait(() => find(/panel\.html$/));
      await wait(() => run(panel, 'document.querySelector("main")?.hidden===false'));
      await delay(200);
      await capture('panel', panel);
      assert.equal(await run(panel, 'typeof window.startrail'), 'undefined');
      assert.equal(await page('document.querySelectorAll("input[type=password]").length'), 0);
      await run(
        panel,
        'document.querySelector("#account").value="fixture";document.querySelector("#password").value="fixture-only";document.querySelector("#submit").click()',
      );
      const site = await wait(() => find(/^https:\/\/www.instagram.com/));
      await wait(() => page('window.startrail.accounts().then(a=>a[0].status==="challenge")'));
      assert.equal(await run(site, 'typeof window.startrail'), 'undefined');
      assert.equal(await page('window.startrail.accounts().then(a=>a[0].saved)'), false);
      await run(
        site,
        'history.replaceState(null,"","/");document.body.innerHTML=\'<a href="/direct/inbox/">Inbox</a>\'',
      );
      await wait(() => page('window.startrail.accounts().then(a=>a[0].status==="connected")'));
      assert.ok(await page('window.startrail.launchPlatform("Instagram")'));
      assert.equal(await page('window.startrail.launchPlatform("unknown")'), false);
      if (process.env.STARTRAIL_TEST_VAULT === '1') {
        const { Vault } = await import('../desktop/electron/accounts.mjs');
        const vault = new Vault(join(home, 'Desktop', 'Accounts'), safeStorage);
        await vault.save({ account: 'fixture', password: 'fixture-only', automatic: true });
        await site.loadURL('https://www.instagram.com/accounts/login/');
        await wait(() => page('window.startrail.accounts().then(a=>a[0].status==="challenge")'));
        await site.reload();
        await wait(() => page('window.startrail.accounts().then(a=>a[0].status==="login")'));
        await delay(1250);
        assert.equal(await run(site, 'document.querySelector("input[type=password]")?.value'), '');
        vault.clear();
        console.log('PASS one automatic login after expiry, no repeated attempt on verification');
      }
      profile.protocol.unhandle('https');
      profile.protocol.handle(
        'https',
        () => new Response(fake, { status: 400, headers: { 'Content-Type': 'text/html' } }),
      );
      await site.loadURL('https://www.instagram.com/accounts/login/');
      await delay(1200);
      const failure = await page('window.startrail.accounts().then(rows=>rows[0])');
      assert.equal(failure.status, 'error');
      assert.equal(failure.httpError, 400);
      console.log('PASS HTTP 400 is not a login prompt');
      const image = nativeImage
        .createFromBitmap(Buffer.alloc(16 * 16 * 4, 255), { width: 16, height: 16 })
        .toPNG()
        .toString('base64');
      assert.equal((await windowsPairs([image, image], nativeImage))[0].distance, 0);
      const project = join(home, 'data', 'studio.json');
      if ((await import('node:fs')).existsSync(project))
        assert(!readFileSync(project, 'utf8').includes('fixture-only'));
      console.log(
        'PASS Electron shell, 7 platforms, private form, offline verification, resume event, external window, nativeImage',
      );
      app.exit(0);
    } catch (err) {
      console.error(err);
      app.exit(1);
    }
  }
  smoke();
}
