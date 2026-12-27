<p align="center"><img src="assets/icon.svg" width="96" alt="Squawk icon"></p>

<h1 align="center">Squawk</h1>

<p align="center">A live flight tracker for Windows, with experimental macOS and Linux builds, built on open ADS-B data.<br>
Every aircraft is a flight progress strip, like the paper ones used in control towers: the colored edge is its altitude, on the strip and on the map.</p>

![Squawk main window](docs/screenshot-map.png)

## How to read a strip

- **The colored edge** is the altitude, from orange near the ground to purple at cruise. Aircraft on the map use the same color.
- **The struck-out number** is the previous altitude, crossed out in pen when the aircraft climbs or descends.
- **The strip that sticks out** is the open flight, with its photo, route and data in the card on the right.
- **Red strips at the top** are aircraft sending an emergency squawk (7500, 7600, 7700).

## Features

- **Map first** – the map fills the window. The panel on the left folds down to the search box with <kbd>Ctrl</kbd>+<kbd>B</kbd>, the flight card opens only when you need it.
- **Light and dark** – follows the Windows theme, or force one in Settings. The map background can follow it too.
- **Sortable strips** – sort by flight, type, altitude or speed, and show all aircraft, only those airborne or only those on the ground.
- **Altitude scale** – the bar chart at the bottom right counts the aircraft in each 5,000 ft band. Click a band to see only those.
- **Live map** – aircraft move smoothly between updates, with callsign labels and silhouettes by aircraft type (airliner, regional, business jet, turboprop, helicopter, glider…).
- **Full flight path** – select a flight to see its whole route since takeoff, colored by altitude, not just the part since you opened the app. *Whole route* zooms the map to fit it.
- **Follow mode** – keep the selected aircraft centered while it flies.
- **Flight card** – route with progress, distance and time to go, altitude, speed, heading, vertical rate, squawk (with a warning for emergency codes), country of registration, photos with photographer credits, aircraft type, registration, operator and age.
- **Route and times** – origin and destination, checked against where the aircraft actually took off and where it is heading (route databases are often out of date), plus scheduled and actual or estimated times with the delay in minutes (needs a free AeroDataBox key).
- **Airports on the map** – about 73,000 airports, heliports and seaplane bases worldwide, with chart-style symbols shown by zoom level. Click one for its details and a departures/arrivals board.
- **Three map styles** – dark, light and cloud-free satellite imagery.
- **English and Italian** – follows the Windows language, switchable in Settings.
- **Aviation or metric units** – feet and knots, or metres and km/h.
- **Built to save credits** – limit the queried area and the number of aircraft shown when zoomed out. The status bar shows how many OpenSky credits you have left today.
- **Search worldwide** – find an aircraft by flight number, callsign, registration or hex code, even outside the visible area.
- **Weather** – rain radar, winds aloft at three altitudes, METAR and TAF in airport popups, SIGMET areas, and a headwind or tailwind estimate for the selected flight.
- **3D view** – satellite map with terrain, all aircraft at altitude and the selected flight’s path as a 3D ribbon; true or exaggerated altitude.
- **The open flight stays** – its position and full route remain on the map even when it leaves the queried area, for example after *Whole route*, in 2D and 3D.
- **More position sources** – OpenSky, adsb.lol, airplanes.live or your own ADS-B receiver.
- **Alerts** – watch flights, registrations or airlines, get emergency squawk warnings and see what is flying above your home.
- **Tray mode** – optionally keep running when the window is closed.
- **Flight profile, filters and export** – altitude and speed chart, saved filters, KML/GPX/CSV export and map screenshots.
- **Sighting log and night shadow** – keep a record of the aircraft you have seen and show day and night on the map.
- **Keyboard** – <kbd>Ctrl</kbd>+<kbd>F</kbd> to search, <kbd>Enter</kbd> to open the first result, arrow keys to move through the strips, <kbd>Esc</kbd> to close the card.

| Dark theme | 3D view |
| --- | --- |
| ![Dark theme](docs/screenshot-dark.png) | ![3D view](docs/screenshot-3d.png) |

| Satellite map | Settings |
| --- | --- |
| ![Satellite map](docs/screenshot-satellite.png) | ![Settings](docs/screenshot-settings.png) |

## Download

Get the latest installer (`Squawk-Setup-x.y.z.exe`) or the portable version (`Squawk-Portable-x.y.z.exe`) from the **Releases** page. Windows 10 or later.

