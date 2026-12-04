const AlbumModeRuntime = (() => {
  let controller,
    current = null,
    error = null;
  const subscribers = new Set();
  const emit = (value, problem = null) => {
    current = value;
    error = problem;
    subscribers.forEach((fn) => fn({ current, error }));
  };
  return {
    get controller() {
      return (controller ??= createAlbumSession(Spicetify.Player, emit));
    },
    subscribe(fn) {
      subscribers.add(fn);
      fn({ current, error });
      return () => subscribers.delete(fn);
    },
  };
})();
