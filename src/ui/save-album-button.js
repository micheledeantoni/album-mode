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
          : state.saved === null
            ? "Retry library check"
            : state.saved
              ? "Saved"
              : "Save album";
  const action = state.saved
    ? "Remove album from Your Library"
    : "Save album to Your Library";
  return h(
    "div",
    { className: "album-mode-library" },
    h(
      "button",
      {
        type: "button",
        className: "album-mode-action album-mode-save-album",
        disabled: !!state.busy,
        "aria-pressed": state.saved === null ? undefined : state.saved,
        "aria-busy": !!state.busy,
        "aria-label": state.busy || state.saved === null ? label : action,
        title: state.saved === null ? undefined : action,
        onClick: state.saved === null ? check : toggle,
      },
      label,
    ),
    state.error &&
      h(
        "p",
        { role: "alert", className: "album-mode-library-error" },
        state.error,
      ),
  );
}
