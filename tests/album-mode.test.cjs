const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = fs.readFileSync(
  require("node:path").join(__dirname, "../index.js"),
  "utf8",
);
function setup() {
  const logs = [];
  const context = vm.createContext({
    __ALBUM_MODE_DEBUG__: true,
    console: { info: (...args) => logs.push(args), error: console.error },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  });
  vm.runInContext(
    source +
      "\nthis.catalog = AlbumModeCatalog; this.create = createAlbumSession;",
    context,
  );
  const album = {
    uri: "spotify:album:a",
    name: "A",
    __typename: "Album",
    type: "ALBUM",
    artists: { items: [{ uri: "artist:a", profile: { name: "Artist" } }] },
    tracksV2: {
      totalCount: 2,
      items: ["one", "two"].map((uri) => ({
        track: { uri, playability: { playable: true } },
      })),
    },
  };
  const settingWrites = [],
    settings = {};
  function setting(name) {
    let value = true;
    const subscribers = new Set();
    return {
      getValue: async () => value,
      async setValue(next) {
        value = next;
        settingWrites.push([name, next]);
        subscribers.forEach((fn) => fn(next));
      },
      subValue(fn) {
        subscribers.add(fn);
        return () => subscribers.delete(fn);
      },
      get subscriberCount() {
        return subscribers.size;
      },
    };
  }
  settings.autoPlay = setting("autoplay");
  settings.playback = {
    audioCrossfade: setting("crossfade"),
    autoMix: setting("automix"),
  };
  context.Spicetify = {
    Platform: { SettingsAPI: settings },
    GraphQL: {
      Definitions: { getAlbum: "getAlbum" },
      Request: async () => ({ data: { albumUnion: album } }),
    },
  };
  let playing = true,
    shuffle = true,
    repeat = 2,
    progress = 0;
  const listeners = new Map(),
    timers = new Map(),
    intervals = new Map(),
    calls = [];
  let id = 0;
  const clock = {
    setTimeout(fn, delay) {
      if (delay === 50) {
        queueMicrotask(fn);
        return ++id;
      }
      timers.set(++id, fn);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    setInterval(fn) {
      intervals.set(++id, fn);
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
  };
  const player = {
    data: {
      context: { uri: album.uri },
      item: { uri: "one" },
      isBuffering: false,
    },
    getShuffle: () => shuffle,
    getRepeat: () => repeat,
    setShuffle(value) {
      shuffle = value;
      calls.push(["shuffle", value]);
    },
    setRepeat(value) {
      repeat = value;
      calls.push(["repeat", value]);
    },
    async playUri(...args) {
      calls.push(["play", ...args]);
    },
    pause() {
      playing = false;
      calls.push(["pause"]);
    },
    isPlaying: () => playing,
    getDuration: () => 10000,
    getProgress: () => progress,
    addEventListener(event, fn) {
      listeners.set(event, fn);
    },
    removeEventListener(event) {
      listeners.delete(event);
    },
  };
  const nativeListeners = new Map(),
    queue = { queued: [], nextUp: [] };
  const emitter = {
    addListener(event, fn) {
      nativeListeners.set(event, fn);
    },
    removeListener(event) {
      nativeListeners.delete(event);
    },
  };
  player.origin = {
    pause: () => player.pause(),
    getQueue: () => queue,
    getEvents: () => emitter,
    play: (...args) => player.playUri(...args),
  };
  const nativeEmit = (type, data) => {
    const event = {
      type,
      data,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    nativeListeners.get(type)?.(event);
    return event;
  };
  const notices = [];
  const controller = context.create(
    player,
    (...args) => notices.push(args),
    clock,
  );
  const emit = () => listeners.get("songchange")?.();
  const flush = async () => {
    for (let i = 0; i < 150; i++) await Promise.resolve();
  };
  return {
    logs,
    settings,
    settingWrites,
    queue,
    nativeListeners,
    nativeEmit,
    context,
    catalog: context.catalog,
    album,
    player,
    calls,
    controller,
    listeners,
    timers,
    intervals,
    notices,
    emit,
    flush,
    progress(value) {
      progress = value;
    },
    playing(value) {
      playing = value;
    },
    tick() {
      const pending = [...timers.values()];
      timers.clear();
      pending.forEach((fn) => fn());
    },
  };
}
test("starts at track zero, disables modes, restores them and cleans up on exit", async () => {
  const f = setup();
  await f.controller.start(f.album);
  assert.equal(f.player.getShuffle(), false);
  assert.equal(f.player.getRepeat(), 0);
  assert.equal(f.calls.find((c) => c[0] === "play")[3].skipTo.index, 0);
  assert.equal(f.listeners.size, 3);
  f.controller.exit();
  await f.flush();
  assert.equal(f.player.getShuffle(), true);
  assert.equal(f.player.getRepeat(), 2);
  assert.equal(f.listeners.size, 0);
  assert.equal(f.intervals.size, 0);
});
test("pauses and buffering on final track do not complete; boundary does", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item.uri = "two";
  f.progress(9000);
  f.playing(false);
  f.emit();
  assert.equal(f.controller.current.status, "listening");
  assert.equal(f.timers.size, 0);
  f.playing(true);
  f.player.data.isBuffering = true;
  f.emit();
  assert.equal(f.timers.size, 0);
  f.player.data.isBuffering = false;
  f.emit();
  assert.equal(f.timers.size, 1);
  f.progress(10000);
  f.tick();
  await f.flush();
  assert.equal(f.controller.current.status, "complete");
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.listeners.size, 3);
  assert.equal(f.timers.size, 0);
  assert.equal(f.intervals.size, 0);
  assert.equal(await f.settings.autoPlay.getValue(), false);
  await f.controller.exit();
  assert.equal(f.listeners.size, 0);
  assert.equal(f.calls.filter((c) => c[0] === "play").length, 1);
});
test("a context STATE change cannot release the guard or allow autoplay", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.context.uri = "spotify:album:other";
  f.emit();
  await f.flush();
  assert.equal(f.controller.current.status, "interrupted");
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.player.getShuffle(), false);
  await f.controller.exit();
  assert.equal(f.player.getShuffle(), true);
});
test("queue intrusion is paused and never followed with another play command", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item.uri = "queued";
  f.emit();
  await f.flush();
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.calls.filter((c) => c[0] === "play").length, 1);
});
test("failed stop never claims completion", async () => {
  const f = setup();
  f.player.pause = () => {};
  await f.controller.start(f.album);
  f.player.data.item.uri = "two";
  f.progress(10000);
  f.emit();
  f.tick();
  await f.flush();
  assert.equal(f.controller.current.status, "error");
  assert.match(f.notices.at(-1)[1], /has not stopped/);
  f.controller.exit();
  await f.flush();
});
test("missing APIs and incomplete/unavailable tracks fail before playback changes", async () => {
  const f = setup();
  f.album.tracksV2.items[1].track.playability.playable = false;
  await assert.rejects(() => f.controller.start(f.album), /unavailable tracks/);
  assert.equal(f.calls.length, 0);
  delete f.context.Spicetify.GraphQL.Definitions.getAlbum;
  await assert.rejects(() => f.catalog.album(f.album.uri), /unavailable/);
});
test("related filters retain Spotify order and exclude other content and shared artists", () => {
  const f = setup();
  const make = (uri, type = "ALBUM", artist = "other") => ({
    uri,
    type,
    artists: { items: [{ uri: artist }] },
  });
  const items = [
    make("x"),
    make("single", "SINGLE"),
    make("x"),
    make("same", "ALBUM", "artist:a"),
    make(f.album.uri),
    make("ep", "EP"),
    make("comp", "COMPILATION"),
    make("y"),
  ].map((data) => ({ data }));
  assert.deepEqual(
    Array.from(f.catalog.related(items, f.album), (a) => a.uri),
    ["x", "y"],
  );
});
test("journey finds chronological neighbours, original edition and deduplicated latest", () => {
  const f = setup();
  const make = (uri, name, year) => ({
    uri,
    name,
    type: "ALBUM",
    date: { year },
  });
  const previous = make("p", "Previous", 2000),
    current = make("a", "Current", 2005),
    next = make("n", "Next", 2010);
  const groups = [previous, current, next].map((a) => ({
    releases: { items: [a] },
  }));
  groups[0].releases.items.unshift(make("pd", "Previous (Deluxe)", 2020));
  const result = Array.from(f.catalog.journey(groups, current));
  assert.deepEqual(
    result.map((r) => [r.label, r.album.uri]),
    [
      ["Previous album", "p"],
      ["Next album", "n"],
    ],
  );
  assert.equal(
    f.catalog.journey(groups, make("unknown", "Unknown", 2007)).length,
    0,
  );
});
test("loads every track page in native order before starting", async () => {
  const f = setup(),
    offsets = [];
  f.context.Spicetify.GraphQL.Request = async (_, variables) => {
    offsets.push(variables.offset);
    return {
      data: {
        albumUnion: {
          ...f.album,
          tracksV2: {
            totalCount: 3,
            items: (variables.offset === 0 ? ["one", "two"] : ["three"]).map(
              (uri) => ({ track: { uri } }),
            ),
          },
        },
      },
    };
  };
  await f.controller.start(f.album);
  assert.deepEqual(offsets, [0, 2]);
  assert.deepEqual(
    Array.from(f.controller.current.album.tracks, (t) => t.uri),
    ["one", "two", "three"],
  );
  f.controller.exit();
  await f.flush();
});
test("startup tolerates stale player state until track one is acknowledged", async () => {
  const f = setup();
  f.player.data.context.uri = "previous";
  f.player.data.item.uri = "old";
  await f.controller.start(f.album);
  assert.equal(f.controller.current.started, false);
  f.player.data.context.uri = f.album.uri;
  f.player.data.item.uri = "one";
  f.emit();
  assert.equal(f.controller.current.started, true);
  f.controller.exit();
  await f.flush();
});
test("failed replacement metadata leaves the existing session and listeners intact", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.context.Spicetify.GraphQL.Request = async () => {
    throw { status: 429 };
  };
  await assert.rejects(() => f.controller.start({ uri: "other" }));
  assert.equal(f.controller.current.album.uri, f.album.uri);
  assert.equal(f.listeners.size, 3);
  assert.match(f.catalog.message({ status: 429 }), /too many requests/);
  f.controller.exit();
  await f.flush();
});
test("unexpected early track transitions stop without claiming album completion", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item.uri = "outside";
  f.emit();
  await f.flush();
  assert.equal(f.controller.current.status, "interrupted");
});
test("native autoplay, crossfade and Automix are verified OFF before the finite context plays", async () => {
  const f = setup();
  const originalPlay = f.player.playUri;
  f.player.playUri = async (...args) => {
    assert.equal(await f.settings.autoPlay.getValue(), false);
    assert.equal(await f.settings.playback.audioCrossfade.getValue(), false);
    assert.equal(await f.settings.playback.autoMix.getValue(), false);
    const [context, , options] = args;
    assert.equal(context.metadata["disable-autoplay"], "true");
    assert.deepEqual(
      Array.from(context.pages[0].items, (t) => [t.uri, t.uid]),
      [
        ["one", "album-mode:0"],
        ["two", "album-mode:1"],
      ],
    );
    assert.equal(options.alwaysPlaySomething, false);
    return originalPlay(...args);
  };
  await f.controller.start(f.album);
  await f.controller.exit();
  assert.equal(await f.settings.autoPlay.getValue(), true);
  assert.equal(await f.settings.playback.audioCrossfade.getValue(), true);
  assert.equal(await f.settings.playback.autoMix.getValue(), true);
  assert.equal(f.settings.autoPlay.subscriberCount, 0);
  assert.equal(f.nativeListeners.size, 0);
});
test("same artist, another album, and changed autoplay context still trigger a boundary pause", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item = {
    uri: "two",
    uid: "album-mode:1",
    metadata: { artist_uri: "artist:a" },
  };
  f.progress(9900);
  f.emit();
  f.player.data.item = {
    uri: "same-artist-recommendation",
    provider: "autoplay",
    metadata: { artist_uri: "artist:a" },
  };
  f.player.data.context.uri = "spotify:album:other-by-same-artist";
  f.progress(0);
  f.tick();
  await f.flush();
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.controller.current.status, "complete");
  assert.ok(f.logs.some((entry) => entry[1] === "unexpected track transition"));
  assert.ok(f.logs.some((entry) => entry[1] === "pause command execution"));
});
test("final track to first track wraparound cannot escape by sharing the album and artist", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item = { uri: "two", uid: "album-mode:1" };
  f.emit();
  f.player.data.item = { uri: "one", uid: "album-mode:0" };
  f.emit();
  await f.flush();
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.controller.current.status, "complete");
});
test("native explicit play command releases the session; a context state change alone does not", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.nativeEmit("action", { action: "play", context: { uri: "other" } });
  await f.flush();
  assert.equal(f.controller.current, null);
  assert.equal(f.player.isPlaying(), true);
  assert.equal(await f.settings.autoPlay.getValue(), true);
  assert.equal(f.nativeListeners.size, 0);
});
test("pre-existing explicit queue fails before preference writes or playback and preserves entries", async () => {
  const f = setup();
  f.queue.queued.push({ uri: "queued", uid: "original-uid" });
  await assert.rejects(() => f.controller.start(f.album), /explicit queue/);
  assert.equal(f.calls.length, 0);
  assert.equal(f.settingWrites.length, 0);
  assert.deepEqual(f.queue.queued, [{ uri: "queued", uid: "original-uid" }]);
});
test("local queue commands are prevented; a remote/unexpected queue update stops the session", async () => {
  const f = setup();
  await f.controller.start(f.album);
  assert.equal(
    f.nativeEmit("queue_action", { action: "add" }).defaultPrevented,
    true,
  );
  f.queue.queued.push({ uri: "queued-remotely" });
  f.nativeEmit("queue_update", f.queue);
  await f.flush();
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.controller.current.status, "interrupted");
});
test("failure to disable a native setting rolls back earlier writes and never starts playback", async () => {
  const f = setup();
  const originalSet = f.settings.playback.audioCrossfade.setValue;
  f.settings.playback.audioCrossfade.setValue = async (value) => {
    if (!value) throw Error("Crossfade write failed");
    return originalSet(value);
  };
  await assert.rejects(
    () => f.controller.start(f.album),
    /Crossfade write failed/,
  );
  assert.equal(f.calls.filter((c) => c[0] === "play").length, 0);
  assert.equal(await f.settings.autoPlay.getValue(), true);
  assert.equal(await f.settings.playback.audioCrossfade.getValue(), true);
});
test("missing native settings blocks startup without falling back to reactive-only playback", async () => {
  const f = setup();
  delete f.context.Spicetify.Platform.SettingsAPI;
  const c = f.context.create(f.player, () => {}, {
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
  });
  await assert.rejects(() => c.start(f.album), /settings are unavailable/);
  assert.equal(f.calls.filter((c) => c[0] === "play").length, 0);
});
test("failed pause keeps autoplay OFF until the listener explicitly exits", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.pause = () => {};
  f.player.data.item.uri = "outside";
  f.emit();
  await f.flush();
  assert.equal(f.controller.current.status, "error");
  assert.equal(await f.settings.autoPlay.getValue(), false);
  await f.controller.exit();
  assert.equal(await f.settings.autoPlay.getValue(), true);
});
test("changing a protected setting stops the session and restores its original false value", async () => {
  const f = setup();
  await f.settings.autoPlay.setValue(false);
  await f.controller.start(f.album);
  await f.settings.autoPlay.setValue(true);
  await f.flush();
  assert.equal(f.player.isPlaying(), false);
  assert.equal(await f.settings.autoPlay.getValue(), false);
});
test("a final-track native stop/reset can complete without ever changing artist or context", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item = { uri: "two", uid: "album-mode:1" };
  f.progress(9800);
  f.emit();
  f.playing(false);
  f.progress(0);
  f.emit();
  await f.flush();
  assert.equal(f.controller.current.status, "complete");
  assert.equal(f.player.isPlaying(), false);
});
test("final-track next command is prevented before Spotify advances", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item.uri = "two";
  f.emit();
  const event = f.nativeEmit("action", { action: "skipToNext" });
  await f.flush();
  assert.equal(event.defaultPrevented, true);
  assert.equal(f.player.isPlaying(), false);
});
test("diagnostics include album, track, final detection and boundary state changes", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item.uri = "two";
  f.progress(10000);
  f.emit();
  await f.flush();
  assert.ok(
    f.logs.every(
      (entry) =>
        entry[0] === "[AlbumMode]" &&
        "albumUri" in entry[2] &&
        "trackUri" in entry[2],
    ),
  );
  for (const message of [
    "session state change",
    "final track detection",
    "boundary detection",
    "pause command execution",
  ]) {
    assert.ok(
      f.logs.some((entry) => entry[1] === message),
      message,
    );
  }
});
test("failed preparation leaves ordinary Spotify playback running", async () => {
  const f = setup();
  f.settings.playback.autoMix.getValue = async () => {
    throw Error("settings unavailable");
  };
  await assert.rejects(
    () => f.controller.start(f.album),
    /settings unavailable/,
  );
  assert.equal(f.player.isPlaying(), true);
  assert.equal(
    f.calls.filter((c) => c[0] === "pause" || c[0] === "play").length,
    0,
  );
});
test("failed preference restoration retains its snapshot and Leave retries it", async () => {
  const f = setup();
  await f.controller.start(f.album);
  const originalSet = f.settings.autoPlay.setValue;
  f.settings.autoPlay.setValue = async (value) => {
    if (value) throw Error("restore failed");
    return originalSet(value);
  };
  f.player.data.item.uri = "outside";
  f.emit();
  await f.flush();
  assert.equal(f.controller.current.status, "interrupted");
  await f.controller.exit();
  assert.equal(f.controller.current.status, "error");
  assert.equal(await f.settings.autoPlay.getValue(), false);
  f.settings.autoPlay.setValue = originalSet;
  await f.controller.exit();
  assert.equal(await f.settings.autoPlay.getValue(), true);
  assert.equal(f.controller.current, null);
});
test("an explicit outside play cancels a replacement still loading metadata", async () => {
  const f = setup();
  await f.controller.start(f.album);
  let resolveRequest;
  f.context.Spicetify.GraphQL.Request = () =>
    new Promise((resolve) => {
      resolveRequest = resolve;
    });
  const pending = f.controller.start(f.album);
  await f.flush();
  f.nativeEmit("action", { action: "play", context: { uri: "outside" } });
  await f.flush();
  resolveRequest({ data: { albumUnion: f.album } });
  await pending;
  assert.equal(f.calls.filter((c) => c[0] === "play").length, 1);
  assert.equal(f.controller.current, null);
});
test("native preparation is also blocked if readback ignores a successful-looking OFF write", async () => {
  const f = setup();
  f.settings.playback.audioCrossfade.setValue = async () => {};
  await assert.rejects(
    () => f.controller.start(f.album),
    /did not disable crossfade/,
  );
  assert.equal(f.calls.filter((c) => c[0] === "play").length, 0);
});
test("one-track albums detect the boundary without a songchange event", async () => {
  const f = setup();
  f.album.tracksV2.items = f.album.tracksV2.items.slice(0, 1);
  f.album.tracksV2.totalCount = 1;
  await f.controller.start(f.album);
  assert.equal(f.controller.current.finalDetected, true);
  f.progress(10000);
  f.tick();
  await f.flush();
  assert.equal(f.controller.current.status, "complete");
  assert.equal(f.player.isPlaying(), false);
});
test("replaying the same final URI is stopped using playback identity", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item = { uri: "two", uid: "album-mode:1" };
  f.player.data.playbackId = "original";
  f.emit();
  f.player.data.playbackId = "repeat";
  f.progress(0);
  f.emit();
  await f.flush();
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.controller.current.status, "complete");
});
test("confirmed boundary pause keeps preferences off and guards live until an explicit choice", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item.uri = "two";
  f.progress(10000);
  f.emit();
  await f.flush();
  assert.equal(f.controller.current.status, "complete");
  assert.equal(
    f.logs.filter((entry) => entry[1] === "setting restored").length,
    0,
  );
  assert.equal(await f.settings.autoPlay.getValue(), false);
  assert.equal(f.nativeListeners.has("update"), true);
  f.playing(true);
  f.nativeEmit("update", f.player.data);
  await f.flush();
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.controller.current.status, "complete");
  assert.ok(
    f.logs.some((entry) => entry[1] === "unsolicited playback after pause"),
  );
  await f.controller.exit();
  assert.equal(await f.settings.autoPlay.getValue(), true);
  assert.equal(f.nativeListeners.size, 0);
  assert.equal(f.listeners.size, 0);
});
test("an interrupted session cannot silently release an unsolicited resume in the same context", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item.uri = "unlisted";
  f.emit();
  await f.flush();
  assert.equal(f.controller.current.status, "interrupted");
  f.playing(true);
  f.nativeEmit("update", f.player.data);
  await f.flush();
  assert.equal(f.player.isPlaying(), false);
  assert.equal(f.controller.current.status, "interrupted");
  assert.equal(await f.settings.autoPlay.getValue(), false);
});
test("explicit resume after completion releases preferences and monitoring", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item.uri = "two";
  f.progress(10000);
  f.emit();
  await f.flush();
  f.nativeEmit("action", { action: "resume" });
  await f.flush();
  assert.equal(f.controller.current, null);
  assert.equal(await f.settings.autoPlay.getValue(), true);
  assert.equal(f.nativeListeners.size, 0);
});
test("diagnostic export preserves sequence and exact interrupted reason on a skipped-to final track", async () => {
  const f = setup();
  f.album.tracksV2.items.push({ track: { uri: "three" } });
  f.album.tracksV2.totalCount = 3;
  await f.controller.start(f.album);
  f.player.data.item = { uri: "three", uid: "album-mode:2" };
  f.emit();
  await f.flush();
  const dump = JSON.parse(f.context.__albumModeDebug.export());
  assert.equal(dump.session.status, "interrupted");
  assert.equal(
    dump.session.end.reason,
    "track outside selected album sequence",
  );
  assert.equal(dump.session.end.recognizedIndex, 0);
  assert.equal(dump.session.end.observedTrackUri, "three");
  assert.equal(dump.session.finalDetected, false);
  assert.deepEqual(
    dump.session.tracks.map((t) => t.uri),
    ["one", "two", "three"],
  );
  const transition = dump.events.find(
    (e) => e.event === "unexpected track transition",
  );
  assert.equal(transition.resolvedIndex, 2);
  assert.equal(transition.finalTrackUri, "three");
  f.player.data.item.uri = "later";
  assert.equal(transition.wrapper.track.uri, "three"); // Evidence was copied, not stored by reference.
});
test("seeking within the acknowledged final track reschedules without changing completion classification", async () => {
  const f = setup();
  await f.controller.start(f.album);
  f.player.data.item.uri = "two";
  f.progress(9000);
  f.emit();
  f.progress(2000);
  f.nativeEmit("update", f.player.data);
  assert.equal(f.controller.current.status, "listening");
  assert.equal(f.controller.current.index, 1);
  f.progress(9950);
  f.nativeEmit("update", f.player.data);
  assert.equal(f.controller.current.status, "listening");
  f.progress(10000);
  f.tick();
  await f.flush();
  assert.equal(f.controller.current.status, "complete");
});

