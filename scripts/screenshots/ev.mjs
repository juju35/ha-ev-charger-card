// Renders the EV charger cards with a mock charger and saves the README screenshots.
// Usage: npm install && npm run build && node scripts/screenshots/ev.mjs
import { pair, shoot } from "./harness.mjs";
import { setup } from "./mock.mjs";

// Stills with animations: false. The LED ring is a CSS animation the screenshot stops, but the particles along the cable
// are SVG animations it does not: they would land elsewhere at each run, and every capture would count as changed.
const still = (file, s) => pair(file, { ...s, config: { animations: false, ...s.config } });
const scenes = ["charging", "waiting", "done", "idle", "error"].flatMap((scene) => still(scene, { scene }));
// Paused, with the current presets open; the charger's own settings unfolded.
const controls = [...still("paused-presets", { scene: "paused", open: ".sv" }), ...still("settings", { scene: "waiting", settings: true, open: ".sh" })];
// The diagnostics unfolded: a charge reduced by the home's load balancing, then one waiting for its schedule
// (ev-diagnostics-limited, ev-diagnostics-paused).
const diagnostics = ["limited", "paused"].flatMap((diag) => still(`diagnostics-${diag}`, { scene: diag === "limited" ? "charging" : "waiting", diag, open: '[data-k="diagnostics"]' }));
// The charge mode row, and two cars sharing the charger (none known plugged in: both levels): ev-mode-cars.
const cars = [{ entity: "sensor.car_battery", name: "Saloon" }, { entity: "sensor.car2_battery", name: "Crossover" }];
const mode = still("mode-cars", { scene: "waiting", settings: true, cars: true, config: { cars } });
// The other cars of the illustration (`vehicle`), the retro city car being the default (ev-charging): ev-vehicle-sedan and so on, and a few paints (`color`).
const vehicles = ["sedan", "hatch", "estate", "crossover", "coupe_suv", "small_suv", "suv", "city", "van"].flatMap((vehicle) =>
  still(`vehicle-${vehicle.replace("_", "-")}`, { scene: "charging", config: { vehicle } }),
);
const bare = still("no-background", { scene: "charging", config: { show_background: false } });
const themes = ["day", "night"].flatMap((theme) => still(theme, { scene: "charging", config: { illustration_theme: theme } }));
const colors = ["blue", "red", "black"].flatMap((color) => still(`color-${color}`, { scene: "charging", config: { color } }));
// A car of the catalogue (`model`): ev-catalogue.
const catalogue = still("catalogue", { scene: "charging", config: { model: "renault-5-e-tech" } });
await shoot({ prefix: "ev", tag: "ev-charger-card", shots: [...scenes, ...controls, ...diagnostics, ...mode, ...vehicles, ...colors, ...catalogue, ...themes, ...bare, ...still("compact", { scene: "charging", config: { show_scene: false } })], setup });
await shoot({
  prefix: "ev-mini",
  tag: "ev-charger-mini-card",
  shots: [...still("charging", { scene: "charging" }), ...still("waiting", { scene: "waiting" }), ...still("zoom", { scene: "charging", open: ".zoom" }), ...still("no-background", { scene: "charging", config: { show_background: false } })],
  setup,
});
