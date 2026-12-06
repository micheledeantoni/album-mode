function AlbumRecommendations({ album, onOpen, starting }) {
  const React = Spicetify.React,
    h = React.createElement;
  const [journey, setJourney] = React.useState(null),
    [similar, setSimilar] = React.useState(null);
  React.useEffect(() => {
    let active = true;
    setJourney(null);
    setSimilar(null);
    AlbumModeCatalog.artistAlbums(AlbumModeCatalog.artists(album)[0] ?? {})
      .then((albums) => {
        const neighbours = AlbumModeCatalog.journey(
          albums.map((a) => ({ releases: { items: [a] } })),
          album,
        );
        if (active)
          setJourney({
            items: neighbours.length
              ? neighbours
              : albums
                  .filter((a) => a.uri !== album.uri)
                  .slice(0, 3)
                  .map((album) => ({ album })),
          });
      })
      .catch(
        (error) =>
          active && setJourney({ error: AlbumModeCatalog.message(error) }),
      );
    AlbumModeCatalog.similar(album)
      .then(
        (items) =>
          active &&
          setSimilar({ items: items.slice(0, 3).map((album) => ({ album })) }),
      )
      .catch(
        (error) =>
          active && setSimilar({ error: AlbumModeCatalog.message(error) }),
      );
    return () => {
      active = false;
    };
  }, [album.uri]);
  function section(title, result) {
    return h(
      "section",
      { className: "album-mode-section" },
      h("h2", null, title),
      !result
        ? h("p", { role: "status" }, "Finding albums…")
        : result.error
          ? h("p", null, result.error)
          : !result.items.length
            ? h("p", null, "No albums available here.")
            : h(
                "div",
                { className: "album-mode-grid" },
                result.items.map(({ album, label }) =>
                  h(AlbumCard, {
                    key: album.uri,
                    album,
                    label,
                    onOpen,
                    starting,
                  }),
                ),
              ),
    );
  }
  return h(
    React.Fragment,
    null,
    section("Same artist", journey),
    section("Similar albums", similar),
  );
}
