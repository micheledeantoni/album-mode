const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>");
const window = dom.window,
  document = window.document;
global.window = window;
global.document = document;
Object.defineProperty(global, "navigator", {
  value: window.navigator,
  configurable: true,
});
global.HTMLElement = window.HTMLElement;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require("react");
const {
  render,
  fireEvent,
  cleanup,
  act,
  waitFor,
} = require("@testing-library/react");
const source = fs.readFileSync(path.join(__dirname, "../index.js"), "utf8");
afterEach(cleanup);
const album = { uri: "spotify:album:one", name: "One" };
const other = { uri: "spotify:album:two", name: "Two" };
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function setup({ saved = false, contains, add, remove, components } = {}) {
  const savedAlbums = new Set(saved ? [album.uri] : []),
    calls = [],
    listeners = new Set();
  const native = {
    contains: async (uri) => {
      calls.push(["contains", uri]);
      return contains ? contains(uri) : [savedAlbums.has(uri)];
    },
    add: async ({ uris }) => {
      calls.push(["add", uris[0]]);
      if (add) await add(uris[0]);
      savedAlbums.add(uris[0]);
    },
    remove: async ({ uris }) => {
      calls.push(["remove", uris[0]]);
      if (remove) await remove(uris[0]);
      savedAlbums.delete(uris[0]);
    },
    getEvents: () => ({
      addListener(event, handler, options) {
        const listener = { event, handler, options };
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      removeListener() {},
    }),
  };
  const context = vm.createContext({
    window,
    document,
    Spicetify: {
      React,
      ReactComponent: components,
      Platform: { LibraryAPI: native },
    },
  });
  vm.runInContext(source + "\nthis.Button = AlbumSaveButton;", context);
  const element = (record) =>
    React.createElement(context.Button, { key: record.uri, album: record });
  const view = render(element(album));
  const emit = (uri, value) =>
    listeners.forEach(({ handler }) =>
      handler({ data: { uri, isInLibrary: value } }),
    );
  return {
    ...view,
    calls,
    native,
    listeners,
    savedAlbums,
    emit,
    show: (record) => view.rerender(element(record)),
  };
}
test("save and remove reflect Spotify state and wait for each operation", async () => {
  const f = setup();
  const save = await f.findByRole("button", {
    name: "Save to Your Library",
  });
  assert.equal(save.getAttribute("aria-pressed"), "false");
  await act(async () => fireEvent.click(save));
  const saved = f.getByRole("button", {
    name: "Remove from Your Library",
  });
  assert.equal(saved.textContent, "");
  assert.ok(saved.querySelector("svg[aria-hidden=true]"));
  assert.equal(saved.getAttribute("aria-pressed"), "true");
  await act(async () => fireEvent.click(saved));
  assert.ok(f.getByRole("button", { name: "Save to Your Library" }));
  assert.deepEqual(
    f.calls.filter(([method]) => method !== "contains"),
    [
      ["add", album.uri],
      ["remove", album.uri],
    ],
  );
});
test("an already saved album offers removal without an initial write", async () => {
  const f = setup({ saved: true });
  assert.ok(await f.findByRole("button", { name: "Remove from Your Library" }));
  assert.deepEqual(f.calls, [["contains", album.uri]]);
});
test("checking saved state disables writes until the result is known", async () => {
  const load = deferred();
  const f = setup({ contains: () => load.promise });
  const checking = f.getByRole("button", { name: "Checking library…" });
  assert.equal(checking.disabled, true);
  fireEvent.click(checking);
  assert.equal(f.calls.length, 1);
  await act(async () => load.resolve([false]));
  assert.ok(f.getByRole("button", { name: "Save to Your Library" }));
});
test("rapid repeated clicks and optimistic native events cannot confirm an unfinished save", async () => {
  const write = deferred();
  const f = setup({ add: () => write.promise });
  const save = await f.findByRole("button", {
    name: "Save to Your Library",
  });
  fireEvent.click(save);
  fireEvent.click(save);
  await act(async () => f.emit(album.uri, true));
  assert.equal(f.getByRole("button", { name: "Saving…" }).disabled, true);
  assert.equal(f.getByRole("button").getAttribute("aria-pressed"), "false");
  assert.equal(f.calls.filter(([method]) => method === "add").length, 1);
  await act(async () => write.resolve());
  assert.ok(f.getByRole("button", { name: "Remove from Your Library" }));
});
test("failed saves retain the unsaved state and can be retried", async () => {
  let fail = true;
  const f = setup({
    add: async () => {
      if (fail) throw Error("Offline");
    },
  });
  const initial = await f.findByRole("button", {
    name: "Save to Your Library",
  });
  await act(async () => fireEvent.click(initial));
  assert.match(
    f.getByRole("alert").textContent,
    /Could not save this album.*Offline/,
  );
  const save = f.getByRole("button", { name: "Save to Your Library" });
  assert.equal(save.getAttribute("aria-pressed"), "false");
  fail = false;
  await act(async () => fireEvent.click(save));
  assert.equal(f.queryByRole("alert"), null);
  assert.ok(f.getByRole("button", { name: "Remove from Your Library" }));
});
test("failed removals retain the saved state", async () => {
  const f = setup({
    saved: true,
    remove: async () => {
      throw Error("Offline");
    },
  });
  const initial = await f.findByRole("button", {
    name: "Remove from Your Library",
  });
  await act(async () => fireEvent.click(initial));
  assert.match(f.getByRole("alert").textContent, /Could not remove/);
  assert.equal(
    f
      .getByRole("button", { name: "Remove from Your Library" })
      .getAttribute("aria-pressed"),
    "true",
  );
});
test("a failed saved-state read offers Retry instead of guessing", async () => {
  let fail = true;
  const f = setup({
    contains: async () => {
      if (fail) throw Object.assign(Error("Rate limited"), { status: 429 });
      return [false];
    },
  });
  assert.match((await f.findByRole("alert")).textContent, /too many requests/);
  const retry = f.getByRole("button", { name: "Retry library check" });
  assert.equal(f.calls.filter(([method]) => method !== "contains").length, 0);
  fail = false;
  await act(async () => fireEvent.click(retry));
  assert.ok(f.getByRole("button", { name: "Save to Your Library" }));
  assert.equal(f.queryByRole("alert"), null);
});
test("Spotify library events update only the displayed album", async () => {
  const f = setup();
  await f.findByRole("button", { name: "Save to Your Library" });
  await act(async () => f.emit(other.uri, true));
  assert.ok(f.getByRole("button", { name: "Save to Your Library" }));
  await act(async () => f.emit(album.uri, true));
  assert.ok(f.getByRole("button", { name: "Remove from Your Library" }));
});
test("returning focus rechecks saved state", async () => {
  const f = setup();
  await f.findByRole("button", { name: "Save to Your Library" });
  f.savedAlbums.add(album.uri);
  await act(async () => window.dispatchEvent(new window.Event("focus")));
  assert.ok(f.getByRole("button", { name: "Remove from Your Library" }));
});
test("a delayed old album lookup cannot overwrite the next album", async () => {
  const load = deferred();
  const f = setup({
    contains: (uri) => (uri === album.uri ? load.promise : [false]),
  });
  await act(async () => f.show(other));
  await act(async () => load.resolve([true]));
  assert.ok(f.getByRole("button", { name: "Save to Your Library" }));
  assert.equal(f.listeners.size, 1);
});
test("completing a save after changing albums does not mark the next album saved", async () => {
  const write = deferred();
  const f = setup({ add: () => write.promise });
  fireEvent.click(
    await f.findByRole("button", { name: "Save to Your Library" }),
  );
  await act(async () => f.show(other));
  await act(async () => write.resolve());
  assert.ok(f.getByRole("button", { name: "Save to Your Library" }));
  assert.equal(f.savedAlbums.has(album.uri), true);
  assert.equal(f.savedAlbums.has(other.uri), false);
});
test("unmount removes library and focus subscriptions and ignores late reads", async () => {
  const load = deferred();
  const f = setup({ contains: () => load.promise });
  f.unmount();
  assert.equal(f.listeners.size, 0);
  await act(async () => {
    window.dispatchEvent(new window.Event("focus"));
    load.resolve([false]);
  });
  assert.equal(f.calls.length, 1);
  await waitFor(() => assert.equal(f.container.textContent, ""));
});

test("native Spotify button and tooltip components render the accessible plus/check control", async () => {
  const ButtonTertiary = ({
    iconOnly: Icon,
    size,
    condensed,
    semanticColor,
    ...props
  }) => {
    assert.equal(size, "large");
    assert.equal(condensed, true);
    return React.createElement(
      "button",
      {
        ...props,
        "data-encore-id": "buttonTertiary",
        "data-color": semanticColor,
      },
      React.createElement(Icon),
    );
  };
  const TooltipWrapper = ({ label, placement, children }) =>
    React.createElement(
      "span",
      { "data-tooltip": label, "data-placement": placement },
      children,
    );
  const f = setup({ components: { ButtonTertiary, TooltipWrapper } });
  const button = await f.findByRole("button", { name: "Save to Your Library" });
  assert.equal(button.getAttribute("data-encore-id"), "buttonTertiary");
  assert.equal(button.textContent, "");
  assert.ok(button.querySelector("svg[aria-hidden=true]"));
  assert.equal(
    button.parentElement.getAttribute("data-tooltip"),
    "Save to Your Library",
  );
  assert.equal(button.parentElement.getAttribute("data-placement"), "top");
  assert.equal(button.getAttribute("title"), null);
  button.focus();
  await act(async () => fireEvent.click(button));
  const saved = f.getByRole("button", { name: "Remove from Your Library" });
  assert.equal(saved, button);
  assert.equal(document.activeElement, button);
  assert.equal(saved.getAttribute("data-color"), "textBrightAccent");
  assert.equal(
    saved.parentElement.getAttribute("data-tooltip"),
    "Remove from Your Library",
  );
});
