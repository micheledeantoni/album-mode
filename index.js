/* Album Mode: no build step or external dependencies. */
const AlbumModeCatalog = (() => {
    const edition = /\b(remaster(?:ed)?|deluxe|anniversary|expanded|live|special edition)\b/i;
    const key = album => album.name?.toLowerCase().replace(/\s*[([][^)\]]*[)\]]/g, "").trim();
    const artists = album => album.artists?.items ?? [];
    const isAlbum = album => !!album?.uri && (album?.albumType ?? album?.type) === "ALBUM"
        && album.playability?.playable !== false;
    const date = album => {
        const d = album?.date;
        return d?.isoString?.slice(0, 10) ?? (d?.year ? `${d.year}-${String(d.month ?? 1).padStart(2, "0")}-${String(d.day ?? 1).padStart(2, "0")}` : album?.release_date ?? "");
    };
    function year(album) {
        const value = date(album);
        return /^(\d{4})(?:-|$)/.exec(value)?.[1] ?? "";
    }
    function chronological(items) {
        return [...items].sort((a, b) => (date(a) || "9999").localeCompare(date(b) || "9999") || a.name.localeCompare(b.name));
    }
    async function request(name, variables) {
        const graph = Spicetify.GraphQL;
        if (!graph?.Definitions?.[name]) throw Error(`${name} is unavailable in this Spotify version.`);
        const result = await graph.Request(graph.Definitions[name], variables);
        if (result.errors?.length) throw Object.assign(Error("Spotify could not load this section."), {
            status: result.errors[0]?.extensions?.statusCode
        });
        return result.data;
    }
    function message(error) {
        const status = error?.status ?? error?.statusCode ?? error?.response?.status;
        return Number(status) === 429 ? "Spotify is receiving too many requests. Take a moment before trying again."
            : error?.message ?? "Spotify is unavailable. Please try again later.";
    }
    async function album(uri) {
        let result, tracks = [], offset = 0;
        do {
            const data = await request("getAlbum", { uri, locale: "", offset, limit: 50 });
            const page = data?.albumUnion;
            if (page?.__typename !== "Album" || !Array.isArray(page.tracksV2?.items)) throw Error("Album details are unavailable.");
            result ??= page;
            const items = page.tracksV2.items;
            // Fail closed: do not infer a final track from an incomplete catalogue page.
            if (items.some(item => !item.track?.uri || item.track.playability?.playable === false)) {
                throw Error("This album contains unavailable tracks and cannot start a complete listening session.");
            }
            tracks.push(...items.map(item => item.track));
            offset += items.length;
            if (!items.length && offset < page.tracksV2.totalCount) throw Error("The album track list is incomplete.");
            if (offset >= page.tracksV2.totalCount) break;
            if (!Number.isFinite(page.tracksV2.totalCount) || offset > 2000) throw Error("The album track list is unavailable.");
        } while (true);
        if (!tracks.length) throw Error("This album has no playable tracks.");
        return { ...result, tracks };
    }
    function journey(groups, current) {
        const releases = groups.map(group => {
            const options = (group.releases?.items ?? []).filter(isAlbum);
            return options.find(a => !edition.test(a.name)) ?? options[0];
        }).filter(Boolean).filter(a => !edition.test(a.name) || key(a) === key(current));
        const unique = [...new Map(releases.map(a => [key(a), a])).values()]
            .filter(a => date(a)).sort((a, b) => date(a).localeCompare(date(b)) || a.uri.localeCompare(b.uri));
        const index = unique.findIndex(a => a.uri === current.uri || key(a) === key(current));
        if (index < 0) return []; // An unmatched edition must not manufacture adjacent releases.
        const seen = new Set([current.uri, unique[index].uri]);
        return [["Previous album", unique[index - 1]], ["Next album", unique[index + 1]], ["Latest album", unique.at(-1)]]
            .filter(([, a]) => a && !seen.has(a.uri) && seen.add(a.uri))
            .map(([label, album]) => ({ label, album }));
    }
    async function artistJourney(current) {
        const uri = artists(current)[0]?.uri;
        if (!uri) throw Error("Artist information is unavailable.");
        const groups = [];
        for (let offset = 0; offset < 1000; offset += 50) {
            const data = await request("queryArtistDiscographyAlbums", { uri, offset, limit: 50, order: "DATE_ASC" });
            const page = data?.artistUnion?.discography?.albums;
            if (!Array.isArray(page?.items) || !Number.isFinite(page.totalCount)) throw Error("Artist discography is unavailable.");
            groups.push(...page.items);
            if (groups.length >= page.totalCount) return journey(groups, current);
            if (!page.items.length) break;
        }
        throw Error("The complete artist discography could not be loaded.");
    }
    // One seed today; replace this function to introduce album-level discovery later.
    const seedTrack = album => album.tracks[0].uri;
    function related(items, current) {
        const artistUris = new Set(artists(current).map(a => a.uri));
        const seen = new Set([current.uri]);
        return items.map(item => item.data).filter(a => isAlbum(a)
            && artists(a).length && !artists(a).some(artist => artistUris.has(artist.uri))
            && !seen.has(a.uri) && seen.add(a.uri)).slice(0, 6);
    }
    async function similar(current) {
        const data = await request("similarAlbumsBasedOnThisTrack", { uri: seedTrack(current), limit: 50 });
        if (!Array.isArray(data?.seoRecommendedTrackAlbum?.items)) throw Error("Related albums are unavailable.");
        return related(data.seoRecommendedTrackAlbum.items, current);
    }
    const uniqueAlbums = items => [...new Map(items.filter(isAlbum).map(a => [a.uri, a])).values()];
    function fromWebAlbum(a) {
        return { ...a, __typename: "Album", albumType: a.album_type?.toUpperCase(),
            coverArt: { sources: a.images ?? [] },
            artists: { items: (a.artists ?? []).map(artist => ({ ...artist, profile: { name: artist.name } })) } };
    }
    async function web(path) {
        if (!Spicetify.CosmosAsync?.get) throw Error("Spotify catalogue access is unavailable.");
        return Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/${path}`);
    }
    // Fallback definitions inspected in Spotify 1.3.12.2781, 2026-12-04.
    // Native route definitions are lazy-loaded; prefer them whenever available.
    const nativeDefinitions = {
        searchArtists: { name: "searchArtists", operation: "query", sha256Hash: "7bf95d754fdbe32c8b161fbbe54d1ae50974900df4dce4c8f1afcbcad153224d", value: null },
        queryArtistDiscographyAlbums: { name: "queryArtistDiscographyAlbums", operation: "query", sha256Hash: "5e07d323febb57b4a56a42abbf781490e58764aa45feb6e3dc0591564fc56599", value: null }
    };
    async function nativeRequest(name, variables) {
        const graph = Spicetify.GraphQL;
        if (!graph?.Request) throw Error("Spotify native catalogue is unavailable. Reapply Spicetify and restart Spotify.");
        const result = await graph.Request(graph.Definitions?.[name] ?? nativeDefinitions[name], variables);
        if (result.errors?.length) throw Error("Spotify could not load this catalogue. Try again in a moment.");
        return result.data;
    }
    async function searchArtists(query) {
        const data = await nativeRequest("searchArtists", { searchTerm: query, offset: 0, limit: 8,
            numberOfTopResults: 8, includePreReleases: false, includeAuthors: false });
        const items = data?.searchV2?.artists?.items;
        if (!Array.isArray(items)) throw Error("Artist search is unavailable in this Spotify version.");
        return items.map(item => item.data).filter(a => a?.__typename === "Artist" && a.uri)
            .map(a => ({ uri: a.uri, name: a.profile?.name ?? "Unknown artist", images: a.visuals?.avatarImage?.sources ?? [] }));
    }
    async function artistAlbums(artist) {
        if (!/^spotify:artist:[a-zA-Z0-9]+$/.test(artist.uri ?? "")) throw Error("Artist information is unavailable.");
        const items = [];
        for (let offset = 0; offset < 1000; offset += 50) {
            const data = await nativeRequest("queryArtistDiscographyAlbums", { uri: artist.uri, offset, limit: 50, order: "DATE_ASC" });
            const page = data?.artistUnion?.discography?.albums;
            if (!Array.isArray(page?.items) || !Number.isFinite(page.totalCount)) throw Error("Artist albums are unavailable.");
            items.push(...page.items.flatMap(group => group.releases?.items ?? []));
            if (offset + page.items.length >= page.totalCount) return chronological(uniqueAlbums(items));
            if (!page.items.length) break;
        }
        throw Error("The complete artist catalogue could not be loaded.");
    }
    async function recentAlbums() {
        const data = await web("me/player/recently-played?limit=50");
        if (!Array.isArray(data?.items)) throw Error("Listening history is unavailable.");
        return uniqueAlbums(data.items.filter(item => item.track?.album).map(item => fromWebAlbum(item.track.album))).slice(0, 6);
    }
    async function homeAlbums() {
        const data = await request("home", {
            includeHomeChapterVideoCards: false, homeEndUserIntegration: "INTEGRATION_DESKTOP",
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, sp_t: "", facet: "",
            sectionItemsLimit: 10, includeEpisodeContentRatingsV2: true
        });
        const sections = data?.home?.sectionContainer?.sections?.items;
        if (!Array.isArray(sections)) throw Error("Album recommendations are unavailable.");
        return uniqueAlbums(sections.flatMap(section => (section.sectionItems?.items ?? [])
            .map(item => item.content?.data)).filter(a => a?.__typename === "Album"));
    }
    return { request, message, album, artistJourney, similar, journey, related, isAlbum, artists,
        uniqueAlbums, fromWebAlbum, searchArtists, artistAlbums, recentAlbums, homeAlbums, year, chronological };
})();

/* Native SettingsAPI, as used by Spotify's desktop settings page. */
function createAlbumSessionSettings(api, log) {
    const entries = [
        ["autoplay", api?.autoPlay],
        ["crossfade", api?.playback?.audioCrossfade],
        ["automix", api?.playback?.autoMix]
    ];
    const snapshots = new Map(), subscriptions = [];
    function unsubscribe() { subscriptions.splice(0).forEach(cancel => cancel()); }
    async function protect(onUnsafe) {
        if (entries.some(([, setting]) => ["getValue", "setValue", "subValue"].some(method => typeof setting?.[method] !== "function"))) {
            throw Error("Spotify's autoplay and transition settings are unavailable. Album Mode cannot safely start.");
        }
        // Read every setting before the first write; an incomplete snapshot must not alter preferences.
        for (const [name, setting] of entries) {
            const value = await setting.getValue();
            if (typeof value !== "boolean") throw Error(`Could not read Spotify's ${name} setting.`);
            if (!snapshots.has(name)) snapshots.set(name, { setting, value, changed: false });
        }
        for (const [name, setting] of entries) {
            const snapshot = snapshots.get(name);
            // Mark before sending: even a rejected command may have reached Spotify.
            snapshot.changed = true;
            if (await setting.getValue() !== false) await setting.setValue(false);
            if (await setting.getValue() !== false) throw Error(`Spotify did not disable ${name}. Playback has not started.`);
            log("setting protected", { setting: name, original: snapshot.value, value: false });
        }
        unsubscribe();
        for (const [name, setting] of entries) {
            subscriptions.push(setting.subValue(value => {
                if (value !== false) { log("unsafe setting change", { setting: name, value }); onUnsafe(name); }
            }));
        }
    }
    async function restore() {
        unsubscribe();
        const failures = [];
        for (const [name, snapshot] of snapshots) {
            try {
                if (snapshot.changed) {
                    await snapshot.setting.setValue(snapshot.value);
                    if (await snapshot.setting.getValue() !== snapshot.value) throw Error("readback differs");
                }
                log("setting restored", { setting: name, value: snapshot.value });
                snapshots.delete(name);
            } catch (error) { failures.push(name); log("setting restoration failed", { setting: name, error: String(error) }); }
        }
        if (failures.length) throw Error(`Could not restore Spotify settings: ${failures.join(", ")}. Use Leave Album Mode to retry.`);
    }
    return { protect, restore, unsubscribe, async disable(name) {
        const snapshot = snapshots.get(name);
        if (!snapshot) return;
        await snapshot.setting.setValue(false);
        if (await snapshot.setting.getValue() !== false) throw Error(`Could not keep ${name} disabled.`);
        log("setting re-protected", { setting: name });
    }, async verify() {
        for (const [name, setting] of entries) {
            if (await setting.getValue() !== false) throw Error(`Spotify enabled ${name} before playback could start.`);
        }
    } };
}

