const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://album-mode.test",
});
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
global.HTMLElement = dom.window.HTMLElement;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require("react");
const {
  render,
  fireEvent,
  waitFor,
  cleanup,
  act,
  within,
} = require("@testing-library/react");
const source = fs.readFileSync(path.join(__dirname, "../index.js"), "utf8");
afterEach(cleanup);
const album = {
  uri: "spotify:album:a",
  name: "Selected album",
  date: { year: 2001 },
  artists: {
    items: [{ uri: "spotify:artist:a", profile: { name: "Artist A" } }],
  },
  tracks: [
    { uri: "spotify:track:a", name: "Opening song" },
    { uri: "spotify:track:b", name: "Closing song" },
  ],
};
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function setup() {
  const start = deferred();
  const listeners = new Set(),
    playerListeners = new Map(),
    intervals = new Set();
  const calls = [],
    searches = [],
    startIndices = [];
  let subscriber;
  const context = vm.createContext({
    Spicetify: {
      React,
      Platform: { History: { push: (route) => calls.push(route) } },
      Player: {
        addEventListener(event, fn) {
          if (!playerListeners.has(event))
            playerListeners.set(event, new Set());
          playerListeners.get(event).add(fn);
        },
        removeEventListener(event, fn) {
          playerListeners.get(event)?.delete(fn);
        },
      },
    },
    setTimeout,
    clearTimeout,
    setInterval(fn, ms) {
      const id = setInterval(fn, ms);
      intervals.add(id);
      return id;
    },
    clearInterval(id) {
      clearInterval(id);
      intervals.delete(id);
    },
  });
  vm.runInContext(
    source +
      "\nthis.App = AlbumMode; this.catalog = AlbumModeCatalog; this.runtime = AlbumModeRuntime;",
    context,
  );
  Object.assign(context.catalog, {
    recentAlbums: async () => [album],
    homeAlbums: async () => [],
    album: async () => album,
    similar: async () => [],
    artistAlbums: async () => [album],
    searchArtists: async (query) => {
      searches.push(query);
      return [{ uri: "spotify:artist:a", name: "Artist A" }];
    },
  });
  const publish = (current) => subscriber?.({ current, error: null });
  const controller = {
    start: (selected, startIndex = 0) => {
      calls.push(selected.uri);
      startIndices.push(startIndex);
      return start.promise;
    },
    exit: () => {
      calls.push("exit");
      publish(null);
    },
  };
  Object.defineProperty(context.runtime, "controller", { value: controller });
  context.runtime.subscribe = (fn) => {
    subscriber = fn;
    listeners.add(fn);
    fn({ current: null, error: null });
    return () => {
      listeners.delete(fn);
      subscriber = null;
    };
  };
  const view = render(React.createElement(context.App));
  return {
    ...view,
    context,
    calls,
    searches,
    startIndices,
    start,
    publish,
    listeners,
    playerListeners,
    intervals,
  };
}
async function select(f) {
  const card = await f.findByRole("button", {
    name: "Play Selected album from the first track",
  });
  fireEvent.click(card);
}
test("click immediately focuses the selected album and ignores repeated clicks during startup", async () => {
  const f = setup();
  await select(f);
  assert.ok(f.getByText("Preparing your album…"));
  assert.ok(f.getByRole("complementary", { name: "Explore more albums" }));
  assert.equal(
    document.activeElement,
    f.getByRole("heading", { name: "Selected album" }),
  );
  assert.equal(
    f.queryByRole("button", {
      name: "Play Selected album from the first track",
    }),
    null,
  );
  // Even a programmatic click on the hidden, disabled card must not start twice.
  fireEvent.click(
    f.getByRole("button", {
      name: "Play Selected album from the first track",
      hidden: true,
    }),
  );
  assert.deepEqual(f.calls, [album.uri]);
  await act(async () => {
    f.publish({ album, status: "listening" });
    f.start.resolve();
  });
  const tracks = within(f.getByRole("region", { name: "Album tracks" }));
  assert.equal(tracks.getAllByRole("listitem").length, 2);
  assert.ok(tracks.getByText("Opening song"));
  assert.ok(tracks.getByText("Closing song"));
});
test("completion keeps tracks visible; returning home restores the existing artist search", async () => {
  const f = setup();
  fireEvent.change(f.getByLabelText("Find albums by artist"), {
    target: { value: "Artist A" },
  });
  fireEvent.click(await f.findByRole("button", { name: "Artist A" }));
  await select(f);
  await act(async () => {
    f.publish({ album, status: "complete" });
    f.start.resolve();
  });
  assert.ok(f.getByText("Nothing is playing. Take your time."));
  assert.ok(f.getByRole("region", { name: "Album tracks" }));
  assert.equal(
    document.activeElement,
    f.getByRole("heading", { name: "Selected album" }),
  );
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  assert.ok(f.getByRole("heading", { name: "Albums by Artist A" }));
  assert.equal(f.getByLabelText("Find albums by artist").value, "Artist A");
  assert.equal(f.queryByRole("complementary"), null);
});
test("startup rejection returns to discovery and shows the actual failure", async () => {
  const f = setup();
  await select(f);
  await act(async () => {
    f.start.reject(Error("Playback failed"));
  });
  assert.equal(f.getByRole("alert").textContent, "Playback failed");
  assert.ok(f.getByRole("heading", { name: "Recently played" }));
  assert.equal(f.queryByRole("complementary"), null);
});
test("stale artist results cannot overwrite the latest search", async () => {
  const f = setup(),
    old = deferred(),
    latest = deferred();
  f.context.catalog.searchArtists = (query) => {
    f.searches.push(query);
    return query === "Old" ? old.promise : latest.promise;
  };
  const input = f.getByLabelText("Find albums by artist");
  fireEvent.change(input, { target: { value: "Old" } });
  await waitFor(() => assert.deepEqual(f.searches, ["Old"]));
  fireEvent.change(input, { target: { value: "New" } });
  await waitFor(() => assert.deepEqual(f.searches, ["Old", "New"]));
  await act(async () => {
    latest.resolve([{ uri: "spotify:artist:new", name: "New artist" }]);
  });
  assert.ok(f.getByRole("button", { name: "New artist" }));
  await act(async () => {
    old.resolve([{ uri: "spotify:artist:old", name: "Old artist" }]);
  });
  assert.equal(f.queryByRole("button", { name: "Old artist" }), null);
  assert.ok(f.getByRole("button", { name: "New artist" }));
});
test("exit during startup restores Spotify and closes the session once startup settles", async () => {
  const f = setup();
  await select(f);
  fireEvent.click(f.getByRole("button", { name: "Exit Album Mode" }));
  assert.ok(f.calls.includes("/"));
  await act(async () => {
    f.publish({ album, status: "listening" });
    f.start.resolve();
  });
  assert.equal(f.calls.filter((call) => call === "exit").length, 1);
  assert.equal(f.queryByRole("complementary"), null);
});
test("unmount cleans up React subscriptions, player listeners and refresh timers", async () => {
  const f = setup();
  await select(f);
  await act(async () => {
    f.publish({ album, status: "listening" });
    f.start.resolve();
  });
  assert.equal(f.listeners.size, 1);
  assert.ok(f.intervals.size > 0);
  f.unmount();
  assert.equal(f.listeners.size, 0);
  assert.equal(f.intervals.size, 0);
  assert.ok([...f.playerListeners.values()].every((group) => group.size === 0));
  assert.equal(f.context.__albumModeViewReady, false);
});