Experimental builds are also available for macOS (`.dmg`, Intel and Apple silicon) and Linux (`.AppImage`).

On macOS, if the app is reported as damaged, run `xattr -cr /Applications/Squawk.app`.

The app is not code-signed, so Windows SmartScreen may warn you the first time: choose *More info → Run anyway*.

## Connect a free OpenSky account (recommended)

Without an account, OpenSky allows 400 credits a day, which lasts a few hours. A free account raises that to 4,000:

1. Sign in at [opensky-network.org](https://opensky-network.org) and open the **Account** page.
2. Create an **API client** and copy its client ID and secret.
3. In Squawk open **Settings → API keys**, paste them and press **Verify and save**.

Optional: an [AeroDataBox](https://www.aerodatabox.com) key from RapidAPI (free plan available) unlocks scheduled and actual flight times and airport boards.

All keys are stored only on your PC, encrypted with your Windows account.

## Build from source

Requires [Node.js](https://nodejs.org) 20 or later.

```bash
npm install
npm start          # run the app
npm run build      # portable .exe in dist/
npm run dist       # installer + portable .exe in dist/
```

Pushing a tag such as `v4.0.0` makes the GitHub Actions workflow build the Windows, macOS and Linux files and attach them to a new release.

### Project layout

| Path | What it is |
| --- | --- |
| `main.js` | Electron main process: data requests, API keys, window |
| `preload.js` | The small, safe bridge between the page and the main process |
| `index.html` | All the panels, with no inline script |
| `renderer/tokens.css` | Fonts, colors and sizes for both themes: start here to change the look |
| `renderer/style.css`, `strips.css` | Layout and controls; the paper strips |
| `renderer/app.js` | Map, aircraft, data refresh |
| `renderer/strips.js`, `card.js`, `shell.js` | Flight list; flight card; theme, panels and settings |
| `renderer/` (other files) | Airports, weather, alerts, tools, 3D view, search, translations |
| `data/airports.json` | Airport database (from OurAirports) |
| `assets/`, `build/` | App icon, fonts |

## Data sources and credits

| Data | Source | Terms |
| --- | --- | --- |
| Live positions, aircraft database | [OpenSky Network](https://opensky-network.org) | Non-commercial use |
| Routes, aircraft details | [adsbdb](https://www.adsbdb.com), [hexdb.io](https://hexdb.io) | Free access |
| Schedules (optional) | [AeroDataBox](https://www.aerodatabox.com) | Your own key |
| Photos | [Planespotters.net](https://www.planespotters.net), [airport-data.com](https://www.airport-data.com) | Credited and linked; non-commercial use |
| Alternative positions, search | [adsb.lol](https://adsb.lol) | ODbL |
| Alternative positions | [airplanes.live](https://airplanes.live) | Non-commercial use |
| Rain radar | [RainViewer](https://www.rainviewer.com) | Personal and educational use, attribution required |
| Winds aloft | [Open-Meteo](https://open-meteo.com) | CC BY 4.0; free API for non-commercial use |
| METAR, TAF, SIGMET | [Aviation Weather Center](https://aviationweather.gov) (NOAA/NWS) | US government service |
| 3D map | [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://openmaptiles.org), data from OpenStreetMap | Attribution required |
| Terrain | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen, AWS Open Data) | [Source attributions](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Airports | [OurAirports](https://ourairports.com/data/) | Public domain |
| Dark and light map | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL |
| Satellite map | [Sentinel-2 cloudless](https://s2maps.eu) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024) | Free for non-commercial use |

Because several of these sources allow only non-commercial use, Squawk must not be used commercially as it is.

### Libraries

[Leaflet](https://leafletjs.com) (BSD-2-Clause), [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause), [Electron](https://www.electronjs.org) (MIT), [electron-updater](https://www.electron.build) (MIT). Typefaces: [B612 and B612 Mono](https://github.com/polarsys/b612), drawn for aircraft cockpit screens (SIL Open Font License 1.1, see `assets/fonts/OFL.txt`).

## Good to know

Weather and flight data are **not for operational or navigational use**. Alerts work only while the app is running.

Squawk is an independent project and is not affiliated with Flightradar24 or with any of the data providers above. Coverage depends on community-operated receivers, so some areas and flights may have gaps, and some details (photos, age, schedules) are not available for every aircraft.

## License

The Squawk code, icons and documentation are released under the [MIT License](LICENSE). Third-party data keeps its own terms, listed above.

**Co-authored by Claude (Anthropic)**
