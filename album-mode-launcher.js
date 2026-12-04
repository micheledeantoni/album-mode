/* Loaded globally by Spicetify so Album Mode is reachable from native Spotify. */
(function albumModeLauncher() {
    if (!globalThis.Spicetify?.Topbar?.Button || !Spicetify.Platform?.History?.push) {
        setTimeout(albumModeLauncher, 300);
        return;
    }
    if (globalThis.__albumModeLauncher) return;
    const icon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="6" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>';
    const button = new Spicetify.Topbar.Button('Open Album Mode', icon,
        () => Spicetify.Platform.History.push('/album-mode'), false, true);
    // Use the wrapper's actual button; no generated Spotify class selectors.
    button.button?.setAttribute('title', 'Open Album Mode');
    globalThis.__albumModeLauncher = button;
})();
