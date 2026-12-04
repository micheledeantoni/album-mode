/* Native SettingsAPI, as used by Spotify's desktop settings page. */
function createAlbumSessionSettings(api, log) {
  const entries = [
    ["autoplay", api?.autoPlay],
    ["crossfade", api?.playback?.audioCrossfade],
    ["automix", api?.playback?.autoMix],
  ];
  const snapshots = new Map(),
    subscriptions = [];
  function unsubscribe() {
    subscriptions.splice(0).forEach((cancel) => cancel());
  }
  async function protect(onUnsafe) {
    if (
      entries.some(([, setting]) =>
        ["getValue", "setValue", "subValue"].some(
          (method) => typeof setting?.[method] !== "function",
        ),
      )
    ) {
      throw Error(
        "Spotify's autoplay and transition settings are unavailable. Album Mode cannot safely start.",
      );
    }
    // Read every setting before the first write; an incomplete snapshot must not alter preferences.
    for (const [name, setting] of entries) {
      const value = await setting.getValue();
      if (typeof value !== "boolean")
        throw Error(`Could not read Spotify's ${name} setting.`);
      if (!snapshots.has(name))
        snapshots.set(name, { setting, value, changed: false });
    }
    for (const [name, setting] of entries) {
      const snapshot = snapshots.get(name);
      // Mark before sending: even a rejected command may have reached Spotify.
      snapshot.changed = true;
      if ((await setting.getValue()) !== false) await setting.setValue(false);
      if ((await setting.getValue()) !== false)
        throw Error(
          `Spotify did not disable ${name}. Playback has not started.`,
        );
      log("setting protected", {
        setting: name,
        original: snapshot.value,
        value: false,
      });
    }
    unsubscribe();
    for (const [name, setting] of entries) {
      subscriptions.push(
        setting.subValue((value) => {
          if (value !== false) {
            log("unsafe setting change", { setting: name, value });
            onUnsafe(name);
          }
        }),
      );
    }
  }
  async function restore() {
    unsubscribe();
    const failures = [];
    for (const [name, snapshot] of snapshots) {
      try {
        if (snapshot.changed) {
          await snapshot.setting.setValue(snapshot.value);
          if ((await snapshot.setting.getValue()) !== snapshot.value)
            throw Error("readback differs");
        }
        log("setting restored", { setting: name, value: snapshot.value });
        snapshots.delete(name);
      } catch (error) {
        failures.push(name);
        log("setting restoration failed", {
          setting: name,
          error: String(error),
        });
      }
    }
    if (failures.length)
      throw Error(
        `Could not restore Spotify settings: ${failures.join(", ")}. Use Leave Album Mode to retry.`,
      );
  }
  return {
    protect,
    restore,
    unsubscribe,
    async disable(name) {
      const snapshot = snapshots.get(name);
      if (!snapshot) return;
      await snapshot.setting.setValue(false);
      if ((await snapshot.setting.getValue()) !== false)
        throw Error(`Could not keep ${name} disabled.`);
      log("setting re-protected", { setting: name });
    },
    async verify() {
      for (const [name, setting] of entries) {
        if ((await setting.getValue()) !== false)
          throw Error(`Spotify enabled ${name} before playback could start.`);
      }
    },
  };
}
