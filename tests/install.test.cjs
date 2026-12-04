const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { install, destination, assets } = require("../scripts/install.cjs");
function sandbox(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "album mode install "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  fs.mkdirSync(source);
  for (const name of [...assets, "album-mode-launcher.js"])
    fs.copyFileSync(path.join(__dirname, "..", name), path.join(source, name));
  const calls = [];
  const config = path.join(root, "custom config", "config-xpui.ini");
  return {
    source,
    config,
    calls,
    run(args) {
      calls.push(args);
      return args[0] === "-c"
        ? `\x1b[0m${config}\n`
        : args[0] === "path"
          ? path.join(path.dirname(config), "CustomApps/album-mode/00-runtime")
          : "";
    },
  };
}
test("destination resolves macOS, Linux/XDG and Windows config paths with spaces", () => {
  assert.equal(
    destination("/Users/test/.config/spicetify/config-xpui.ini", "darwin"),
    "/Users/test/.config/spicetify/CustomApps/album-mode",
  );
  assert.equal(
    destination("/home/test/custom config/spicetify/config-xpui.ini", "linux"),
    "/home/test/custom config/spicetify/CustomApps/album-mode",
  );
  assert.equal(
    destination(
      "C:\\Users\\Test User\\AppData\\Roaming\\spicetify\\config-xpui.ini",
      "win32",
    ),
    "C:\\Users\\Test User\\AppData\\Roaming\\spicetify\\CustomApps\\album-mode",
  );
  assert.throws(() => destination("relative/config.ini"), /non-absolute/);
});
test("isolated install copies runtime assets only and registers then applies", (t) => {
  const f = sandbox(t);
  const result = install({ ...f, apply: true });
  assert.deepEqual(fs.readdirSync(result.target).sort(), [...assets].sort());
  for (const name of assets)
    assert.deepEqual(
      fs.readFileSync(path.join(result.target, name)),
      fs.readFileSync(path.join(f.source, name)),
    );
  assert.deepEqual(f.calls, [
    ["-c"],
    ["config", "custom_apps", "album-mode"],
    ["config", "extensions", "album-mode-launcher.js"],
    ["path", "-a", "album-mode"],
    ["apply"],
  ]);
});
test("reinstall updates assets but preserves other apps and user files", (t) => {
  const f = sandbox(t);
  const { target } = install(f);
  fs.writeFileSync(path.join(target, "user-notes.txt"), "keep");
  const sibling = path.join(path.dirname(path.dirname(target)), "another-app");
  fs.mkdirSync(sibling);
  fs.writeFileSync(path.join(sibling, "index.js"), "keep too");
  fs.appendFileSync(path.join(f.source, "style.css"), "\n/* updated */");
  install(f);
  assert.equal(
    fs.readFileSync(path.join(target, "user-notes.txt"), "utf8"),
    "keep",
  );
  assert.equal(
    fs.readFileSync(path.join(sibling, "index.js"), "utf8"),
    "keep too",
  );
  assert.match(
    fs.readFileSync(path.join(target, "style.css"), "utf8"),
    /updated/,
  );
});
test("dry run never creates a directory or changes config", (t) => {
  const f = sandbox(t);
  const result = install({ ...f, dryRun: true, apply: true });
  assert.equal(fs.existsSync(result.target), false);
  assert.deepEqual(f.calls, [["-c"]]);
});
test("missing source asset aborts before any install writes", (t) => {
  const f = sandbox(t);
  fs.unlinkSync(path.join(f.source, "style.css"));
  assert.throws(() => install(f));
  assert.equal(fs.existsSync(destination(f.config)), false);
  assert.deepEqual(f.calls, [["-c"]]);
});
test("failed registration does not apply or claim success", (t) => {
  const f = sandbox(t);
  const run = (args) => {
    if (args[0] === "config") throw Error("Permission denied");
    return f.run(args);
  };
  assert.throws(() => install({ ...f, run, apply: true }), /Permission denied/);
  assert.ok(!f.calls.some((args) => args[0] === "apply"));
});
test("apply failure is surfaced, leaving copied assets available for a retry", (t) => {
  const f = sandbox(t);
  const run = (args) => {
    if (args[0] === "apply") throw Error("App Management denied");
    return f.run(args);
  };
  assert.throws(
    () => install({ ...f, run, apply: true }),
    /App Management denied/,
  );
  assert.ok(
    fs.existsSync(path.join(destination(f.config), "00-runtime", "index.js")),
  );
});

test("installer refuses to apply when Spicetify resolves a build dependency", (t) => {
  const f = sandbox(t);
  const run = (args) =>
    args[0] === "path"
      ? path.join(f.source, "installer/node_modules/tauri")
      : f.run(args);
  assert.throws(() => install({ ...f, run, apply: true }), /instead of/);
  assert.ok(!f.calls.some((args) => args[0] === "apply"));
});
