const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = fs.readFileSync(
  require("node:path").join(__dirname, "../index.js"),
  "utf8",
);
const context = vm.createContext({});
vm.runInContext(
  source +
    "\nthis.mount = mountAlbumImmersion; this.playback = albumPlaybackView;",
  context,
);
function element(gridArea = "auto", display = "block") {
  const classes = new Set();
  return {
    children: [],
    inert: false,
    gridArea,
    display,
    isConnected: true,
    classList: {
      contains: (cls) => classes.has(cls),
      add: (cls) => classes.add(cls),
      remove: (cls) => classes.delete(cls),
    },
    appendChild(child) {
      this.children.push(child);
      child.parentElement = this;
    },
    remove() {
      this.parentElement.children = this.parentElement.children.filter(
        (e) => e !== this,
      );
      this.isConnected = false;
    },
  };
}
function fixture() {
  const body = element(),
    grid = element("auto", "grid"),
    pane = element("main-view / main-view / main-view / right-sidebar");
  const nav = element("global-nav"),
    bar = element("now-playing-bar"),
    left = element("left-sidebar"),
    mount = element();
  body.appendChild(grid);
  [pane, nav, bar, left].forEach((e) => grid.appendChild(e));
  pane.appendChild(mount);
  const listeners = new Map(),
    focus = {
      isConnected: true,
      closest: () => null,
      focus() {
        this.focused = true;
      },
    };
  const doc = {
    body,
    activeElement: focus,
    createElement: () => element(),
    addEventListener: (event, fn) => listeners.set(event, fn),
    removeEventListener: (event) => listeners.delete(event),
  };
  const view = {
    getComputedStyle: (e) => ({ gridArea: e.gridArea, display: e.display }),
  };
  return { body, pane, nav, bar, left, mount, listeners, focus, doc, view };
}
test("immersive mount and Escape restore the exact native visibility/inert state", () => {
  const f = fixture();
  f.left.inert = true;
  let active;
  active = context.mount(f.mount, () => active.release(), f.doc, f.view);
  assert.ok(active);
  assert.equal(f.body.classList.contains("album-mode-immersive"), true);
  assert.equal(f.pane.inert, true);
  assert.equal(f.nav.classList.contains("album-mode-native-chrome"), true);
  let prevented = false;
  f.listeners.get("keydown")({
    key: "Escape",
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.equal(f.body.classList.contains("album-mode-immersive"), false);
  assert.equal(f.pane.inert, false);
  assert.equal(f.left.inert, true);
  assert.equal(f.nav.classList.contains("album-mode-native-chrome"), false);
  assert.equal(f.listeners.size, 0);
  assert.equal(f.body.children.length, 1);
  assert.equal(f.focus.focused, true);
  active.release();
});
test("unknown Spotify layout stays visible instead of hiding the exit routes", () => {
  const f = fixture();
  f.nav.gridArea = "unrecognized-navigation";
  assert.equal(
    context.mount(f.mount, () => {}, f.doc, f.view),
    null,
  );
  assert.equal(f.body.classList.contains("album-mode-immersive"), false);
  assert.equal(f.pane.inert, false);
  assert.equal(f.body.children.length, 1);
});
test("album progress uses durations and refuses incomplete or mismatched playback data", () => {
  const album = {
    uri: "album",
    name: "Album",
    artists: { items: [] },
    tracks: [
      { uri: "one", duration: { totalMilliseconds: 10000 } },
      { uri: "two", duration: { totalMilliseconds: 30000 } },
    ],
  };
  const player = {
    data: {
      context: { uri: "album" },
      item: { uri: "two", uid: "album-mode:1" },
    },
    getProgress: () => 10000,
    getDuration: () => 30000,
    getVolume: () => 0.6,
    isPlaying: () => true,
  };
  assert.equal(
    context.playback(player, { album, status: "listening" }).progress,
    0.5,
  );
  delete album.tracks[0].duration;
  assert.equal(
    context.playback(player, { album, status: "listening" }).progress,
    null,
  );
  player.data.context.uri = "playlist";
  const result = context.playback(player, { album, status: "listening" });
  assert.equal(result.progress, null);
  assert.equal(result.index, null);
});

test("playback bar prefers the current song title over the album title", () => {
  const session = {
    status: "listening",
    album: {
      uri: "spotify:album:a",
      name: "Album title",
      tracks: [{ uri: "spotify:track:t", name: "Song title" }],
    },
  };
  const player = {
    data: {
      context: { uri: session.album.uri },
      item: { uri: "spotify:track:t" },
    },
    isPlaying: () => true,
  };
  assert.equal(context.playback(player, session).title, "Song title");
  player.data = {
    item: {
      uri: "spotify:track:other",
      metadata: { title: "Native song", album_title: "Native album" },
    },
  };
  assert.equal(context.playback(player, null).title, "Native song");
});
