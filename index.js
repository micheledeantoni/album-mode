function render() {
    const React = Spicetify.React;
    const h = React.createElement;

    return h(AlbumMode);
}

function AlbumMode() {
    const React = Spicetify.React;
    const h = React.createElement;

    const [albums, setAlbums] = React.useState([]);
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState(null);
    const [playbackError, setPlaybackError] = React.useState(null);
    const [startingAlbum, setStartingAlbum] = React.useState(null);
    const playbackPending = React.useRef(false);

    async function playAlbum(album) {
        if (playbackPending.current) return;

        const player = Spicetify.Player;
        if (!player || ["setShuffle", "setRepeat", "playUri"].some(
            method => typeof player[method] !== "function"
        )) {
            setPlaybackError("Album playback is unavailable. Try reloading Spotify.");
            return;
        }

        playbackPending.current = true;
        setStartingAlbum(album.uri);
        setPlaybackError(null);

        try {
            await player.setShuffle(false);
            await player.setRepeat(0);
            await player.playUri(album.uri);
        } catch (err) {
            const status = err?.status ?? err?.statusCode ?? err?.response?.status;
            setPlaybackError(Number(status) === 429
                ? "Spotify is receiving too many requests. Wait a little before trying again."
                : "Could not start this album. Please try again.");
        } finally {
            playbackPending.current = false;
            setStartingAlbum(null);
        }
    }

    React.useEffect(() => {
        async function loadAlbums() {
            try {
                const response = await Spicetify.GraphQL.Request(
                    Spicetify.GraphQL.Definitions.home,
                    {
                        includeHomeChapterVideoCards: false,
                        homeEndUserIntegration: "INTEGRATION_DESKTOP",
                        timeZone: Intl.DateTimeFormat()
                            .resolvedOptions().timeZone,
                        sp_t: "",
                        facet: "",
                        sectionItemsLimit: 10,
                        includeEpisodeContentRatingsV2: true
                    }
                );

                const sections =
                    response.data.home.sectionContainer.sections.items;

                const results = sections.flatMap(section =>
                    (section.sectionItems?.items ?? [])
                        .map(item => item.content?.data)
                        .filter(album =>
                            album?.__typename === "Album" &&
                            album.albumType === "ALBUM" &&
                            album.playability?.playable
                        )
                );

                const unique = [
                    ...new Map(
                        results.map(album => [album.uri, album])
                    ).values()
                ];

                setAlbums(unique);

            } catch (err) {
                console.error(err);
                setError(String(err));
            } finally {
                setLoading(false);
            }
        }

        loadAlbums();
    }, []);

    return h(
        "div",
        { style: { padding: "32px" } },

        h("h1", null, "Album Mode"),
        h("p", null, "Discover albums, not songs."),
        h("h2", null, "Recommended for you"),

        loading && h("p", null, "Loading albums..."),
        error && h("p", null, error),
        playbackError && h("p", { role: "alert" }, playbackError),

        h(
            "div",
            {
                style: {
                    display: "grid",
                    gridTemplateColumns:
                        "repeat(auto-fill, minmax(160px, 1fr))",
                    gap: "24px",
                    marginTop: "24px"
                }
            },

            albums.map(album =>
                h(
                    "button",
                    {
                        key: album.uri,
                        type: "button",
                        className: "album-mode-card",
                        onClick: () => playAlbum(album),
                        disabled: startingAlbum !== null,
                        "aria-label": `Play ${album.name} from the first track`,
                        "aria-busy": startingAlbum === album.uri
                    },

                    h("img", {
                        src: album.coverArt?.sources?.[0]?.url,
                        alt: "",
                        style: {
                            width: "100%",
                            aspectRatio: "1",
                            objectFit: "cover",
                            borderRadius: "6px"
                        }
                    }),

                    h("span", {
                        className: "album-mode-title"
                    }, album.name),

                    h("span", {
                        className: "album-mode-artists"
                    }, album.artists?.items
                        ?.map(a => a.profile.name).join(", ")),

                    h("span", {
                        className: "album-mode-play",
                        "aria-hidden": true
                    }, startingAlbum === album.uri ? "Starting…" : "▶ Play")
                )
            )
        )
    );
}