test("diagnostics require explicit opt-in and stop recording when disabled", async () => {
  const f = setup();
  delete f.context.__ALBUM_MODE_DEBUG__;
  await f.controller.start(f.album);
  assert.equal(f.logs.length, 0);
  f.context.__ALBUM_MODE_DEBUG__ = true;
  f.context.__albumModeDebug.mark("enabled");
  assert.equal(f.logs.length, 1);
  f.context.__ALBUM_MODE_DEBUG__ = false;
  await f.controller.exit();
  assert.equal(f.logs.length, 1);
});

function setAlbumTracks(f, uris) {
  f.album.tracksV2 = {
    totalCount: uris.length,
    items: uris.map((uri) => ({
      track: { uri, playability: { playable: true } },
    })),
  };
}
function acknowledgeTrack(f, index, playbackId = `selected-${index}`) {
  f.player.data.item = {
    uri: f.album.tracksV2.items[index].track.uri,
    uid: `album-mode:${index}`,
  };
  f.player.data.index = { itemIndex: index };
  f.player.data.playbackId = playbackId;
  f.emit();
}

test("starting from a middle track keeps the complete album context and continues in order", async () => {
  const f = setup();
  setAlbumTracks(f, ["one", "two", "three", "four"]);
  await f.controller.start(f.album, 1);
  const play = f.calls.find((call) => call[0] === "play");
  assert.deepEqual(
    Array.from(play[1].pages[0].items, (item) => item.uri),
    ["one", "two", "three", "four"],
  );
  assert.equal(play[1].uri, f.album.uri);
  assert.equal(play[3].skipTo.index, 1);
  assert.equal(play[3].seekTo, 0);
  assert.equal(play[3].shuffle, false);
  assert.equal(play[3].repeat, 0);
  assert.equal(f.controller.current.index, 1);
  assert.equal(f.controller.current.started, false);
  acknowledgeTrack(f, 1);
  assert.equal(f.controller.current.started, true);
  acknowledgeTrack(f, 2);
  assert.equal(f.controller.current.index, 2);
  assert.equal(f.controller.current.status, "listening");
  assert.equal(f.calls.filter((call) => call[0] === "play").length, 1);
  acknowledgeTrack(f, 3);
  f.progress(10000);
  f.emit();
  await f.flush();
  assert.equal(f.controller.current.status, "complete");
  assert.equal(f.player.isPlaying(), false);
  assert.equal(await f.settings.autoPlay.getValue(), false);
  await f.controller.exit();
  assert.equal(await f.settings.autoPlay.getValue(), true);
  assert.equal(f.player.getShuffle(), true);
  assert.equal(f.player.getRepeat(), 2);
});

