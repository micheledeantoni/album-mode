function albumPlaybackView(player, session) {
  const data = player?.data ?? player?.origin?.getState?.();
  const item = data?.item;
  const selected = session?.album;
  const tracks = selected?.tracks ?? [];
  let index = -1;
  const tagged = /^album-mode:(\d+)$/.exec(item?.uid ?? "");
  const candidate = tagged ? Number(tagged[1]) : data?.index?.itemIndex;
  if (Number.isInteger(candidate) && tracks[candidate]?.uri === item?.uri)
    index = candidate;
  else if (
    item?.uri &&
    tracks.filter((track) => track.uri === item.uri).length === 1
  )
    index = tracks.findIndex((track) => track.uri === item.uri);
  const inAlbum = index >= 0 && data?.context?.uri === selected?.uri;
  const album = inAlbum || (!item && selected) ? selected : null;
  const metadata = item?.metadata ?? {};
  const title =
    (inAlbum ? tracks[index]?.name : null) ??
    item?.name ??
    metadata.title ??
    album?.name ??
    metadata.album_title;
  const artists = album
    ? AlbumModeCatalog.artists(album)
        .map((a) => a.profile?.name)
        .filter(Boolean)
        .join(", ")
    : (item?.artists ?? [])
        .map((artist) => artist.name)
        .filter(Boolean)
        .join(", ") || metadata.artist_name;
  const artwork =
    album?.coverArt?.sources?.[0]?.url ?? item?.album?.images?.[0]?.url;
  let progress = null;
  // No estimates from track counts. Only complete duration data and a matching current item qualify.
  const durations = tracks.map((track) => track.duration?.totalMilliseconds);
  if (
    inAlbum &&
    ["listening", "complete"].includes(session.status) &&
    !data.isBuffering &&
    durations.length &&
    durations.every((ms) => Number.isFinite(ms) && ms > 0)
  ) {
    const position = player.getProgress?.(),
      actualDuration = player.getDuration?.();
    if (
      Number.isFinite(position) &&
      position >= 0 &&
      Number.isFinite(actualDuration) &&
      Math.abs(actualDuration - durations[index]) < 2000
    ) {
      const total = durations.reduce((sum, duration) => sum + duration, 0);
      const elapsed =
        durations.slice(0, index).reduce((sum, duration) => sum + duration, 0) +
        Math.min(position, durations[index]);
      progress =
        session.status === "complete"
          ? 1
          : Math.max(0, Math.min(1, elapsed / total));
    }
  }
  const volume = player?.getVolume?.();
  return {
    title,
    artists,
    artwork,
    index: inAlbum ? index : null,
    total: inAlbum ? tracks.length : null,
    progress,
    playing: item ? !!player.isPlaying?.() : false,
    hasItem: !!item,
    volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : null,
  };
}

function AlbumTrackList({ session, onPlay, starting }) {
  const React = Spicetify.React,
    h = React.createElement;
  const [current, setCurrent] = React.useState(null);
  React.useEffect(() => {
    const update = () =>
      setCurrent(albumPlaybackView(Spicetify.Player, session).index);
    const player = Spicetify.Player;
    player?.addEventListener?.("songchange", update);
    update();
    return () => player?.removeEventListener?.("songchange", update);
  }, [session]);
  return h(
    "section",
    { className: "album-mode-tracklist", "aria-label": "Album tracks" },
    h(
      "div",
      { className: "album-mode-section-heading" },
      h("h2", null, "The record"),
      h(
        "p",
        null,
        `${session.album.tracks?.length ?? 0} tracks · In album order`,
      ),
      h("p", null, "Choose a track to continue the album from there."),
    ),
    h(
      "ol",
      null,
      (session.album.tracks ?? []).map((track, index) => {
        const ms = track.duration?.totalMilliseconds;
        const duration = Number.isFinite(ms)
          ? `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`
          : "";
        return h(
          "li",
          {
            key: `${index}:${track.uri}`,
            "aria-current": current === index ? "true" : undefined,
            className: current === index ? "is-current" : "",
          },
          h(
            "span",
            { className: "album-mode-track-number", "aria-hidden": true },
            String(index + 1).padStart(2, "0"),
          ),
          h(
            "button",
            {
              type: "button",
              className: "album-mode-track-name album-mode-track-select",
              disabled:
                !onPlay ||
                !!starting ||
                ["starting", "stopping", "error"].includes(session.status),
              onClick: () => onPlay(session.album, index),
              "aria-label": `Continue ${session.album.name} from track ${index + 1}: ${track.name ?? "Untitled track"}`,
              title: "Continue album from this track",
            },
            track.name ?? "Untitled track",
          ),
          current === index &&
            h(
              "span",
              { className: "album-mode-track-current" },
              "Current track",
            ),
          h("span", { className: "album-mode-track-duration" }, duration),
        );
      }),
    ),
  );
}