/* A route-independent controller: navigating away does not abandon the boundary guard. */
function createAlbumSession(player, notify, clock = globalThis) {
    let session = null, saved = null, timer = null, poll = null, busy = false, disposed = false;
    let nativeEvents = null, correcting = false, restoreTask = Promise.resolve(), generation = 0;
    const native = player?.origin;
    const mode = (method, value) => native?.[method] ? native[method](value) : player[method](value);
    const state = () => player.data;
    const events = ["songchange", "onplaypause", "onprogress"];
    const diagnosticEvents = [];
    const read = fn => { try { return fn(); } catch (error) { return { unavailable: String(error) }; } };
    const trackInfo = item => item ? { uri: item.uri, uid: item.uid, provider: item.provider,
        albumUri: item.album?.uri ?? item.metadata?.album_uri } : null;
    const playerInfo = data => data ? { track: trackInfo(data.item), contextUri: data.context?.uri,
        contextMetadata: { disableAutoplay: data.context?.metadata?.["disable-autoplay"] },
        index: data.index, playbackId: data.playbackId, isPaused: data.isPaused,
        isBuffering: data.isBuffering, positionAsOfTimestamp: data.positionAsOfTimestamp,
        duration: data.duration, timestamp: data.timestamp, sleepTimer: data.sleepTimer } : null;
    function snapshot() {
        const queue = read(() => native.getQueue());
        return { wrapper: playerInfo(state()), native: playerInfo(read(() => native.getState?.())),
            progressMs: read(() => player.getProgress()), durationMs: read(() => player.getDuration()),
            isPlaying: read(() => player.isPlaying()),
            queue: { current: trackInfo(queue?.current), queued: queue?.queued?.map(trackInfo),
                nextUp: queue?.nextUp?.map(trackInfo), unavailable: queue?.unavailable } };
    }
    function log(event, details = {}) {
        if (globalThis.__ALBUM_MODE_DEBUG__ === false) return;
        // Serialize now: DevTools otherwise displays mutable objects at their later values.
        const record = JSON.parse(JSON.stringify({ event, time: new Date().toISOString(),
            albumUri: session?.album.uri ?? null, trackUri: state()?.item?.uri ?? null,
            contextUri: state()?.context?.uri ?? null, status: session?.status ?? "idle",
            index: session?.index ?? null, finalIndex: session ? session.album.tracks.length - 1 : null,
            recognizedTrackUri: session?.album.tracks[session.index]?.uri ?? null,
            finalTrackUri: session?.album.tracks.at(-1)?.uri ?? null, finalDetected: !!session?.finalDetected,
            ...snapshot(), ...details }, (_, value) => typeof value === "bigint" ? String(value) : value));
        diagnosticEvents.push(record);
        if (diagnosticEvents.length > 400) diagnosticEvents.shift();
        console.info("[AlbumMode]", event, record);
    }
    // Read-only, bounded runtime evidence. No playback/settings commands are exposed here.
    globalThis.__albumModeDebug = {
        mark: label => log("diagnostic marker", { label: String(label) }),
        export: () => JSON.stringify({ revision: "boundary-investigation-3", snapshot: snapshot(),
            nativeStopSupport: { canUseSleepTimer: read(() => native.getCapabilities?.().canUseSleepTimer),
                setSleepTimerAvailable: typeof native?.setSleepTimer === "function" },
            session: session && { status: session.status, index: session.index, finalDetected: !!session.finalDetected,
                end: session.end, albumUri: session.album.uri,
                tracks: session.album.tracks.map((track, index) => ({ index, uri: track.uri, duration: track.duration })) },
            events: diagnosticEvents }, (_, value) => typeof value === "bigint" ? String(value) : value, 2)
    };
    const settings = createAlbumSessionSettings(Spicetify.Platform?.SettingsAPI ?? Spicetify._platform?.getSettingsAPI?.(), log);
    function publish() { log("session state change"); notify(session ? { ...session } : null); }
    function clearTimer() { if (timer !== null) clock.clearTimeout(timer); timer = null; }
    function detach() {
        clearTimer();
        if (poll !== null) clock.clearInterval(poll);
        poll = null;
        events.forEach(event => player.removeEventListener(event, check));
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
        try { await settings.restore(); } catch (error) { failures.push(error.message); }
        if (saved) {
            try { await mode("setShuffle", saved.shuffle); await mode("setRepeat", saved.repeat); saved = null; }
            catch (error) { failures.push(AlbumModeCatalog.message(error)); }
        }
        if (failures.length) throw Error(failures.join(" "));
    }
    function queueRestore() {
        restoreTask = restoreTask.catch(() => {}).then(restore);
        return restoreTask;
    }
    async function exit() {
        generation++; log("explicit session release"); detach();
        try { await queueRestore(); session = null; publish(); }
        catch (error) { if (session) session.status = "error"; publish(); notify(session && { ...session }, error.message); }
    }
    async function pause(reason) {
        log("pause command execution", { reason });
        await native.pause();
        // Command acknowledgement can precede the player-state update.
        for (let attempt = 0; player.isPlaying() && attempt < 20; attempt++) {
            await new Promise(resolve => clock.setTimeout(resolve, 50));
        }
        if (player.isPlaying()) throw Error("Playback has not stopped. Pause Spotify and retry Stop playback.");
        log("pause confirmed", { reason });
    }
    async function finish(completed = false, reason = "unexpected transition") {
        if (!session || !["listening", "complete", "interrupted", "error"].includes(session.status)) return;
        const active = session;
        active.end = { reason, completed, recognizedIndex: active.index, finalDetected: !!active.finalDetected,
            observedTrackUri: state()?.item?.uri ?? null, time: new Date().toISOString() };
        log("boundary detection", { reason, completed });
        active.status = "stopping"; clearTimer(); publish();
        try {
            await pause(reason);
            if (session !== active) return;
            // Pause is an acknowledgement, not an atomic end-of-audio guarantee. Keep
            // native preferences and event guards until the listener explicitly releases us.
            if (poll !== null) clock.clearInterval(poll);
            poll = null;
            active.status = completed ? "complete" : "interrupted"; publish();
            check();
        } catch (error) {
            if (session !== active) return;
            active.status = "error"; clearTimer(); publish();
            // Keep prevention/settings in place on a failed pause. An explicit exit retries restoration.
            notify({ ...active }, AlbumModeCatalog.message(error));
        }
    }
    function onNativeUpdate(event) {
        log("native player update", { eventPlayer: playerInfo(event.data) });
        check(event);
    }
    function onSeek(event) { log("seek command", { direction: event.data?.direction, offsetInMs: event.data?.offsetInMs }); }
    function onAction(event) {
        const action = event.data;
        if (!session || !["listening", "complete", "interrupted"].includes(session.status)) return;
        // This is a native play COMMAND, not a context-state change. Autoplay state updates never release us.
        if (action?.action === "play" || (action?.action === "resume" && session.status !== "listening")) {
            log("explicit play command", { requestedContext: action.context?.uri });
            detach();
            void exit();
        } else if (action?.action === "skipToNext" && session.index === session.album.tracks.length - 1) {
            event.preventDefault(); void finish(true, "next command at final track");
        }
    }
    function onQueueAction(event) {
        if (session?.status !== "listening") return;
        if (["add", "insert", "reorder"].includes(event.data?.action)) {
            event.preventDefault(); log("queued track insertion prevented", { action: event.data.action });
            notify({ ...session }, "Leave Album Mode before adding tracks to Spotify's queue.");
        }
    }
    function readQueue() {
        const queue = native.getQueue();
        if (!Array.isArray(queue?.queued)) throw Error("Spotify's queue is unavailable. Album Mode cannot safely start.");
        return queue;
    }
    function checkQueue() {
        if (session?.status !== "listening") return;
        try {
            if (readQueue().queued.length) {
                log("unexpected queued tracks detected");
                void finish(false, "explicit queue changed during session");
            }
        } catch (error) { log("queue guard failed", { error: String(error) }); void finish(false, "queue unavailable"); }
    }
    function check(event) {
        if (!session) return;
        if (["complete", "interrupted"].includes(session.status)) {
            if (player.isPlaying()) {
                log("unsolicited playback after pause", { event: event?.type ?? "state check", end: session.end });
                void finish(session.status === "complete", "playback resumed without an explicit choice");
            }
            return;
        }
        if (session.status !== "listening") return;
        const data = state(), uri = data?.item?.uri;
        const active = session, tracks = active.album.tracks;
        if (active.lastUri !== uri || active.lastContext !== data?.context?.uri) {
            log("player transition", { previousTrackUri: active.lastUri, previousContext: active.lastContext, event: event?.type ?? "poll" });
            active.lastUri = uri; active.lastContext = data?.context?.uri;
        }
        if (!active.started) {
            if (uri !== tracks[0].uri || data?.context?.uri !== active.album.uri) {
                if (Date.now() > active.deadline) void finish(false, "first track acknowledgement timed out");
                return;
            }
            active.started = true; log("first track confirmed");
        }
        // Use the finite sequence, not artist identity or context URI, as the boundary authority.
        const taggedIndex = /^album-mode:(\d+)$/.exec(data?.item?.uid ?? "");
        let index = taggedIndex ? Number(taggedIndex[1]) : data?.index?.itemIndex;
        if (!Number.isInteger(index) || tracks[index]?.uri !== uri) {
            index = tracks[active.index]?.uri === uri ? active.index
                : tracks[active.index + 1]?.uri === uri ? active.index + 1 : -1;
        }
        const playbackChanged = active.playbackId && data?.playbackId && active.playbackId !== data.playbackId;
        const repeatedFinal = active.index === tracks.length - 1 && playbackChanged && index === active.index;
        if (index < 0 || repeatedFinal || (index !== active.index && index !== active.index + 1)) {
            log("unexpected track transition", { expectedTrackUri: tracks[active.index + 1]?.uri ?? null,
                finalTrackUri: tracks.at(-1).uri, provider: data?.item?.provider, resolvedIndex: index, previousPlaybackId: active.playbackId,
                playbackChanged, repeatedFinal });
            void finish(active.index === tracks.length - 1, "track outside selected album sequence"); return;
        }
        if (data?.context?.uri && data.context.uri !== active.album.uri) {
            log("unexpected context change", { selectedAlbumUri: active.album.uri });
            void finish(active.index === tracks.length - 1, "context changed without a play command"); return;
        }
        if (index !== active.index) { active.index = index; log("album sequence advanced"); }
        active.playbackId = data?.playbackId;
        if (!correcting && (player.getShuffle() || player.getRepeat() !== 0 || data.smartShuffle)) {
            correcting = true;
            Promise.resolve().then(async () => {
                await mode("setShuffle", false);
                if (session !== active || active.status !== "listening") return;
                await mode("setRepeat", 0);
            }).catch(error => { log("mode correction failed", { error: String(error) }); void finish(false, "shuffle/repeat could not be disabled"); })
                .finally(() => { correcting = false; });
        }
        checkQueue();
        if (active.status !== "listening") return;
        clearTimer();
        if (index !== tracks.length - 1) return;
        const duration = player.getDuration(), progress = player.getProgress();
        if (!active.finalDetected) {
            active.finalDetected = true;
            log("final track detection", { finalTrackUri: tracks.at(-1).uri, duration, progress });
        }
        if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(progress)) {
            void finish(false, "final track timing unavailable"); return;
        }
        if (data?.isBuffering) return;
        if (progress >= duration) { void finish(true, "final track duration reached"); return; }
        // Native end may reset final-track position to zero while retaining that track selected.
        if (!player.isPlaying() && progress === 0 && active.remaining <= 500 && active.wasPlaying) {
            void finish(true, "native end reset final-track position"); return;
        }
        active.remaining = duration - progress; active.wasPlaying = player.isPlaying();
        if (!player.isPlaying()) return;
        // Backup only: autoplay and overlap have already been disabled before play.
        // Never discard this deadline because the context/track changed: check() must enforce the sequence.
        timer = clock.setTimeout(() => { timer = null; check(); }, Math.max(10, duration - progress));
    }
    async function start(album) {
        if (busy || disposed) return;
        if (["stopping", "error"].includes(session?.status)) throw Error("Stop playback or leave Album Mode before starting another session.");
        if (["play", "pause", "getQueue", "getEvents"].some(method => typeof native?.[method] !== "function")) {
            throw Error("Spotify's native session controls are unavailable. Album Mode cannot safely start.");
        }
        busy = true;
        const previous = session, operation = ++generation;
        let playAttempted = false;
        try {
            await restoreTask;
            const details = await AlbumModeCatalog.album(album.uri);
            if (disposed || generation !== operation) return;
            await restoreTask;
            if (disposed || generation !== operation) return;
            // Do not delete/rebuild the listener's queue: preserving entries and UIDs is safer than lossy restoration.
            if (readQueue().queued.length) throw Error("Clear Spotify's explicit queue before starting Album Mode. Your queued tracks have been preserved.");
            const emitter = native.getEvents();
            if (!emitter?.addListener || !emitter?.removeListener) throw Error("Spotify's playback events are unavailable.");
            detach();
            saved ??= { shuffle: player.getShuffle(), repeat: player.getRepeat() };
            session = { album: details, status: "starting", index: 0, started: false, deadline: Date.now() + 10000 }; publish();
            await settings.protect(name => {
                if (session?.status === "starting") session.unsafeSetting = name;
                if (["listening", "complete", "interrupted"].includes(session?.status)) {
                    void settings.disable(name).catch(error => log("setting protection failed", { setting: name, error: String(error) }));
                    void finish(session.status === "complete", `${name} was enabled during session`);
                }
            });
            await mode("setShuffle", false); await mode("setRepeat", 0);
            if (disposed) { await exit(); return; }
            const context = { uri: details.uri, metadata: { "disable-autoplay": "true" },
                pages: [{ items: details.tracks.map((track, index) => ({ uri: track.uri, uid: `album-mode:${index}` })) }] };
            await settings.verify();
            if (session.unsafeSetting) throw Error("Playback settings changed while Album Mode was starting.");
            log("native playback preparation", { contextMetadata: context.metadata, trackCount: details.tracks.length,
                finalTrackUri: details.tracks.at(-1).uri });
            playAttempted = true;
            await native.play(context, { featureIdentifier: "album_mode" },
                { skipTo: { index: 0 }, seekTo: 0, shuffle: false, repeat: 0, alwaysPlaySomething: false });
            if (session.unsafeSetting) throw Error("Playback settings changed while Album Mode was starting.");
            if (disposed) { await pause("disposed during startup"); await exit(); return; }
            session.status = "listening"; session.deadline = Date.now() + 10000;
            events.forEach(event => player.addEventListener(event, check));
            nativeEvents = emitter;
            emitter.addListener("update", onNativeUpdate); emitter.addListener("seek", onSeek);
            emitter.addListener("action", onAction); emitter.addListener("queue_action", onQueueAction); emitter.addListener("queue_update", checkQueue);
            poll = clock.setInterval(check, 250);
            publish(); check();
        } catch (error) {
            log("session start failed", { error: String(error), requestedAlbumUri: album.uri });
            if (session !== previous) {
                if (playAttempted || previous?.status === "listening") {
                    try { await pause("startup failed"); }
                    catch (pauseError) {
                        log("startup pause failed", { error: String(pauseError) });
                        session.status = "error"; publish(); notify({ ...session }, pauseError.message);
                        throw pauseError; // Do not re-enable autoplay while a failed start might still be playing.
                    }
                }
                detach();
                try { await queueRestore(); session = null; publish(); }
                catch (restoreError) { session.status = "error"; publish(); notify({ ...session }, restoreError.message); }
            }
            throw error;
        } finally { busy = false; }
    }
    return { start, exit, retryStop: () => finish(false, "manual stop retry"),
        dispose: async () => { disposed = true; await exit(); }, get current() { return session; } };
}

