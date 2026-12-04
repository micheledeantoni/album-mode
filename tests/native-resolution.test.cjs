const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { install, assets } = require("../scripts/install.cjs");
const binary = process.env.ALBUM_MODE_TEST_SPICETIFY;
test(
  "real Spicetify selects isolated runtime even when a dependency has its own index.js",
  { skip: !binary },
  (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album mode real cli "));
    t.after(() => fs.rmSync(root, { force: true, recursive: true }));
    const configRoot = path.join(root, "config");
    const spotify = path.join(root, "Spotify");
    const source = path.join(root, "source");
    for (const dir of [configRoot, source, path.join(spotify, "Apps")])
      fs.mkdirSync(dir, { recursive: true });
    const prefs = path.join(root, "prefs");
    fs.writeFileSync(prefs, 'app.last-launched-version="1.3.12.2781"\n');
    fs.writeFileSync(
      path.join(spotify, "Apps/xpui.spa"),
      "placeholder; no playback or apply in this test",
    );
    fs.writeFileSync(
      path.join(configRoot, "config-xpui.ini"),
      `[Setting]\nspotify_path = ${spotify}\nprefs_path = ${prefs}\n`,
    );
    for (const name of [...assets, "album-mode-launcher.js"])
      fs.copyFileSync(
        path.join(__dirname, "..", name),
        path.join(source, name),
      );
    const app = path.join(configRoot, "CustomApps/album-mode");
    fs.mkdirSync(app, { recursive: true });
    fs.copyFileSync(path.join(source, "index.js"), path.join(app, "index.js"));
    const dependency = path.join(app, "installer/node_modules/@tauri-apps/cli");
    fs.mkdirSync(dependency, { recursive: true });
    fs.writeFileSync(
      path.join(dependency, "index.js"),
      'require("fs"); // not a Spotify app',
    );
    const run = (args) => {
      assert.ok(
        !args.includes("apply"),
        "This integration test must never modify Spotify",
      );
      // Hosted Windows runners are administrator accounts. This exception is only
      // for the temporary fixture; the test explicitly forbids every apply.
      const flags =
        process.platform === "win32" ? ["--bypass-admin", ...args] : args;
      try {
        return execFileSync(binary, flags, {
          encoding: "utf8",
          env: { ...process.env, SPICETIFY_CONFIG: configRoot },
        });
      } catch (error) {
        throw Error(
          `Native CLI failed: ${error.stdout?.toString()} ${error.stderr?.toString()}`,
          { cause: error },
        );
      }
    };
    run(["config"]); // Let the real CLI fill defaults before inspecting its machine-readable path.
    assert.equal(
      run(["path", "-a", "album-mode"]).trim(),
      dependency,
      "reproduce the native recursive-directory trap",
    );
    const installed = install({ source, run });
    assert.equal(run(["path", "-a", "album-mode"]).trim(), installed.target);
    assert.equal(installed.target, path.join(app, "00-runtime"));
    assert.deepEqual(
      fs.readFileSync(path.join(installed.target, "style.css")),
      fs.readFileSync(path.join(source, "style.css")),
    );
  },
);