function AlbumPlaybackBar({ session }) {
  const React = Spicetify.React,
    h = React.createElement;
  const [view, setView] = React.useState({}),
    [error, setError] = React.useState(null);
  React.useEffect(() => {
    const player = Spicetify.Player;
    const update = () => {
      try {
        setView(albumPlaybackView(player, session));
      } catch (_) {
        setView({});
      } // Native API availability must not break the exit mechanism.
    };
    const events = ["songchange", "onplaypause"];
    events.forEach((event) => player?.addEventListener?.(event, update));
    const timer = setInterval(update, 500);
    update();
    return () => {
      clearInterval(timer);
      events.forEach((event) => player?.removeEventListener?.(event, update));
    };
  }, [session]);
  async function togglePlayback() {
    try {
      const player = Spicetify.Player;
      if (player.isPlaying())
        await (player.origin?.pause ? player.origin.pause() : player.pause());
      else
        await (player.origin?.resume ? player.origin.resume() : player.play());
      setError(null);
    } catch (_) {
      setError(
        "Playback control is unavailable. Exit Album Mode to use Spotify's controls.",
      );
    }
  }
  function changeVolume(event) {
    const value = Number(event.target.value);
    try {
      Spicetify.Player.setVolume(value);
      setView((previous) => ({ ...previous, volume: value }));
      setError(null);
    } catch (_) {
      setError(
        "Volume control is unavailable. Exit Album Mode to use Spotify's controls.",
      );
    }
  }
  return h(
    "footer",
    { className: "album-mode-player", "aria-label": "Album playback" },
    h(
      "div",
      { className: "album-mode-player-info" },
      view.artwork
        ? h("img", { src: view.artwork, alt: "" })
        : h("div", {
            className: "album-mode-player-placeholder",
            "aria-hidden": true,
          }),
      h(
        "div",
        { className: "album-mode-player-copy" },
        h("strong", null, view.title || "Choose an album"),
        view.artists && h("span", null, view.artists),
        view.index !== null &&
          view.total &&
          h("small", null, `Track ${view.index + 1} of ${view.total}`),
      ),
    ),
    h(
      "div",
      { className: "album-mode-player-controls" },
      h(
        "button",
        {
          type: "button",
          className: "album-mode-toggle",
          onClick: togglePlayback,
          disabled: !view.hasItem,
          "aria-label": view.playing ? "Pause" : "Play",
        },
        h(
          "svg",
          { viewBox: "0 0 24 24", width: 22, height: 22, "aria-hidden": true },
          h("path", {
            fill: "currentColor",
            d: view.playing ? "M6 4h4v16H6zm8 0h4v16h-4z" : "M7 3v18l15-9z",
          }),
        ),
      ),
      view.progress !== null &&
        view.progress !== undefined &&
        h("progress", {
          className: "album-mode-progress",
          max: 1,
          value: view.progress,
          "aria-label": "Album progress",
          "aria-valuetext": `${Math.round(view.progress * 100)}% of album`,
        }),
    ),
    h(
      "label",
      { className: "album-mode-volume" },
      h("span", null, "Volume"),
      h("input", {
        type: "range",
        min: 0,
        max: 1,
        step: 0.01,
        value: view.volume ?? 0,
        disabled: view.volume === null || view.volume === undefined,
        "aria-label": "Volume",
        onChange: changeVolume,
      }),
    ),
    error &&
      h("p", { role: "alert", className: "album-mode-player-error" }, error),
  );
}
