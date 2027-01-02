# Changelog

## 1.9.0 - 2027-01-02

### Features
- **External limit in the diagnostics**: `external_limit` in `entities` takes the temporary ceiling an external manager sends (a sensor or a number in A). The charger's setting, that limit and the measured current then read side by side, each with the age of its reading, in place of the requested and measured rows. A value with no reading is *Unknown*, never 0, and no cause is guessed. Without it, nothing changes (#43).

### Performance
- **Mini card**: no longer measures its status pill, and lays the page out, at every state change of the house: only once drawn again

## 1.8.1 - 2027-01-01

### Fixes
- **`animations: false`** stops everything that moves in the card: its transitions too, and what still moved outside the illustrated header. Its states and its buttons stay.

### Performance
- The JavaScript files of the release are minified: they are about a quarter smaller, so dashboards download and read them faster. Nothing else changes.

## 1.8.0 - 2026-12-28

### Features
- **Your own car on the charger**: one of the 456 cars of the catalogue, in a factory paint or any other colour, picked in the visual editor (search, brands, paints) or in YAML (`model` and `paint`, for the card or for each line of `cars`). The drawings are served by jsDelivr and loaded only when a car is chosen; without a choice nothing changes.

## 1.7.0 - 2026-12-27

### Features
- **Illustration**: a new car, `vehicle: retro_city` (a small retro hatchback, green unless `color` says otherwise), its nose to the wallbox. It is the default one; `vehicle: sedan` brings the saloon back.

### Fixes
- With the classic header (`show_scene: false`), a page scrolled to its end no longer moves up when the card is drawn again.
- When a value changes, the card is updated in place instead of being written again: hover, focus, scroll and animations are kept.

## 1.6.1 - 2026-12-26

### Fixes
- The dashboard no longer jumps back up when the card is drawn again.

## 1.6.0 - 2026-12-25

