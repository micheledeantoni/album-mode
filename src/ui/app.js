function AlbumMode() {
  const React = Spicetify.React,
    h = React.createElement;
  const [playbackError, setPlaybackError] = React.useState(null);
  const [starting, setStarting] = React.useState(null),
    [session, setSession] = React.useState(null);
  const [openedAlbum, setOpenedAlbum] = React.useState(null),
    [details, setDetails] = React.useState(null),
    [detailsReload, setDetailsReload] = React.useState(0);
  const [autoStart, setAutoStart] = React.useState(false);
  const [view, setView] = React.useState("listening");
  const scrollPositions = React.useRef({ home: 0, listening: 0 }),
    previousAlbum = React.useRef(null),
    nowListening = React.useRef(null);
  const mainView = React.useRef(null),
    heading = React.useRef(null);
  const pending = React.useRef(false),
    mounted = React.useRef(true);
  const sessionRef = React.useRef(null),
    exitRequested = React.useRef(false);
  const mount = React.useRef(null),
    immersion = React.useRef(null),
    exitButton = React.useRef(null);
  const [immersive, setImmersive] = React.useState(true),
    [portal, setPortal] = React.useState(null);
  const [layoutUnavailable, setLayoutUnavailable] = React.useState(false);
  const exitImmersion = React.useCallback(() => {
    immersion.current?.release();
    immersion.current = null;
    setPortal(null);
    setImmersive(false);
    setView("home");
    setOpenedAlbum(null);
    setAutoStart(false);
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
    if (!openedAlbum || !immersive) return;
    let active = true;
    const uri = openedAlbum.uri;
    setDetails(null);
    const current = sessionRef.current?.album;
    if (current?.uri === uri) {
      setDetails({ uri, album: current });
      return;
    }
    AlbumModeCatalog.album(uri, { forPlayback: false })
      .then((album) => active && setDetails({ uri, album }))
      .catch(
        (error) =>
          active && setDetails({ uri, error: AlbumModeCatalog.message(error) }),
      );
    return () => {
      active = false;
    };
  }, [openedAlbum?.uri, detailsReload, immersive]);

  const listening = view === "listening" && !!session;
  const inspecting = view === "details" && !!openedAlbum;
  const focused = listening || inspecting;
  const matchingSession =
    !!session && !!openedAlbum && session.album.uri === openedAlbum.uri;
  const detailResult = matchingSession
    ? { uri: openedAlbum.uri, album: session.album }
    : details?.uri === openedAlbum?.uri
      ? details
      : null;
  const album = inspecting
    ? (detailResult?.album ?? openedAlbum)
    : session?.album;
  const complete = session?.status === "complete";
  const viewKey = inspecting
    ? `details:${openedAlbum.uri}`
    : listening
      ? "listening"
      : "home";

  function navigate(nextView) {
    scrollPositions.current[viewKey] = mainView.current?.scrollTop ?? 0;
    setAutoStart(false);
    setView(nextView);
  }
  function openAlbum(album) {
    if (pending.current) return;
    scrollPositions.current[viewKey] = mainView.current?.scrollTop ?? 0;
    setAutoStart(playerIsIdle());
    setOpenedAlbum(album);
    setView("details");
  }
  function playerIsIdle() {
    try {
      const player = Spicetify.Player;
      const state =
        player?.origin?.getState?.() ?? player?.origin?._state ?? player?.data;
      // Spotify restores paused tracks with isBuffering still true until playback starts.
      if (state?.isPaused === true) return true;
      if (state?.isBuffering) return false;
      // Spicetify's isPlaying() only negates isPaused, even when no item is loaded.
      if (state && !state.item) return true;
      if (typeof state?.isPaused === "boolean") return state.isPaused;
      return player?.isPlaying?.() === false;
    } catch (_) {
      // Unknown player state should leave playback alone.
      return false;
    }
  }
  async function resumeAlbum() {
    if (pending.current) return;
    pending.current = true;
    setStarting(openedAlbum.uri);
    setPlaybackError(null);
    try {
      const player = Spicetify.Player;
      await (player.origin?.resume ? player.origin.resume() : player.play());
      if (mounted.current && !exitRequested.current) navigate("listening");
    } catch (error) {
      if (mounted.current) setPlaybackError(AlbumModeCatalog.message(error));
    } finally {
      pending.current = false;
      if (exitRequested.current) void AlbumModeRuntime.controller.exit();
      if (mounted.current) setStarting(null);
    }
  }
  React.useEffect(() => {
    if (!autoStart || !inspecting || !detailResult) return;
    // Consume this opening once; a later pause, completion or Retry must not trigger music.
    setAutoStart(false);
    if (!albumAvailableForPlayback(detailResult.album) || !playerIsIdle())
      return;
    const current = sessionRef.current;
    if (["starting", "stopping", "error"].includes(current?.status)) return;
    if (
      current?.status === "listening" &&
      current.album.uri === openedAlbum.uri &&
      albumPlaybackView(Spicetify.Player, current).index !== null
    )
      void resumeAlbum();
    else void playAlbum(detailResult.album);
  }, [autoStart, inspecting, detailResult, openedAlbum]);
  async function playAlbum(album) {
    if (pending.current) return;
    pending.current = true;
    setStarting(album.uri);
    setPlaybackError(null);
    try {
      await AlbumModeRuntime.controller.start(album);
      if (
        mounted.current &&
        !exitRequested.current &&
        sessionRef.current?.album.uri === album.uri
      )
        navigate("listening");
    } catch (error) {
      if (mounted.current) setPlaybackError(AlbumModeCatalog.message(error));
    } finally {
      pending.current = false;
      if (exitRequested.current) void AlbumModeRuntime.controller.exit();
      if (mounted.current) setStarting(null);
    }
  }
  React.useEffect(() => {
    if (complete && listening) heading.current?.focus({ preventScroll: true });
  }, [complete, listening]);
  React.useLayoutEffect(() => {
    if (previousAlbum.current !== session?.album.uri) {
      scrollPositions.current.listening = 0;
      previousAlbum.current = session?.album.uri;
    }
    if (mainView.current)
      mainView.current.scrollTop = scrollPositions.current[viewKey] ?? 0;
    if (focused) heading.current?.focus({ preventScroll: true });
    else nowListening.current?.focus({ preventScroll: true });
  }, [viewKey, session?.album.uri, focused]);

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
        className: `album-mode${focused ? " album-mode-focused" : ""}`,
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
        h(AlbumRecordView, {
          album,
          session,
          inspecting,
          details: detailResult,
          hidden: !focused,
          starting,
          heading,
          onHome: () => navigate("home"),
          onListen: () => navigate("listening"),
          onOpen: openAlbum,
          onPlay: playAlbum,
          onRetryDetails: () => setDetailsReload((value) => value + 1),
          onRetryStop: () => AlbumModeRuntime.controller.retryStop(),
        }),
      h(
        "div",
        { hidden: focused },
        h(AlbumHome, { onOpen: openAlbum, starting }),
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