const AlbumModeRuntime = (() => {
    let controller, current = null, error = null;
    const subscribers = new Set();
    const emit = (value, problem = null) => { current = value; error = problem; subscribers.forEach(fn => fn({ current, error })); };
    return {
        get controller() { return controller ??= createAlbumSession(Spicetify.Player, emit); },
        subscribe(fn) { subscribers.add(fn); fn({ current, error }); return () => subscribers.delete(fn); }
    };
})();

function render() { return Spicetify.React.createElement(AlbumMode); }

/* UI only. Discover the installed layout from its actual computed grid areas,
   rather than embedding Spotify's generated CSS classes. */
function mountAlbumImmersion(mount, exit, doc = document, view = window) {
    let pane = mount;
    const area = element => view.getComputedStyle(element).gridArea.split("/").map(part => part.trim());
    while (pane && pane !== doc.body && !area(pane).includes("main-view")) pane = pane.parentElement;
    if (!pane || pane === doc.body || !pane.parentElement) return null;
    const grid = pane.parentElement;
    if (view.getComputedStyle(grid).display !== "grid") return null;
    const regions = [...grid.children].filter(element => element !== pane && area(element).some(name =>
        ["global-nav", "left-sidebar", "right-sidebar", "now-playing-bar", "top-banner"].includes(name)));
    // Fail open on an unfamiliar shell. Never hide navigation without a verified route pane.
    if (!regions.some(element => area(element).includes("global-nav"))
        || !regions.some(element => area(element).includes("now-playing-bar"))) return null;
    const host = doc.createElement("div");
    host.className = "album-mode-portal";
    const previousFocus = doc.activeElement;
    const altered = [pane, ...regions].map(element => ({ element, inert: element.inert,
        marked: element.classList.contains("album-mode-native-chrome") }));
    const hadClass = doc.body.classList.contains("album-mode-immersive");
    doc.body.appendChild(host);
    altered.forEach(({ element }) => { element.classList.add("album-mode-native-chrome"); element.inert = true; });
    doc.body.classList.add("album-mode-immersive");
    const escape = event => {
        if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); exit(); }
    };
    doc.addEventListener("keydown", escape);
    let active = true;
    return { host, release() {
        if (!active) return;
        active = false;
        doc.removeEventListener("keydown", escape);
        if (!hadClass) doc.body.classList.remove("album-mode-immersive");
        altered.forEach(({ element, inert, marked }) => {
            if (!marked) element.classList.remove("album-mode-native-chrome");
            element.inert = inert;
        });
        host.remove();
        if (previousFocus?.isConnected && !previousFocus.closest?.(".album-mode-native-chrome")) previousFocus.focus?.();
    } };
}

