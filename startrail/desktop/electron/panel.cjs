const { ipcRenderer } = require('electron');
window.addEventListener('DOMContentLoaded', async () => {
  const el = (id) => document.getElementById(id);
  const form = document.querySelector('form'),
    stored = document.querySelector('section');
  const action = async (name, value) => {
    if (document.body.inert) return;
    document.body.inert = true;
    try {
      if (!(await ipcRenderer.invoke('private:action', name, value))) throw Error();
    } catch {
      el('note').textContent = '无法完成操作。请检查系统加密权限，或选择官网登录。';
      el('note').className = 'error';
    } finally {
      document.body.inert = false;
    }
  };
  const { platform, manage, saved, automatic } = await ipcRenderer.invoke('private:info');
  el('name').textContent = platform;
  el('mode').textContent = manage ? '官网登录' : platform === 'Instagram' ? '账号设置' : '重新加载';
  el('mode').onclick = () => action('switch');
  el('clear').onclick = () => action('clear');
  if (!manage) return;
  document.querySelector('main').hidden = false;
  stored.hidden = !saved;
  form.hidden = saved;
  el('renew').checked = automatic;
  el('renew').onchange = () => action('toggle', el('renew').checked);
  el('reuse').onclick = () => action('reuse');
  el('replace').onclick = () => {
    stored.hidden = true;
    form.hidden = false;
    el('note').textContent = '登录会替换原账号和会话。取消保存将清除之前的密码。';
    el('remember').checked = true;
    el('remember').onchange();
    el('account').focus();
  };
  el('show').onclick = () => {
    const secure = el('password').type === 'password';
    el('password').type = secure ? 'text' : 'password';
    el('show').textContent = secure ? '隐藏' : '显示';
  };
  el('remember').onchange = () => {
    const save = el('remember').checked;
    el('auto').disabled = !save;
    if (!save) el('auto').checked = false;
    el('submit').textContent = save ? '保存并登录' : '登录';
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const data = {
      account: el('account').value.trim(),
      password: el('password').value,
      remember: el('remember').checked,
      automatic: el('auto').checked,
    };
    el('password').value = '';
    action('login', data);
  };
});
