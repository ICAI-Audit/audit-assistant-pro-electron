'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(__dirname, 'main.cjs'), 'utf8');
const start = source.indexOf('function createWindow() {');
const end = source.indexOf('// This method will be called when Electron has finished', start);
assert.ok(start >= 0 && end > start, 'createWindow source must be available');
const createWindow = source.slice(start, end);

function inspectWindow({ platform = 'win32', isDev = true, missingIcon = false } = {}) {
  const windows = [];
  const warnings = [];
  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.details = [];
      this.webContents = { session: { listenerCount: () => 1 }, on() {} };
      windows.push(this);
    }
    setAppDetails(details) { this.details.push(details); }
    once() {}
    loadURL() {}
    loadFile() {}
  }
  vm.runInNewContext(`${createWindow}\ncreateWindow();`, {
    BrowserWindow,
    fs: missingIcon ? { existsSync: () => false } : fs,
    path,
    __dirname,
    app: { getAppPath: () => root },
    process: {
      platform,
      resourcesPath: path.join(root, 'packaged', 'resources'),
      execPath: 'C:\\Program Files\\Electron\\electron.exe',
      env: {},
    },
    isDev,
    appUserModelId: 'com.icai-vera.app.development',
    safeLog() {},
    console: { warn: (...args) => warnings.push(args.join(' ')) },
  });
  assert.equal(windows.length, 1);
  return { window: windows[0], warnings };
}

test('distributed icons include Windows sizes from 16 to 256 and a usable PNG', () => {
  const { build } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const icon of [build.icon, build.win.icon, build.mac.icon, build.linux.icon]) {
    assert.ok(fs.existsSync(path.resolve(root, icon)), `missing configured icon: ${icon}`);
  }
  const ico = fs.readFileSync(path.join(root, 'build', 'icon.ico'));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  const count = ico.readUInt16LE(4);
  const sizes = new Set();
  for (let i = 0; i < count; i += 1) {
    const entry = 6 + i * 16;
    const width = ico[entry] || 256;
    const height = ico[entry + 1] || 256;
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    assert.equal(width, height);
    assert.ok(length > 0 && offset >= 6 + count * 16 && offset + length <= ico.length);
    sizes.add(width);
  }
  for (const size of [16, 32, 64, 128, 256]) assert.ok(sizes.has(size), `missing ${size}px frame`);
  const png = fs.readFileSync(path.join(root, 'build', 'icon.png'));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.ok(png.readUInt32BE(16) >= 256 && png.readUInt32BE(20) >= 256);
});

test('Windows development registers only an existing icon and a quoted relaunch command', () => {
  const { window, warnings } = inspectWindow();
  const icon = path.join(root, 'build', 'icon.ico');
  assert.equal(window.options.icon, icon);
  assert.equal(window.details.length, 1);
  assert.equal(window.details[0].appIconPath, icon);
  assert.equal(window.details[0].appId, 'com.icai-vera.app.development');
  assert.equal(window.details[0].relaunchCommand, `"C:\\Program Files\\Electron\\electron.exe" "${root}"`);
  assert.equal(warnings.length, 0);
});

test('missing icons warn without registering a blank Windows shell icon', () => {
  const { window, warnings } = inspectWindow({ missingIcon: true });
  assert.equal(window.options.icon, undefined);
  assert.equal(window.details.length, 0);
  assert.ok(warnings.some(warning => warning.includes('[Icon]') && /missing/i.test(warning)));
});

for (const options of [
  { platform: 'win32', isDev: false },
  { platform: 'darwin', isDev: true },
  { platform: 'linux', isDev: true },
]) {
  test(`${options.platform} ${options.isDev ? 'development' : 'production'} keeps window icons without development shell registration`, () => {
    const { window } = inspectWindow(options);
    assert.equal(window.details.length, 0);
    assert.equal(window.options.icon, path.join(root, 'build', options.platform === 'win32' ? 'icon.ico' : 'icon.png'));
  });
}
