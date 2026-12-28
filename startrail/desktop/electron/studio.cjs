const { contextBridge, ipcRenderer } = require('electron');
const call = (action, ...args) => ipcRenderer.invoke('studio:' + action, ...args);
contextBridge.exposeInMainWorld('startrail', {
  openMirror: () => call('openMirror'),
  handoffMobile: (platform,brief,confirmed) => call('handoffMobile',platform,brief,confirmed),
  accounts: () => call('accounts'),
  onAccount(fn) {
    const listener = (_event, data) => fn(data);
    ipcRenderer.on('account:state', listener);
    return () => ipcRenderer.removeListener('account:state', listener);
  },
  present: (platform, mode, bounds) => call('present', platform, mode, bounds),
  resize: (bounds) => call('resize', bounds),
  hide: () => call('hide'),
  launchPlatform: (platform) => call('launchPlatform', platform),
  confirmAccount: (platform) => call('confirmAccount', platform),
  openSkydive: (platform, brief) => call('openSkydive', platform, brief),
});
