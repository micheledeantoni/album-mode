const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(
  path.join(__dirname, "../src/library.js"),
  "utf8",
);
const uri = "spotify:album:one";
function setup(native) {
  const context = vm.createContext({
    Spicetify: { Platform: { LibraryAPI: native } },
  });
  vm.runInContext(source + "\nthis.library = AlbumModeLibrary;", context);
  return context.library;
}
test("library operations use the album URI and native library contract", async () => {
  const calls = [];
  const library = setup({
    contains: async (...uris) => {
      calls.push(["contains", ...uris]);
      return [true];
    },
    add: async (options) => calls.push(["add", Array.from(options.uris)]),
    remove: async (options) => calls.push(["remove", Array.from(options.uris)]),
  });
  assert.equal(await library.contains(uri), true);
  await library.setSaved(uri, true);
  await library.setSaved(uri, false);
  assert.deepEqual(calls, [
    ["contains", uri],
    ["add", [uri]],
    ["remove", [uri]],
  ]);
});
test("invalid album URIs and non-boolean writes never reach the native API", async () => {
  const calls = [];
  const library = setup({
    contains: async () => calls.push("read"),
    add: async () => calls.push("add"),
  });
  for (const invalid of [
    undefined,
    "spotify:track:one",
    "spotify:album:",
    "https://example.com",
  ]) {
    await assert.rejects(library.contains(invalid), /Album information/);
    await assert.rejects(library.setSaved(invalid, true), /Album information/);
  }
  await assert.rejects(library.setSaved(uri, "true"), /Choose whether/);
  assert.deepEqual(calls, []);
});
test("missing APIs and malformed saved-state responses fail explicitly", async () => {
  await assert.rejects(setup(undefined).contains(uri), /unavailable/);
  await assert.rejects(setup({}).setSaved(uri, true), /unavailable/);
  await assert.rejects(setup({}).contains(uri), /unavailable/);
  for (const result of [
    undefined,
    [],
    ["true"],
    [true, false],
    { saved: true },
  ])
    await assert.rejects(
      setup({ contains: async () => result }).contains(uri),
      /could not confirm/,
    );
});
test("native library errors are preserved for retry feedback", async () => {
  const error = Object.assign(Error("Rate limited"), { status: 429 });
  const library = setup({
    contains: async () => {
      throw error;
    },
    add: async () => {
      throw error;
    },
  });
  await assert.rejects(library.contains(uri), (actual) => actual === error);
  await assert.rejects(
    library.setSaved(uri, true),
    (actual) => actual === error,
  );
});
test("library subscriptions filter by album and clean up their native listener", () => {
  let handler, options;
  const removed = [],
    updates = [];
  const events = {
    addListener(event, callback, value) {
      assert.equal(event, "update_item");
      handler = callback;
      options = value;
    },
    removeListener(event, callback, value) {
      removed.push([event, callback === handler, value === options]);
    },
  };
  const unsubscribe = setup({ getEvents: () => events }).subscribe(
    uri,
    (saved) => updates.push(saved),
  );
  assert.equal(options.uri, uri);
  handler({ data: { uri: "spotify:album:other", isInLibrary: true } });
  handler({ data: { uri, isInLibrary: "true" } });
  handler({ data: { uri, isInLibrary: true } });
  handler({ data: { uri, isInLibrary: false } });
  assert.deepEqual(updates, [true, false]);
  unsubscribe();
  assert.deepEqual(removed, [["update_item", true, true]]);
});
test("subscriptions prefer the native disposer and tolerate unavailable event APIs", () => {
  let disposed = 0;
  const unsubscribe = setup({
    getEvents: () => ({
      addListener: () => () => disposed++,
      removeListener: () => {
        throw Error("unused");
      },
    }),
  }).subscribe(uri, () => {});
  unsubscribe();
  assert.equal(disposed, 1);
  assert.doesNotThrow(setup(undefined).subscribe(uri, () => {}));
});
