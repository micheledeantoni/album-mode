const AlbumModeCatalog = (() => {
  const edition =
    /\b(remaster(?:ed)?|deluxe|anniversary|expanded|live|special edition)\b/i;
  const key = (album) =>
    album.name
      ?.toLowerCase()
      .replace(/\s*[([][^)\]]*[)\]]/g, "")
      .trim();
  const artists = (album) => album.artists?.items ?? [];
  const isAlbum = (album) =>
    !!album?.uri &&
    (album?.albumType ?? album?.type) === "ALBUM" &&
    album.playability?.playable !== false;
  const date = (album) => {
    const d = album?.date;
    return (
      d?.isoString?.slice(0, 10) ??
      (d?.year
        ? `${d.year}-${String(d.month ?? 1).padStart(2, "0")}-${String(d.day ?? 1).padStart(2, "0")}`
        : (album?.release_date ?? ""))
    );
  };
  function year(album) {
    const value = date(album);
    return /^(\d{4})(?:-|$)/.exec(value)?.[1] ?? "";
  }
  function chronological(items) {
    return [...items].sort(
      (a, b) =>
        (date(a) || "9999").localeCompare(date(b) || "9999") ||
        a.name.localeCompare(b.name),
    );
  }
  async function request(name, variables) {
    const graph = Spicetify.GraphQL;
    if (!graph?.Definitions?.[name])
      throw Error(`${name} is unavailable in this Spotify version.`);
    const result = await graph.Request(graph.Definitions[name], variables);
    if (result.errors?.length)
      throw Object.assign(Error("Spotify could not load this section."), {
        status: result.errors[0]?.extensions?.statusCode,
      });
    return result.data;
  }
  function message(error) {
    const status =
      error?.status ?? error?.statusCode ?? error?.response?.status;
    return Number(status) === 429
      ? "Spotify is receiving too many requests. Take a moment before trying again."
      : (error?.message ?? "Spotify is unavailable. Please try again later.");
  }
  async function album(uri, { forPlayback = true } = {}) {
    let result,
      tracks = [],
      offset = 0;
    do {
      const data = await request("getAlbum", {
        uri,
        locale: "",
        offset,
        limit: 50,
      });
      const page = data?.albumUnion;
      if (page?.__typename !== "Album" || !Array.isArray(page.tracksV2?.items))
        throw Error("Album details are unavailable.");
      result ??= page;
      const items = page.tracksV2.items;
      // Fail closed: do not infer a final track from an incomplete catalogue page.
      if (
        forPlayback &&
        items.some(
          (item) =>
            !item.track?.uri || item.track.playability?.playable === false,
        )
      ) {
        throw Error(
          "This album contains unavailable tracks and cannot start a complete listening session.",
        );
      }
      tracks.push(
        ...items.map(
          (item) =>
            item.track ?? {
              name: "Unavailable track",
              playability: { playable: false },
            },
        ),
      );
      offset += items.length;
      if (!items.length && offset < page.tracksV2.totalCount)
        throw Error("The album track list is incomplete.");
      if (offset >= page.tracksV2.totalCount) break;
      if (!Number.isFinite(page.tracksV2.totalCount) || offset > 2000)
        throw Error("The album track list is unavailable.");
    } while (true);
    if (forPlayback && !tracks.length)
      throw Error("This album has no playable tracks.");
    return { ...result, tracks };
  }
  function journey(groups, current) {
    const releases = groups
      .map((group) => {
        const options = (group.releases?.items ?? []).filter(isAlbum);
        return options.find((a) => !edition.test(a.name)) ?? options[0];
      })
      .filter(Boolean)
      .filter((a) => !edition.test(a.name) || key(a) === key(current));
    const unique = [...new Map(releases.map((a) => [key(a), a])).values()]
      .filter((a) => date(a))
      .sort(
        (a, b) => date(a).localeCompare(date(b)) || a.uri.localeCompare(b.uri),
      );
    const index = unique.findIndex(
      (a) => a.uri === current.uri || key(a) === key(current),
    );
    if (index < 0) return []; // An unmatched edition must not manufacture adjacent releases.
    const seen = new Set([current.uri, unique[index].uri]);
    return [
      ["Previous album", unique[index - 1]],
      ["Next album", unique[index + 1]],
      ["Latest album", unique.at(-1)],
    ]
      .filter(([, a]) => a && !seen.has(a.uri) && seen.add(a.uri))
      .map(([label, album]) => ({ label, album }));
  }
  // One seed today; replace this function to introduce album-level discovery later.
  const seedTrack = (album) => album.tracks[0].uri;
  function related(items, current) {
    const artistUris = new Set(artists(current).map((a) => a.uri));
    const seen = new Set([current.uri]);
    return items
      .map((item) => item.data)
      .filter(
        (a) =>
          isAlbum(a) &&
          artists(a).length &&
          !artists(a).some((artist) => artistUris.has(artist.uri)) &&
          !seen.has(a.uri) &&
          seen.add(a.uri),
      )
      .slice(0, 6);
  }
  async function similar(current) {
    if (!current.tracks[0]?.uri)
      throw Error("Related albums are unavailable for this record.");
    const data = await request("similarAlbumsBasedOnThisTrack", {
      uri: seedTrack(current),
      limit: 50,
    });
    if (!Array.isArray(data?.seoRecommendedTrackAlbum?.items))
      throw Error("Related albums are unavailable.");
    return related(data.seoRecommendedTrackAlbum.items, current);
  }
  const uniqueAlbums = (items) => [
    ...new Map(items.filter(isAlbum).map((a) => [a.uri, a])).values(),
  ];
  function fromWebAlbum(a) {
    return {
      ...a,
      __typename: "Album",
      albumType: a.album_type?.toUpperCase(),
      coverArt: { sources: a.images ?? [] },
      artists: {
        items: (a.artists ?? []).map((artist) => ({
          ...artist,
          profile: { name: artist.name },
        })),
      },
    };
  }
  async function web(path) {
    if (!Spicetify.CosmosAsync?.get)
      throw Error("Spotify catalogue access is unavailable.");
    return Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/${path}`);
  }
  // Fallback definitions inspected in Spotify 1.3.12.2781, 2026-12-04.
  // Native route definitions are lazy-loaded; prefer them whenever available.
  const nativeDefinitions = {
    searchArtists: {
      name: "searchArtists",
      operation: "query",
      sha256Hash:
        "7bf95d754fdbe32c8b161fbbe54d1ae50974900df4dce4c8f1afcbcad153224d",
      value: null,
    },
    queryArtistDiscographyAlbums: {
      name: "queryArtistDiscographyAlbums",
      operation: "query",
      sha256Hash:
        "5e07d323febb57b4a56a42abbf781490e58764aa45feb6e3dc0591564fc56599",
      value: null,
    },
  };
  async function nativeRequest(name, variables) {
    const graph = Spicetify.GraphQL;
    if (!graph?.Request)
      throw Error(
        "Spotify native catalogue is unavailable. Reapply Spicetify and restart Spotify.",
      );
    const result = await graph.Request(
      graph.Definitions?.[name] ?? nativeDefinitions[name],
      variables,
    );
    if (result.errors?.length)
      throw Error(
        "Spotify could not load this catalogue. Try again in a moment.",
      );
    return result.data;
  }
  async function searchArtists(query) {
    const data = await nativeRequest("searchArtists", {
      searchTerm: query,
      offset: 0,
      limit: 8,
      numberOfTopResults: 8,
      includePreReleases: false,
      includeAuthors: false,
    });
    const items = data?.searchV2?.artists?.items;
    if (!Array.isArray(items))
      throw Error("Artist search is unavailable in this Spotify version.");
    return items
      .map((item) => item.data)
      .filter((a) => a?.__typename === "Artist" && a.uri)
      .map((a) => ({
        uri: a.uri,
        name: a.profile?.name ?? "Unknown artist",
        images: a.visuals?.avatarImage?.sources ?? [],
      }));
  }
  async function artistAlbums(artist) {
    if (!/^spotify:artist:[a-zA-Z0-9]+$/.test(artist.uri ?? ""))
      throw Error("Artist information is unavailable.");
    const items = [];
    for (let offset = 0; offset < 1000; offset += 50) {
      const data = await nativeRequest("queryArtistDiscographyAlbums", {
        uri: artist.uri,
        offset,
        limit: 50,
        order: "DATE_ASC",
      });
      const page = data?.artistUnion?.discography?.albums;
      if (!Array.isArray(page?.items) || !Number.isFinite(page.totalCount))
        throw Error("Artist albums are unavailable.");
      items.push(...page.items.flatMap((group) => group.releases?.items ?? []));
      if (offset + page.items.length >= page.totalCount)
        return chronological(uniqueAlbums(items));
      if (!page.items.length) break;
    }
    throw Error("The complete artist catalogue could not be loaded.");
  }
  async function recentAlbums() {
    const data = await web("me/player/recently-played?limit=50");
    if (!Array.isArray(data?.items))
      throw Error("Listening history is unavailable.");
    return uniqueAlbums(
      data.items
        .filter((item) => item.track?.album)
        .map((item) => fromWebAlbum(item.track.album)),
    ).slice(0, 6);
  }
  async function homeAlbums() {
    const data = await request("home", {
      includeHomeChapterVideoCards: false,
      homeEndUserIntegration: "INTEGRATION_DESKTOP",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      sp_t: "",
      facet: "",
      sectionItemsLimit: 10,
      includeEpisodeContentRatingsV2: true,
    });
    const sections = data?.home?.sectionContainer?.sections?.items;
    if (!Array.isArray(sections))
      throw Error("Album recommendations are unavailable.");
    return uniqueAlbums(
      sections
        .flatMap((section) =>
          (section.sectionItems?.items ?? []).map((item) => item.content?.data),
        )
        .filter((a) => a?.__typename === "Album"),
    );
  }
  return {
    request,
    message,
    album,
    similar,
    journey,
    related,
    isAlbum,
    artists,
    uniqueAlbums,
    fromWebAlbum,
    searchArtists,
    artistAlbums,
    recentAlbums,
    homeAlbums,
    year,
    chronological,
  };
})();
