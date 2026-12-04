/* UI only. Discover the installed layout from its actual computed grid areas,
   rather than embedding Spotify's generated CSS classes. */
function mountAlbumImmersion(mount, exit, doc = document, view = window) {
  let pane = mount;
  const area = (element) =>
    view
      .getComputedStyle(element)
      .gridArea.split("/")
      .map((part) => part.trim());
  while (pane && pane !== doc.body && !area(pane).includes("main-view"))
    pane = pane.parentElement;
  if (!pane || pane === doc.body || !pane.parentElement) return null;
  const grid = pane.parentElement;
  if (view.getComputedStyle(grid).display !== "grid") return null;
  const regions = [...grid.children].filter(
    (element) =>
      element !== pane &&
      area(element).some((name) =>
        [
          "global-nav",
          "left-sidebar",
          "right-sidebar",
          "now-playing-bar",
          "top-banner",
        ].includes(name),
      ),
  );
  // Fail open on an unfamiliar shell. Never hide navigation without a verified route pane.
  if (
    !regions.some((element) => area(element).includes("global-nav")) ||
    !regions.some((element) => area(element).includes("now-playing-bar"))
  )
    return null;
  const host = doc.createElement("div");
  host.className = "album-mode-portal";
  const previousFocus = doc.activeElement;
  const altered = [pane, ...regions].map((element) => ({
    element,
    inert: element.inert,
    marked: element.classList.contains("album-mode-native-chrome"),
  }));
  const hadClass = doc.body.classList.contains("album-mode-immersive");
  doc.body.appendChild(host);
  altered.forEach(({ element }) => {
    element.classList.add("album-mode-native-chrome");
    element.inert = true;
  });
  doc.body.classList.add("album-mode-immersive");
  const escape = (event) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      exit();
    }
  };
  doc.addEventListener("keydown", escape);
  let active = true;
  return {
    host,
    release() {
      if (!active) return;
      active = false;
      doc.removeEventListener("keydown", escape);
      if (!hadClass) doc.body.classList.remove("album-mode-immersive");
      altered.forEach(({ element, inert, marked }) => {
        if (!marked) element.classList.remove("album-mode-native-chrome");
        element.inert = inert;
      });
      host.remove();
      if (
        previousFocus?.isConnected &&
        !previousFocus.closest?.(".album-mode-native-chrome")
      )
        previousFocus.focus?.();
    },
  };
}
