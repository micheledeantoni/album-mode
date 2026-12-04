const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../album-mode-launcher.js'), 'utf8');
test('native Spotify entry is global, idempotent and navigates without issuing playback', () => {
    const calls = [], buttons = [];
    const context = vm.createContext({ Spicetify: { Topbar: { Button: class {
        constructor(label, icon, click, disabled, right) { buttons.push({ label, click, right }); }
    } }, Platform: { History: { push: route => calls.push(route) } } } });
    vm.runInContext(source, context); vm.runInContext(source, context);
    assert.equal(buttons.length, 1); assert.equal(buttons[0].right, true);
    buttons[0].click(); assert.deepEqual(calls, ['/album-mode']);
});
test('launcher waits for the Spotify wrapper before registering', () => {
    const timers = [];
    const context = vm.createContext({ setTimeout: fn => timers.push(fn) });
    vm.runInContext(source, context); assert.equal(timers.length, 1);
});
