#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
// ANSI escape removal is intentional: Spicetify may color terminal output.
/* eslint no-control-regex: "off" */
const assets = ["index.js", "style.css", "manifest.json"];
const launcher = "album-mode-launcher.js";
function destination(config, platform = process.platform) {
  const paths = platform === "win32" ? path.win32 : path.posix;
  if (!paths.isAbsolute(config))
    throw Error(
      "Spicetify returned a non-absolute config path. Run spicetify -c manually.",
    );
  return paths.join(paths.dirname(config), "CustomApps", "album-mode");
}
function runSpicetify(args) {
  try {
    return execFileSync("spicetify", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    throw Error(
      error.code === "ENOENT"
        ? "Spicetify was not found. Install it first: https://spicetify.app/docs/getting-started"
        : `spicetify ${args.join(" ")} failed:\n${error.stderr?.toString() || error.message}`,
      { cause: error },
    );
  }
}
function install({
  source = path.resolve(__dirname, ".."),
  run = runSpicetify,
  platform = process.platform,
  dryRun = false,
  apply = false,
} = {}) {
  // Resolve the actual config location, including XDG_CONFIG_HOME and custom installs.
  const config = run(["-c"])
    .replace(/\x1b\[[0-9;]*m/g, "")
    .trim();
  const target = path.join(destination(config, platform), "00-runtime");
  const contents = assets.map((name) => {
    const file = path.join(source, name);
    if (!fs.statSync(file).isFile()) throw Error(`Missing app asset: ${name}`);
    return [name, fs.readFileSync(file)];
  });
  if (
    JSON.parse(contents.find(([name]) => name === "manifest.json")[1]).name !==
    "Album Mode"
  )
    throw Error("Invalid Album Mode manifest.");
  const launcherBytes = fs.readFileSync(path.join(source, launcher));
  if (dryRun) return { target, copied: false, applied: false };
  fs.mkdirSync(target, { recursive: true });
  if (fs.lstatSync(target).isSymbolicLink())
    throw Error(
      "The app destination is a symlink. Install into a regular directory.",
    );
  // Only the three application assets are replaced; unrelated files/apps are preserved.
  for (const [name] of contents) {
    const output = path.join(target, name);
    if (fs.existsSync(output) && fs.lstatSync(output).isSymbolicLink())
      throw Error(`Refusing to overwrite symlink: ${output}`);
  }
  for (const [name, bytes] of contents)
    fs.writeFileSync(path.join(target, name), bytes);
  const extensionRoot = path.join(path.dirname(config), "Extensions");
  fs.mkdirSync(extensionRoot, { recursive: true });
  const extensionFile = path.join(extensionRoot, launcher);
  if (
    fs.existsSync(extensionFile) &&
    fs.lstatSync(extensionFile).isSymbolicLink()
  )
    throw Error("Launcher destination is a symlink.");
  fs.writeFileSync(extensionFile, launcherBytes);
  run(["config", "custom_apps", "album-mode"]);
  run(["config", "extensions", launcher]);
  const resolved = run(["path", "-a", "album-mode"])
    .replace(/\x1b\[[0-9;]*m/g, "")
    .trim();
  if (path.resolve(resolved) !== path.resolve(target))
    throw Error(
      `Spicetify selected ${resolved || "an unknown folder"} instead of ${target}. Album Mode has not been applied.`,
    );
  if (apply) run(["apply"]);
  return { target, copied: true, applied: apply };
}
if (require.main === module) {
  const flags = process.argv.slice(2);
  if (flags.some((flag) => !["--dry-run", "--apply"].includes(flag))) {
    console.error("Usage: node scripts/install.cjs [--dry-run] [--apply]");
    process.exitCode = 1;
  } else {
    try {
      const result = install({
        dryRun: flags.includes("--dry-run"),
        apply: flags.includes("--apply"),
      });
      console.log(
        `${flags.includes("--dry-run") ? "Would install" : "Installed"} Album Mode at ${result.target}`,
      );
      if (!result.applied && !flags.includes("--dry-run"))
        console.log(
          "Run spicetify apply to load the app (Spotify will restart).",
        );
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
module.exports = { install, destination, assets };
