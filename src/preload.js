'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (arg) => ipcRenderer.invoke(channel, arg);

contextBridge.exposeInMainWorld('api', {
  getState: call('state:get'),
  toggleKit: call('kit:toggle'),
  disconnect: call('kit:disconnect'),
  addKit: call('kit:add'),
  updateKit: call('kit:update'),
  removeKit: call('kit:remove'),
  probe: call('probe:run'),
  setSettings: call('settings:set'),
  checkUpdate: call('update:check'),
  applyUpdate: call('update:apply'),
  rollback: call('update:rollback'),
  restart: call('update:restart'),
  openShellPage: call('update:shellPage'),
  openHosts: call('app:openHosts'),
  editHosts: call('app:editHosts'),
  openPortal: call('app:openPortal'),
  openBackups: call('app:openBackups'),
  copy: call('app:copy'),
  markReady: call('app:markReady'),
  onUpdate: (fn) => {
    const listener = (_e, data) => fn(data);
    ipcRenderer.on('update:state', listener);
    return () => ipcRenderer.removeListener('update:state', listener);
  },
});
