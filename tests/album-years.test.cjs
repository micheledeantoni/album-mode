const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const context = vm.createContext({});
vm.runInContext(
  fs.readFileSync(path.join(__dirname, "../index.js"), "utf8") +
    "\nthis.catalog = AlbumModeCatalog; this.card = AlbumCard;",
  context,
);
test("years come from native ISO dates, year fields or Web API dates, without guessing missing dates", () => {
  assert.equal(
    context.catalog.year({ date: { isoString: "1997-06-16T00:00:00Z" } }),
    "1997",
  );
  assert.equal(context.catalog.year({ date: { year: 2001 } }), "2001");
  assert.equal(context.catalog.year({ release_date: "1984" }), "1984");
  assert.equal(context.catalog.year({ release_date: "1984-05" }), "1984");
  assert.equal(context.catalog.year({}), "");
  assert.equal(context.catalog.year({ release_date: "unavailable" }), "");
});
test("chronology sorts mixed date shapes, keeps unknown dates last and does not mutate input", () => {
  const albums = [
    { name: "Unknown" },
    { name: "Later", date: { year: 2020 } },
    { name: "Earlier", release_date: "1999-02" },
  ];
  assert.deepEqual(
    Array.from(context.catalog.chronological(albums), (a) => a.name),
    ["Earlier", "Later", "Unknown"],
  );
  assert.equal(albums[0].name, "Unknown");
});
test("all album cards, including sidebar cards, render their known year", () => {
  context.Spicetify = {
    React: {
      createElement: (type, props, ...children) => ({ type, props, children }),
    },
  };
  const card = context.card({
    album: { uri: "spotify:album:a", name: "A", date: { year: 2007 } },
    onPlay() {},
  });
  assert.ok(
    card.children.some(
      (child) =>
        child?.props?.className === "album-mode-year" &&
        child.children[0] === "2007",
    ),
  );
});