async function openListeningTracks(f) {
  await select(f);
  await act(async () => {
    f.publish({ album, status: "listening" });
    f.start.resolve();
  });
}

test("track titles continue the album at the chosen index without replacing the track list", async () => {
  const f = setup();
  await openListeningTracks(f);
  const tracks = f.getByRole("region", { name: "Album tracks" });
  const song = f.getByRole("button", {
    name: "Continue Selected album from track 2: Closing song",
  });
  song.focus();
  await act(async () => {
    fireEvent.click(song);
  });
  assert.deepEqual(f.startIndices, [0, 1]);
  assert.equal(f.getByRole("region", { name: "Album tracks" }), tracks);
  assert.equal(document.activeElement, song);
  assert.equal(f.queryByText("Preparing your album…"), null);
});

test("the first song is an explicit album restart from track zero", async () => {
  const f = setup();
  await openListeningTracks(f);
  await act(async () => {
    fireEvent.click(
      f.getByRole("button", {
        name: "Continue Selected album from track 1: Opening song",
      }),
    );
  });
  assert.deepEqual(f.startIndices, [0, 0]);
});

test("track selection is disabled while a request is pending and repeated clicks cannot start twice", async () => {
  const f = setup();
  await openListeningTracks(f);
  const next = deferred();
  f.context.runtime.controller.start = (selected, index) => {
    f.startIndices.push(index);
    return next.promise;
  };
  const song = f.getByRole("button", {
    name: "Continue Selected album from track 2: Closing song",
  });
  fireEvent.click(song);
  assert.equal(song.disabled, true);
  fireEvent.click(song);
  assert.deepEqual(f.startIndices, [0, 1]);
  assert.equal(
    f.getByRole("button", {
      name: "Continue Selected album from track 1: Opening song",
    }).disabled,
    true,
  );
  await act(async () => {
    next.resolve();
  });
  assert.equal(song.disabled, false);
});

test("a failed track request keeps the existing album visible and shows the error", async () => {
  const f = setup();
  await openListeningTracks(f);
  f.context.runtime.controller.start = async () => {
    throw Error("The album track list has changed.");
  };
  await act(async () => {
    fireEvent.click(
      f.getByRole("button", {
        name: "Continue Selected album from track 2: Closing song",
      }),
    );
  });
  assert.equal(
    f.getByRole("alert").textContent,
    "The album track list has changed.",
  );
  assert.ok(f.getByRole("region", { name: "Album tracks" }));
  assert.equal(f.calls.includes("exit"), false);
});

test("tracks stay disabled while playback needs attention", async () => {
  const f = setup();
  await openListeningTracks(f);
  await act(async () => {
    f.publish({ album, status: "error" });
  });
  const song = f.getByRole("button", {
    name: "Continue Selected album from track 2: Closing song",
  });
  assert.equal(song.disabled, true);
  fireEvent.click(song);
  assert.deepEqual(f.startIndices, [0]);
});
