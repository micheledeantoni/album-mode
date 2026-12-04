function AlbumCard({ album, label, onPlay, starting }) {
  const h = Spicetify.React.createElement;
  return h(
    "button",
    {
      type: "button",
      className: "album-mode-card",
      onClick: () => onPlay(album),
      disabled: !!starting,
      "aria-label": `Play ${album.name} from the first track`,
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
      starting === album.uri ? "Starting…" : "Play album",
    ),
  );
}
