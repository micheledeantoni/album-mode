function AlbumSaveButton({ album }) {
  const React = Spicetify.React,
    h = React.createElement;
  const [state, setState] = React.useState({
    saved: null,
    busy: "checking",
    error: null,
  });
  const mounted = React.useRef(false),
    pending = React.useRef(false),
    request = React.useRef(0);
  const saved = React.useRef(null);
  const uri = album.uri;
  async function check() {
    if (pending.current) return;
    const version = ++request.current;
    setState((previous) => ({ ...previous, busy: "checking", error: null }));
    try {
      const current = await AlbumModeLibrary.contains(uri);
      if (!mounted.current || version !== request.current) return;
      saved.current = current;
      setState({ saved: current, busy: null, error: null });
    } catch (error) {
      if (mounted.current && version === request.current)
        setState((previous) => ({
          ...previous,
          busy: null,
          error: `Could not check this album in Your Library. ${AlbumModeCatalog.message(error)}`,
        }));
    }
  }
  React.useEffect(() => {
    mounted.current = true;
    const unsubscribe = AlbumModeLibrary.subscribe(uri, (value) => {
      if (!mounted.current || pending.current) return;
      ++request.current;
      saved.current = value;
      setState({ saved: value, busy: null, error: null });
    });
    const refresh = () => {
      void check();
    };
    const visible = () => {
      if (!document.hidden) refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visible);
    void check();
    return () => {
      mounted.current = false;
      ++request.current;
      unsubscribe();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [uri]);
  async function toggle() {
    if (pending.current || saved.current === null) return;
    pending.current = true;
    ++request.current;
    const previous = saved.current,
      next = !previous;
    setState({
      saved: previous,
      busy: next ? "saving" : "removing",
      error: null,
    });
    try {
      await AlbumModeLibrary.setSaved(uri, next);
      if (!mounted.current) return;
      saved.current = next;
      setState({ saved: next, busy: null, error: null });
    } catch (error) {
      if (mounted.current)
        setState({
          saved: previous,
          busy: null,
          error: `Could not ${next ? "save" : "remove"} this album. ${AlbumModeCatalog.message(error)}`,
        });
    } finally {
      pending.current = false;
    }
  }
  const label =
    state.busy === "checking"
      ? "Checking library…"
      : state.busy === "saving"
        ? "Saving…"
        : state.busy === "removing"
          ? "Removing…"
          : "Retry library check";
  const action = state.saved
    ? "Remove from Your Library"
    : "Save to Your Library";
  const description = state.busy || state.saved === null ? label : action;
  const Button = Spicetify.ReactComponent?.ButtonTertiary;
  const Tooltip = Spicetify.ReactComponent?.TooltipWrapper;
  // Spotify's album library icons, 24px variants (client 1.3.12.2781).
  const paths = state.saved
    ? [
        "M1 12C1 5.925 5.925 1 12 1s11 4.925 11 11-4.925 11-11 11S1 18.075 1 12m16.398-2.38a1 1 0 0 0-1.414-1.413l-6.011 6.01-1.894-1.893a1 1 0 0 0-1.414 1.414l3.308 3.308z",
      ]
    : [
        "M11.999 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m-11 9c0-6.075 4.925-11 11-11s11 4.925 11 11-4.925 11-11 11-11-4.925-11-11",
        "M17.999 12a1 1 0 0 1-1 1h-4v4a1 1 0 1 1-2 0v-4h-4a1 1 0 1 1 0-2h4V7a1 1 0 1 1 2 0v4h4a1 1 0 0 1 1 1",
      ];
  const Icon = () =>
    h(
      "svg",
      {
        className: "album-mode-library-icon",
        width: 32,
        height: 32,
        viewBox: "0 0 24 24",
        "aria-hidden": true,
        focusable: false,
      },
      paths.map((d, index) => h("path", { key: index, d })),
    );
  const button = h(
    Button ?? "button",
    {
      type: "button",
      className: "album-mode-save-album",
      ...(Button
        ? {
            iconOnly: Icon,
            size: "large",
            condensed: true,
            semanticColor: state.saved ? "textBrightAccent" : "textSubdued",
          }
        : {}),
      disabled: !!state.busy,
      "aria-pressed": state.saved === null ? undefined : state.saved,
      "aria-busy": !!state.busy,
      "aria-label": description,
      title: Tooltip ? undefined : description,
      onClick: state.saved === null ? check : toggle,
    },
    Button ? null : h(Icon),
  );
  return h(
    "div",
    { className: "album-mode-library" },
    Tooltip
      ? h(Tooltip, { label: description, placement: "top" }, button)
      : button,
    state.error &&
      h(
        "p",
        { role: "alert", className: "album-mode-library-error" },
        state.error,
      ),
  );
}