test("invalid starting positions fail before settings or playback change", async () => {
  const f = setup();
  for (const index of [-1, 0.5, NaN, Infinity, 2]) {
    await assert.rejects(
      f.controller.start(f.album, index),
      /Choose an available track/,
    );
    assert.equal(f.controller.current, null);
    assert.equal(f.calls.length, 0);
    assert.equal(f.settingWrites.length, 0);
  }
});

test("a stale displayed track cannot silently start a different song", async () => {
  const f = setup();
  await f.controller.start(f.album);
  const previous = f.controller.current;
  const displayed = { ...previous.album, tracks: [...previous.album.tracks] };
  displayed.tracks[1] = { uri: "removed-track" };
  const writes = f.settingWrites.length;
  await assert.rejects(
    f.controller.start(displayed, 1),
    /track list has changed/,
  );
  assert.equal(f.controller.current, previous);
  assert.equal(f.calls.filter((call) => call[0] === "play").length, 1);
  assert.equal(f.settingWrites.length, writes);
  assert.equal(f.listeners.size, 3);
});

test("the final track can be selected directly and its end still stops the album", async () => {
  const f = setup();
  await f.controller.start(f.album, 1);
  f.emit();
  assert.equal(f.controller.current.started, false);
  acknowledgeTrack(f, 1);
  assert.equal(f.controller.current.finalDetected, true);
  f.progress(10000);
  f.tick();
  await f.flush();
  assert.equal(f.controller.current.status, "complete");
  assert.equal(f.player.isPlaying(), false);
});

