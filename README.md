<p align="center"><img src="assets/icon.svg" width="96" alt="SkyScope icon"></p>

<h1 align="center">SkyScope</h1>

<p align="center">A live flight tracker for Windows, built on open ADS-B data.<br>
Aircraft glide smoothly across the map and are colored by altitude, so you can read the traffic at a glance.</p>

![SkyScope main window](docs/screenshot-map.png)

## Features

- **Live map** – aircraft move smoothly between updates, with callsign labels and silhouettes by aircraft type (airliner, regional, business jet, turboprop, helicopter, glider…).
- **Full flight path** – select a flight to see its whole route since takeoff, colored by altitude, not just the part since you opened the app. *Whole route* zooms the map to fit it.
- **Follow mode** – keep the selected aircraft centered while it flies.
- **Flight card** – altitude, speed, heading, vertical rate, squawk (with a warning for emergency codes), country of registration, photos with photographer credits, aircraft type, registration, operator and age.
- **Route and times** – origin and destination, checked against where the aircraft actually took off and where it is heading (route databases are often out of date), plus scheduled and actual or estimated times with the delay in minutes (needs a free AeroDataBox key).
- **Airports on the map** – about 73,000 airports, heliports and seaplane bases worldwide, shown by zoom level. Click one for its details and a departures/arrivals board.
- **Three map styles** – dark, light and cloud-free satellite imagery.
- **English and Italian** – follows the Windows language, switchable in Settings.
- **Aviation or metric units** – feet and knots, or metres and km/h.
- **Built to save credits** – limit the queried area and the number of aircraft shown when zoomed out. The sidebar shows how many OpenSky credits you have left today.
- **Keyboard** – <kbd>Ctrl</kbd>+<kbd>F</kbd> to search, <kbd>Enter</kbd> to open the first result, <kbd>Esc</kbd> to close the card.

| Settings | Satellite map |
| --- | --- |
| ![Settings](docs/screenshot-settings.png) | ![Satellite map](docs/screenshot-satellite.png) |

## Download

Get the latest installer (`SkyScope-Setup-x.y.z.exe`) or the portable version (`SkyScope-Portable-x.y.z.exe`) from the **Releases** page. Windows 10 or later.

The app is not code-signed, so Windows SmartScreen may warn you the first time: choose *More info → Run anyway*.

## Connect a free OpenSky account (recommended)

Without an account, OpenSky allows 400 credits a day, which lasts a few hours. A free account raises that to 4,000:

1. Sign in at [opensky-network.org](https://opensky-network.org) and open the **Account** page.
2. Create an **API client** and copy its client ID and secret.
3. In SkyScope open **Settings → API keys**, paste them and press **Verify and save**.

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

Pushing a tag such as `v1.1.0` makes the GitHub Actions workflow build both files and attach them to a new release.

### Project layout

| Path | What it is |
| --- | --- |
| `main.js` | Electron main process: data requests, API keys, window |
| `preload.js` | The small, safe bridge between the page and the main process |
| `index.html`, `renderer/` | The interface: map, aircraft, airports, translations, styles |
| `data/airports.json` | Airport database (from OurAirports) |
| `assets/`, `build/` | App icon |

## Data sources and credits

| Data | Source | Terms |
| --- | --- | --- |
| Live positions, aircraft database | [OpenSky Network](https://opensky-network.org) | Non-commercial use |
| Routes, aircraft details | [adsbdb](https://www.adsbdb.com), [hexdb.io](https://hexdb.io) | Free access |
| Schedules (optional) | [AeroDataBox](https://www.aerodatabox.com) | Your own key |
| Photos | [Planespotters.net](https://www.planespotters.net), [airport-data.com](https://www.airport-data.com) | Credited and linked; non-commercial use |
| Airports | [OurAirports](https://ourairports.com/data/) | Public domain |
| Dark and light map | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL |
| Satellite map | [Sentinel-2 cloudless](https://s2maps.eu) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024) | Free for non-commercial use |

Because several of these sources allow only non-commercial use, SkyScope must not be used commercially as it is.

## Good to know

SkyScope is an independent project and is not affiliated with Flightradar24 or with any of the data providers above. Coverage depends on community-operated receivers, so some areas and flights may have gaps, and some details (photos, age, schedules) are not available for every aircraft.

## License

The SkyScope code, icons and documentation are released under the [MIT License](LICENSE). Third-party data keeps its own terms, listed above.

**Co-authored by Claude (Anthropic)**