function albumPlaybackView(player, session) {
    const data = player?.data ?? player?.origin?.getState?.();
    const item = data?.item;
    const selected = session?.album;
    const tracks = selected?.tracks ?? [];
    let index = -1;
    const tagged = /^album-mode:(\d+)$/.exec(item?.uid ?? "");
    const candidate = tagged ? Number(tagged[1]) : data?.index?.itemIndex;
    if (Number.isInteger(candidate) && tracks[candidate]?.uri === item?.uri) index = candidate;
    else if (item?.uri && tracks.filter(track => track.uri === item.uri).length === 1) index = tracks.findIndex(track => track.uri === item.uri);
    const inAlbum = index >= 0 && data?.context?.uri === selected?.uri;
    const album = inAlbum || (!item && selected) ? selected : null;
    const metadata = item?.metadata ?? {};
    const title = (inAlbum ? tracks[index]?.name : null) ?? item?.name ?? metadata.title ?? album?.name ?? metadata.album_title;
    const artists = album ? AlbumModeCatalog.artists(album).map(a => a.profile?.name).filter(Boolean).join(", ")
        : (item?.artists ?? []).map(artist => artist.name).filter(Boolean).join(", ") || metadata.artist_name;
    const artwork = album?.coverArt?.sources?.[0]?.url ?? item?.album?.images?.[0]?.url;
    let progress = null;
    // No estimates from track counts. Only complete duration data and a matching current item qualify.
    const durations = tracks.map(track => track.duration?.totalMilliseconds);
    if (inAlbum && ["listening", "complete"].includes(session.status) && !data.isBuffering
        && durations.length && durations.every(ms => Number.isFinite(ms) && ms > 0)) {
        const position = player.getProgress?.(), actualDuration = player.getDuration?.();
        if (Number.isFinite(position) && position >= 0 && Number.isFinite(actualDuration)
            && Math.abs(actualDuration - durations[index]) < 2000) {
            const total = durations.reduce((sum, duration) => sum + duration, 0);
            const elapsed = durations.slice(0, index).reduce((sum, duration) => sum + duration, 0)
                + Math.min(position, durations[index]);
            progress = session.status === "complete" ? 1 : Math.max(0, Math.min(1, elapsed / total));
        }
    }
    const volume = player?.getVolume?.();
    return { title, artists, artwork, index: inAlbum ? index : null, total: inAlbum ? tracks.length : null,
        progress, playing: item ? !!player.isPlaying?.() : false, hasItem: !!item,
        volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : null };
}

