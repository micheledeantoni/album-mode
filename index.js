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
                    "div",
                    {
                        key: album.uri,
                        style: {
                            background: "#181818",
                            padding: "16px",
                            borderRadius: "8px"
                        }
                    },

                    h("img", {
                        src: album.coverArt?.sources?.[0]?.url,
                        style: {
                            width: "100%",
                            aspectRatio: "1",
                            objectFit: "cover",
                            borderRadius: "6px"
                        }
                    }),

                    h("h3", {
                        style: { marginTop: "12px" }
                    }, album.name),

                    h("p", {
                        style: { color: "#b3b3b3" }
                    }, album.artists?.items
                        ?.map(a => a.profile.name).join(", "))
                )
            )
        )
    );
}