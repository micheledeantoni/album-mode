const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(
  path.join(__dirname, "../album-mode-launcher.js"),
  "utf8",
);
test("native Spotify entry is global, idempotent and navigates without issuing playback", () => {
  const calls = [],
    buttons = [];
  const context = vm.createContext({
    Spicetify: {
      Topbar: {
        Button: class {
          constructor(label, icon, click, disabled, right) {
            buttons.push({ label, click, right });
          }
        },
      },
      Platform: { History: { push: (route) => calls.push(route) } },
    },
  });
  vm.runInContext(source, context);
  vm.runInContext(source, context);
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].right, true);
  buttons[0].click();
  assert.deepEqual(calls, ["/album-mode"]);
});
test("launcher waits for the Spotify wrapper before registering", () => {
  const timers = [];
  const context = vm.createContext({ setTimeout: (fn) => timers.push(fn) });
  vm.runInContext(source, context);
  assert.equal(timers.length, 1);
});

test("installer request waits for Spotify chrome and is consumed only after the album view mounts", () => {
  const timers = [],
    routes = [],
    values = new Map();
  const context = vm.createContext({
    __albumModeOpenRequest: "123-4",
    setTimeout: (fn) => timers.push(fn),
    Spicetify: {
      Topbar: {
        Button: class {
          constructor() {
            this.element = { isConnected: false };
          }
        },
      },
      LocalStorage: {
        get: (key) => values.get(key),
        set: (key, value) => values.set(key, value),
      },
      Platform: {
        History: {
          push: (route) => routes.push(route),
          location: { pathname: "/" },
        },
      },
    },
  });
  vm.runInContext(source, context);
  assert.equal(routes.length, 0);
  context.__albumModeLauncher.element.isConnected = true;
  timers.shift()();
  assert.deepEqual(routes, ["/album-mode"]);
  assert.equal(values.size, 0);
  context.__albumModeViewReady = true;
  timers.shift()();
  assert.equal(values.get("album-mode:last-open-request"), "123-4");
  vm.runInContext(source, context);
  assert.equal(routes.length, 1);
});
test("a consumed installer request does not reopen Album Mode on ordinary Spotify restarts", () => {
  const routes = [];
  const context = vm.createContext({
    __albumModeOpenRequest: "123-4",
    Spicetify: {
      Topbar: {
        Button: class {
          constructor() {
            this.element = { isConnected: true };
          }
        },
      },
      LocalStorage: {
        get: () => "123-4",
        set() {
          throw Error("Already consumed");
        },
      },
      Platform: { History: { push: (route) => routes.push(route) } },
    },
  });
  vm.runInContext(source, context);
  assert.equal(routes.length, 0);
});