function AlbumTrackList({ session }) {
    const React = Spicetify.React, h = React.createElement;
    const [current, setCurrent] = React.useState(null);
    React.useEffect(() => {
        const update = () => setCurrent(albumPlaybackView(Spicetify.Player, session).index);
        const player = Spicetify.Player;
        player?.addEventListener?.("songchange", update); update();
        return () => player?.removeEventListener?.("songchange", update);
    }, [session]);
    return h("section", { className: "album-mode-tracklist", "aria-label": "Album tracks" },
        h("div", { className: "album-mode-section-heading" }, h("h2", null, "The record"),
            h("p", null, `${session.album.tracks?.length ?? 0} tracks · In album order`)),
        h("ol", null, (session.album.tracks ?? []).map((track, index) => {
            const ms = track.duration?.totalMilliseconds;
            const duration = Number.isFinite(ms) ? `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}` : "";
            return h("li", { key: `${index}:${track.uri}`, "aria-current": current === index ? "true" : undefined,
                className: current === index ? "is-current" : "" },
                h("span", { className: "album-mode-track-number", "aria-hidden": true }, String(index + 1).padStart(2, "0")),
                h("span", { className: "album-mode-track-name" }, track.name ?? "Untitled track"),
                current === index && h("span", { className: "album-mode-track-current" }, "Current track"),
                h("span", { className: "album-mode-track-duration" }, duration));
        })));
}