### Features
- **Diagnostics**: a read-only section, folded under the controls, explains a charge that does not follow the current asked for: the requested, allowed and measured currents, the limitation or the suspension and its origin, what the charge waits for and the scheduled resume, an estimate being kept apart. Only what the charger's integration states is shown (Easee, Peblar, Zaptec, go-e, Wattpilot, Wallbox, Ohme, Tesla Wall Connector, OCPP, myenergi, V2C); what is missing reads *Unknown*, never 0 A, and no cause is guessed. With V2C's dynamic control on, the requested current says so, as the setpoint may not be the one applied. The section only shows when the charger gives more than the requested current; `show_diagnostics: false` hides it, and `entities` sets its roles: `requested`, `allowed`, `measured`, `limit_reason`, `pause_reason`, `resume_condition`, `resume_time`, `resume_estimate` (#43).

## 1.5.3 - 2026-12-12

### Fixes
- **The cards no longer stay in English on the first opening of the app**: only English ships in the bundle, every other language is fetched when a card first needs it, and the cards are redrawn once it is in. That redraw only reached the cards attached to the page, while Home Assistant builds a view's cards and gives them their state before attaching them (one by one in the masonry view, and a cached view keeps them detached): a card drawn in English meanwhile kept English until the page was reloaded, whatever its `language` option. Every card and visual editor configured so far is now redrawn, attached or not; the language picked in Home Assistant's profile is fetched at start-up even when the page does not show it yet; and a language file that fails to load (a cold start, a network hiccup) is fetched again a few times, with a growing delay, instead of leaving English for good.
- **Buttons per the ha-* charter**: no filled button any more — Start / Pause / Resume / Stop are outlined in the state colour with the icon in that colour; Unlock cable, the current limit's − / + control, the presets and the charge modes are outlined on a see-through face, the picked preset or mode with an outline in the state colour instead of a tinted fill; 18 px radius, 13 px text, same height. The session tiles take the 10 px radius.

## 1.5.2 - 2026-12-05

### Fixes
- A charger whose status still reads *connected* / *ready* while the car draws a charge (1 kW and more, or its charging binary sensor on) is shown charging, with the **Stop** button instead of **Start**; a little standby power is still no charge, and a pause switch that holds the charge back keeps it paused (#36).

## 1.5.1 - 2026-11-27

### Fixes
- Fronius Wattpilot: no longer shows a car plugged in when there is none. A sensor saying whether a car is connected (the Wattpilot's *carConnected*: *no car* / *ready* / *charging* / *complete*) is now taken as the plug, not as the status, and a plug saying no car wins over a status still reading waiting or charged; without a status sensor, it tells the state too, errors included (#30).
- The plug sensor is told by the entity's own name, without the device's (a *Car Charger* device, a *Wall Connector* in every entity id), and never a cloud, network or error sensor; a text it does not understand (in any language) leaves the state to the status instead of meaning a car is there.
- Several cars: a car's `plug` may be a text sensor too (*no car* / *ready*…), not only a binary sensor.

## 1.5.0 - 2026-11-27

### Features
- Charge mode on the main screen: the charger's charge mode select (Fronius Wattpilot's *Default / Eco / Next Trip*, zappi's *Fast / Eco / Eco+*…) is a row of pills under the controls, the current mode lit; `show_mode: false` hides it, `entities.mode` picks it (#27).
- Several cars on one charger: `cars` lists each car's battery level, with an optional `plug` sensor, `name`, `vehicle` and `color`; the car plugged in last is shown with its name, body and paint, else the level of each car (#28).
- Fronius Wattpilot (mk-maddin's integration) is a known charger integration (#27).

### Fixes
- Fronius Wattpilot: the session energy (*Connection Charged*) and the lifetime total (*Totally Charged*) are no longer swapped; a sensor named *total* is never taken for the session, and the energies per ID chip for neither (#27).

## 1.4.1 - 2026-11-27

### Fixes
- Tiles have the 10 px corner radius shared by the ha-* cards.

## 1.4.0 - 2026-11-24

### Features
- Paused: a car plugged in and held back (V2C's pause switch on, a status saying *paused*) reads *Paused*, and the start button *Resume* (#20).
- Charging power as a tile: while charging with no session cost (V2C), the tiles are the session energy, the time and the power (#20).
- Current presets: a tap on the limit between − and + opens 6, 10, 13, 16, 20, 25 and 32 A (those within the limit's range); a preset sets the limit. `current_presets` sets them, `false` removes them (#20).
- Settings: the charger's own switches, selects and numbers that no role uses (V2C's dynamic control and its modes, a schedule, a minimum current…), folded under the controls, with a toggle, a list or − / + each; a click elsewhere folds them back. `settings` picks them, `show_settings: false` hides them (#20).

### Fixes
- Last session no longer reads 0.0 kWh once the charger resets its session energy (V2C, when the car leaves): the last value above 0 of the past week's history is shown, and no tile at all meanwhile (#20).

## 1.3.1 - 2026-11-24

### Maintenance
- The card source is split into ES modules: `src/ev-charger-card/` (entry `src/ev-charger-card/index.js`), `src/shared/` (entry `src/shared/index.js`), cut at its sections, with the translations in one file per language (`i18n/<lang>.js`). `scripts/bundle.mjs` concatenates them back, in their original order, into the same single file and per-language files as before; the tests evaluate that bundle.

## 1.3.0 - 2026-11-23

### Features
- V2C Trydan chargers, with the built-in V2C integration, V2C Trydan (Rain1971) and V2C Cloud (samuelebistoletti): their entities are read from their translation keys — charge power (not the house, solar or home battery power), session energy, charge time, the `Intensity` setpoint as the current limit (not `Max intensity`), the pause switch and the charger lock. Their "meter / slave error" sensor, which reports the house meter's link, no longer shows the charger in error.
- Charger states in V2C's Spanish and Italian wording (*Manguera conectada (CARGANDO)*, *Vehículo conectado (inactivo)*, *In carica*…), and *Vehicle connected (idle)* read as a car waiting.
- New `charging` role: a `battery_charging` binary sensor tells charging from waiting when the charger has no status sensor.
- Charging time given as an *HH:MM:SS* text.
- Discovery: the charging power is no longer taken from a house, solar or home battery power sensor of the same device.
- README: V2C in the supported integrations, with its logo.

## 1.2.4 - 2026-11-22

### Performance
- Card picker: the previews are back (`preview: true`), and light. Each card's preview is drawn only once it scrolls into view of Home Assistant's card picker, which otherwise builds the preview of every card at once: until then it holds Home Assistant's state (no render, no history request, no animation). On a dashboard or in the card editor the card is drawn as before.

## 1.2.3 - 2026-11-22

### Performance
- Card picker: the cards no longer ask Home Assistant for a live preview (`preview: false` in `window.customCards`). The picker drew every card at once (history requests, animations), which made the list slow to open; it now shows each card's description instead.

## 1.2.2 - 2026-11-20

### Performance
- The bundle no longer carries the room cards' code the charger card never runs (room discovery, room grids, toggle cards, room overview fields and their styles): about 500 lines and 27 KB less to download (126 KB with the English strings).
- The shared translation table keeps only the strings the charger card asks for and its own table lacks: about 680 entries less across the 22 languages (bundle 124.7 KB, smaller language files).

- The charger's entities are looked for again only when one of its own states changes, not on every state change of the home.

### Fixes
- Discovery: a smart plug named like a phone, laptop, watch or tool charger (with a power sensor) is no longer offered as a car charger when no charger integration is found.
- README: a Prerequisites section, as in the other cards.
- README: the options table tells which card each option applies to (`both` / `mini`) and which ones are YAML only, like the other cards.

### Maintenance
- New test: every top-level declaration and every method of the sources is used, and the shared translations hold no string the card never asks for.

## 1.2.1 - 2026-11-18

### Fixes
- Illustrated header: `auto` now follows the Home Assistant theme alone — a light theme keeps the day picture after sunset, a dark theme still shows the night one.

## 1.2.0 - 2026-11-17

### Features
- **Illustrated header, harmonised with the other cards**: 90 px high on the full card and the mini card, title and readings on the sky at the left, the scene at the right and a **concrete strip** edge to edge at the bottom (day and night variants).
- **House wall instead of the garage**: the wallbox (bigger, as the car) is mounted against a rendered façade with its plinth and wall lamp (lit at night), its left edge fading softly into the sky; the sun, or the moon and stars, over a low hill.
- **The header's icon is a car in the state's colour**: blue charging, amber plugged in, green charged, grey no car or offline, red error — by day and by night.
- **Status pill after the title on every card**: a dot and the state in the icon's colour, right after the title (the mini card's level in large, or the charger's name), the charging power moved to the subtitle; it stays beside the title only when the whole title and its whole label fit there (measured, in every language), else it takes the level's line under the subtitle (the subtitle then on one line); only its dot stays when its label does not fit there or above the drive, and on cards of 200 px or less. The classic header (`show_scene: false`) of both cards follows the same rule.
- **Detail button in the corner**: the mini card's expand / collapse button is the 24 px round glass button at the top right of the header (it was 28 px), and in the top right corner without the illustration.
- Night picture with the dark theme even while the sun is up

## 1.1.0 - 2026-11-16

### Features
- **Nine cars for the illustration** (`vehicle`): a saloon (`sedan`, default), a five-door hatchback (`hatch`), an estate (`estate`), a fastback crossover with a black glass roof and aero wheel covers (`crossover`), a coupé SUV (`coupe_suv`), a small urban SUV (`small_suv`), an SUV with roof rails and black wheel-arch cladding (`suv`), a city car (`city`) and an MPV / van (`van`). In the visual editor.
- **Paint** (`color`): white, silver, grey, black, blue, red or green; none keeps white in a light theme and graphite in a dark one. In the visual editor.
- **Day and night backdrop**, in the colours of the flight and train boards: the sky (sun and clouds, or stars and the moon), hills, the garage the wallbox hangs on (its window lit at night) and a paved drive. `illustration_theme`: `auto` (follows `sun.sun`, else the dark theme), `day` or `night`. In the visual editor.
- **Illustrated header**, as on the flight and train boards: the scene sits at the right of the card's top and fades into the sky, with the icon, name, state chip and battery bar on the sky at its left (the glass pill is gone). The **mini card** becomes the same banner, lower: battery ring, level in large, state chip and key readings. `show_scene: false` keeps a classic header and the two-line mini card.
- **`show_background: false`**: hides the backdrop (sky, hills, garage, drive) and keeps the wallbox, the cable and the car on the card itself, the header in the theme's colours. In the visual editor.
- **A finer car**: real proportions, larger wheels in tight arches (five twin-spoke alloys with the brake disc behind, or flat aero covers), paint with curvature, a shoulder highlight and lit arch lips, tinted glass with a satin trim and sky reflections, lamps in dark housings, flush handles, wheel wells, contact shadows and a faint reflection on the floor. The charging port moves to the rear wing, off the wheel arch.

## 1.0.0 - 2026-11-14

### Features
- **EV charger card** (`custom:ev-charger-card`): the charger illustrated — the wallbox with its LED ring, the cable and the car, on a wall and a floor following the light or dark theme, with a glass pill for the car's battery level (`battery`) or the charging power. Energy flows along the cable while charging and the LED ring breathes (`animations`).
- **Five states** from the charger's status in the integration's own words: charging (blue), plugged in (amber), charged (green), no car (grey, no car drawn), error (red, the charger's error under the illustration); offline when it cannot report. Without a status sensor, the power and the plug sensor tell.
- **Three tiles** chosen by state among what the charger reports (session energy, time and cost; current limit, last session, lifetime total).
- **Controls**: Pause / Start (the charger's buttons or its charging switch), Unlock cable once charged, the current limit in steps within the number's range, and the cable lock (`show_controls`).
- **Discovery** of the charger (known charger integrations first) and of each entity on its device by device class, unit and domain; `entities` overrides any role.
- **EV charger mini card** (`custom:ev-charger-mini-card`): two lines, a battery ring as the badge (or the power against `max_power`), the key readings as pills, a zoom to the full card.
- Options: `device`, `entity`, `title`, `show_title`, `navigation_path`, `battery`, `show_scene`, `animations`, `show_controls`, `max_power`, `zoom`, `entities`, `language`. All in the visual editor.
- Labels in 22 languages (English in the bundle, the others loaded on demand), screenshots in light and dark, charging animations.
