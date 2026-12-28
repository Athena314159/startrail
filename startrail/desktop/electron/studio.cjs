const { contextBridge, ipcRenderer } = require('electron');
const call = (action, ...args) => ipcRenderer.invoke('studio:' + action, ...args);
contextBridge.exposeInMainWorld('startrail', {
  ...(process.platform==='darwin'?{
    preflightMobile:()=>call('preflightMobile'),
    sendMobile:(project,ticket,confirmed)=>call('sendMobile',project,ticket,confirmed),
    matchShare:(ticket,title)=>call('matchShare',ticket,title),
  }:{}),
  executionStatus: () => call('executionStatus'),
  releaseExecution: (ticket, attempt) => call('releaseExecution',ticket,attempt),
  openMirror: () => call('openMirror'),
  handoffMobile: (platform,brief,confirmed,ticket) => call('handoffMobile',platform,brief,confirmed,ticket),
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
  openSkydive: (platform, brief, ticket) => call('openSkydive', platform, brief, ticket),
});
