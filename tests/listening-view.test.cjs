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
    {
      uri: "spotify:track:a",
      name: "Opening song",
      duration: { totalMilliseconds: 180000 },
    },
    {
      uri: "spotify:track:b",
      name: "Closing song",
      duration: { totalMilliseconds: 180000 },
    },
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
    searches = [];
  let subscriber,
    playing = false,
    position = 0;
  const player = {
    data: null,
    isPlaying: () => playing,
    getProgress: () => position,
    getDuration: () => 180000,
    getVolume: () => 0.5,
    pause: () => {
      calls.push("pause");
      playing = false;
    },
    play: () => {
      calls.push("resume");
      playing = true;
    },
    seek: (value) => {
      calls.push("seek");
      position = value;
    },
    addEventListener(event, fn) {
      if (!playerListeners.has(event)) playerListeners.set(event, new Set());
      playerListeners.get(event).add(fn);
    },
    removeEventListener(event, fn) {
      playerListeners.get(event)?.delete(fn);
    },
  };
  function setPlayback({
    index = 0,
    progress = 42000,
    paused = false,
    currentAlbum = album,
  } = {}) {
    playing = !paused;
    position = progress;
    player.data = {
      context: { uri: currentAlbum.uri },
      item: currentAlbum.tracks[index],
      index: { itemIndex: index },
    };
    for (const event of ["songchange", "onplaypause"])
      playerListeners.get(event)?.forEach((fn) => fn());
  }
  const context = vm.createContext({
    window: dom.window,
    document: dom.window.document,
    Spicetify: {
      React,
      Platform: { History: { push: (route) => calls.push(route) } },
      Player: player,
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
    start: (selected) => {
      calls.push(selected.uri);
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
    player,
    setPlayback,
    calls,
    searches,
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

async function beginListening(f, playback = {}) {
  await select(f);
  await act(async () => {
    f.publish({ album, status: "listening" });
    f.setPlayback(playback);
    f.start.resolve();
  });
}

test("Home has no Now listening action before an album is selected", async () => {
  const f = setup();
  await act(async () => {});
  assert.equal(f.queryByRole("button", { name: /Now listening/ }), null);
});

test("Back to albums and Now listening preserve playback and each view's scroll position", async () => {
  const f = setup();
  const main = f.getByRole("main");
  main.scrollTop = 480;
  await beginListening(f);
  assert.equal(main.scrollTop, 0);
  main.scrollTop = 220;
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  assert.equal(main.scrollTop, 480);
  assert.equal(f.queryByRole("region", { name: "Album tracks" }), null);
  const back = f.getByRole("button", {
    name: "Now listening · Selected album",
  });
  assert.equal(document.activeElement, back);
  assert.equal(f.player.isPlaying(), true);
  assert.equal(f.player.getProgress(), 42000);
  fireEvent.click(back);
  assert.equal(main.scrollTop, 220);
  assert.ok(f.getByRole("region", { name: "Album tracks" }));
  assert.equal(
    document.activeElement,
    f.getByRole("heading", { name: album.name }),
  );
  assert.equal(f.player.isPlaying(), true);
  assert.equal(f.player.getProgress(), 42000);
  assert.deepEqual(f.calls, [album.uri]);
  assert.equal(
    f.queryByRole("button", { name: "End listening session" }),
    null,
  );
});

test("returning to Now listening leaves a paused album paused at the same position", async () => {
  const f = setup();
  await beginListening(f, { paused: true, progress: 91000 });
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  fireEvent.click(
    f.getByRole("button", { name: "Now listening · Selected album" }),
  );
  assert.ok(f.getByRole("button", { name: "Play", exact: true }));
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.player.getProgress(), 91000);
  assert.deepEqual(f.calls, [album.uri]);
});

test("the current song stays up to date when the album advances while browsing", async () => {
  const f = setup();
  await beginListening(f);
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  await act(async () => {
    f.setPlayback({ index: 1, progress: 12000 });
    f.publish({ album, status: "listening", index: 1 });
  });
  assert.ok(f.getByRole("button", { name: "Now listening · Selected album" }));
  fireEvent.click(
    f.getByRole("button", { name: "Now listening · Selected album" }),
  );
  const tracks = within(f.getByRole("region", { name: "Album tracks" }));
  assert.equal(
    tracks.getByText("Closing song").closest("li").getAttribute("aria-current"),
    "true",
  );
  assert.equal(f.player.getProgress(), 12000);
  assert.deepEqual(f.calls, [album.uri]);
});

test("completion while browsing leaves Home and focus in place and offers View album", async () => {
  const f = setup();
  await beginListening(f);
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  const input = f.getByLabelText("Find albums by artist");
  input.focus();
  await act(async () => {
    f.publish({ album, status: "complete" });
    f.setPlayback({ index: 1, progress: 180000, paused: true });
  });
  assert.equal(document.activeElement, input);
  assert.equal(f.queryByRole("region", { name: "Album tracks" }), null);
  fireEvent.click(
    f.getByRole("button", { name: "View album · Selected album" }),
  );
  assert.ok(f.getByText("Nothing is playing. Take your time."));
  assert.equal(f.player.isPlaying(), false);
  assert.deepEqual(f.calls, [album.uri]);
});

test("starting another album updates Now listening and resets the listening scroll", async () => {
  const f = setup();
  const other = { ...album, uri: "spotify:album:other", name: "Another album" };
  f.context.catalog.artistAlbums = async () => [album, other];
  await beginListening(f);
  f.getByRole("main").scrollTop = 240;
  const card = await f.findByRole("button", {
    name: "Play Another album from the first track",
  });
  await act(async () => {
    fireEvent.click(card);
    f.publish({ album: other, status: "listening" });
    f.setPlayback({ currentAlbum: other, progress: 0 });
  });
  assert.equal(f.getByRole("main").scrollTop, 0);
  assert.ok(f.getByRole("heading", { name: other.name }));
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  fireEvent.click(
    f.getByRole("button", { name: "Now listening · Another album" }),
  );
  assert.ok(f.getByRole("heading", { name: other.name }));
  assert.deepEqual(f.calls, [album.uri, other.uri]);
});

test("Exit Album Mode still releases the session when invoked from Home", async () => {
  const f = setup();
  await beginListening(f);
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  assert.deepEqual(f.calls, [album.uri]);
  fireEvent.click(f.getByRole("button", { name: "Exit Album Mode" }));
  assert.deepEqual(f.calls, [album.uri, "exit", "/"]);
  assert.equal(f.queryByRole("button", { name: /Now listening/ }), null);
});

test("a released session removes the Home return action", async () => {
  const f = setup();
  await beginListening(f);
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  await act(async () => {
    f.publish(null);
  });
  assert.equal(f.queryByRole("button", { name: /Now listening/ }), null);
  assert.ok(f.getByRole("heading", { name: "Find your next record." }));
});

test("changing the recommendation basis preserves a paused listening session", async () => {
  const f = setup();
  const other = { ...album, uri: "spotify:album:other", name: "Another album" };
  f.context.catalog.homeAlbums = async () => [other];
  f.rerender(React.createElement(f.context.App, { key: "with-suggestions" }));
  await beginListening(f, { paused: true, progress: 91000 });
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  fireEvent.click(
    await f.findByRole("button", { name: "Change recommendation basis" }),
  );
  await act(async () =>
    fireEvent.click(
      f.getByRole("button", {
        name: "Use Another album by Artist A as recommendation basis",
      }),
    ),
  );
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.player.getProgress(), 91000);
  assert.deepEqual(f.calls, [album.uri]);
  fireEvent.click(
    f.getByRole("button", { name: "Now listening · Selected album" }),
  );
  fireEvent.click(f.getByRole("button", { name: "← Back to albums" }));
  const discovery = within(f.getByRole("region", { name: "Further afield" }));
  assert.ok(discovery.getByText("Another album"));
  assert.deepEqual(f.calls, [album.uri]);
});
