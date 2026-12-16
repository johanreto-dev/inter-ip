'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = { exclusive: true, channel: 'stable', theme: 'auto', autoCheck: true, statusCheck: true, lastRunVersion: null };

function createSettings(userData) {
  const file = path.join(userData, 'settings.json');
  let cache = null;

  function read() {
    if (cache) return cache;
    try { cache = Object.assign({}, DEFAULTS, JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (e) { cache = Object.assign({}, DEFAULTS); }
    return cache;
  }

  function set(patch) {
    const next = Object.assign({}, read());
    if (patch.exclusive !== undefined) next.exclusive = !!patch.exclusive;
    if (patch.channel !== undefined && ['stable', 'beta'].includes(patch.channel)) next.channel = patch.channel;
    if (patch.theme !== undefined && ['auto', 'light', 'dark'].includes(patch.theme)) next.theme = patch.theme;
    if (patch.autoCheck !== undefined) next.autoCheck = !!patch.autoCheck;
    if (patch.statusCheck !== undefined) next.statusCheck = !!patch.statusCheck;
    if (patch.lastRunVersion !== undefined) next.lastRunVersion = patch.lastRunVersion;
    cache = next;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next, null, 2));
    return next;
  }

  return { get: read, set };
}

module.exports = { createSettings, DEFAULTS };
