document.addEventListener("DOMContentLoaded", () => {
    let gpx = null;

    const renderButton = document.getElementById("extractRoute");
    const downloadButton = document.getElementById("downloadGPX");
    const mapElement = document.getElementById("map");
    const outputImage = document.getElementById("outputImage");

    if (!window.L) {
        console.error("Leaflet is not loaded. Check leaflet.js.");
        return;
    }

    // initialize Leaflet
    const map = L.map(mapElement, {
        zoomControl: true,
        zoomAnimation: true,
        fadeAnimation: false,
        zoomSnap: 0.10,
        wheelPxPerZoomLevel: 10,
        wheelDebounceTime: 50,
        zoomDelta: 0.10,
        preferCanvas: true
    }).setView([0, 0], 2);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        crossOrigin: true,
        updateWhenIdle: false,
        keepBuffer: 3
    }).addTo(map);

    let routeLayer = null;

    // resize Leaflet when the popup becomes visible
    requestAnimationFrame(() => {
        map.invalidateSize({ pan: false });
    });

    /*
    * Extract route geometry from the active Google Maps tab.
    * 
    * Injects a script in browser to extract the lastest GET with route inforamtion.
    * Decode the data from the response. 
    */
    async function extractGoogleMapsRoute(tabId) {
        const results = await chrome.scripting.executeScript({
            target: { tabId },
            func: async () => {
                const requests = performance
                    .getEntriesByType("resource")
                    .filter(entry =>
                        entry.name.includes(
                            "google.com/maps/preview/directions"
                        )
                    )
                    .sort((a, b) => b.startTime - a.startTime);

                if (!requests.length) {
                    throw new Error(
                        "No Google Maps directions request found. " +
                        "Open a route first, wait for it to load, and retry."
                    );
                }

                const response = await fetch(requests[0].name, {
                    credentials: "include"
                });

                if (!response.ok) {
                    throw new Error(
                        `Google Maps request failed: HTTP ${response.status}`
                    );
                }

                let text = await response.text();

                // remove Google's XSSI protection prefix
                if (text.startsWith(")]}'")) {
                    text = text.slice(4);
                }

                const root = JSON.parse(text);

                // these are undocumented internal Google Maps fields.
                const routes = root?.[0]?.[1];
                const geometries = root?.[0]?.[7];

                if (!Array.isArray(routes) ||
                    !Array.isArray(geometries)) {
                    throw new Error(
                        "Unexpected Google Maps response structure."
                    );
                }

                function decodeGeometry(geometry) {
                    const latDeltas = geometry?.[0];
                    const lonDeltas = geometry?.[1];

                    if (
                        !Array.isArray(latDeltas) ||
                        !Array.isArray(lonDeltas) ||
                        latDeltas.length !== lonDeltas.length
                    ) {
                        throw new Error("Invalid route geometry.");
                    }

                    let lat = 0;
                    let lon = 0;
                    const points = [];

                    for (let i = 0; i < latDeltas.length; i++) {
                        lat += Number(latDeltas[i]);
                        lon += Number(lonDeltas[i]);

                        const latitude = lat / 1e7;
                        const longitude = lon / 1e7;

                        if (
                            !Number.isFinite(latitude) ||
                            !Number.isFinite(longitude) ||
                            Math.abs(latitude) > 90 ||
                            Math.abs(longitude) > 180
                        ) {
                            throw new Error(
                                "Invalid coordinate in route geometry."
                            );
                        }

                        points.push([latitude, longitude]);
                    }

                    return points;
                }

                const decodedRoutes = geometries
                    .map((geometry, index) => {
                        try {
                            return {
                                index,
                                points: decodeGeometry(geometry)
                            };
                        } catch (error) {
                            console.warn(
                                "Skipping invalid route geometry:",
                                index,
                                error
                            );
                            return null;
                        }
                    })
                    .filter(route =>
                        route && route.points.length >= 2
                    );

                if (!decodedRoutes.length) {
                    throw new Error(
                        "No usable route geometry was found."
                    );
                }

                // return only serializable coordinate data
                return decodedRoutes[0].points;
            }
        });

        const points = results?.[0]?.result;

        if (!Array.isArray(points) || points.length < 2) {
            // TODO: where should validation be
            throw new Error("No route was found. (refresh or make a route to fix)");
        }

        return points;
    }

    // Validate coordinates
    function validatePoints(points) {
        if (!Array.isArray(points) || points.length < 2) {
            throw new Error("The route must contain at least two points.");
        }

        return points.map((point, index) => {
            if (!Array.isArray(point) || point.length < 2) {
                throw new Error(`Invalid coordinate at index ${index}.`);
            }

            const lat = Number(point[0]);
            const lon = Number(point[1]);

            if (
                !Number.isFinite(lat) ||
                !Number.isFinite(lon) ||
                Math.abs(lat) > 90 ||
                Math.abs(lon) > 180
            ) {
                throw new Error(
                    `Invalid coordinate at index ${index}: ${lat}, ${lon}`
                );
            }

            return [lat, lon];
        });
    }

    // Draw the route on the map
    function renderRoute(points) {
        if (routeLayer) {
            map.removeLayer(routeLayer);
            routeLayer = null;
        }

        routeLayer = L.polyline(points, {
            color: "#075cff",
            weight: 5,
            opacity: 0.9,
            lineCap: "round",
            lineJoin: "round",
            smoothFactor: 0
        }).addTo(map);

        // recalculate dimensions before fitting the route.
        map.invalidateSize({ pan: false });

        // fit the route once when it is loaded.
        map.fitBounds(routeLayer.getBounds(), {
            padding: [30, 30],
            maxZoom: 15,
            animate: false
        });

        const cleanIntegerZoom = Math.floor(map.getZoom());
        map.setView(map.getCenter(), cleanIntegerZoom, { animate: false });

        console.log("Route points:", points.length);
        console.log("Route bounds:", routeLayer.getBounds().toBBoxString());
        console.log("Adjusted Integer Zoom:", map.getZoom());

        return routeLayer;
    }

    // Generate GPX
    function createGPX(points) {
        const trackPoints = points.map(([lat, lon]) =>
            `      <trkpt lat="${lat}" lon="${lon}"></trkpt>`
        ).join("\n");

        return `<?xml version="1.0" encoding="UTF-8"?> 
                <gpx version="1.1" creator="Google Maps GPX Exporter" xmlns="http://www.topografix.com/GPX/1/1">
                    <trk>
                        <name>Google Maps Route</name>
                        <trkseg>
                            ${trackPoints}
                        </trkseg>
                    </trk>
                </gpx>`;
    }

    // Download GPX
    function downloadGPX(gpx) {
        const blob = new Blob([gpx], {
            type: "application/gpx+xml;charset=utf-8"
        });

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;
        link.download = `google-maps-route-${Date.toISOString()}.gpx`;

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    //  map screenshot 
    //  TODO: how to display the image
    async function captureMap() {
        if (!outputImage) return;

        // get the current exact center and zoom before snapping (fractional zoom no supported)
        const currentCenter = map.getCenter();
        const currentZoom = Math.floor(map.getZoom());

        // snap the map instantly to position (no animations/pans)
        map.setView(currentCenter, currentZoom, { animate: false });

        // force the map container to recalculate its size and resize
        map.invalidateSize({ pan: false });

        // export function (trigger when safe)
        const doExport = () => {
            leafletImage(map, (error, canvas) => {
                if (error) {
                    console.error("Map export failed:", error);
                    return;
                }
                outputImage.src = canvas.toDataURL("image/png");
                outputImage.style.display = "block";
            });
        };

        // if Leaflet is currently animating or loading tiles
        if (map._animating || map.layerManager?._loading) {
            // if busy moving or adjusting, wait for the absolute end of the movement
            map.once('moveend', doExport);
        } else {
            // run it on the next macro-task to let any micro-tasks clear
            setTimeout(doExport, 100);
        }
    }

    // button handlers

    downloadButton.addEventListener("click", async () => {
        downloadButton.color = 0;
        downloadButton.disabled = true;
        if (gpx) {
            downloadGPX(gpx);
            renderButton.disabled = false;
        } else {
            throw new Error(
                "Excract a route first"
            );
        }
    });

    renderButton.addEventListener("click", async () => {
        renderButton.disabled = true;

        try {
            if (!chrome?.tabs || !chrome?.scripting) {
                throw new Error(
                    "Chrome extension APIs are unavailable."
                );
            }

            const [tab] = await chrome.tabs.query({
                active: true,
                currentWindow: true
            });

            if (!tab?.id || !tab.url?.includes("google.com/maps")) {
                throw new Error(
                    "Open Google Maps and load a route first."
                );
            }

            renderButton.textContent = "Extracting route...";

            const rawPoints = await extractGoogleMapsRoute(tab.id);
            const points = validatePoints(rawPoints);

            renderButton.textContent = "Rendering route...";
            renderRoute(points);

            // create and download the GPX independently of the screenshot.
            gpx = createGPX(points);
            downloadButton.disabled = false;

            renderButton.textContent = "Capturing map...";
            await captureMap();

            console.log(
                `Successfully exported ${points.length} route points.`
            );

            renderButton.textContent = "Extract Route";
        } catch (error) {
            console.error("GPX export failed:", error);
            alert(`GPX export failed: ${error.message}`);
            renderButton.textContent = "Extract Route";
        } finally {
            renderButton.disabled = false;
        }
    });
});