test("choosing an earlier track starts a new ordered session and preserves the original settings snapshot", async () => {
  const f = setup();
  setAlbumTracks(f, ["one", "two", "three"]);
  await f.controller.start(f.album);
  acknowledgeTrack(f, 1);
  await f.controller.start(f.controller.current.album, 0);
  assert.equal(f.controller.current.index, 0);
  assert.equal(f.controller.current.started, false);
  acknowledgeTrack(f, 0, "restarted");
  acknowledgeTrack(f, 1, "next");
  assert.equal(f.controller.current.index, 1);
  assert.equal(f.controller.current.status, "listening");
  assert.equal(f.calls.filter((call) => call[0] === "play").length, 2);
  assert.equal(
    f.calls.some((call) => call[0] === "pause"),
    false,
  );
  await f.controller.exit();
  assert.equal(f.player.getShuffle(), true);
  assert.equal(f.player.getRepeat(), 2);
  assert.equal(await f.settings.autoPlay.getValue(), true);
});

test("a duplicate URI at another album position does not acknowledge the selected track", async () => {
  const f = setup();
  setAlbumTracks(f, ["one", "two", "one"]);
  f.player.data.item.uid = "album-mode:0";
  await f.controller.start(f.album, 2);
  assert.equal(f.controller.current.started, false);
  f.emit();
  assert.equal(f.controller.current.started, false);
  assert.equal(f.controller.current.status, "listening");
  acknowledgeTrack(f, 2);
  assert.equal(f.controller.current.started, true);
  assert.equal(f.controller.current.index, 2);
});

