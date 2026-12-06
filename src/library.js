const AlbumModeLibrary = (() => {
  function albumUri(uri) {
    if (!/^spotify:album:[a-zA-Z0-9]+$/.test(uri ?? ""))
      throw Error("Album information is unavailable.");
  }
  function api() {
    const library = Spicetify.Platform?.LibraryAPI;
    if (!library)
      throw Error("Album saving is unavailable in this Spotify version.");
    return library;
  }
  async function contains(uri) {
    albumUri(uri);
    const library = api();
    if (typeof library.contains !== "function")
      throw Error("Saved albums are unavailable in this Spotify version.");
    const result = await library.contains(uri);
    if (
      !Array.isArray(result) ||
      result.length !== 1 ||
      typeof result[0] !== "boolean"
    )
      throw Error("Spotify could not confirm whether this album is saved.");
    return result[0];
  }
  async function setSaved(uri, saved) {
    albumUri(uri);
    if (typeof saved !== "boolean")
      throw Error("Choose whether to save this album.");
    const library = api();
    const method = saved ? "add" : "remove";
    if (typeof library[method] !== "function")
      throw Error("Album saving is unavailable in this Spotify version.");
    await library[method]({ uris: [uri] });
  }
  function subscribe(uri, onChange) {
    albumUri(uri);
    // Native LibraryAPI contract inspected in Spotify 1.3.12.2781, 2026-12-06.
    // Older clients can still refresh when the view regains focus.
    try {
      const events = api().getEvents?.();
      if (
        typeof events?.addListener !== "function" ||
        typeof events?.removeListener !== "function"
      )
        return () => {};
      const options = { uri };
      const listener = ({ data } = {}) => {
        if (data?.uri === uri && typeof data.isInLibrary === "boolean")
          onChange(data.isInLibrary);
      };
      const unsubscribe = events.addListener("update_item", listener, options);
      return typeof unsubscribe === "function"
        ? unsubscribe
        : () => events.removeListener("update_item", listener, options);
    } catch (_) {
      return () => {};
    }
  }
  return { contains, setSaved, subscribe };
})();
