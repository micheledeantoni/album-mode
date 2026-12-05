/* A route-independent controller: navigating away does not abandon the boundary guard. */
function createAlbumSession(player, notify, clock = globalThis) {
  let session = null,
    saved = null,
    timer = null,
    poll = null,
    busy = false,
    disposed = false;
  let nativeEvents = null,
    correcting = false,
    restoreTask = Promise.resolve(),
    generation = 0;
  const native = player?.origin;
  const mode = (method, value) =>
    native?.[method] ? native[method](value) : player[method](value);
  const state = () => player.data;
  const events = ["songchange", "onplaypause", "onprogress"];
  const diagnosticEvents = [];
  const read = (fn) => {
    try {
      return fn();
    } catch (error) {
      return { unavailable: String(error) };
    }
  };
  const trackInfo = (item) =>
    item
      ? {
          uri: item.uri,
          uid: item.uid,
          provider: item.provider,
          albumUri: item.album?.uri ?? item.metadata?.album_uri,
        }
      : null;
  const playerInfo = (data) =>
    data
      ? {
          track: trackInfo(data.item),
          contextUri: data.context?.uri,
          contextMetadata: {
            disableAutoplay: data.context?.metadata?.["disable-autoplay"],
          },
          index: data.index,
          playbackId: data.playbackId,
          isPaused: data.isPaused,
          isBuffering: data.isBuffering,
          positionAsOfTimestamp: data.positionAsOfTimestamp,
          duration: data.duration,
          timestamp: data.timestamp,
          sleepTimer: data.sleepTimer,
        }
      : null;
  function snapshot() {
    const queue = read(() => native.getQueue());
    return {
      wrapper: playerInfo(state()),
      native: playerInfo(read(() => native.getState?.())),
      progressMs: read(() => player.getProgress()),
      durationMs: read(() => player.getDuration()),
      isPlaying: read(() => player.isPlaying()),
      queue: {
        current: trackInfo(queue?.current),
        queued: queue?.queued?.map(trackInfo),
        nextUp: queue?.nextUp?.map(trackInfo),
        unavailable: queue?.unavailable,
      },
    };
  }
  function log(event, details = {}) {
    if (globalThis.__ALBUM_MODE_DEBUG__ !== true) return;
    // Serialize now: DevTools otherwise displays mutable objects at their later values.
    const record = JSON.parse(
      JSON.stringify(
        {
          event,
          time: new Date().toISOString(),
          albumUri: session?.album.uri ?? null,
          trackUri: state()?.item?.uri ?? null,
          contextUri: state()?.context?.uri ?? null,
          status: session?.status ?? "idle",
          index: session?.index ?? null,
          finalIndex: session ? session.album.tracks.length - 1 : null,
          recognizedTrackUri: session?.album.tracks[session.index]?.uri ?? null,
          finalTrackUri: session?.album.tracks.at(-1)?.uri ?? null,
          finalDetected: !!session?.finalDetected,
          ...snapshot(),
          ...details,
        },
        (_, value) => (typeof value === "bigint" ? String(value) : value),
      ),
    );
    diagnosticEvents.push(record);
    if (diagnosticEvents.length > 400) diagnosticEvents.shift();
    console.info("[AlbumMode]", event, record);
  }
  // Read-only, bounded runtime evidence. No playback/settings commands are exposed here.
  globalThis.__albumModeDebug = {
    mark: (label) => log("diagnostic marker", { label: String(label) }),
    export: () =>
      JSON.stringify(
        {
          revision: "boundary-investigation-3",
          snapshot: snapshot(),
          nativeStopSupport: {
            canUseSleepTimer: read(
              () => native.getCapabilities?.().canUseSleepTimer,
            ),
            setSleepTimerAvailable: typeof native?.setSleepTimer === "function",
          },
          session: session && {
            status: session.status,
            index: session.index,
            finalDetected: !!session.finalDetected,
            end: session.end,
            albumUri: session.album.uri,
            tracks: session.album.tracks.map((track, index) => ({
              index,
              uri: track.uri,
              duration: track.duration,
            })),
          },
          events: diagnosticEvents,
        },
        (_, value) => (typeof value === "bigint" ? String(value) : value),
        2,
      ),
  };
  const settings = createAlbumSessionSettings(
    Spicetify.Platform?.SettingsAPI ?? Spicetify._platform?.getSettingsAPI?.(),
    log,
  );
  function publish() {
    log("session state change");
    notify(session ? { ...session } : null);
  }
  function clearTimer() {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  }
  function detach() {
    clearTimer();
    if (poll !== null) clock.clearInterval(poll);
    poll = null;
    events.forEach((event) => player.removeEventListener(event, check));
    if (nativeEvents) {
      nativeEvents.removeListener("update", onNativeUpdate);
      nativeEvents.removeListener("seek", onSeek);
      nativeEvents.removeListener("action", onAction);
      nativeEvents.removeListener("queue_action", onQueueAction);
      nativeEvents.removeListener("queue_update", checkQueue);
      nativeEvents = null;
    }
    settings.unsubscribe();
  }
  async function restore() {
    // Serialize with the next start. Retain failed snapshots for an explicit retry.
    const failures = [];
    try {
      await settings.restore();
    } catch (error) {
      failures.push(error.message);
    }
    if (saved) {
      try {
        await mode("setShuffle", saved.shuffle);
        await mode("setRepeat", saved.repeat);
        saved = null;
      } catch (error) {
        failures.push(AlbumModeCatalog.message(error));
      }
    }
    if (failures.length) throw Error(failures.join(" "));
  }
  function queueRestore() {
    restoreTask = restoreTask.catch(() => {}).then(restore);
    return restoreTask;
  }
  async function exit() {
    generation++;
    log("explicit session release");
    detach();
    try {
      await queueRestore();
      session = null;
      publish();
    } catch (error) {
      if (session) session.status = "error";
      publish();
      notify(session && { ...session }, error.message);
    }
  }
  async function pause(reason) {
    log("pause command execution", { reason });
    await native.pause();
    // Command acknowledgement can precede the player-state update.
    for (let attempt = 0; player.isPlaying() && attempt < 20; attempt++) {
      await new Promise((resolve) => clock.setTimeout(resolve, 50));
    }
    if (player.isPlaying())
      throw Error(
        "Playback has not stopped. Pause Spotify and retry Stop playback.",
      );
    log("pause confirmed", { reason });
  }
  async function finish(completed = false, reason = "unexpected transition") {
    if (
      !session ||
      !["listening", "complete", "interrupted", "error"].includes(
        session.status,
      )
    )
      return;
    const active = session;
    active.end = {
      reason,
      completed,
      recognizedIndex: active.index,
      finalDetected: !!active.finalDetected,
      observedTrackUri: state()?.item?.uri ?? null,
      time: new Date().toISOString(),
    };
    log("boundary detection", { reason, completed });
    active.status = "stopping";
    clearTimer();
    publish();
    try {
      await pause(reason);
      if (session !== active) return;
      // Pause is an acknowledgement, not an atomic end-of-audio guarantee. Keep
      // native preferences and event guards until the listener explicitly releases us.
      if (poll !== null) clock.clearInterval(poll);
      poll = null;
      active.status = completed ? "complete" : "interrupted";
      publish();
      check();
    } catch (error) {
      if (session !== active) return;
      active.status = "error";
      clearTimer();
      publish();
      // Keep prevention/settings in place on a failed pause. An explicit exit retries restoration.
      notify({ ...active }, AlbumModeCatalog.message(error));
    }
  }
  function onNativeUpdate(event) {
    log("native player update", { eventPlayer: playerInfo(event.data) });
    check(event);
  }
  function onSeek(event) {
    log("seek command", {
      direction: event.data?.direction,
      offsetInMs: event.data?.offsetInMs,
    });
  }
  function onAction(event) {
    const action = event.data;
    if (
      !session ||
      !["listening", "complete", "interrupted"].includes(session.status)
    )
      return;
    // This is a native play COMMAND, not a context-state change. Autoplay state updates never release us.
    if (
      action?.action === "play" ||
      (action?.action === "resume" && session.status !== "listening")
    ) {
      log("explicit play command", { requestedContext: action.context?.uri });
      detach();
      void exit();
    } else if (
      action?.action === "skipToNext" &&
      session.index === session.album.tracks.length - 1
    ) {
      event.preventDefault();
      void finish(true, "next command at final track");
    }
  }
  function onQueueAction(event) {
    if (session?.status !== "listening") return;
    if (["add", "insert", "reorder"].includes(event.data?.action)) {
      event.preventDefault();
      log("queued track insertion prevented", { action: event.data.action });
      notify(
        { ...session },
        "Leave Album Mode before adding tracks to Spotify's queue.",
      );
    }
  }
  function readQueue() {
    const queue = native.getQueue();
    if (!Array.isArray(queue?.queued))
      throw Error(
        "Spotify's queue is unavailable. Album Mode cannot safely start.",
      );
    return queue;
  }
  function checkQueue() {
    if (session?.status !== "listening") return;
    try {
      if (readQueue().queued.length) {
        log("unexpected queued tracks detected");
        void finish(false, "explicit queue changed during session");
      }
    } catch (error) {
      log("queue guard failed", { error: String(error) });
      void finish(false, "queue unavailable");
    }
  }
  function check(event) {
    if (!session) return;
    if (["complete", "interrupted"].includes(session.status)) {
      if (player.isPlaying()) {
        log("unsolicited playback after pause", {
          event: event?.type ?? "state check",
          end: session.end,
        });
        void finish(
          session.status === "complete",
          "playback resumed without an explicit choice",
        );
      }
      return;
    }
    if (session.status !== "listening") return;
    const data = state(),
      uri = data?.item?.uri;
    const active = session,
      tracks = active.album.tracks;
    if (active.lastUri !== uri || active.lastContext !== data?.context?.uri) {
      log("player transition", {
        previousTrackUri: active.lastUri,
        previousContext: active.lastContext,
        event: event?.type ?? "poll",
      });
      active.lastUri = uri;
      active.lastContext = data?.context?.uri;
    }
    // Use the finite sequence, not artist identity or context URI, as the boundary authority.
    const taggedIndex = /^album-mode:(\d+)$/.exec(data?.item?.uid ?? "");
    let index = taggedIndex ? Number(taggedIndex[1]) : data?.index?.itemIndex;
    const hasIndex = Number.isInteger(index) && tracks[index]?.uri === uri;
    if (!hasIndex) {
      index =
        tracks[active.index]?.uri === uri
          ? active.index
          : tracks[active.index + 1]?.uri === uri
            ? active.index + 1
            : -1;
    }
    if (!active.started) {
      const ambiguous =
        !hasIndex && tracks.filter((track) => track.uri === uri).length > 1;
      if (
        index !== active.index ||
        (active.previousPlaybackId &&
          active.previousPlaybackId === data?.playbackId) ||
        ambiguous ||
        data?.context?.uri !== active.album.uri
      ) {
        if (Date.now() > active.deadline)
          void finish(false, "selected track acknowledgement timed out");
        return;
      }
      active.started = true;
      log("starting track confirmed", { startIndex: active.index });
    }
    const playbackChanged =
      active.playbackId &&
      data?.playbackId &&
      active.playbackId !== data.playbackId;
    const repeatedFinal =
      active.index === tracks.length - 1 &&
      playbackChanged &&
      index === active.index;
    if (
      index < 0 ||
      repeatedFinal ||
      (index !== active.index && index !== active.index + 1)
    ) {
      log("unexpected track transition", {
        expectedTrackUri: tracks[active.index + 1]?.uri ?? null,
        finalTrackUri: tracks.at(-1).uri,
        provider: data?.item?.provider,
        resolvedIndex: index,
        previousPlaybackId: active.playbackId,
        playbackChanged,
        repeatedFinal,
      });
      void finish(
        active.index === tracks.length - 1,
        "track outside selected album sequence",
      );
      return;
    }
    if (data?.context?.uri && data.context.uri !== active.album.uri) {
      log("unexpected context change", { selectedAlbumUri: active.album.uri });
      void finish(
        active.index === tracks.length - 1,
        "context changed without a play command",
      );
      return;
    }
    if (index !== active.index) {
      active.index = index;
      log("album sequence advanced");
    }
    active.playbackId = data?.playbackId;
    if (
      !correcting &&
      (player.getShuffle() || player.getRepeat() !== 0 || data.smartShuffle)
    ) {
      correcting = true;
      Promise.resolve()
        .then(async () => {
          await mode("setShuffle", false);
          if (session !== active || active.status !== "listening") return;
          await mode("setRepeat", 0);
        })
        .catch((error) => {
          log("mode correction failed", { error: String(error) });
          void finish(false, "shuffle/repeat could not be disabled");
        })
        .finally(() => {
          correcting = false;
        });
    }
    checkQueue();
    if (active.status !== "listening") return;
    clearTimer();
    if (index !== tracks.length - 1) return;
    const duration = player.getDuration(),
      progress = player.getProgress();
    if (!active.finalDetected) {
      active.finalDetected = true;
      log("final track detection", {
        finalTrackUri: tracks.at(-1).uri,
        duration,
        progress,
      });
    }
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      !Number.isFinite(progress)
    ) {
      void finish(false, "final track timing unavailable");
      return;
    }
    if (data?.isBuffering) return;
    if (progress >= duration) {
      void finish(true, "final track duration reached");
      return;
    }
    // Native end may reset final-track position to zero while retaining that track selected.
    if (
      !player.isPlaying() &&
      progress === 0 &&
      active.remaining <= 500 &&
      active.wasPlaying
    ) {
      void finish(true, "native end reset final-track position");
      return;
    }
    active.remaining = duration - progress;
    active.wasPlaying = player.isPlaying();
    if (!player.isPlaying()) return;
    // Backup only: autoplay and overlap have already been disabled before play.
    // Never discard this deadline because the context/track changed: check() must enforce the sequence.
    timer = clock.setTimeout(
      () => {
        timer = null;
        check();
      },
      Math.max(10, duration - progress),
    );
  }
  async function start(album, startIndex = 0) {
    if (busy || disposed) return;
    if (!Number.isInteger(startIndex) || startIndex < 0)
      throw Error("Choose an available track from this album.");
    if (["stopping", "error"].includes(session?.status))
      throw Error(
        "Stop playback or leave Album Mode before starting another session.",
      );
    if (
      ["play", "pause", "getQueue", "getEvents"].some(
        (method) => typeof native?.[method] !== "function",
      )
    ) {
      throw Error(
        "Spotify's native session controls are unavailable. Album Mode cannot safely start.",
      );
    }
    busy = true;
    const previous = session,
      operation = ++generation;
    let playAttempted = false;
    try {
      await restoreTask;
      const details = await AlbumModeCatalog.album(album.uri);
      if (disposed || generation !== operation) return;
      await restoreTask;
      if (disposed || generation !== operation) return;
      if (startIndex >= details.tracks.length)
        throw Error("Choose an available track from this album.");
      const requestedTrack = album.tracks?.[startIndex]?.uri;
      if (requestedTrack && requestedTrack !== details.tracks[startIndex].uri)
        throw Error(
          "The album track list has changed. Reopen the album and try again.",
        );
      // Do not delete/rebuild the listener's queue: preserving entries and UIDs is safer than lossy restoration.
      if (readQueue().queued.length)
        throw Error(
          "Clear Spotify's explicit queue before starting Album Mode. Your queued tracks have been preserved.",
        );
      const emitter = native.getEvents();
      if (!emitter?.addListener || !emitter?.removeListener)
        throw Error("Spotify's playback events are unavailable.");
      detach();
      saved ??= { shuffle: player.getShuffle(), repeat: player.getRepeat() };
      session = {
        album: details,
        status: "starting",
        index: startIndex,
        started: false,
        deadline: Date.now() + 10000,
      };
      publish();
      await settings.protect((name) => {
        if (session?.status === "starting") session.unsafeSetting = name;
        if (
          ["listening", "complete", "interrupted"].includes(session?.status)
        ) {
          void settings.disable(name).catch((error) =>
            log("setting protection failed", {
              setting: name,
              error: String(error),
            }),
          );
          void finish(
            session.status === "complete",
            `${name} was enabled during session`,
          );
        }
      });
      await mode("setShuffle", false);
      await mode("setRepeat", 0);
      if (disposed) {
        await exit();
        return;
      }
      const context = {
        uri: details.uri,
        metadata: { "disable-autoplay": "true" },
        pages: [
          {
            items: details.tracks.map((track, index) => ({
              uri: track.uri,
              uid: `album-mode:${index}`,
            })),
          },
        ],
      };
      await settings.verify();
      if (session.unsafeSetting)
        throw Error("Playback settings changed while Album Mode was starting.");
      log("native playback preparation", {
        contextMetadata: context.metadata,
        trackCount: details.tracks.length,
        startIndex,
        startTrackUri: details.tracks[startIndex].uri,
        finalTrackUri: details.tracks.at(-1).uri,
      });
      session.previousPlaybackId = state()?.playbackId;
      playAttempted = true;
      await native.play(
        context,
        { featureIdentifier: "album_mode" },
        {
          skipTo: { index: startIndex },
          seekTo: 0,
          shuffle: false,
          repeat: 0,
          alwaysPlaySomething: false,
        },
      );
      if (session.unsafeSetting)
        throw Error("Playback settings changed while Album Mode was starting.");
      if (disposed) {
        await pause("disposed during startup");
        await exit();
        return;
      }
      session.status = "listening";
      session.deadline = Date.now() + 10000;
      events.forEach((event) => player.addEventListener(event, check));
      nativeEvents = emitter;
      emitter.addListener("update", onNativeUpdate);
      emitter.addListener("seek", onSeek);
      emitter.addListener("action", onAction);
      emitter.addListener("queue_action", onQueueAction);
      emitter.addListener("queue_update", checkQueue);
      poll = clock.setInterval(check, 250);
      publish();
      check();
    } catch (error) {
      log("session start failed", {
        error: String(error),
        requestedAlbumUri: album.uri,
      });
      if (session !== previous) {
        if (playAttempted || previous?.status === "listening") {
          try {
            await pause("startup failed");
          } catch (pauseError) {
            log("startup pause failed", { error: String(pauseError) });
            session.status = "error";
            publish();
            notify({ ...session }, pauseError.message);
            throw pauseError; // Do not re-enable autoplay while a failed start might still be playing.
          }
        }
        detach();
        try {
          await queueRestore();
          session = null;
          publish();
        } catch (restoreError) {
          session.status = "error";
          publish();
          notify({ ...session }, restoreError.message);
        }
      }
      throw error;
    } finally {
      busy = false;
    }
  }
  return {
    start,
    exit,
    retryStop: () => finish(false, "manual stop retry"),
    dispose: async () => {
      disposed = true;
      await exit();
    },
    get current() {
      return session;
    },
  };
}
