function AlbumHome({ onOpen, starting }) {
  const React = Spicetify.React,
    h = React.createElement;
  const [recent, setRecent] = React.useState(null),
    [suggested, setSuggested] = React.useState(null);
  const [explore, setExplore] = React.useState(null),
    [query, setQuery] = React.useState("");
  const [artist, setArtist] = React.useState(null),
    [matches, setMatches] = React.useState(null);
  const [discography, setDiscography] = React.useState(null);
  React.useEffect(() => {
    let active = true;
    const result = (task) =>
      task
        .then((items) => ({ items }))
        .catch((error) => ({ error: AlbumModeCatalog.message(error) }));
    const history = result(AlbumModeCatalog.recentAlbums());
    const home = result(AlbumModeCatalog.homeAlbums());
    history.then((value) => active && setRecent(value));
    home.then((value) => active && setSuggested(value));
    Promise.all([history, home]).then(async ([r, s]) => {
      const seed = r.items?.[0] ?? s.items?.[0];
      if (!seed) {
        if (active) setExplore({ items: [] });
        return;
      }
      const discovery = await result(
        AlbumModeCatalog.album(seed.uri).then(AlbumModeCatalog.similar),
      );
      if (active) setExplore({ ...discovery, seed: seed.name });
    });
    return () => {
      active = false;
    };
  }, []);
  React.useEffect(() => {
    let active = true;
    setMatches(null);
    if (artist || query.trim().length < 2) return;
    const timer = setTimeout(() => {
      AlbumModeCatalog.searchArtists(query.trim())
        .then((items) => active && setMatches({ items }))
        .catch(
          (error) =>
            active && setMatches({ error: AlbumModeCatalog.message(error) }),
        );
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, artist]);
  React.useEffect(() => {
    let active = true;
    setDiscography(null);
    if (artist)
      AlbumModeCatalog.artistAlbums(artist)
        .then((items) => active && setDiscography({ items }))
        .catch(
          (error) =>
            active &&
            setDiscography({ error: AlbumModeCatalog.message(error) }),
        );
    return () => {
      active = false;
    };
  }, [artist]);
  function section(id, title, description, result, excluded = new Set()) {
    const items =
      result?.items
        ?.filter((a) => !excluded.has(a.uri))
        .slice(0, artist ? 1000 : 6) ?? [];
    return h(
      "section",
      {
        className: `album-mode-section${id === "artist-albums" ? "" : " album-mode-crate"}`,
        "aria-labelledby": id,
      },
      h(
        "div",
        { className: "album-mode-section-heading" },
        h(
          "span",
          { className: "album-mode-section-index", "aria-hidden": true },
          id === "recent-albums"
            ? "01 / ON REPEAT"
            : id === "suggested-albums"
              ? "02 / FOR YOU"
              : id === "explore-albums"
                ? "03 / NEW DIRECTIONS"
                : "DISCOGRAPHY",
        ),
        h("h2", { id }, title),
        h("p", null, description),
      ),
      !result
        ? h("p", { role: "status" }, "Finding albums…")
        : result.error
          ? h("p", { role: "status" }, result.error)
          : !items.length
            ? h("p", null, "No albums available here yet.")
            : null,
      h(
        "div",
        { className: "album-mode-grid" },
        items.map((album) =>
          h(AlbumCard, { key: album.uri, album, onOpen, starting }),
        ),
      ),
    );
  }
  const recentUris = new Set(recent?.items?.map((a) => a.uri));
  const suggestions = suggested && {
    ...suggested,
    items: suggested.items?.filter((a) => !recentUris.has(a.uri)).slice(0, 6),
  };
  const seen = new Set([
    ...recentUris,
    ...(suggestions?.items ?? []).map((a) => a.uri),
  ]);
  const searching = query.trim().length > 0;
  return h(
    React.Fragment,
    null,
    h(
      "div",
      { className: "album-mode-intro" },
      h("p", { className: "album-mode-eyebrow" }, "THE RECORD ROOM"),
      h("h2", null, "Find your next record."),
    ),
    h(
      "div",
      { className: "album-mode-search" },
      h("label", { htmlFor: "album-artist-search" }, "Find albums by artist"),
      h(
        "div",
        { className: "album-mode-search-field" },
        h("input", {
          id: "album-artist-search",
          type: "search",
          value: query,
          placeholder: "Search for an artist…",
          autoComplete: "off",
          onChange: (event) => {
            setQuery(event.target.value);
            setArtist(null);
          },
        }),
        searching &&
          h(
            "button",
            {
              type: "button",
              className: "album-mode-action",
              onClick: () => {
                setQuery("");
                setArtist(null);
              },
            },
            "Back to home",
          ),
      ),
      searching &&
        !artist &&
        h(
          "div",
          { className: "album-mode-search-results", "aria-live": "polite" },
          query.trim().length < 2
            ? h("p", null, "Type at least two characters.")
            : !matches
              ? h("p", { role: "status" }, "Searching artists…")
              : matches.error
                ? h("p", { role: "status" }, matches.error)
                : !matches.items.length
                  ? h("p", null, "No artists found. Try another name.")
                  : h(
                      React.Fragment,
                      null,
                      h("p", null, "Choose an artist to see their albums."),
                      h(
                        "div",
                        { className: "album-mode-artist-list" },
                        matches.items.map((item) =>
                          h(
                            "button",
                            {
                              key: item.uri,
                              type: "button",
                              className: "album-mode-artist-choice",
                              onClick: () => setArtist(item),
                            },
                            item.images?.[0]?.url &&
                              h("img", { src: item.images[0].url, alt: "" }),
                            h("span", null, item.name),
                          ),
                        ),
                      ),
                    ),
        ),
    ),
    artist
      ? section(
          "artist-albums",
          `Albums by ${artist.name}`,
          "Full-length releases, from earliest to latest. Choose an album to see its tracks before playing.",
          discography,
        )
      : !searching &&
          h(
            "div",
            { className: "album-mode-crates" },
            section(
              "recent-albums",
              "Recently played",
              "Albums from your last 50 played tracks; a track listen does not mean you finished the album.",
              recent,
            ),
            section(
              "suggested-albums",
              "Selected for you",
              "A selection from your Spotify home, with recent albums left out.",
              suggestions,
            ),
            section(
              "explore-albums",
              "Further afield",
              explore?.seed
                ? `Related to ${explore.seed}, by other artists.`
                : "Follow an album into other artists' work.",
              explore,
              seen,
            ),
          ),
  );
}