function AlbumPlaybackBar({ session }) {
    const React = Spicetify.React, h = React.createElement;
    const [view, setView] = React.useState({}), [error, setError] = React.useState(null);
    React.useEffect(() => {
        const player = Spicetify.Player;
        const update = () => {
            try { setView(albumPlaybackView(player, session)); }
            catch (_) { setView({}); } // Native API availability must not break the exit mechanism.
        };
        const events = ["songchange", "onplaypause"];
        events.forEach(event => player?.addEventListener?.(event, update));
        const timer = setInterval(update, 500);
        update();
        return () => { clearInterval(timer); events.forEach(event => player?.removeEventListener?.(event, update)); };
    }, [session]);
    async function togglePlayback() {
        try {
            const player = Spicetify.Player;
            if (player.isPlaying()) await (player.origin?.pause ? player.origin.pause() : player.pause());
            else await (player.origin?.resume ? player.origin.resume() : player.play());
            setError(null);
        } catch (_) { setError("Playback control is unavailable. Exit Album Mode to use Spotify's controls."); }
    }
    function changeVolume(event) {
        const value = Number(event.target.value);
        try { Spicetify.Player.setVolume(value); setView(previous => ({ ...previous, volume: value })); setError(null); }
        catch (_) { setError("Volume control is unavailable. Exit Album Mode to use Spotify's controls."); }
    }
    return h("footer", { className: "album-mode-player", "aria-label": "Album playback" },
        h("div", { className: "album-mode-player-info" },
            view.artwork ? h("img", { src: view.artwork, alt: "" }) : h("div", { className: "album-mode-player-placeholder", "aria-hidden": true }),
            h("div", { className: "album-mode-player-copy" }, h("strong", null, view.title || "Choose an album"),
                view.artists && h("span", null, view.artists),
                view.index !== null && view.total && h("small", null, `Track ${view.index + 1} of ${view.total}`))),
        h("div", { className: "album-mode-player-controls" },
            h("button", { type: "button", className: "album-mode-toggle", onClick: togglePlayback,
                disabled: !view.hasItem, "aria-label": view.playing ? "Pause" : "Play" },
                h("svg", { viewBox: "0 0 24 24", width: 22, height: 22, "aria-hidden": true },
                    h("path", { fill: "currentColor", d: view.playing ? "M6 4h4v16H6zm8 0h4v16h-4z" : "M7 3v18l15-9z" }))),
            view.progress !== null && view.progress !== undefined && h("progress", { className: "album-mode-progress", max: 1,
                value: view.progress, "aria-label": "Album progress", "aria-valuetext": `${Math.round(view.progress * 100)}% of album` })),
        h("label", { className: "album-mode-volume" }, h("span", null, "Volume"),
            h("input", { type: "range", min: 0, max: 1, step: 0.01, value: view.volume ?? 0,
                disabled: view.volume === null || view.volume === undefined, "aria-label": "Volume", onChange: changeVolume })),
        error && h("p", { role: "alert", className: "album-mode-player-error" }, error));
}

