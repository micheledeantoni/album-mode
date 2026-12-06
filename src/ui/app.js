function AlbumMode() {
  const React = Spicetify.React,
    h = React.createElement;
  const [playbackError, setPlaybackError] = React.useState(null);
  const [starting, setStarting] = React.useState(null),
    [session, setSession] = React.useState(null);
  const [selectedAlbum, setSelectedAlbum] = React.useState(null);
  const [view, setView] = React.useState("listening");
  const scrollPositions = React.useRef({ home: 0, listening: 0 }),
    previousAlbum = React.useRef(null),
    nowListening = React.useRef(null);
  const mainView = React.useRef(null),
    focusHeading = React.useRef(null);
  const pending = React.useRef(false),
    mounted = React.useRef(true),
    heading = React.useRef(null);
  const sessionRef = React.useRef(null),
    exitRequested = React.useRef(false);
  const mount = React.useRef(null),
    immersion = React.useRef(null),
    exitButton = React.useRef(null);
  const [immersive, setImmersive] = React.useState(true),
    [portal, setPortal] = React.useState(null);
  const [layoutUnavailable, setLayoutUnavailable] = React.useState(false);
  const exitImmersion = React.useCallback(() => {
    // Restore the shell synchronously even if native session restoration/navigation fails.
    immersion.current?.release();
    immersion.current = null;
    setPortal(null);
    setImmersive(false);
    if (pending.current) exitRequested.current = true;
    else if (sessionRef.current) void AlbumModeRuntime.controller.exit();
    try {
      Spicetify.Platform?.History?.push?.("/");
    } catch (_) {
      /* Shell is already restored. */
    }
  }, []);
  React.useLayoutEffect(() => {
    if (!immersive || !Spicetify.ReactDOM?.createPortal) return;
    const active = mountAlbumImmersion(mount.current, exitImmersion);
    if (!active) {
      setLayoutUnavailable(true);
      return;
    }
    immersion.current = active;
    setPortal(active.host);
    return () => {
      active.release();
      if (immersion.current === active) immersion.current = null;
    };
  }, [immersive, exitImmersion]);
  React.useLayoutEffect(() => {
    if (portal) exitButton.current?.focus();
  }, [portal]);
  React.useEffect(() => {
    globalThis.__albumModeViewReady = true;
    return () => {
      globalThis.__albumModeViewReady = false;
    };
  }, []);
  React.useEffect(() => {
    mounted.current = true;
    const unsubscribe = AlbumModeRuntime.subscribe(({ current, error }) => {
      sessionRef.current = current;
      setSession(current);
      if (error) setPlaybackError(error);
    });
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, []);
  React.useEffect(() => {
    if (session?.status === "complete" && view === "listening")
      heading.current?.focus({ preventScroll: true });
  }, [session?.status, view]);
  async function playAlbum(album) {
    if (pending.current) return;
    pending.current = true;
    navigate("listening");
    setSelectedAlbum(album);
    setStarting(album.uri);
    setPlaybackError(null);
    try {
      await AlbumModeRuntime.controller.start(album);
    } catch (error) {
      if (mounted.current) {
        setPlaybackError(AlbumModeCatalog.message(error));
        setSelectedAlbum(null);
      }
    } finally {
      pending.current = false;
      if (exitRequested.current) void AlbumModeRuntime.controller.exit();
      if (mounted.current) {
        setStarting(null);
        setSelectedAlbum(null);
      }
    }
  }
  const complete = session?.status === "complete" && !selectedAlbum;
  const album = selectedAlbum ?? session?.album;
  const ready = !!session && session.album.uri === album?.uri && !selectedAlbum;
  const listening = !!album && view === "listening";
  function navigate(nextView) {
    scrollPositions.current[listening ? "listening" : "home"] =
      mainView.current?.scrollTop ?? 0;
    setView(nextView);
  }
  React.useLayoutEffect(() => {
    if (previousAlbum.current !== album?.uri) {
      scrollPositions.current.listening = 0;
      previousAlbum.current = album?.uri;
    }
    if (mainView.current)
      mainView.current.scrollTop =
        scrollPositions.current[listening ? "listening" : "home"];
    if (listening) focusHeading.current?.focus({ preventScroll: true });
    else nowListening.current?.focus({ preventScroll: true });
  }, [album?.uri, listening]);
  const content = h(
    "div",
    { className: "album-mode-frame" },
    h("div", { className: "album-mode-drag-strip", "aria-hidden": true }),
    h(
      "header",
      { className: "album-mode-header" },
      h("h1", null, "Album Mode"),
      h(
        "nav",
        {
          className: "album-mode-header-actions",
          "aria-label": "Album Mode navigation",
        },
        session &&
          !listening &&
          h(
            "button",
            {
              ref: nowListening,
              type: "button",
              className: "album-mode-action",
              disabled: !!starting,
              onClick: () => navigate("listening"),
            },
            `${complete ? "View album" : "Now listening"} · ${session.album.name}`,
          ),
        h(
          "button",
          {
            ref: exitButton,
            type: "button",
            className: "album-mode-exit",
            onClick: exitImmersion,
          },
          "Exit Album Mode",
        ),
      ),
    ),
    h(
      "main",
      {
        ref: mainView,
        className: `album-mode${listening ? " album-mode-focused" : ""}`,
        tabIndex: -1,
      },
      layoutUnavailable &&
        h(
          "p",
          { role: "status" },
          "Immersive layout is unavailable in this Spotify version. Native controls remain available.",
        ),
      playbackError && h("p", { role: "alert" }, playbackError),
      album &&
        h(
          "div",
          { className: "album-mode-listening-layout", hidden: !listening },
          h(
            "div",
            { className: "album-mode-listening-main" },
            h(
              "nav",
              {
                className: "album-mode-listening-nav",
                "aria-label": "Listening navigation",
              },
              h(
                "button",
                {
                  type: "button",
                  className: "album-mode-action",
                  disabled: !!starting,
                  onClick: () => navigate("home"),
                },
                "← Back to albums",
              ),
              h("span", null, "NOW LISTENING"),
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
                h(
                  "p",
                  { className: "album-mode-label", role: "status" },
                  complete
                    ? "Album ended"
                    : !ready || session.status === "starting"
                      ? "Starting album…"
                      : session.status === "stopping"
                        ? "Stopping playback…"
                        : session.status === "error"
                          ? "Playback needs attention"
                          : session.status === "interrupted"
                            ? "Session stopped before completion"
                            : "Listening session",
                ),
                h(
                  "h2",
                  {
                    ref: (element) => {
                      heading.current = element;
                      focusHeading.current = element;
                    },
                    tabIndex: -1,
                  },
                  album.name,
                ),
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
                    .map((a) => a.profile?.name)
                    .join(", "),
                ),
                complete &&
                  h(
                    "p",
                    { className: "album-mode-silence" },
                    "Nothing is playing. Take your time.",
                  ),
                ready &&
                  session.status === "error" &&
                  h(
                    "button",
                    {
                      type: "button",
                      className: "album-mode-action",
                      onClick: () => AlbumModeRuntime.controller.retryStop(),
                    },
                    "Stop playback",
                  ),
              ),
            ),
            ready
              ? h(AlbumTrackList, { session })
              : h(
                  "p",
                  { role: "status", className: "album-mode-preparing" },
                  "Preparing your album…",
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
              ? h(AlbumRecommendations, {
                  key: album.uri,
                  album: session.album,
                  onPlay: playAlbum,
                  starting,
                })
              : h("p", { role: "status" }, "Finding your next records…"),
          ),
        ),
      h(
        "div",
        { hidden: listening },
        h(AlbumHome, {
          onPlay: playAlbum,
          starting,
          currentAlbum: session?.album,
          currentAlbumLabel: complete ? "Last listened" : "Now listening",
          active: !listening,
        }),
      ),
      h(
        "p",
        { className: "album-mode-footer" },
        "Algorithms suggest. Listeners decide.",
      ),
    ),
    h(AlbumPlaybackBar, { session }),
  );
  return h(
    React.Fragment,
    null,
    h(
      "div",
      { ref: mount, className: "album-mode-mount" },
      portal ? null : content,
    ),
    portal && Spicetify.ReactDOM.createPortal(content, portal),
  );
}
