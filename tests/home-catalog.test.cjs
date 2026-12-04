const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
function fixture(get) {
  const context = vm.createContext({ Spicetify: { CosmosAsync: { get } } });
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../index.js"), "utf8") +
      "\nthis.catalog = AlbumModeCatalog;",
    context,
  );
  return context.catalog;
}
const album = (id, type = "album") => ({
  uri: `spotify:album:${id}`,
  name: id,
  album_type: type,
  artists: [{ uri: "spotify:artist:artist1", name: "Artist" }],
  images: [{ url: "cover" }],
});
test("history uses track album order, deduplicates and excludes singles and compilations", async () => {
  const catalog = fixture(async (url) => {
    assert.ok(url.endsWith("me/player/recently-played?limit=50"));
    return {
      items: ["a", "b", "a"]
        .map((id) => ({ track: { album: album(id) } }))
        .concat([
          { track: { album: album("single", "single") } },
          { track: { album: album("comp", "compilation") } },
          { track: null },
        ]),
    };
  });
  const items = await catalog.recentAlbums();
  assert.deepEqual(
    Array.from(items, (a) => a.name),
    ["a", "b"],
  );
  assert.equal(items[0].artists.items[0].profile.name, "Artist");
  assert.equal(items[0].coverArt.sources[0].url, "cover");
});
test("artist search uses native query and normalizes artist wrappers", async () => {
  const context = vm.createContext({
    Spicetify: {
      GraphQL: {
        Definitions: {},
        Request: async (definition, variables) => {
          assert.equal(definition.name, "searchArtists");
          assert.equal(variables.searchTerm, "AC/DC & friends");
          return {
            data: {
              searchV2: {
                artists: {
                  items: [
                    {
                      data: {
                        __typename: "Artist",
                        uri: "spotify:artist:a",
                        profile: { name: "AC/DC" },
                      },
                    },
                    { data: { __typename: "NotFound" } },
                  ],
                },
              },
            },
          };
        },
      },
    },
  });
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../index.js"), "utf8") +
      "\nthis.catalog = AlbumModeCatalog;",
    context,
  );
  const items = await context.catalog.searchArtists("AC/DC & friends");
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "AC/DC");
});
test("native discography paginates release groups and filters non-albums", async () => {
  const offsets = [];
  const context = vm.createContext({
    Spicetify: {
      GraphQL: {
        Definitions: {},
        Request: async (definition, variables) => {
          offsets.push(variables.offset);
          assert.equal(definition.name, "queryArtistDiscographyAlbums");
          const a = (id) => ({
            uri: `spotify:album:${id}`,
            name: id,
            type: "ALBUM",
          });
          return {
            data: {
              artistUnion: {
                discography: {
                  albums: {
                    totalCount: 51,
                    items:
                      variables.offset === 0
                        ? Array.from({ length: 50 }, () => ({
                            releases: { items: [a("a")] },
                          }))
                        : [
                            {
                              releases: {
                                items: [
                                  a("b"),
                                  { uri: "spotify:album:s", type: "SINGLE" },
                                ],
                              },
                            },
                          ],
                  },
                },
              },
            },
          };
        },
      },
    },
  });
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../index.js"), "utf8") +
      "\nthis.catalog = AlbumModeCatalog;",
    context,
  );
  assert.deepEqual(
    Array.from(
      await context.catalog.artistAlbums({ uri: "spotify:artist:artist1" }),
      (a) => a.name,
    ),
    ["a", "b"],
  );
  assert.deepEqual(offsets, [0, 50]);
});
test("missing history and failed access report unavailability rather than invented recent albums", async () => {
  await assert.rejects(
    fixture(async () => ({})).recentAlbums(),
    /history is unavailable/,
  );
  await assert.rejects(
    fixture(async () => {
      throw Object.assign(Error("Forbidden"), { status: 403 });
    }).recentAlbums(),
    /Forbidden/,
  );
});
