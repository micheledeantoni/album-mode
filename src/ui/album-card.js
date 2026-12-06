function AlbumCard({ album, label, onOpen, starting }) {
  const h = Spicetify.React.createElement;
  return h(
    "button",
    {
      type: "button",
      className: "album-mode-card",
      onClick: () => onOpen(album),
      disabled: !!starting,
      "aria-label": `Open ${album.name} album details`,
      "aria-busy": starting === album.uri,
    },
    h("img", {
      src: album.coverArt?.sources?.[0]?.url,
      alt: "",
      loading: "lazy",
    }),
    label && h("span", { className: "album-mode-label" }, label),
    h("span", { className: "album-mode-title" }, album.name),
    AlbumModeCatalog.year(album) &&
      h("span", { className: "album-mode-year" }, AlbumModeCatalog.year(album)),
    h(
      "span",
      { className: "album-mode-artists" },
      AlbumModeCatalog.artists(album)
        .map((a) => a.profile?.name)
        .join(", "),
    ),
    h(
      "span",
      { className: "album-mode-play", "aria-hidden": true },
      "View album",
    ),
  );
}
