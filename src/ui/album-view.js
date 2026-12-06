function albumAvailableForPlayback(album) {
  return (
    !!album?.tracks?.length &&
    album.playability?.playable !== false &&
    album.tracks.every(
      (track) => !!track.uri && track.playability?.playable !== false,
    )
  );
}
function AlbumRecordView({
  album,
  session,
  inspecting,
  details,
  hidden,
  starting,
  heading,
  onHome,
  onListen,
  onOpen,
  onPlay,
  onRetryDetails,
  onRetryStop,
}) {
  const h = Spicetify.React.createElement;
  const matches = session?.album.uri === album.uri;
  const complete = !inspecting && session?.status === "complete";
  const ready = inspecting ? !!details?.album : !!session;
  const recordSession = inspecting
    ? matches
      ? session
      : { album, status: "preview" }
    : session;
  const currentAlbum =
    matches && !["complete", "interrupted"].includes(session.status);
  const unavailable = !albumAvailableForPlayback(album);
  const status = starting
    ? "Starting album…"
    : inspecting
      ? "Album details"
      : complete
        ? "Album ended"
        : session.status === "starting"
          ? "Starting album…"
          : session.status === "stopping"
            ? "Stopping playback…"
            : session.status === "error"
              ? "Playback needs attention"
              : session.status === "interrupted"
                ? "Session stopped before completion"
                : "Listening session";
  return h(
    "div",
    { className: "album-mode-listening-layout", hidden },
    h(
      "div",
      { className: "album-mode-listening-main" },
      h(
        "nav",
        {
          className: "album-mode-listening-nav",
          "aria-label": inspecting
            ? "Album details navigation"
            : "Listening navigation",
        },
        h(
          "button",
          {
            type: "button",
            className: "album-mode-action",
            disabled: !!starting,
            onClick: onHome,
          },
          "← Back to albums",
        ),
        h("span", null, inspecting ? "ALBUM DETAILS" : "NOW LISTENING"),
      ),
      h(
        "section",
        { className: "album-mode-session" },
        h("img", {
          className: "album-mode-cover",
          src: album.coverArt?.sources?.[0]?.url,
          alt: "",
        }),
        h(
          "div",
          null,
          h("p", { className: "album-mode-label", role: "status" }, status),
          h("h2", { ref: heading, tabIndex: -1 }, album.name),
          AlbumModeCatalog.year(album) &&
            h(
              "p",
              { className: "album-mode-year" },
              AlbumModeCatalog.year(album),
            ),
          h(
            "p",
            null,
            AlbumModeCatalog.artists(album)
              .map((artist) => artist.profile?.name)
              .join(", "),
          ),
          inspecting &&
            (currentAlbum && !starting
              ? h(
                  "button",
                  {
                    type: "button",
                    className: "album-mode-action",
                    onClick: onListen,
                  },
                  "Go to listening",
                )
              : h(
                  "button",
                  {
                    type: "button",
                    className: "album-mode-action album-mode-play-album",
                    disabled: !ready || unavailable || !!starting,
                    "aria-label": "Play album",
                    "aria-busy": !!starting,
                    onClick: () => onPlay(album),
                  },
                  starting ? "Starting…" : "Play album",
                )),
          !hidden && h(AlbumSaveButton, { key: album.uri, album }),
          inspecting &&
            ready &&
            unavailable &&
            h(
              "p",
              { className: "album-mode-unavailable" },
              "A complete listening session is unavailable for this album.",
            ),
          complete &&
            h(
              "p",
              { className: "album-mode-silence" },
              "Nothing is playing. Take your time.",
            ),
          !inspecting &&
            session?.status === "error" &&
            h(
              "button",
              {
                type: "button",
                className: "album-mode-action",
                onClick: onRetryStop,
              },
              "Stop playback",
            ),
        ),
      ),
      ready
        ? h(AlbumTrackList, { session: recordSession })
        : details?.error
          ? h(
              "div",
              null,
              h("p", { role: "alert" }, details.error),
              h(
                "button",
                {
                  type: "button",
                  className: "album-mode-action",
                  onClick: onRetryDetails,
                },
                "Retry album details",
              ),
            )
          : h(
              "p",
              { role: "status", className: "album-mode-preparing" },
              "Loading album details…",
            ),
    ),
    h(
      "aside",
      {
        className: "album-mode-listening-sidebar",
        "aria-label": "Explore more albums",
      },
      h("p", { className: "album-mode-eyebrow" }, "Keep exploring"),
      ready
        ? h(AlbumRecommendations, { key: album.uri, album, onOpen, starting })
        : h("p", { role: "status" }, "Finding more records…"),
    ),
  );
}
