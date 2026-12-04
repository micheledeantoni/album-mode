const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const source = fs.readFileSync(
  path.join(__dirname, "../installer/ui/app.js"),
  "utf8",
);
async function fixture(perform) {
  const nodes = new Map(),
    calls = [];
  const element = (id) => {
    if (!nodes.has(id))
      nodes.set(id, {
        hidden: true,
        disabled: false,
        textContent: "",
        open: false,
      });
    return nodes.get(id);
  };
  let progress;
  const invoke = async (command, args) => {
    calls.push([command, args]);
    if (command === "inspect")
      return { platform: "macos", cli_version: "2.46.7", installed: false };
    if (command === "perform") return perform(args.action);
  };
  const context = vm.createContext({
    document: { getElementById: element },
    window: {
      __TAURI__: {
        core: { invoke },
        event: {
          listen: async (_, callback) => {
            progress = callback;
          },
        },
      },
    },
  });
  vm.runInContext(source, context);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  return { element, calls, progress };
}
test("installer enables actions after inspection and does not auto-install", async () => {
  const f = await fixture(async () => "done");
  assert.equal(f.element("install").disabled, false);
  assert.ok(!f.calls.some((c) => c[0] === "perform"));
});
test("permission failure remains failure and offers the permission settings action", async () => {
  const f = await fixture(async () => {
    throw Error("operation not permitted");
  });
  await f.element("install").onclick();
  assert.match(f.element("status").textContent, /did not complete/);
  assert.equal(f.element("open").hidden, true);
  assert.equal(f.element("help").hidden, false);
  assert.match(
    f.element("permission-copy").textContent,
    /Album Mode Installer/,
  );
  assert.match(f.element("error").textContent, /operation not permitted/);
});
test("install is disabled while running and success comes only from the backend result", async () => {
  let finish;
  const f = await fixture(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const task = f.element("install").onclick();
  assert.equal(f.element("install").disabled, true);
  assert.equal(f.element("check").disabled, true);
  f.progress({ payload: "Verifying files" });
  assert.equal(f.element("status").textContent, "Verifying files");
  finish("Verified installation");
  await task;
  assert.equal(f.element("status").textContent, "Verified installation");
  assert.equal(f.element("open").hidden, false);
  assert.equal(f.element("install").disabled, false);
});
test("removal requires a separate explicit confirmation", async () => {
  const f = await fixture(async () => "Removed");
  f.element("remove").onclick();
  assert.equal(f.element("removal").hidden, false);
  assert.ok(!f.calls.some((c) => c[0] === "perform"));
  await f.element("confirm-remove").onclick();
  assert.ok(
    f.calls.some((c) => c[0] === "perform" && c[1].action === "remove"),
  );
});
