/* Loaded globally by Spicetify so Album Mode is reachable from native Spotify. */
(function albumModeLauncher() {
  if (
    !globalThis.Spicetify?.Topbar?.Button ||
    !Spicetify.Platform?.History?.push
  ) {
    setTimeout(albumModeLauncher, 300);
    return;
  }
  let button = globalThis.__albumModeLauncher;
  if (!button) {
    const icon =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="6" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>';
    button = new Spicetify.Topbar.Button(
      "Open Album Mode",
      icon,
      () => Spicetify.Platform.History.push("/album-mode"),
      false,
      true,
    );
    button.button?.setAttribute("title", "Open Album Mode");
    globalThis.__albumModeLauncher = button;
  }
  // The GUI installer adds a fresh, data-only request before this source. Wait for
  // real Spotify chrome, rather than racing an OS deep link against client startup.
  const request = globalThis.__albumModeOpenRequest;
  const storage = Spicetify.LocalStorage;
  if (typeof request !== "string" || !storage?.get || !storage?.set) return;
  const key = "album-mode:last-open-request";
  if (
    storage.get(key) === request ||
    globalThis.__albumModePendingRequest === request
  )
    return;
  globalThis.__albumModePendingRequest = request;
  let ticks = 0,
    attempts = 0;
  function openWhenReady() {
    if (
      globalThis.__albumModeOpenRequest !== request ||
      storage.get(key) === request
    )
      return;
    if (globalThis.__albumModeViewReady) {
      storage.set(key, request);
      return;
    }
    if (++ticks > 240) {
      Spicetify.showNotification?.(
        "Album Mode is installed. Use the record icon to open it.",
      );
      globalThis.__albumModePendingRequest = null;
      return;
    }
    const history = Spicetify.Platform.History;
    if (
      button.element?.isConnected &&
      attempts < 3 &&
      (attempts === 0 ||
        (ticks % 8 === 0 &&
          !history.location?.pathname?.startsWith("/album-mode")))
    ) {
      try {
        history.push("/album-mode");
        attempts++;
      } catch (_) {
        /* Wait for native navigation. */
      }
    }
    setTimeout(openWhenReady, 250);
  }
  openWhenReady();
})();
