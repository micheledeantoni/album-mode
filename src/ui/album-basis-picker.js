function AlbumBasisPicker({
  basis,
  recent = [],
  suggested = [],
  currentAlbum,
  currentAlbumLabel = "Now listening",
  active = true,
  onChoose,
}) {
  const React = Spicetify.React,
    h = React.createElement;
  const [open, setOpen] = React.useState(false);
  const [position, setPosition] = React.useState({ above: false, height: 440 });
  const root = React.useRef(null),
    trigger = React.useRef(null),
    dialog = React.useRef(null);
  const id = React.useId();
  const seen = new Set();
  const groups = [
    [currentAlbumLabel, currentAlbum ? [currentAlbum] : []],
    ["Recently played", recent],
    ["Selected for you", suggested],
  ]
    .map(([label, albums]) => ({
      label,
      albums: albums.filter(
        (album) => album?.uri && !seen.has(album.uri) && seen.add(album.uri),
      ),
    }))
    .filter((group) => group.albums.length);
  const artists = (album) =>
    AlbumModeCatalog.artists(album)
      .map((artist) => artist.profile?.name)
      .filter(Boolean)
      .join(", ") || "Unknown artist";
  function close(restoreFocus = true) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }
  React.useEffect(() => {
    if (!active) setOpen(false);
  }, [active]);
  React.useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const row = root.current?.getBoundingClientRect();
      if (!row) return;
      const viewport = root.current
        .closest(".album-mode")
        ?.getBoundingClientRect();
      const top = viewport?.height ? Math.max(0, viewport.top) : 0;
      const bottom = viewport?.height
        ? Math.min(window.innerHeight, viewport.bottom)
        : window.innerHeight;
      const below = bottom - row.bottom - 12,
        above = row.top - top - 12;
      const next = {
        above: below < 240 && above > below,
        height: Math.max(
          120,
          Math.min(440, below < 240 && above > below ? above : below),
        ),
      };
      setPosition((previous) =>
        previous.above === next.above && previous.height === next.height
          ? previous
          : next,
      );
      return next;
    }
    const placement = place();
    const selected =
      dialog.current?.querySelector('[aria-pressed="true"]') ??
      dialog.current?.querySelector(".album-mode-basis-option") ??
      dialog.current?.querySelector("button");
    selected?.focus({ preventScroll: true });
    if (dialog.current && selected)
      dialog.current.scrollTop = Math.max(
        0,
        selected.offsetTop - (placement?.height ?? 440) / 2,
      );
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    const outside = (event) => {
      if (!root.current?.contains(event.target)) close(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  function cover(album) {
    return album?.coverArt?.sources?.[0]?.url
      ? h("img", { src: album.coverArt.sources[0].url, alt: "" })
      : h("span", {
          className: "album-mode-basis-no-cover",
          "aria-hidden": true,
        });
  }
  return h(
    "div",
    { ref: root, className: "album-mode-basis" },
    h(
      "div",
      { className: "album-mode-basis-source" },
      h("span", { className: "album-mode-basis-label" }, "Based on"),
      basis && cover(basis),
      h(
        "div",
        { className: "album-mode-basis-info" },
        h("strong", null, basis?.name ?? "Choose an album"),
        basis && h("span", null, artists(basis)),
      ),
      h(
        "button",
        {
          ref: trigger,
          type: "button",
          className: "album-mode-action",
          disabled: !groups.length,
          "aria-label": "Change recommendation basis",
          "aria-haspopup": "dialog",
          "aria-expanded": open,
          "aria-controls": id,
          onClick: () => setOpen((value) => !value),
        },
        "Change",
      ),
    ),
    open &&
      active &&
      h(
        "div",
        {
          ref: dialog,
          id,
          role: "dialog",
          "aria-labelledby": `${id}-title`,
          className: `album-mode-basis-dialog${position.above ? " is-above" : ""}`,
          style: { maxHeight: `${position.height}px` },
          onKeyDown: (event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close();
            }
          },
        },
        h(
          "div",
          { className: "album-mode-basis-heading" },
          h("h3", { id: `${id}-title` }, "Choose a basis"),
          h(
            "button",
            {
              type: "button",
              className: "album-mode-basis-close",
              "aria-label": "Close basis picker",
              onClick: () => close(),
            },
            "×",
          ),
        ),
        groups.map((group) =>
          h(
            "section",
            { key: group.label, "aria-label": group.label },
            h("h4", null, group.label),
            h(
              "ul",
              null,
              group.albums.map((album) =>
                h(
                  "li",
                  { key: album.uri },
                  h(
                    "button",
                    {
                      type: "button",
                      className: "album-mode-basis-option",
                      "aria-label": `Use ${album.name} by ${artists(album)} as recommendation basis`,
                      "aria-pressed": album.uri === basis?.uri,
                      onClick: () => {
                        onChoose(album);
                        close();
                      },
                    },
                    cover(album),
                    h(
                      "span",
                      { className: "album-mode-basis-info" },
                      h("strong", null, album.name),
                      h("span", null, artists(album)),
                    ),
                    album.uri === basis?.uri &&
                      h(
                        "span",
                        {
                          className: "album-mode-basis-check",
                          "aria-hidden": true,
                        },
                        "✓",
                      ),
                  ),
                ),
              ),
            ),
          ),
        ),
        h(
          "p",
          { className: "album-mode-basis-footer" },
          "Updates recommendations only.",
        ),
      ),
  );
}