test("a track selection preserves an explicit queue and does not issue playback", async () => {
  const f = setup();
  f.queue.queued.push({ uri: "queued", uid: "preserved" });
  await assert.rejects(
    f.controller.start(f.album, 1),
    /queued tracks have been preserved/,
  );
  assert.equal(f.queue.queued[0].uid, "preserved");
  assert.equal(f.calls.length, 0);
  assert.equal(f.settingWrites.length, 0);
});

test("an unrequested jump still interrupts an album started from the middle", async () => {
  const f = setup();
  setAlbumTracks(f, ["one", "two", "three", "four"]);
  await f.controller.start(f.album, 1);
  acknowledgeTrack(f, 1);
  acknowledgeTrack(f, 3);
  await f.flush();
  assert.equal(f.controller.current.status, "interrupted");
  assert.equal(f.player.isPlaying(), false);
});

test("reselecting the current final track waits for the new playback instead of treating it as a repeat", async () => {
  const f = setup();
  await f.controller.start(f.album, 1);
  acknowledgeTrack(f, 1, "old-final-playback");
  f.progress(8000);
  await f.controller.start(f.controller.current.album, 1);
  assert.equal(f.controller.current.started, false);
  assert.equal(f.controller.current.status, "listening");
  f.progress(0);
  acknowledgeTrack(f, 1, "new-final-playback");
  assert.equal(f.controller.current.started, true);
  assert.equal(f.controller.current.status, "listening");
  assert.equal(
    f.calls.some((call) => call[0] === "pause"),
    false,
  );
});

test("an ambiguous duplicate URI without a track index cannot acknowledge a start", async () => {
  const f = setup();
  setAlbumTracks(f, ["one", "two", "one"]);
  await f.controller.start(f.album, 2);
  assert.equal(f.controller.current.started, false);
  f.controller.current.deadline = 0;
  f.emit();
  await f.flush();
  assert.equal(f.controller.current.status, "interrupted");
  assert.equal(f.player.isPlaying(), false);
});