function AlbumCard({ album, label, onPlay, starting }) {
    const h = Spicetify.React.createElement;
    return h("button", { type: "button", className: "album-mode-card", onClick: () => onPlay(album),
        disabled: !!starting, "aria-label": `Play ${album.name} from the first track`, "aria-busy": starting === album.uri },
    h("img", { src: album.coverArt?.sources?.[0]?.url, alt: "", loading: "lazy" }),
    label && h("span", { className: "album-mode-label" }, label),
    h("span", { className: "album-mode-title" }, album.name),
    AlbumModeCatalog.year(album) && h("span", { className: "album-mode-year" }, AlbumModeCatalog.year(album)),
    h("span", { className: "album-mode-artists" }, AlbumModeCatalog.artists(album).map(a => a.profile?.name).join(", ")),
    h("span", { className: "album-mode-play", "aria-hidden": true }, starting === album.uri ? "Starting…" : "Play album"));
}
function AlbumRecommendations({ album, onPlay, starting }) {
    const React = Spicetify.React, h = React.createElement;
    const [journey, setJourney] = React.useState(null), [similar, setSimilar] = React.useState(null);
    React.useEffect(() => {
        let active = true;
        setJourney(null); setSimilar(null);
        AlbumModeCatalog.artistAlbums(AlbumModeCatalog.artists(album)[0] ?? {})
            .then(albums => {
                const neighbours = AlbumModeCatalog.journey(albums.map(a => ({ releases: { items: [a] } })), album);
                if (active) setJourney({ items: neighbours.length ? neighbours : albums.filter(a => a.uri !== album.uri).slice(0, 3).map(album => ({ album })) });
            })
            .catch(error => active && setJourney({ error: AlbumModeCatalog.message(error) }));
        AlbumModeCatalog.similar(album).then(items => active && setSimilar({ items: items.slice(0, 3).map(album => ({ album })) }))
            .catch(error => active && setSimilar({ error: AlbumModeCatalog.message(error) }));
        return () => { active = false; };
    }, [album.uri]);
    function section(title, result) {
        return h("section", { className: "album-mode-section" }, h("h2", null, title),
            !result ? h("p", { role: "status" }, "Finding albums…") : result.error ? h("p", null, result.error)
                : !result.items.length ? h("p", null, "No albums available here.")
                    : h("div", { className: "album-mode-grid" }, result.items.map(({ album, label }) =>
                        h(AlbumCard, { key: album.uri, album, label, onPlay, starting }))));
    }
    return h(React.Fragment, null, section("Same artist", journey), section("Similar albums", similar));
}
function AlbumHome({ onPlay, starting }) {
    const React = Spicetify.React, h = React.createElement;
    const [recent, setRecent] = React.useState(null), [suggested, setSuggested] = React.useState(null);
    const [explore, setExplore] = React.useState(null), [query, setQuery] = React.useState("");
    const [artist, setArtist] = React.useState(null), [matches, setMatches] = React.useState(null);
    const [discography, setDiscography] = React.useState(null);
    React.useEffect(() => {
        let active = true;
        const result = task => task.then(items => ({ items })).catch(error => ({ error: AlbumModeCatalog.message(error) }));
        const history = result(AlbumModeCatalog.recentAlbums());
        const home = result(AlbumModeCatalog.homeAlbums());
        history.then(value => active && setRecent(value));
        home.then(value => active && setSuggested(value));
        Promise.all([history, home]).then(async ([r, s]) => {
            const seed = r.items?.[0] ?? s.items?.[0];
            if (!seed) { if (active) setExplore({ items: [] }); return; }
            const discovery = await result(AlbumModeCatalog.album(seed.uri).then(AlbumModeCatalog.similar));
            if (active) setExplore({ ...discovery, seed: seed.name });
        });
        return () => { active = false; };
    }, []);
    React.useEffect(() => {
        let active = true;
        setMatches(null);
        if (artist || query.trim().length < 2) return;
        const timer = setTimeout(() => {
            AlbumModeCatalog.searchArtists(query.trim()).then(items => active && setMatches({ items }))
                .catch(error => active && setMatches({ error: AlbumModeCatalog.message(error) }));
        }, 350);
        return () => { active = false; clearTimeout(timer); };
    }, [query, artist]);
    React.useEffect(() => {
        let active = true;
        setDiscography(null);
        if (artist) AlbumModeCatalog.artistAlbums(artist).then(items => active && setDiscography({ items }))
            .catch(error => active && setDiscography({ error: AlbumModeCatalog.message(error) }));
        return () => { active = false; };
    }, [artist]);
    function section(id, title, description, result, excluded = new Set()) {
        const items = result?.items?.filter(a => !excluded.has(a.uri)).slice(0, artist ? 1000 : 6) ?? [];
        return h("section", { className: `album-mode-section${id === "artist-albums" ? "" : " album-mode-crate"}`, "aria-labelledby": id },
            h("div", { className: "album-mode-section-heading" }, h("span", { className: "album-mode-section-index", "aria-hidden": true }, id === "recent-albums" ? "01 / ON REPEAT" : id === "suggested-albums" ? "02 / FOR YOU" : id === "explore-albums" ? "03 / NEW DIRECTIONS" : "DISCOGRAPHY"), h("h2", { id }, title), h("p", null, description)),
            !result ? h("p", { role: "status" }, "Finding albums…") : result.error ? h("p", { role: "status" }, result.error)
                : !items.length ? h("p", null, "No albums available here yet.") : null,
            h("div", { className: "album-mode-grid" }, items.map(album => h(AlbumCard, { key: album.uri, album, onPlay, starting }))));
    }
    const recentUris = new Set(recent?.items?.map(a => a.uri));
    const suggestions = suggested && { ...suggested, items: suggested.items?.filter(a => !recentUris.has(a.uri)).slice(0, 6) };
    const seen = new Set([...recentUris, ...(suggestions?.items ?? []).map(a => a.uri)]);
    const searching = query.trim().length > 0;
    return h(React.Fragment, null,
        h("div", { className: "album-mode-intro" }, h("p", { className: "album-mode-eyebrow" }, "THE RECORD ROOM"),
            h("h2", null, "Find your next record.")),
        h("div", { className: "album-mode-search" },
            h("label", { htmlFor: "album-artist-search" }, "Find albums by artist"),
            h("div", { className: "album-mode-search-field" },
                h("input", { id: "album-artist-search", type: "search", value: query, placeholder: "Search for an artist…", autoComplete: "off",
                    onChange: event => { setQuery(event.target.value); setArtist(null); } }),
                searching && h("button", { type: "button", className: "album-mode-action", onClick: () => { setQuery(""); setArtist(null); } }, "Back to home")),
            searching && !artist && h("div", { className: "album-mode-search-results", "aria-live": "polite" },
                query.trim().length < 2 ? h("p", null, "Type at least two characters.")
                    : !matches ? h("p", { role: "status" }, "Searching artists…")
                    : matches.error ? h("p", { role: "status" }, matches.error)
                    : !matches.items.length ? h("p", null, "No artists found. Try another name.")
                    : h(React.Fragment, null, h("p", null, "Choose an artist to see their albums."),
                        h("div", { className: "album-mode-artist-list" }, matches.items.map(item =>
                            h("button", { key: item.uri, type: "button", className: "album-mode-artist-choice", onClick: () => setArtist(item) },
                                item.images?.[0]?.url && h("img", { src: item.images[0].url, alt: "" }), h("span", null, item.name))))))),
        artist ? section("artist-albums", `Albums by ${artist.name}`, "Full-length releases, from earliest to latest. Choose an album to listen from the beginning.", discography)
            : !searching && h("div", { className: "album-mode-crates" },
                section("recent-albums", "Recently played", "Albums from your last 50 played tracks; a track listen does not mean you finished the album.", recent),
                section("suggested-albums", "Selected for you", "A selection from your Spotify home, with recent albums left out.", suggestions),
                section("explore-albums", "Further afield", explore?.seed ? `Related to ${explore.seed}, by other artists.` : "Follow an album into other artists' work.", explore, seen)));
}

