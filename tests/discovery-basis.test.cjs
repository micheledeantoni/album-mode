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
global.HTMLElement = window.HTMLElement;
Object.defineProperty(global, "navigator", {
  value: window.navigator,
  configurable: true,
});
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require("react");
const {
  render,
  fireEvent,
  cleanup,
  act,
  waitFor,
  within,
} = require("@testing-library/react");
const source = fs.readFileSync(path.join(__dirname, "../index.js"), "utf8");
afterEach(cleanup);
function record(id, name) {
  return {
    uri: "spotify:album:" + id,
    name,
    coverArt: { sources: [{ url: "https://example.test/" + id + ".jpg" }] },
    artists: {
      items: [
        { uri: "spotify:artist:" + id, profile: { name: name + " artist" } },
      ],
    },
    tracks: [{ uri: "spotify:track:" + id, name: name + " opening" }],
  };
}
const alpha = record("a", "Alpha"),
  beta = record("b", "Beta"),
  gamma = record("c", "Gamma"),
  current = record("d", "Current");
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function setup({
  recent = [alpha],
  suggested = [beta, gamma],
  currentAlbum = current,
  currentAlbumLabel = "Now listening",
  history,
  home,
  load,
  similar,
} = {}) {
  const calls = { history: 0, home: 0, album: [], similar: [], play: [] };
  const records = new Map([alpha, beta, gamma, current].map((a) => [a.uri, a]));
  const context = vm.createContext({
    window,
    document,
    setTimeout,
    clearTimeout,
    Spicetify: { React },
  });
  vm.runInContext(
    source + "\nthis.Home=AlbumHome;this.catalog=AlbumModeCatalog;",
    context,
  );
  Object.assign(context.catalog, {
    recentAlbums: async () => {
      calls.history++;
      return history ? history() : recent;
    },
    homeAlbums: async () => {
      calls.home++;
      return home ? home() : suggested;
    },
    album: async (uri) => {
      calls.album.push(uri);
      return load ? load(uri) : records.get(uri);
    },
    similar: async (album) => {
      calls.similar.push(album.uri);
      return similar
        ? similar(album)
        : [
            record(
              "r" + album.uri.split(":").at(-1),
              album.name + " discovery",
            ),
          ];
    },
    searchArtists: async () => [
      { uri: "spotify:artist:search", name: "Search artist" },
    ],
    artistAlbums: async () => [alpha, beta],
  });
  let props = {
    currentAlbum,
    currentAlbumLabel,
    onPlay: (album) => calls.play.push(album.uri),
    onOpen: (album) => calls.play.push(album.uri),
  };
  const element = () =>
    React.createElement(
      "main",
      { className: "album-mode" },
      React.createElement(context.Home, props),
    );
  const view = render(element());
  return {
    ...view,
    calls,
    context,
    show: (next) => {
      props = { ...props, ...next };
      view.rerender(element());
    },
  };
}
function discovery(f) {
  return within(f.getByRole("region", { name: "Further afield" }));
}
async function open(f) {
  const trigger = f.getByRole("button", {
    name: "Change recommendation basis",
  });
  await waitFor(() => assert.equal(trigger.disabled, false));
  await act(async () => fireEvent.click(trigger));
  return f.getByRole("dialog", { name: "Choose a basis" });
}
async function choose(f, album) {
  const dialog = await open(f);
  await act(async () =>
    fireEvent.click(
      within(dialog).getByRole("button", {
        name:
          "Use " +
          album.name +
          " by " +
          album.name +
          " artist as recommendation basis",
      }),
    ),
  );
}

