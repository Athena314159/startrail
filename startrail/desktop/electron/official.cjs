// Isolated, sandboxed world. No bridge to the website. Never read verification fields.
const { ipcRenderer } = require('electron');
const visible = (e) =>
  !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
const shown = (selector) => [...document.querySelectorAll(selector)].filter(visible);
function challenge() {
  return (
    /\/(challenge|checkpoint|two_factor|two_factor_login|verify|captcha)(\/|$)/i.test(
      location.pathname,
    ) ||
    shown(
      'input[autocomplete="one-time-code"],input[name="verificationCode"],input[name="security_code"],iframe[src*="captcha"],input[name="otp"],input[name="verification_code"],[data-e2e="captcha-verify-container"],#captcha_container',
    ).length > 0
  );
}
function instagramForm() {
  if (
    window !== top ||
    !['https://www.instagram.com', 'https://instagram.com'].includes(location.origin) ||
    !['/', '/accounts/login', '/accounts/login/'].includes(location.pathname) ||
    challenge()
  )
    return;
  const passwords = shown('input[type=password]');
  if (passwords.length !== 1 || passwords[0].autocomplete === 'new-password') return;
  const password = passwords[0],
    form = password.form;
  if (form && new URL(form.action, location.href).origin !== location.origin) return;
  const names = shown('input[name=username],input[name=email],input[autocomplete=username]').filter(
    (e) => e.form === form,
  );
  if (names.length !== 1 || !['text', 'email', 'tel'].includes(names[0].type)) return;
  if ([names[0], password].some((e) => e.disabled || e.readOnly)) return;
  return [names[0], password];
}
const indicators = {
  Instagram: 'a[href^="/direct/inbox"],a[href^="/accounts/edit"],a[href^="/direct/t/"]',
  TikTok: '[data-e2e="profile-icon"],[data-e2e="inbox-icon"]',
  Pinterest: '[data-test-id="header-profile"],[data-test-id="header-accounts-options-button"]',
  小红书: '.user.side-bar-component a[href*="/user/profile/"],.sidebar .user-avatar',
  抖音: '[data-e2e="user-info"] a[href*="/user/self"],[data-e2e="header-avatar"]',
  YouTube: 'ytd-masthead #avatar-btn img',
  X: '[data-testid="SideNav_AccountSwitcher_Button"],[data-testid="AppTabBar_Profile_Link"]',
};
const signedOut = {
  Instagram: 'a[href^="/accounts/login"]',
  TikTok: '[data-e2e="top-login-button"],[data-e2e="login-modal"]',
  Pinterest: '[data-test-id="simple-login-button"],[data-test-id="login-button"]',
  小红书: '.login-container,.login-modal,.login-btn',
  抖音: '[data-e2e="login-button"],[data-e2e="login-modal"]',
  YouTube: 'ytd-masthead a[href*="accounts.google.com/ServiceLogin"]',
  X: '[data-testid="loginButton"],[data-testid="login"]',
};
let last, platform, manualAt;
function report(force = false, confirm = false) {
  if (!platform) return;
  let status = 'unknown';
  if (challenge()) status = 'challenge';
  else if (
    shown('input[type=password],input[autocomplete="current-password"]').length ||
    /^accounts\./.test(location.hostname) ||
    /\/(login|signin|sign-in|passport)(\/|$)/i.test(location.pathname) ||
    shown(signedOut[platform]).length
  )
    status = 'login';
  else if (shown(indicators[platform]).length) status = 'connected';
  if (status !== 'unknown' || manualAt !== location.href) manualAt = null;
  if (
    confirm &&
    status === 'unknown' &&
    document.readyState === 'complete' &&
    document.body?.childElementCount &&
    !document.hidden
  )
    manualAt = location.href;
  if (manualAt) status = 'confirmed';
  const ready = platform === 'Instagram' && !!instagramForm();
  const signature = status + ready;
  if (force || signature !== last) {
    last = signature;
    ipcRenderer.send('official:state', status, ready);
  }
}
ipcRenderer.on('official:check', (_, name) => {
  platform = name;
  report(true);
});
ipcRenderer.on('official:confirm', () => report(true, true));
ipcRenderer.on('official:login', (_, pair) => {
  const fields = instagramForm();
  if (!fields || fields.some((e) => e.value)) return;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  for (const [i, field] of fields.entries()) {
    set.call(field, i ? pair.password : pair.account);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }
  // Recheck after the reactive form has enabled its own submit control.
  requestAnimationFrame(() => {
    const fresh = instagramForm(),
      form = fields[1].form;
    if (
      !fresh ||
      !fresh.every((e, i) => e === fields[i]) ||
      !form ||
      form.method.toLowerCase() !== 'post'
    )
      return;
    const buttons = [...form.querySelectorAll('button[type="submit"],input[type="submit"]')].filter(
      visible,
    );
    if (buttons.length === 1 && !buttons[0].disabled && !buttons[0].hasAttribute('formaction'))
      buttons[0].click();
  });
});
setInterval(() => {
  if (!document.hidden) report();
}, 950);