function AlbumMode() {
    const React = Spicetify.React, h = React.createElement;
    const [playbackError, setPlaybackError] = React.useState(null);
    const [starting, setStarting] = React.useState(null), [session, setSession] = React.useState(null);
    const [selectedAlbum, setSelectedAlbum] = React.useState(null);
    const mainView = React.useRef(null), focusHeading = React.useRef(null);
    const pending = React.useRef(false), mounted = React.useRef(true), heading = React.useRef(null);
    const sessionRef = React.useRef(null), exitRequested = React.useRef(false);
    const mount = React.useRef(null), immersion = React.useRef(null), exitButton = React.useRef(null);
    const [immersive, setImmersive] = React.useState(true), [portal, setPortal] = React.useState(null);
    const [layoutUnavailable, setLayoutUnavailable] = React.useState(false);
    const exitImmersion = React.useCallback(() => {
        // Restore the shell synchronously even if native session restoration/navigation fails.
        immersion.current?.release(); immersion.current = null;
        setPortal(null); setImmersive(false);
        if (pending.current) exitRequested.current = true;
        else if (sessionRef.current) void AlbumModeRuntime.controller.exit();
        try { Spicetify.Platform?.History?.push?.("/"); } catch (_) { /* Shell is already restored. */ }
    }, []);
    React.useLayoutEffect(() => {
        if (!immersive || !Spicetify.ReactDOM?.createPortal) return;
        const active = mountAlbumImmersion(mount.current, exitImmersion);
        if (!active) { setLayoutUnavailable(true); return; }
        immersion.current = active; setPortal(active.host);
        return () => { active.release(); if (immersion.current === active) immersion.current = null; };
    }, [immersive, exitImmersion]);
    React.useLayoutEffect(() => { if (portal) exitButton.current?.focus(); }, [portal]);
    React.useEffect(() => {
        globalThis.__albumModeViewReady = true;
        return () => { globalThis.__albumModeViewReady = false; };
    }, []);
    React.useEffect(() => {
        mounted.current = true;
        const unsubscribe = AlbumModeRuntime.subscribe(({ current, error }) => { sessionRef.current = current; setSession(current); if (error) setPlaybackError(error); });
        return () => { mounted.current = false; unsubscribe(); };
    }, []);
    React.useEffect(() => { if (session?.status === "complete") heading.current?.focus(); }, [session?.status]);
    async function playAlbum(album) {
        if (pending.current) return;
        pending.current = true; setSelectedAlbum(album); setStarting(album.uri); setPlaybackError(null);
        try { await AlbumModeRuntime.controller.start(album); }
        catch (error) { if (mounted.current) { setPlaybackError(AlbumModeCatalog.message(error)); setSelectedAlbum(null); } }
        finally {
            pending.current = false;
            if (exitRequested.current) void AlbumModeRuntime.controller.exit();
            if (mounted.current) { setStarting(null); setSelectedAlbum(null); }
        }
    }
    const complete = session?.status === "complete" && !selectedAlbum;
    const album = selectedAlbum ?? session?.album;
    const ready = !!session && session.album.uri === album?.uri && !selectedAlbum;
    React.useLayoutEffect(() => {
        mainView.current?.scrollTo?.({ top: 0, behavior: "instant" });
        if (album) focusHeading.current?.focus({ preventScroll: true });
    }, [album?.uri, !!album]);
    const content = h("div", { className: "album-mode-frame" },
        h("div", { className: "album-mode-drag-strip", "aria-hidden": true }),
        h("header", { className: "album-mode-header" }, h("h1", null, "Album Mode"),
            h("button", { ref: exitButton, type: "button", className: "album-mode-exit", onClick: exitImmersion }, "Exit Album Mode")),
        h("main", { ref: mainView, className: `album-mode${album ? " album-mode-focused" : ""}`, tabIndex: -1 },
        layoutUnavailable && h("p", { role: "status" }, "Immersive layout is unavailable in this Spotify version. Native controls remain available."),
        playbackError && h("p", { role: "alert" }, playbackError),
        album && h("div", { className: "album-mode-listening-layout" },
        h("div", { className: "album-mode-listening-main" },
        h("nav", { className: "album-mode-listening-nav", "aria-label": "Listening navigation" },
            h("button", { type: "button", className: "album-mode-action", disabled: !!starting,
                onClick: () => AlbumModeRuntime.controller.exit() }, "← Back to albums"),
            h("span", null, "NOW LISTENING")),
        h("section", { className: "album-mode-session" },
            h("img", { className: "album-mode-cover", src: album.coverArt?.sources?.[0]?.url, alt: "" }),
            h("div", null, h("p", { className: "album-mode-label", role: "status" }, complete ? "Album ended" : !ready || session.status === "starting" ? "Starting album…" : session.status === "stopping" ? "Stopping playback…" : session.status === "error" ? "Playback needs attention" : session.status === "interrupted" ? "Session stopped before completion" : "Listening session"),
                h("h2", { ref: element => { heading.current = element; focusHeading.current = element; }, tabIndex: -1 }, album.name),
                AlbumModeCatalog.year(album) && h("p", { className: "album-mode-year" }, AlbumModeCatalog.year(album)),
                h("p", null, AlbumModeCatalog.artists(album).map(a => a.profile?.name).join(", ")),
                complete && h("p", { className: "album-mode-silence" }, "Nothing is playing. Take your time."),
                ready && session.status === "error" && h("button", { type: "button", className: "album-mode-action", onClick: () => AlbumModeRuntime.controller.retryStop() }, "Stop playback"),
                h("button", { type: "button", className: "album-mode-action", disabled: !!starting, onClick: () => AlbumModeRuntime.controller.exit() }, complete ? "Back to albums" : "End listening session"))),
        ready ? h(AlbumTrackList, { session }) : h("p", { role: "status", className: "album-mode-preparing" }, "Preparing your album…")),
        h("aside", { className: "album-mode-listening-sidebar", "aria-label": "Explore more albums" },
            h("p", { className: "album-mode-eyebrow" }, "Keep exploring"),
            ready ? h(AlbumRecommendations, { key: album.uri, album: session.album, onPlay: playAlbum, starting })
                : h("p", { role: "status" }, "Finding your next records…"))),
        h("div", { hidden: !!album }, h(AlbumHome, { onPlay: playAlbum, starting })),
        h("p", { className: "album-mode-footer" }, "Algorithms suggest. Listeners decide.")),
        h(AlbumPlaybackBar, { session }));
    return h(React.Fragment, null, h("div", { ref: mount, className: "album-mode-mount" }, portal ? null : content),
        portal && Spicetify.ReactDOM.createPortal(content, portal));
}