test("the first recent album remains the default and is shown with its artist", async () => {
  const f = setup();
  assert.ok(await discovery(f).findByText("Alpha discovery"));
  assert.ok(discovery(f).getByText("Alpha artist"));
  assert.deepEqual(f.calls.album, [alpha.uri]);
  assert.deepEqual(f.calls.play, []);
});
test("missing history falls back to suggestions and then the listening-session album", async () => {
  const f = setup({
    history: async () => {
      throw Error("Unavailable history");
    },
  });
  assert.ok(await discovery(f).findByText("Beta discovery"));
  f.unmount();
  const g = setup({ recent: [], suggested: [] });
  assert.ok(await discovery(g).findByText("Current discovery"));
});
test("picker groups deduplicate the current album, recent albums and suggestions", async () => {
  const f = setup({
    recent: [alpha, beta],
    suggested: [beta, gamma],
    currentAlbum: alpha,
  });
  await discovery(f).findByText("Alpha discovery");
  const dialog = await open(f),
    options = within(dialog)
      .getAllByRole("button")
      .filter((b) => b.hasAttribute("aria-pressed"));
  assert.equal(options.length, 3);
  assert.ok(within(dialog).getByRole("region", { name: "Now listening" }));
  assert.ok(within(dialog).getByRole("region", { name: "Recently played" }));
  assert.ok(within(dialog).getByRole("region", { name: "Selected for you" }));
  const selected = within(dialog).getByRole("button", {
    name: "Use Alpha by Alpha artist as recommendation basis",
  });
  assert.equal(selected.getAttribute("aria-pressed"), "true");
  assert.equal(document.activeElement, selected);
});
test("choosing another basis refreshes only Further afield and returns focus to Change", async () => {
  const f = setup();
  await discovery(f).findByText("Alpha discovery");
  await choose(f, beta);
  assert.ok(await discovery(f).findByText("Beta discovery"));
  assert.equal(discovery(f).queryByText("Alpha discovery"), null);
  assert.equal(f.queryByRole("dialog"), null);
  assert.equal(
    document.activeElement,
    f.getByRole("button", { name: "Change recommendation basis" }),
  );
  assert.deepEqual(f.calls.album, [alpha.uri, beta.uri]);
  assert.equal(f.calls.history, 1);
  assert.equal(f.calls.home, 1);
  assert.deepEqual(f.calls.play, []);
});
test("choosing the existing basis closes the picker without another request", async () => {
  const f = setup();
  await discovery(f).findByText("Alpha discovery");
  await choose(f, alpha);
  assert.equal(f.queryByRole("dialog"), null);
  assert.deepEqual(f.calls.album, [alpha.uri]);
});
test("a manual selection made during startup is not overwritten by late default data", async () => {
  const history = deferred(),
    home = deferred();
  const f = setup({ history: () => history.promise, home: () => home.promise });
  await choose(f, current);
  await discovery(f).findByText("Current discovery");
  await act(async () => {
    history.resolve([alpha]);
    home.resolve([beta]);
  });
  assert.ok(discovery(f).getByText("Current discovery"));
  assert.deepEqual(f.calls.album, [current.uri]);
});
test("out-of-order responses and failures cannot overwrite the newest basis", async () => {
  const a = deferred(),
    b = deferred(),
    c = deferred();
  const f = setup({
    similar: (album) =>
      ({ [alpha.uri]: a, [beta.uri]: b, [gamma.uri]: c })[album.uri].promise,
  });
  await waitFor(() => assert.equal(f.calls.similar.length, 1));
  await choose(f, beta);
  await choose(f, gamma);
  await act(async () => c.resolve([record("result", "Newest result")]));
  assert.ok(discovery(f).getByText("Newest result"));
  await act(async () => {
    b.resolve([record("stale", "Old result")]);
    a.reject(Error("Old error"));
  });
  assert.ok(discovery(f).getByText("Newest result"));
  assert.equal(f.queryByText("Old result"), null);
  assert.equal(f.queryByText("Old error"), null);
});
test("a failed request keeps the chosen basis and Retry uses that same album", async () => {
  let fail = true;
  const f = setup({
    similar: async (album) => {
      if (album.uri === beta.uri && fail)
        throw Object.assign(Error("Slow down"), { status: 429 });
      return [record("result", album.name + " result")];
    },
  });
  await discovery(f).findByText("Alpha result");
  await choose(f, beta);
  assert.ok(discovery(f).getByText("Beta"));
  assert.match(
    discovery(f).getByRole("status").textContent,
    /too many requests/,
  );
  fail = false;
  await act(async () =>
    fireEvent.click(f.getByRole("button", { name: "Retry recommendations" })),
  );
  assert.ok(discovery(f).getByText("Beta result"));
  assert.deepEqual(f.calls.album, [alpha.uri, beta.uri, beta.uri]);
});
test("Escape closes the picker without reaching Album Mode's exit handler", async () => {
  const f = setup();
  await discovery(f).findByText("Alpha discovery");
  const dialog = await open(f);
  let escaped = 0;
  const listener = (event) => {
    if (event.key === "Escape") escaped++;
  };
  document.addEventListener("keydown", listener);
  try {
    fireEvent.keyDown(dialog, { key: "Escape" });
    assert.equal(escaped, 0);
    assert.equal(f.queryByRole("dialog"), null);
    assert.equal(
      document.activeElement,
      f.getByRole("button", { name: "Change recommendation basis" }),
    );
  } finally {
    document.removeEventListener("keydown", listener);
  }
});
test("outside interaction dismisses the picker without stealing focus", async () => {
  const f = setup();
  await discovery(f).findByText("Alpha discovery");
  await open(f);
  const input = f.getByLabelText("Find albums by artist");
  fireEvent.pointerDown(input);
  input.focus();
  assert.equal(f.queryByRole("dialog"), null);
  assert.equal(document.activeElement, input);
});
test("the basis survives leaving Home and changes to the listening album", async () => {
  const f = setup();
  await discovery(f).findByText("Alpha discovery");
  await choose(f, beta);
  await open(f);
  await act(async () => f.show({ active: false, currentAlbum: gamma }));
  assert.equal(f.queryByRole("dialog"), null);
  await act(async () => f.show({ active: true }));
  assert.ok(discovery(f).getByText("Beta discovery"));
  assert.deepEqual(f.calls.album, [alpha.uri, beta.uri]);
});
test("artist search and returning Home preserve the chosen basis", async () => {
  const f = setup();
  await discovery(f).findByText("Alpha discovery");
  await choose(f, beta);
  fireEvent.change(f.getByLabelText("Find albums by artist"), {
    target: { value: "Search" },
  });
  fireEvent.click(await f.findByRole("button", { name: "Search artist" }));
  assert.ok(await f.findByRole("heading", { name: "Albums by Search artist" }));
  fireEvent.click(f.getByRole("button", { name: "Back to home" }));
  assert.ok(discovery(f).getByText("Beta discovery"));
  assert.deepEqual(f.calls.album, [alpha.uri, beta.uri]);
});
test("no available albums gives a disabled picker without a discovery request", async () => {
  const f = setup({ recent: [], suggested: [], currentAlbum: null });
  await discovery(f).findByText("No albums available here yet.");
  assert.equal(
    f.getByRole("button", { name: "Change recommendation basis" }).disabled,
    true,
  );
  assert.deepEqual(f.calls.album, []);
});
test("the basis itself is excluded from recommendation results", async () => {
  const f = setup({
    recent: [],
    suggested: [],
    similar: async () => [current, record("result", "Other artist result")],
  });
  await discovery(f).findByText("Other artist result");
  assert.equal(discovery(f).getAllByText("Current").length, 1);
});
test("the popup opens above its row when the space below is too short", async () => {
  const f = setup();
  await discovery(f).findByText("Alpha discovery");
  f.getByRole("main").getBoundingClientRect = () => ({
    top: 100,
    bottom: 700,
    height: 600,
  });
  f.container.querySelector(".album-mode-basis").getBoundingClientRect =
    () => ({ top: 550, bottom: 610, height: 60 });
  const dialog = await open(f);
  assert.equal(dialog.classList.contains("is-above"), true);
  assert.equal(dialog.style.maxHeight, "438px");
});
test("unmounting during album loading does not issue the obsolete recommendation request", async () => {
  const load = deferred();
  const f = setup({ load: () => load.promise });
  await waitFor(() => assert.equal(f.calls.album.length, 1));
  f.unmount();
  await act(async () => load.resolve(alpha));
  assert.deepEqual(f.calls.similar, []);
});
