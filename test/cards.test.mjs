import assert from "node:assert/strict";
import { test } from "node:test";
import { makeHass, st } from "./hass.mjs";
import { fakeNode, load } from "./load.mjs";

const ev = load();
const { cards } = ev;
const json = (v) => JSON.parse(JSON.stringify(v));

// A card whose shadow root answers every selector with nodes recording their click listeners.
const make = (tag, config, hass = makeHass()) => {
  const card = new cards[tag]();
  card.attachShadow();
  const nodes = {};
  // No <ha-card> yet at each draw: the whole card is written, for the tests to read.
  card.shadowRoot.querySelector = (s) => (s === "ha-card" ? null : (nodes[s] ||= fakeNode()));
  card._nodes = nodes;
  card.setConfig({ type: `custom:${tag}`, ...config });
  card.hass = hass;
  return card;
};
const click = (card, sel) => card._nodes[sel].listeners.click({ stopPropagation() {} });

test("both cards are registered, with their editors and a picker entry", () => {
  for (const tag of ["ev-charger-card", "ev-charger-mini-card"]) {
    assert.ok(ev.customElements.get(tag), tag);
    assert.ok(ev.customElements.get(`${tag}-editor`), `${tag}-editor`);
  }
  assert.deepEqual(json(ev.window.customCards.map((c) => c.type)), ["ev-charger-card", "ev-charger-mini-card"]);
});

test("states: the integrations' words brought down to five", () => {
  const cases = {
    charging: "charging",
    Charging: "charging",
    connected_charging: "charging",
    awaiting_start: "waiting",
    ready_to_charge: "waiting",
    "Paused by user": "waiting",
    "Waiting for car demand": "waiting",
    WaitCar: "waiting",
    plugged_in: "waiting",
    completed: "done",
    connected_finished: "done",
    Complete: "done",
    disconnected: "idle",
    "Waiting for car": "idle",
    unplugged: "idle",
    Idle: "idle",
    error: "error",
    Fault: "error",
    Ready: "idle",
    no_ev_connected: "idle",
    not_charging: "waiting",
    charging_stopped: "waiting",
    Finishing: "done",
    Reserved: "waiting",
    Faulted: "error",
    "Waiting MID failed": "error",
    // V2C Trydan, in English, Spanish and Italian.
    "Waiting for vehicle": "idle",
    "Vehicle connected (idle)": "waiting",
    "Manguera no conectada": "idle",
    "Manguera conectada (NO CARGA)": "waiting",
    "Manguera conectada (CARGANDO)": "charging",
    "Esperando vehículo": "idle",
    "Vehículo conectado (inactivo)": "waiting",
    Cargando: "charging",
    "In attesa del veicolo": "idle",
    "Veicolo collegato": "waiting",
    "In carica": "charging",
    "System fault / leak detected": "error",
    "Ventilation required": "error",
  };
  for (const [raw, want] of Object.entries(cases)) assert.equal(ev.evStateOf(raw), want, raw);
  assert.equal(ev.evStateOf("unavailable"), undefined);
  assert.equal(ev.evStateOf("42"), undefined);
});

test("discovery: a plug feeding a phone charger is not taken for a car charger", () => {
  const h = makeHass();
  for (const [id, r] of Object.entries(h.entities)) if (r.platform === "easee") h.entities[id] = { ...r, platform: "zha" };
  assert.deepEqual(json(ev.evChargers(h)), ["charger"]);
  h.devices.charger = { ...h.devices.charger, name: "Phone charger plug" };
  assert.deepEqual(json(ev.evChargers(h)), []);
});

test("discovery: each role on the charger's device, the most likely charger picked", () => {
  const h = makeHass();
  assert.deepEqual(json(ev.evChargers(h)), ["charger"]);
  const r = ev.evFind(h, "charger");
  assert.equal(r.status, "sensor.garage_status");
  assert.equal(r.power, "sensor.garage_power");
  assert.equal(r.energy, "sensor.garage_session_energy");
  assert.equal(r.total, "sensor.garage_lifetime_energy");
  assert.equal(r.limit, "number.garage_dynamic_charger_limit");
  assert.equal(r.switch, "switch.garage_charger_enabled");
  assert.equal(r.lock, "lock.garage_cable_locked");
  assert.equal(r.error, "sensor.garage_error");
  assert.equal(r.duration, "sensor.garage_charging_time");
  assert.equal(r.cost, "sensor.garage_session_cost");
  // An override wins.
  assert.equal(ev.evFind(h, "charger", { power: "sensor.car_power" }).power, "sensor.car_power");
  // The stub picks the charger.
  assert.deepEqual(json(cards["ev-charger-card"].getStubConfig(h)), { device: "charger" });
});

test("charging: status, power, session tiles and the pause button", () => {
  const card = make("ev-charger-card", { device: "charger", battery: "sensor.car_battery" });
  const m = card._items;
  assert.equal(m.state, "charging");
  assert.equal(m.watts, 7200);
  assert.equal(m.soc, 68);
  assert.equal(card._status(m), "Charging · 7.2 kW");
  assert.deepEqual(json(card._tileList(m).map((t) => t[1])), ["t_session", "t_time", "t_cost"]);
  assert.equal(m.duration, "1 h 42");
  const html = card.shadowRoot.innerHTML;
  assert.match(html, /lvl-charging/);
  assert.match(html, /animateMotion/);
  assert.match(html, /68 %/);
  assert.match(html, /act-pause/);
  assert.match(html, /32 A/);
});

test("actions: pause turns the switch off, the limit steps within its range, the lock toggles", () => {
  const h = makeHass();
  const card = make("ev-charger-card", { device: "charger" }, h);
  click(card, ".act-pause");
  click(card, ".act-lower");
  // Unlocking while charging: the first press arms, the second unlocks.
  click(card, ".act-lock");
  assert.match(card.shadowRoot.innerHTML, /act-lock armed[\s\S]*Press again to unlock/);
  click(card, ".act-lock");
  assert.deepEqual(json(h.calls), [
    ["switch", "turn_off", { entity_id: "switch.garage_charger_enabled" }],
    ["number", "set_value", { entity_id: "number.garage_dynamic_charger_limit", value: 31 }],
    ["lock", "unlock", { entity_id: "lock.garage_cable_locked" }],
  ]);
  // At its maximum, the + button is disabled and does nothing.
  assert.match(card.shadowRoot.innerHTML, /act-raise[^>]*disabled/);
});

test("waiting, done, idle: the primary action follows the state", () => {
  const waiting = make("ev-charger-card", { device: "charger" }, makeHass({ status: "awaiting_start", power: "0" }));
  assert.equal(waiting._items.state, "waiting");
  assert.equal(waiting._primary(waiting._items), "start");
  const done = make("ev-charger-card", { device: "charger" }, makeHass({ status: "completed", power: "0" }));
  assert.equal(done._primary(done._items), "unlock");
  assert.match(done.shadowRoot.innerHTML, /act-unlock/);
  const idle = make("ev-charger-card", { device: "charger" }, makeHass({ status: "disconnected", power: "0" }));
  assert.equal(idle._items.state, "idle");
  assert.doesNotMatch(idle.shadowRoot.innerHTML, /animateMotion|A20 20 0 0 0 358 141/, "no car, no flow");
});

test("a status still saying connected while the car draws a charge: charging, with the stop button (#36)", () => {
  for (const status of ["connected", "ready_to_charge", "awaiting_start"]) {
    const card = make("ev-charger-card", { device: "charger" }, makeHass({ status, power: "7.2" }));
    assert.equal(card._items.state, "charging", status);
    assert.equal(card._primary(card._items), "pause", status);
    assert.match(card.shadowRoot.innerHTML, /act-pause/, status);
    assert.doesNotMatch(card.shadowRoot.innerHTML, /act-start/, status);
  }
  // A little standby power is no charge.
  const standby = make("ev-charger-card", { device: "charger" }, makeHass({ status: "connected", power: "0.04" }));
  assert.equal(standby._items.state, "waiting");
});

test("error: from the error sensor, shown under the illustration", () => {
  const card = make("ev-charger-card", { device: "charger" }, makeHass({ status: "charging", error: "earth_fault" }));
  assert.equal(card._items.state, "error");
  assert.match(card.shadowRoot.innerHTML, /class="err" role="alert">earth_fault/);
});

test("offline, and a charger without a status sensor", () => {
  const h = makeHass();
  h.states["sensor.garage_status"] = st("sensor.garage_status", "unavailable");
  h.states["sensor.garage_power"] = st("sensor.garage_power", "unavailable", { device_class: "power" });
  assert.equal(make("ev-charger-card", { device: "charger" }, h)._items.state, "offline");
  const noStatus = makeHass();
  delete noStatus.states["sensor.garage_status"];
  assert.equal(make("ev-charger-card", { device: "charger" }, noStatus)._items.state, "charging", "power above 50 W");
});

test("OCPP: a capitalised Unavailable is offline", () => {
  const h = makeHass({ status: "Unavailable", power: "0" });
  assert.equal(make("ev-charger-card", { device: "charger" }, h)._items.state, "offline");
});

test("a status reading unknown at start is found once it reports", () => {
  const h = makeHass({ status: "unknown", power: "0" });
  h.states["sensor.garage_status"].attributes.friendly_name = "Garage Charger mode";
  const card = make("ev-charger-card", { device: "charger" }, h);
  card.hass = { ...h, states: { ...h.states, "sensor.garage_status": st("sensor.garage_status", "connected_charging", { friendly_name: "Garage Charger mode" }) } };
  assert.equal(card._items.state, "charging");
});

test("a pause switch works the other way round", () => {
  const h = makeHass({ status: "charging" });
  delete h.states["switch.garage_charger_enabled"];
  h.entities["switch.garage_pause_charging"] = { device_id: "charger", platform: "zappi" };
  h.states["switch.garage_pause_charging"] = st("switch.garage_pause_charging", "off", { friendly_name: "Garage Pause charging" });
  const card = make("ev-charger-card", { device: "charger" }, h);
  click(card, ".act-pause");
  assert.deepEqual(json(h.calls.at(-1)), ["switch", "turn_on", { entity_id: "switch.garage_pause_charging" }]);
});

test("redraws when the current changes", () => {
  const h = makeHass();
  delete h.states["sensor.garage_charging_time"];
  delete h.states["sensor.garage_session_cost"];
  h.entities["sensor.garage_current"] = { device_id: "charger", platform: "easee" };
  const amps = (v) => ({ ...h.states, "sensor.garage_current": st("sensor.garage_current", v, { device_class: "current", unit_of_measurement: "A" }) });
  const card = make("ev-charger-card", { device: "charger" }, { ...h, states: amps("16") });
  assert.match(card.shadowRoot.innerHTML, /16<small>A/);
  card.hass = { ...h, states: amps("6") };
  assert.match(card.shadowRoot.innerHTML, /6<small>A/);
  assert.doesNotMatch(card.shadowRoot.innerHTML, /16<small>A/);
});

test("a charger lock (Wallbox) is no cable lock: no unlock after charging, its own label", () => {
  const h = makeHass({ status: "completed", power: "0" });
  delete h.states["lock.garage_cable_locked"];
  h.entities["lock.garage_locked"] = { device_id: "charger", platform: "wallbox" };
  h.states["lock.garage_locked"] = st("lock.garage_locked", "locked", { friendly_name: "Garage Locked" });
  const card = make("ev-charger-card", { device: "charger" }, h);
  assert.equal(card._primary(card._items), null);
  assert.match(card.shadowRoot.innerHTML, /act-lock" data-k="lock" aria-pressed="true"[^>]*>[\s\S]*?<span>Unlock the charger<\/span>/);
  const easee = make("ev-charger-card", { device: "charger" }, makeHass({ status: "completed", power: "0" }));
  assert.equal(easee._primary(easee._items), "unlock");
});

test("quick presses on the limit add up, shown at once", () => {
  const h = makeHass({ status: "awaiting_start", power: "0" });
  const card = make("ev-charger-card", { device: "charger" }, h);
  for (let i = 0; i < 3; i++) click(card, ".act-lower");
  assert.deepEqual(json(h.calls.map((c) => c[2].value)), [31, 30, 29]);
  assert.equal(card._nodes[".seg .val"].textContent, "29 A");
  assert.doesNotMatch(card.shadowRoot.innerHTML, /<span class="xl">Limit/, "no limit tile above the stepper");
});

test("redraws only when something shown changes", () => {
  const h = makeHass();
  const card = make("ev-charger-card", { device: "charger" }, h);
  let writes = 0;
  const root = card.shadowRoot;
  let html = root.innerHTML;
  Object.defineProperty(root, "innerHTML", { get: () => html, set: (v) => { writes++; html = v; } });
  for (let i = 1; i <= 50; i++) {
    card.hass = { ...h, states: { ...h.states, "sensor.garage_session_energy": st("sensor.garage_session_energy", String(12.4 + i * 0.0004), { device_class: "energy", unit_of_measurement: "kWh", friendly_name: "Garage Session energy" }) } };
  }
  assert.equal(writes, 0);
});

test("no charger: a message, no scene", () => {
  const h = makeHass();
  h.entities = {};
  const card = make("ev-charger-card", {}, h);
  assert.match(card.shadowRoot.innerHTML, /No charger found/);
  assert.doesNotMatch(card.shadowRoot.innerHTML, /class="scene"|class="ctl"/);
});

test("reduced motion: the energy stops flowing", () => {
  const prev = ev.window.matchMedia;
  ev.window.matchMedia = (q) => ({ matches: q.includes("reduce") });
  try {
    assert.doesNotMatch(make("ev-charger-card", { device: "charger" }).shadowRoot.innerHTML, /repeatCount="indefinite"/);
  } finally {
    ev.window.matchMedia = prev;
  }
});

test("discovery: a charge mode select is no status", () => {
  const h = makeHass();
  h.entities = { "select.garage_charge_mode": { device_id: "charger", platform: "easee" }, ...h.entities };
  h.states["select.garage_charge_mode"] = st("select.garage_charge_mode", "eco", { friendly_name: "Garage Charge mode", options: ["eco", "fast"] });
  assert.equal(ev.evFind(h, "charger").status, "sensor.garage_status");
  assert.equal(make("ev-charger-card", { device: "charger" }, h)._items.state, "charging");
  // A select named a status still counts when it is the only one.
  const only = makeHass();
  delete only.states["sensor.garage_status"];
  only.entities = { "select.garage_charger_status": { device_id: "charger", platform: "easee" }, ...only.entities };
  only.states["select.garage_charger_status"] = st("select.garage_charger_status", "charging", { friendly_name: "Garage Charger status" });
  assert.equal(ev.evFind(only, "charger").status, "select.garage_charger_status");
});

test("options: no illustration, no animation, no controls", () => {
  const card = make("ev-charger-card", { device: "charger", show_scene: false, show_controls: false });
  assert.doesNotMatch(card.shadowRoot.innerHTML, /class="scene"|class="ctl"/);
  const still = make("ev-charger-card", { device: "charger", animations: false }).shadowRoot.innerHTML;
  assert.doesNotMatch(still, /repeatCount="indefinite"/, "nothing moves");
  assert.match(still, /fill="freeze"/, "the particles stay on the cable");
});

test("options: each car and paint draws its own illustration, an unknown one the retro city car", () => {
  const scene = (config) => {
    const card = make("ev-charger-card", { device: "charger", animations: false, ...config });
    const html = card.shadowRoot.innerHTML;
    const start = html.indexOf('<svg class="scene"');
    return html.slice(start, html.indexOf("</svg>", start)).replace(new RegExp(`${card._uid}(?=[")])`, "g"), "");
  };
  const cars = ["retro_city", "sedan", "hatch", "estate", "crossover", "coupe_suv", "small_suv", "suv", "city", "van"].map((vehicle) => scene({ vehicle }));
  assert.equal(new Set(cars).size, cars.length, "ten different cars");
  assert.equal(scene({ vehicle: "spaceship" }), scene({}), "unknown car: the retro city car");
  const paints = ["white", "silver", "grey", "black", "blue", "red", "green"].map((color) => scene({ color }));
  assert.equal(new Set(paints).size, paints.length, "seven different paints");
  assert.equal(scene({ color: "pink" }), scene({}), "unknown paint: the theme's");
});

test("illustration theme: forced, else the sun below the horizon or the dark theme", () => {
  const sky = (config, hass) => {
    const html = make("ev-charger-card", { device: "charger", ...config }, hass).shadowRoot.innerHTML;
    return /class="banner night"/.test(html) && /#3a3530/.test(html.slice(html.indexOf('<svg class="scene"'))) ? "night" : "day";
  };
  const sun = (state, dark = false) => {
    const h = makeHass();
    h.states["sun.sun"] = st("sun.sun", state);
    h.themes = { darkMode: dark };
    return h;
  };
  assert.equal(sky({ illustration_theme: "night" }, sun("above_horizon")), "night");
  assert.equal(sky({ illustration_theme: "day" }, sun("below_horizon", true)), "day");
  assert.equal(sky({}, sun("below_horizon")), "day", "light theme after sunset: day");
  assert.equal(sky({}, sun("below_horizon", true)), "night", "dark theme after sunset: night");
  assert.equal(sky({}, sun("above_horizon", true)), "night", "dark theme while the sun is up: night");
  assert.equal(sky({}, sun("above_horizon")), "day", "light theme while the sun is up: day");
  assert.equal(sky({ illustration_theme: "day" }, sun("above_horizon", true)), "day");
  const noSun = makeHass();
  delete noSun.states["sun.sun"];
  noSun.themes = { darkMode: true };
  assert.equal(sky({}, noSun), "night", "no sun: the dark theme");
});

test("banner: the house wall, the concrete strip, a car icon in the state's colour, unique ids", () => {
  const card = make("ev-charger-card", { device: "charger" });
  const html = card.shadowRoot.innerHTML;
  assert.match(html, /class="ground"/, "the concrete strip");
  assert.match(html, /#efe3cf/, "the house wall");
  assert.match(html, /<ha-icon icon="mdi:car">/, "the car icon");
  assert.match(html, /\.banner \{[^}]*height: 90px/, "90 px high");
  const other = make("ev-charger-card", { device: "charger" }).shadowRoot.innerHTML;
  const ids = (h) => [...h.matchAll(/id="(wm[^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids(html).length && ids(html)[0] !== ids(other)[0], "each card its own ids");
});

test("show_background: false keeps the wallbox and the car, not the backdrop", () => {
  const html = make("ev-charger-card", { device: "charger", show_background: false }).shadowRoot.innerHTML;
  const svg = html.slice(html.indexOf('<svg class="scene"'));
  assert.match(html, /class="banner bare"/);
  assert.doesNotMatch(svg, /#a7d39f|#1d3a4a|#efe3cf/, "no hill, no house wall");
  assert.doesNotMatch(html, /class="ground"/, "no concrete strip");
  assert.match(svg, /animateMotion|<circle/, "the wallbox and its cable");
  assert.match(svg, /id="city-cut/, "the car");
  const mini = make("ev-charger-mini-card", { device: "charger", show_background: false }).shadowRoot.innerHTML;
  assert.match(mini, /class="banner bare"/);
});

test("mini card: the illustrated banner — the ring, the level in large, the state and the readings", () => {
  const mini = make("ev-charger-mini-card", { device: "charger", battery: "sensor.car_battery" });
  const html = mini.shadowRoot.innerHTML;
  assert.match(html, /class="lvl-charging mb"/);
  assert.match(html, /<svg class="scene"/);
  assert.match(html, /class="ringb"/);
  // The level in large as the title, the state as the pill right after it (its copy under the subtitle when narrow).
  assert.match(html, /class="trow"><b class="big">68 %<\/b><span class="chip"[^>]*><span class="dot"><\/span><span class="ct">Charging<\/span>/);
  assert.match(html, /class="pl"><span class="chip"/);
  assert.match(html, /7.2 kW · 1 h 42/);
  assert.equal(mini._config.zoom, true);
  assert.equal(mini.getCardSize(), 2);
});

test("mini card without the illustration: the readings as pills, a ring badge", () => {
  const mini = make("ev-charger-mini-card", { device: "charger", battery: "sensor.car_battery", show_scene: false });
  const html = mini.shadowRoot.innerHTML;
  assert.doesNotMatch(html, /<svg class="scene"/);
  assert.match(html, /class="r pill/);
  assert.match(html, /class="st"[^>]*><span class="pt">Charging</, "the state as the status pill after the title");
  assert.match(html, /7.2 kW/);
  assert.match(html, /68 %/);
  assert.equal(mini.getCardSize(), 1);
});

test("full card: the illustrated header, or the classic one without the illustration", () => {
  const card = make("ev-charger-card", { device: "charger", battery: "sensor.car_battery" }).shadowRoot.innerHTML;
  assert.match(card, /class="banner/);
  assert.match(card, /class="trow"><div class="title">[^<]*<\/div><span class="chip"[^>]*><span class="dot"><\/span><span class="ct">Charging</);
  assert.match(card, /class="subt" title="[^"]*">7.2 kW · /);
  assert.match(card, /<b>68 %<\/b>/);
  const plain = make("ev-charger-card", { device: "charger", show_scene: false }).shadowRoot.innerHTML;
  assert.doesNotMatch(plain, /class="banner/);
  // The classic header: the status pill right after the title too (where it goes is measured in the browser).
  assert.match(plain, /class="trow"><div class="title">[^<]*<\/div><span class="chip"[^>]*><span class="dot"><\/span><span class="ct">Charging[^<]*</);
});

test("editors: defaults stay out of the YAML, every field has a label", () => {
  const flat = (schema) => schema.flatMap((f) => (f.schema ? flat(f.schema) : [f]));
  for (const tag of ["ev-charger-card", "ev-charger-mini-card"]) {
    const ed = new (ev.customElements.get(`${tag}-editor`))();
    ed.appendChild = () => {};
    ed.setConfig({ type: `custom:${tag}`, device: "charger" });
    ed.hass = makeHass();
    for (const f of flat(ed._form.schema)) {
      assert.notEqual(ed._form.computeLabel(f), `ed_${f.name}`, `${tag}: no label for ${f.name}`);
      const helper = ed._form.computeHelper(f);
      if (helper !== undefined) assert.notEqual(helper, `ed_${f.name}_helper`, `${tag}: no helper for ${f.name}`);
    }
    let out;
    ed.dispatchEvent = (e) => (out = e.detail.config);
    ed._form.listeners["value-changed"]({ detail: { value: { type: `custom:${tag}`, device: "charger", show_scene: true, animations: true } } });
    assert.deepEqual(json(out), { type: `custom:${tag}`, device: "charger" });
  }
});

test("translations: every language has every key of English, with the same placeholders", () => {
  const LANGS = ["en", "fr", "de", "es", "sr", "sr-Latn", "it", "nl", "pt", "pl", "ro", "da", "sv", "bg", "ru", "uk", "hu", "sk", "cs", "sl", "lv", "el"];
  const vars = (s) => s.match(/\{\w+\}/g)?.sort() ?? [];
  for (const [name, table] of [["shared", ev.RC_I18N], ["ev", ev.EV_I18N]]) {
    assert.deepEqual(json(Object.keys(table)), LANGS, name);
    const ref = json(Object.keys(table.en)).sort();
    for (const lang of LANGS) {
      const keys = json(Object.keys(table[lang])).filter((k) => !["open_f", "closed_f"].includes(k) && !k.endsWith("_few"));
      assert.deepEqual(keys.sort(), ref, `${name}.${lang}`);
      for (const k of ref) assert.deepEqual(json(vars(table[lang][k])), json(vars(table.en[k])), `${name}.${lang}.${k}`);
    }
  }
  const fr = make("ev-charger-card", { device: "charger", language: "fr" });
  assert.equal(fr._status(fr._items), "En charge · 7,2 kW");
});

// A V2C Trydan as each integration names it: [entity_id, translation_key, state, attributes].
const v2cHass = (platform, rows) => {
  const h = makeHass();
  h.devices = { trydan: { name: "Trydan", model: "Trydan" } };
  h.entities = Object.fromEntries(rows.map(([id, key]) => [id, { device_id: "trydan", platform, translation_key: key }]));
  h.states = Object.fromEntries(rows.map(([id, , state, attrs = {}]) => [id, st(id, state, attrs)]));
  return h;
};
const W = { device_class: "power", unit_of_measurement: "W" };
const A = { unit_of_measurement: "A", min: 6, max: 32, step: 1 };

test("V2C Trydan, built-in integration: charge power and session, the intensity, the pause switch, no meter error", () => {
  const rows = (charging) => [
    ["binary_sensor.trydan_connected", "connected", "on", { device_class: "plug" }],
    ["binary_sensor.trydan_charging", null, charging ? "on" : "off", { device_class: "battery_charging" }],
    ["sensor.trydan_house_power", "house_power", "2300", W],
    ["sensor.trydan_photovoltaic_power", "fv_power", "3100", W],
    ["sensor.trydan_charge_power", "charge_power", charging ? "7200" : "0", W],
    ["sensor.trydan_charge_energy", "charge_energy", "8.4", { device_class: "energy", unit_of_measurement: "kWh", state_class: "total_increasing" }],
    ["sensor.trydan_charge_time", "charge_time", "5400", { device_class: "duration", unit_of_measurement: "s" }],
    ["sensor.trydan_meter_error", "meter_error", "clamp_not_connected", { device_class: "enum", friendly_name: "Trydan Meter error" }],
    ["number.trydan_max_intensity", "max_intensity", "32", { ...A, friendly_name: "Trydan Max intensity" }],
    ["number.trydan_intensity", "intensity", "16", { ...A, friendly_name: "Trydan Intensity" }],
    ["switch.trydan_pause_dynamic_control_modulation", "pause_dynamic", "off", { friendly_name: "Trydan Pause dynamic control modulation" }],
    ["switch.trydan_pause_session", "paused", "off", { friendly_name: "Trydan Pause session" }],
    ["switch.trydan_lock_evse", "locked", "off", { friendly_name: "Trydan Lock EVSE" }],
  ];
  const h = v2cHass("v2c", rows(true));
  assert.deepEqual(json(ev.evChargers(h)), ["trydan"]);
  const r = ev.evFind(h, "trydan");
  assert.equal(r.power, "sensor.trydan_charge_power");
  assert.equal(r.energy, "sensor.trydan_charge_energy");
  assert.equal(r.total, undefined, "the session energy is no lifetime total");
  assert.equal(r.limit, "number.trydan_intensity");
  assert.equal(r.switch, "switch.trydan_pause_session");
  assert.equal(r.lock, "switch.trydan_lock_evse");
  assert.equal(r.error, undefined, "the meter's link is no charger fault");
  const card = make("ev-charger-card", { device: "trydan" }, h);
  assert.equal(card._items.state, "charging");
  assert.equal(card._items.duration, "1 h 30");
  assert.equal(card._items.switchPause, true);
  assert.equal(card._items.lock.cable, false);
  // Plugged in, paused: waiting, even with a little standby power.
  const paused = v2cHass("v2c", rows(false));
  assert.equal(make("ev-charger-card", { device: "trydan" }, paused)._items.state, "waiting");
});

test("V2C Trydan, Rain1971's integration: its Spanish charge state and its HH:MM:SS charge time", () => {
  const h = v2cHass("v2c_trydan", [
    ["sensor.v2c_trydan_charge_state", "chargestate", "Manguera conectada (CARGANDO)", { device_class: "enum", friendly_name: "V2C Trydan Charge State" }],
    ["sensor.v2c_trydan_numerical_status", null, "2", { friendly_name: "V2C trydan NumericalStatus" }],
    ["sensor.v2c_trydan_charge_power", "chargepower", "7360", W],
    ["sensor.v2c_trydan_house_power", "housepower", "900", W],
    ["sensor.v2c_trydan_charge_energy", "chargeenergy", "3.2", { device_class: "energy", unit_of_measurement: "kWh", state_class: "total_increasing" }],
    ["sensor.v2c_trydan_charge_time", "chargetime", "01:42:10", { friendly_name: "V2C Trydan Charge Time" }],
    ["sensor.v2c_trydan_charge_intensity", "intensity", "16", { device_class: "current", unit_of_measurement: "A" }],
    ["sensor.v2c_trydan_slave_error", "slaveerror", "4", { friendly_name: "V2C Trydan Slave Error" }],
    ["number.v2c_trydan_maximum_intensity", "max_intensity", "32", A],
    ["number.v2c_trydan_charge_intensity", "intensity", "16", A],
    ["switch.v2c_trydan_dynamic_charge", "dynamic", "off", { friendly_name: "V2C Trydan Dynamic Charge" }],
    ["switch.v2c_trydan_pause_charge", "paused", "off", { friendly_name: "V2C Trydan Pause Charge" }],
    ["switch.v2c_trydan_lock_charger", "locked", "off", { friendly_name: "V2C Trydan Lock Charger" }],
  ]);
  assert.deepEqual(json(ev.evChargers(h)), ["trydan"]);
  const r = ev.evFind(h, "trydan");
  assert.equal(r.status, "sensor.v2c_trydan_charge_state");
  assert.equal(r.limit, "number.v2c_trydan_charge_intensity");
  assert.equal(r.switch, "switch.v2c_trydan_pause_charge");
  assert.equal(r.error, undefined);
  const card = make("ev-charger-card", { device: "trydan" }, h);
  assert.equal(card._items.state, "charging");
  assert.equal(card._items.watts, 7360);
  assert.equal(card._items.duration, "1 h 42");
});

test("V2C Trydan, V2C Cloud integration: its charge state, the current intensity and the charging pause", () => {
  const h = v2cHass("v2c_cloud", [
    ["binary_sensor.trydan_v2c_cloud_connection_status", "connected", "on", { device_class: "connectivity" }],
    ["sensor.trydan_charging_state", "charge_state", "Vehicle connected (idle)", { friendly_name: "Trydan Charging state" }],
    ["sensor.trydan_ready_state", "ready_state", "Ready", { friendly_name: "Trydan Ready state" }],
    ["sensor.trydan_battery_power", "battery_power", "-1200", W],
    ["sensor.trydan_charging_power", "charge_power", "0", W],
    ["sensor.trydan_charging_energy", "charge_energy", "11.0", { device_class: "energy", unit_of_measurement: "kWh", state_class: "total_increasing" }],
    ["sensor.trydan_device_error_code", "slave_error", "Waiting Wi-Fi", { friendly_name: "Trydan Device error code" }],
    ["sensor.trydan_phase_1_current", "intensity_l1", "0", { device_class: "current", unit_of_measurement: "A" }],
    ["number.trydan_maximum_intensity", "max_intensity", "32", A],
    ["number.trydan_current_intensity", "current_intensity", "10", A],
    ["switch.trydan_pause_dynamic_control", "pause_dynamic", "off", { friendly_name: "Trydan Pause dynamic control" }],
    ["switch.trydan_charging_pause", "charging_pause", "on", { friendly_name: "Trydan Charging pause" }],
    ["switch.trydan_charger_lock", "locked", "off", { friendly_name: "Trydan Charger lock" }],
  ]);
  const r = ev.evFind(h, "trydan");
  assert.equal(r.status, "sensor.trydan_charging_state");
  assert.equal(r.power, "sensor.trydan_charging_power");
  assert.equal(r.limit, "number.trydan_current_intensity");
  assert.equal(r.switch, "switch.trydan_charging_pause");
  assert.equal(r.error, undefined);
  const card = make("ev-charger-card", { device: "trydan" }, h);
  assert.equal(card._items.state, "waiting");
  // Paused with a car waiting: start turns the pause switch off.
  click(card, ".act-start");
  assert.deepEqual(json(h.calls.at(-1)), ["switch", "turn_off", { entity_id: "switch.trydan_charging_pause" }]);
});

test("discovery: a charger named after the house keeps the max power out of the charging power", () => {
  const h = makeHass();
  delete h.states["sensor.garage_power"];
  const add = (id, name, v) => {
    h.entities[id] = { device_id: "charger", platform: "zha" };
    h.states[id] = st(id, v, { device_class: "power", unit_of_measurement: "W", friendly_name: name });
  };
  add("sensor.borne_maison_max_power", "Borne maison Max power", "22000");
  add("sensor.borne_maison_house_power", "Borne maison House power", "2300");
  add("sensor.borne_maison_power", "Borne maison Power", "7200");
  assert.equal(ev.evFind(h, "charger").power, "sensor.borne_maison_power");
});

// A click delegated to a container: the button found by `closest`.
const tap = (card, sel, button, type = "click") => {
  const target = { localName: button.localName || "button", value: button.value, dataset: button.dataset || {}, matches: (s) => s === button.cls };
  target.closest = () => target;
  card._nodes[sel].listeners[type]({ stopPropagation() {}, target });
};

const trydan = (paused, energy = "8.4") => [
  ["binary_sensor.trydan_connected", "connected", "on", { device_class: "plug" }],
  ["sensor.trydan_charge_power", "charge_power", paused ? "0" : "7200", W],
  ["sensor.trydan_charge_energy", "charge_energy", energy, { device_class: "energy", unit_of_measurement: "kWh", state_class: "total_increasing" }],
  ["sensor.trydan_charge_time", "charge_time", "5400", { device_class: "duration", unit_of_measurement: "s" }],
  ["number.trydan_intensity", "intensity", "16", { ...A, friendly_name: "Trydan Intensity" }],
  ["number.trydan_max_intensity", "max_intensity", "32", { ...A, friendly_name: "Trydan Max intensity" }],
  ["switch.trydan_pause_dynamic_control_modulation", "pause_dynamic", "off", { friendly_name: "Trydan Pause dynamic control modulation" }],
  ["switch.trydan_pause_session", "paused", paused ? "on" : "off", { friendly_name: "Trydan Pause session" }],
  ["switch.trydan_lock_evse", "locked", "off", { friendly_name: "Trydan Lock EVSE" }],
  ["select.trydan_charge_mode", "mode", "solar", { options: ["grid", "solar"], friendly_name: "Trydan Charge mode" }],
  ["sensor.trydan_ip", "ip", "10.0.0.9", { friendly_name: "Trydan IP" }],
];

test("V2C paused: the state says Paused, the start button resumes by turning the pause switch off", () => {
  const h = v2cHass("v2c", trydan(true));
  const card = make("ev-charger-card", { device: "trydan" }, h);
  assert.equal(card._items.state, "waiting");
  assert.equal(card._items.paused, true);
  assert.equal(card._status(card._items), "Paused");
  assert.match(card.shadowRoot.innerHTML, /act-start" data-k="primary">[\s\S]*?<span>Resume<\/span>/);
  click(card, ".act-start");
  assert.deepEqual(json(h.calls.at(-1)), ["switch", "turn_off", { entity_id: "switch.trydan_pause_session" }]);
  const fr = make("ev-charger-card", { device: "trydan", language: "fr" }, h);
  assert.equal(fr._status(fr._items), "En pause");
  // Not paused, plugged in: Plugged in, Start.
  const waiting = make("ev-charger-card", { device: "trydan" }, makeHass({ status: "awaiting_start", power: "0" }));
  assert.equal(waiting._items.paused, false);
});

test("charging with no cost: session, time and power in the tiles", () => {
  const card = make("ev-charger-card", { device: "trydan" }, v2cHass("v2c", trydan(false)));
  assert.deepEqual(json(card._tileList(card._items).map((t) => [t[1], t[2].join(" ")])), [["t_session", "8.4 kWh"], ["t_time", "1 h 30 "], ["t_power", "7.2 kW"]]);
  // A cost keeps its place before the power.
  assert.deepEqual(json(make("ev-charger-card", { device: "charger" })._tileList(make("ev-charger-card", { device: "charger" })._items).map((t) => t[1])), ["t_session", "t_time", "t_cost"]);
});

test("last session: a session energy back to 0 out of a charge reads its last value above 0 from the history", async () => {
  const rows = trydan(false, "0").map((r) => (r[0] === "sensor.trydan_charge_power" ? [r[0], r[1], "0", r[3]] : r));
  rows[0] = ["binary_sensor.trydan_connected", "connected", "off", { device_class: "plug" }];
  const h = v2cHass("v2c", rows);
  const asked = [];
  h.callWS = (msg) => {
    asked.push(msg);
    return Promise.resolve({ [msg.entity_ids[0]]: [{ s: "0" }, { s: "5.2" }, { s: "9.7" }, { s: "0" }] });
  };
  const card = make("ev-charger-card", { device: "trydan" }, h);
  assert.equal(card._items.state, "idle");
  assert.equal(card._items.last, null, "nothing shown while looking it up, no 0.0 kWh");
  assert.ok(!card._tileList(card._items).some((t) => t[1] === "t_last"));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(card._items.last, 9.7);
  assert.deepEqual(json(card._tileList(card._items)[0]), ["energy", "t_last", ["9.7", "kWh"]]);
  card.hass = { ...h };
  assert.equal(asked.length, 1, "looked up once per reset");
  assert.equal(asked[0].type, "history/history_during_period");
  // A session still held by the sensor is the last one.
  const held = make("ev-charger-card", { device: "charger" }, makeHass({ status: "disconnected", power: "0" }));
  assert.equal(held._items.last, 12.4);
});

test("current presets: the value opens them, a preset sets the limit, within the range; current_presets: false removes them", () => {
  const h = v2cHass("v2c", trydan(true));
  h.states["number.trydan_intensity"].attributes.max = 16;
  const card = make("ev-charger-card", { device: "trydan" }, h);
  assert.match(card.shadowRoot.innerHTML, /class="val sv" data-k="presets" aria-expanded="false"/);
  click(card, ".sv");
  const html = card.shadowRoot.innerHTML;
  assert.deepEqual([...html.matchAll(/data-v="(\d+)"/g)].map((x) => x[1]), ["6", "10", "13", "16"]);
  assert.match(html, /class="ps on" data-k="ps-16"/);
  tap(card, ".presets", { dataset: { v: "10" } });
  assert.deepEqual(json(h.calls.at(-1)), ["number", "set_value", { entity_id: "number.trydan_intensity", value: 10 }]);
  assert.equal(card._presetsOpen, false);
  // A click elsewhere folds them back.
  click(card, ".sv");
  card._foldWatch.tap({ composedPath: () => [] });
  assert.equal(card._presetsOpen, false);
  const none = make("ev-charger-card", { device: "trydan", current_presets: false }, h);
  assert.doesNotMatch(none.shadowRoot.innerHTML, /data-k="presets"/);
  assert.match(none.shadowRoot.innerHTML, /<b class="val"/);
});

test("settings: the charger's switches, selects and numbers no role uses, folded; each control calls its service", () => {
  const h = v2cHass("v2c", trydan(false));
  const card = make("ev-charger-card", { device: "trydan" }, h);
  assert.deepEqual(json(card._items.settings.map((s) => [s.id, s.name])), [
    ["number.trydan_max_intensity", "Max intensity"],
    ["switch.trydan_pause_dynamic_control_modulation", "Pause dynamic control modulation"],
  ]);
  assert.match(card.shadowRoot.innerHTML, /<div class="set"><button class="sh" data-k="settings" aria-expanded="false">/);
  assert.doesNotMatch(card.shadowRoot.innerHTML, /class="sr"/, "folded");
  tap(card, ".set", { cls: ".sh" });
  assert.equal(card._settingsOpen, true);
  assert.match(card.shadowRoot.innerHTML, /<div class="set open">[\s\S]*class="tg" role="switch" aria-checked="false"/);
  tap(card, ".set", { dataset: { id: "switch.trydan_pause_dynamic_control_modulation" } });
  assert.deepEqual(json(h.calls.at(-1)), ["switch", "turn_on", { entity_id: "switch.trydan_pause_dynamic_control_modulation" }]);
  tap(card, ".set", { dataset: { id: "number.trydan_max_intensity", d: "-1" } });
  assert.deepEqual(json(h.calls.at(-1)), ["number", "set_value", { entity_id: "number.trydan_max_intensity", value: 31 }]);
  // A select listed in `settings` (the charge mode is in its own row otherwise).
  const listed = make("ev-charger-card", { device: "trydan", settings: ["select.trydan_charge_mode"] }, h);
  tap(listed, ".set", { localName: "select", value: "grid", dataset: { id: "select.trydan_charge_mode" } }, "change");
  assert.deepEqual(json(h.calls.at(-1)), ["select", "select_option", { entity_id: "select.trydan_charge_mode", option: "grid" }]);
  card._foldWatch.tap({ composedPath: () => [] });
  assert.equal(card._settingsOpen, false);
  assert.deepEqual(json(make("ev-charger-card", { device: "trydan", show_settings: false }, h)._items.settings), []);
  assert.deepEqual(json(make("ev-charger-card", { device: "trydan", settings: ["switch.trydan_pause_dynamic_control_modulation"] }, h)._items.settings.map((s) => s.id)), ["switch.trydan_pause_dynamic_control_modulation"]);
  // The mock Easee charger has nothing more: no settings section.
  assert.doesNotMatch(make("ev-charger-card", { device: "charger" }).shadowRoot.innerHTML, /class="set/);
});

// Fronius Wattpilot (mk-maddin's integration): no translation keys, entities named "<charger> <name>".
const wattpilot = () => {
  const E = { device_class: "energy", unit_of_measurement: "Wh" };
  const rows = [
    ["sensor.wattpilot_carstate", "Charging", { device_class: "enum", friendly_name: "Wattpilot CarState" }],
    ["sensor.wattpilot_carconnected", "charging", { friendly_name: "Wattpilot carConnected" }],
    ["sensor.wattpilot_charging_power", "7360", { ...W, friendly_name: "Wattpilot Charging Power" }],
    ["sensor.wattpilot_totally_charged", "1523400", { ...E, state_class: "total", friendly_name: "Wattpilot Totally Charged" }],
    ["sensor.wattpilot_connection_charged", "12345", { ...E, state_class: "total_increasing", friendly_name: "Wattpilot Connection Charged" }],
    ["sensor.wattpilot_id_chip_0", "9000", { ...E, state_class: "total", friendly_name: "Wattpilot ID Chip 0" }],
    ["number.wattpilot_charging_current", "16", { ...A, friendly_name: "Wattpilot Charging Current" }],
    ["select.wattpilot_phase_switch", "Auto", { options: ["Auto", "1 Phase", "3 Phases"], friendly_name: "Wattpilot Phase Switch" }],
    ["select.wattpilot_charging_mode", "Eco", { options: ["Default", "Eco", "Next Trip"], friendly_name: "Wattpilot Charging Mode" }],
  ];
  const h = makeHass();
  h.devices = { wp: { name: "Wattpilot", model: "Wattpilot Home 11 J" } };
  h.entities = Object.fromEntries(rows.map(([id]) => [id, { device_id: "wp", platform: "wattpilot" }]));
  h.states = Object.fromEntries(rows.map(([id, state, attrs]) => [id, st(id, state, attrs)]));
  return h;
};

test("Fronius Wattpilot: carConnected saying no car wins over a status still waiting (#30)", () => {
  const h = wattpilot();
  const set = (id, state) => (h.states[id] = { ...h.states[id], state });
  set("sensor.wattpilot_charging_power", "0");
  set("sensor.wattpilot_carstate", "Wait Car");
  set("sensor.wattpilot_carconnected", "no car");
  let m = make("ev-charger-card", { device: "wp" }, h)._items;
  assert.equal(m.ids.status, "sensor.wattpilot_carstate");
  assert.equal(m.ids.plug, "sensor.wattpilot_carconnected");
  assert.equal(m.state, "idle");
  assert.equal(make("ev-charger-mini-card", { device: "wp" }, h)._items.state, "idle");
  // A car there, waiting: plugged in.
  set("sensor.wattpilot_carconnected", "ready");
  m = make("ev-charger-card", { device: "wp" }, h)._items;
  assert.equal(m.state, "waiting");
  // Charged, then unplugged.
  set("sensor.wattpilot_carstate", "Complete");
  assert.equal(make("ev-charger-card", { device: "wp" }, h)._items.state, "done");
  set("sensor.wattpilot_carconnected", "no car");
  assert.equal(make("ev-charger-card", { device: "wp" }, h)._items.state, "idle");
  // Unknown connection: the status alone decides.
  set("sensor.wattpilot_carconnected", "unknown");
  assert.equal(make("ev-charger-card", { device: "wp" }, h)._items.state, "done");
  // No status sensor: the connection sensor tells the state.
  delete h.states["sensor.wattpilot_carstate"];
  set("sensor.wattpilot_carconnected", "charging");
  assert.equal(make("ev-charger-card", { device: "wp" }, h)._items.state, "charging");
  set("sensor.wattpilot_carconnected", "ready");
  assert.equal(make("ev-charger-card", { device: "wp" }, h)._items.state, "waiting");
  set("sensor.wattpilot_carconnected", "no car");
  assert.equal(make("ev-charger-card", { device: "wp" }, h)._items.state, "idle");
});

test("plug: a binary plug sensor off wins over a status still waiting or charged, not over charging", () => {
  const plugOff = (status, power = "0") => {
    const h = makeHass({ status, power });
    h.entities["binary_sensor.garage_plug"] = { device_id: "charger", platform: "easee" };
    h.states["binary_sensor.garage_plug"] = st("binary_sensor.garage_plug", "off", { device_class: "plug", friendly_name: "Garage Plug" });
    return make("ev-charger-card", { device: "charger" }, h)._items;
  };
  assert.equal(plugOff("awaiting_start").ids.plug, "binary_sensor.garage_plug");
  assert.equal(plugOff("awaiting_start").state, "idle");
  assert.equal(plugOff("completed").state, "idle");
  assert.equal(plugOff("charging", "7.2").state, "charging");
});

test("plug: links to the cloud or the network and the device's own name are no plug sensor", () => {
  const rows = [
    ["sensor.car_charger_status", "awaiting_start", { friendly_name: "Car Charger Status" }],
    ["binary_sensor.car_charger_cloud_connected", "off", { device_class: "connectivity", friendly_name: "Car Charger Cloud connected" }],
    ["sensor.car_charger_wifi_connection", "disconnected", { friendly_name: "Car Charger WiFi connection" }],
    ["sensor.car_charger_connector_error", "no_error", { friendly_name: "Car Charger Connector error" }],
  ];
  const h = makeHass();
  h.devices = { cc: { name: "Car Charger" } };
  h.entities = Object.fromEntries(rows.map(([id]) => [id, { device_id: "cc", platform: "ocpp" }]));
  h.states = Object.fromEntries(rows.map(([id, state, attrs]) => [id, st(id, state, attrs)]));
  const m = make("ev-charger-card", { device: "cc" }, h)._items;
  assert.equal(m.ids.plug, undefined);
  assert.equal(m.state, "waiting");
  // Tesla Wall Connector: "connector" in every entity id, its "Vehicle connected" binary sensor is the plug.
  const tw = [
    ["sensor.tesla_wall_connector_state", "charging_ready", { friendly_name: "Tesla Wall Connector State" }],
    ["sensor.tesla_wall_connector_vehicle_name", "Model 3", { friendly_name: "Tesla Wall Connector Vehicle name" }],
    ["binary_sensor.tesla_wall_connector_vehicle_connected", "on", { device_class: "plug", friendly_name: "Tesla Wall Connector Vehicle connected" }],
  ];
  h.devices = { tw: { name: "Tesla Wall Connector" } };
  h.entities = Object.fromEntries(tw.map(([id]) => [id, { device_id: "tw", platform: "tesla_wall_connector" }]));
  h.states = Object.fromEntries(tw.map(([id, state, attrs]) => [id, st(id, state, attrs)]));
  assert.equal(make("ev-charger-card", { device: "tw" }, h)._items.ids.plug, "binary_sensor.tesla_wall_connector_vehicle_connected");
});

test("plug: a text connection sensor is plugged, unplugged or unknown, never plugged by default", () => {
  const h = wattpilot();
  delete h.states["sensor.wattpilot_carstate"];
  h.states["sensor.wattpilot_charging_power"] = { ...h.states["sensor.wattpilot_charging_power"], state: "0" };
  const say = (state) => {
    h.states["sensor.wattpilot_carconnected"] = { ...h.states["sensor.wattpilot_carconnected"], state };
    return make("ev-charger-card", { device: "wp" }, h)._items.state;
  };
  assert.equal(say("Nicht angeschlossen"), "idle");
  assert.equal(say("Kein Auto"), "idle");
  assert.equal(say("non collegato"), "idle");
  assert.equal(say("Angeschlossen"), "waiting");
  // Neither: the status alone (none here, no power) decides.
  assert.equal(say("Lorem ipsum"), "idle");
  // An error from the connection sensor, with no status.
  assert.equal(say("error"), "error");
});

test("several cars: a text plug sensor (carConnected) tells which car is there", () => {
  const h = wattpilot();
  const add = (id, state, attrs = {}) => (h.states[id] = st(id, state, attrs));
  add("sensor.ev1_battery", "40", { device_class: "battery", unit_of_measurement: "%" });
  add("sensor.ev2_battery", "70", { device_class: "battery", unit_of_measurement: "%" });
  add("sensor.ev1_link", "ready");
  add("sensor.ev2_link", "no car");
  const cars = [
    { entity: "sensor.ev1_battery", plug: "sensor.ev1_link", name: "One" },
    { entity: "sensor.ev2_battery", plug: "sensor.ev2_link", name: "Two" },
  ];
  assert.deepEqual(json(make("ev-charger-card", { device: "wp", cars }, h)._items.cars.map((x) => x.name)), ["One"]);
  // Neither there: each car again, as before any plug says so.
  add("sensor.ev1_link", "no car");
  assert.deepEqual(json(make("ev-charger-card", { device: "wp", cars }, h)._items.cars.map((x) => x.name)), ["One", "Two"]);
});

test("Fronius Wattpilot: the session and the lifetime energy not swapped, ID chips aside, the charge mode in its own row", () => {
  const h = wattpilot();
  assert.deepEqual(json(ev.evChargers(h)), ["wp"]);
  const card = make("ev-charger-card", { device: "wp" }, h);
  const m = card._items;
  assert.equal(m.ids.energy, "sensor.wattpilot_connection_charged");
  assert.equal(m.ids.total, "sensor.wattpilot_totally_charged");
  assert.equal(m.session, 12.345);
  assert.equal(m.total, 1523.4);
  assert.equal(m.ids.mode, "select.wattpilot_charging_mode");
  assert.deepEqual(json(m.settings.map((s) => s.id)), ["select.wattpilot_phase_switch"]);
  const html = card.shadowRoot.innerHTML;
  assert.match(html, /<div class="modes" role="group" aria-label="Charging mode">/);
  assert.match(html, /<button class="ps md on" data-o="Eco" aria-pressed="true">Eco<\/button>/);
  tap(card, ".modes", { dataset: { o: "Next Trip" }, cls: ".md" });
  assert.deepEqual(json(h.calls.at(-1)), ["select", "select_option", { entity_id: "select.wattpilot_charging_mode", option: "Next Trip" }]);
  // The current mode again: nothing called.
  const n = h.calls.length;
  tap(card, ".modes", { dataset: { o: "Next Trip" }, cls: ".md" });
  assert.equal(h.calls.length, n);
  assert.doesNotMatch(make("ev-charger-card", { device: "wp", show_mode: false }, h).shadowRoot.innerHTML, /class="modes"/);
  assert.doesNotMatch(make("ev-charger-card", { device: "wp", show_controls: false }, h).shadowRoot.innerHTML, /class="modes"/);
});

test("several cars: the one plugged in last, with its name and its body; else every car not known unplugged", () => {
  const h = makeHass({ status: "charging" });
  const at = (s, t) => ({ ...s, last_changed: t });
  h.devices.bmw = { name: "BMW i4" };
  h.devices.tesla = { name: "Model Y" };
  h.entities["sensor.i4_battery"] = { device_id: "bmw", platform: "bmw_connected_drive" };
  h.entities["sensor.my_battery"] = { device_id: "tesla", platform: "tesla_fleet" };
  h.states["sensor.i4_battery"] = st("sensor.i4_battery", "78", { device_class: "battery", unit_of_measurement: "%" });
  h.states["sensor.my_battery"] = st("sensor.my_battery", "45", { device_class: "battery", unit_of_measurement: "%" });
  h.states["binary_sensor.i4_plug"] = at(st("binary_sensor.i4_plug", "on"), "2026-11-27T08:00:00Z");
  h.states["binary_sensor.my_plug"] = at(st("binary_sensor.my_plug", "on"), "2026-11-27T09:00:00Z");
  const cars = [
    { entity: "sensor.i4_battery", plug: "binary_sensor.i4_plug", vehicle: "sedan" },
    { entity: "sensor.my_battery", plug: "binary_sensor.my_plug", name: "Tesla", vehicle: "crossover", color: "white" },
  ];
  const both = make("ev-charger-card", { device: "charger", cars }, h);
  assert.deepEqual(json(both._items.cars.map((x) => [x.name, x.soc])), [["Tesla", 45]]);
  assert.equal(both._items.soc, 45);
  assert.equal(both._items.vehicle, "crossover");
  assert.match(both.shadowRoot.innerHTML, /<div class="soc"><span class="cn" title="Tesla">Tesla<\/span><span class="bar"><i style="width:45%"><\/i><\/span><b>45 %<\/b><\/div>/);
  // The BMW plugged in after: it is the one.
  h.states["binary_sensor.i4_plug"] = at(st("binary_sensor.i4_plug", "on"), "2026-11-27T10:00:00Z");
  h.states = { ...h.states };
  assert.deepEqual(json(make("ev-charger-card", { device: "charger", cars }, h)._items.cars.map((x) => [x.name, x.soc])), [["BMW i4", 78]]);
  // Neither plugged in: both levels, each named, on the default illustration.
  const noPlug = make("ev-charger-card", { device: "charger", cars: ["sensor.i4_battery", "sensor.my_battery"] }, h);
  assert.deepEqual(json(noPlug._items.cars.map((x) => [x.name, x.soc])), [["BMW i4", 78], ["Model Y", 45]]);
  assert.equal(noPlug._items.vehicle, undefined);
  assert.match(noPlug.shadowRoot.innerHTML, /<div class="socs"><div class="soc"><span class="cn" title="BMW i4">/);
  // A car known unplugged stays out.
  h.states["binary_sensor.i4_plug"] = st("binary_sensor.i4_plug", "off");
  h.states["binary_sensor.my_plug"] = st("binary_sensor.my_plug", "off");
  const off = [{ entity: "sensor.i4_battery", plug: "binary_sensor.i4_plug" }, "sensor.my_battery"];
  assert.deepEqual(json(make("ev-charger-card", { device: "charger", cars: off }, h)._items.cars.map((x) => x.name)), ["Model Y"]);
  // `battery` alone: one level, no name.
  const one = make("ev-charger-card", { device: "charger", battery: "sensor.i4_battery" }, h);
  assert.deepEqual(json(one._items.cars.map((x) => [x.soc, !!x.named])), [[78, false]]);
  assert.match(one.shadowRoot.innerHTML, /<div class="soc"><span class="bar">/);
});

test("the editor sets its schema and labels again once the language's translations are in", () => {
  // Until its file has loaded, a language reads the English texts (scripts/i18n-split.mjs).
  const tables = [ev.EV_I18N, ev.RC_I18N];
  const saved = tables.map((t) => ({ ...t.fr }));
  for (const t of tables) for (const k of Object.keys(t.fr)) t.fr[k] = t.en[k];
  try {
    const ed = new (ev.customElements.get("ev-charger-card-editor"))();
    ed.appendChild = () => {};
    const config = { type: "custom:ev-charger-card", language: "fr" };
    ed.setConfig(config);
    ed.hass = makeHass();
    const form = ed._form;
    const [schema, label] = [form.schema, form.computeLabel];
    assert.equal(label({ name: "language" }), ev.RC_I18N.en.ed_language ?? ev.EV_I18N.en.ed_language);
    for (const [i, t] of tables.entries()) Object.assign(t.fr, saved[i]);
    // The redraw the translations loader asks for once the file is in: the same config object.
    ed.setConfig(config);
    assert.notEqual(form.schema, schema);
    assert.notEqual(form.computeLabel, label);
    assert.equal(form.computeLabel({ name: "language" }), saved[1].ed_language ?? saved[0].ed_language);
  } finally {
    for (const [i, t] of tables.entries()) Object.assign(t.fr, saved[i]);
  }
});

// The diagnostics rows of a charger given as [entity_id, translation_key, state, attributes], label → text.
const diagOf = (platform, rows, config = {}) => {
  const card = make("ev-charger-card", { device: "trydan", ...config }, v2cHass(platform, rows));
  return { card, rows: Object.fromEntries(json(card._items.diag.map(([key, text]) => [key, text]))) };
};
const AMP = { device_class: "current", unit_of_measurement: "A" };
const easee = (status, reason, { allowed = "16", measured = "15.6", schedule = "off" } = {}) => [
  ["sensor.easee_status", "easee_status", status, { friendly_name: "Easee Status" }],
  ["sensor.easee_power", "power", status === "charging" ? "3.6" : "0", { device_class: "power", unit_of_measurement: "kW" }],
  ["sensor.easee_dynamic_charger_limit", "dynamic_charger_limit", "32", AMP],
  ["sensor.easee_output_limit", "output_limit", allowed, AMP],
  ["sensor.easee_current", "current", measured, AMP],
  ["sensor.easee_reason_for_no_current", "easee_reason_no_current", reason, { device_class: "easee__reason_no_current" }],
  ["switch.easee_basic_schedule", "basic_schedule", schedule, { schedule_chargeStartTime: "22:00" }],
];

test("diagnostics: a charge limited, its origin only when the reason names it (#43)", () => {
  assert.deepEqual(diagOf("easee", easee("charging", "limited_by_equalizer")).rows, {
    d_requested: "32 A", d_allowed: "16 A", d_measured: "15.6 A", d_limit: "limited_by_equalizer", d_origin: "Home load balancing",
  });
  // Requested over measured, no reason: the figures alone.
  const ok = diagOf("easee", easee("charging", "ok")).rows;
  assert.equal(ok.d_limit, "None reported");
  assert.equal(ok.d_origin, undefined);
  assert.equal(diagOf("easee", easee("charging", "limited_by_local_adjustment")).rows.d_origin, undefined);
  // The vehicle's own limit, in Peblar's words (its library: "the internal power limit of the vehicle").
  const peblar = (source) => diagOf("peblar", [
    ["sensor.peblar_state", "cp_state", "charging", { device_class: "enum", friendly_name: "Peblar State" }],
    ["sensor.peblar_limit_source", "charge_current_limit_source", source, { device_class: "enum" }],
    ["sensor.peblar_current", undefined, "30000", { device_class: "current", unit_of_measurement: "mA" }],
    ["sensor.peblar_current_phase_1", "current_phase_1", "10000", { device_class: "current", unit_of_measurement: "mA" }],
    ["number.peblar_charge_limit", "charge_current_limit", "16", A],
  ]).rows;
  assert.deepEqual(peblar("internal_power_limit"), { d_requested: "16 A", d_allowed: "Unknown", d_measured: "10 A", d_limit: "internal_power_limit", d_origin: "Vehicle" });
  assert.equal(peblar("power_factor").d_origin, undefined);
});

test("diagnostics: a suspension, what it waits for and the time of the schedule (#43)", () => {
  const { rows } = diagOf("easee", easee("awaiting_scheduled_start", "pending_schedule", { allowed: "0", measured: "0", schedule: "on" }));
  assert.deepEqual(rows, {
    d_requested: "32 A", d_allowed: "0 A", d_measured: "0 A", d_pause: "pending_schedule", d_origin: "Schedule", d_when: "When the schedule allows it", d_resume: "22:00",
  });
  // A schedule off gives no time; the start time is no answer to a suspension by the load balancing.
  assert.equal(diagOf("easee", easee("awaiting_scheduled_start", "pending_schedule")).rows.d_resume, undefined);
  const home = diagOf("easee", easee("paused_due_to_equalizer", "unknown", { schedule: "on" })).rows;
  assert.deepEqual([home.d_pause, home.d_origin, home.d_when, home.d_resume], ["paused_due_to_equalizer", "Home load balancing", "When enough current is available", undefined]);
  // Once the car has left, its last reason stays out.
  assert.deepEqual(Object.keys(diagOf("easee", easee("disconnected", "limited_by_equalizer")).rows), ["d_requested", "d_allowed", "d_measured"]);
});

test("diagnostics: the status alone states a suspension (Wallbox, OCPP), the go-e reason of a running charge is none", () => {
  const wallbox = (status) => diagOf("wallbox", [["sensor.w_status_description", "status_description", status, { friendly_name: "Status description" }], ["number.w_max", "maximum_charging_current", "16", A]]).rows;
  assert.deepEqual(wallbox("Waiting in queue by Power Boost"), {
    d_requested: "16 A", d_allowed: "Unknown", d_measured: "Unknown", d_pause: "Waiting in queue by Power Boost", d_origin: "Home load balancing", d_when: "When enough current is available",
  });
  assert.deepEqual(wallbox("Paused"), {}, "a pause without a reason adds nothing");
  assert.deepEqual(wallbox("Charging"), {});
  const ocpp = (status) => diagOf("ocpp", [["sensor.cp_status_connector", undefined, status, { friendly_name: "Status Connector" }], ["sensor.cp_current_offered", undefined, "10", AMP]]).rows;
  assert.deepEqual([ocpp("SuspendedEV").d_origin, ocpp("SuspendedEVSE").d_origin, ocpp("SuspendedEVSE").d_allowed], ["Vehicle", "Charger", "10 A"]);
  const watt = (reason) => diagOf("wattpilot", [["sensor.wattpilot_carconnected", undefined, "ready", { friendly_name: "carConnected" }], ["sensor.wattpilot_chargingreason", undefined, reason]]).rows;
  assert.deepEqual([watt("NotChargingBecauseLoadManagementDoesntWant").d_origin, watt("ChargingBecauseFallbackDefault").d_pause], ["Load balancing", undefined]);
  const goe = (reason) => diagOf("goecharger_api2", [["sensor.goe_1_car_value", "car_value", "Wait for car", { friendly_name: "Car state" }], ["sensor.goe_1_modelstatus_value", "modelstatus_value", reason]]).rows;
  assert.equal(goe("Not charging because of load management doesn't want").d_origin, "Load balancing");
  assert.equal(goe("Nicht laden, weil vom Lastmanagement abgelehnt").d_pause, "Nicht laden, weil vom Lastmanagement abgelehnt");
});

test("diagnostics: V2C gives the setpoint and its pause switch; a missing current is unknown, not 0, nor worked out from the power", () => {
  const v2c = (paused) => [
    ["binary_sensor.trydan_connected", "connected", "on", { device_class: "plug" }],
    ["sensor.trydan_charge_power", "charge_power", paused === "on" ? "0" : "3600", W],
    ["number.trydan_intensity", "intensity", "16", A],
    ["switch.trydan_pause_session", "paused", paused, { friendly_name: "Trydan Pause session" }],
  ];
  assert.deepEqual(diagOf("v2c", v2c("off")).rows, {}, "nothing more than the limit already shown");
  assert.deepEqual(diagOf("v2c", v2c("on")).rows, { d_requested: "16 A", d_allowed: "Unknown", d_measured: "Unknown", d_pause: "Pause switch on" });
  // The dynamic control on: the setpoint may not be the current applied, and the row says so.
  for (const [platform, key] of [["v2c", "dynamic"], ["v2c_trydan", "dynamic"], ["v2c_cloud", "dynamic_mode"]]) {
    const dynamic = (state) => diagOf(platform, [...v2c("off"), ["switch.trydan_dynamic", key, state, {}]]).rows;
    assert.equal(dynamic("on").d_requested, "16 A · dynamic control on", platform);
    assert.ok(!/dynamic/.test(dynamic("off").d_requested ?? ""), platform);
  }
  const cloud = (l1, l2, l3) => diagOf("v2c_cloud", [
    ["sensor.trydan_charging_state", "charge_state", "Charging", { friendly_name: "Trydan Charging state" }],
    ["sensor.trydan_charging_power", "charge_power", "3600", W],
    ["sensor.trydan_phase_1_current", "intensity_l1", l1, AMP],
    ["sensor.trydan_phase_2_current", "intensity_l2", l2, AMP],
    ["sensor.trydan_phase_3_current", "intensity_l3", l3, AMP],
    ["number.trydan_current_intensity", "current_intensity", "16", A],
  ]).rows;
  assert.equal(cloud("15.6", "0", "0").d_measured, "15.6 / 0 / 0 A");
  assert.equal(cloud("15.6", "unknown", "0").d_measured, "15.6 / — / 0 A");
  // Cloud only: the phase currents are unavailable.
  assert.deepEqual(cloud("unavailable", "unavailable", "unavailable"), { d_requested: "16 A", d_allowed: "Unknown", d_measured: "Unknown" });
});

test("diagnostics: a time without an offset is in Home Assistant's time zone, not the browser's", () => {
  const show = (text) => ev.evMoment({ config: { time_zone: "Asia/Tokyo" }, locale: { time_format: "24", time_zone: "server" } }, "en", text);
  assert.match(show("2099-12-25 18:00:00"), /18:00/);
  assert.match(show("2099-12-25T18:00:00+00:00"), /03:00/);
});

test("diagnostics: `entities` sets any role, its text escaped; a scheduled time apart from an estimate, a past one unknown", () => {
  const h = v2cHass("v2c", [["binary_sensor.t_connected", "connected", "on", { device_class: "plug" }], ["number.t_intensity", "intensity", "16", A], ["switch.t_paused", "paused", "on", { friendly_name: "Pause session" }]]);
  Object.assign(h.states, {
    "sensor.meter": st("sensor.meter", "9.8", AMP),
    "sensor.why": st("sensor.why", "<b>Peak</b>"),
    "input_text.when": st("input_text.when", "House under 6 kW"),
    "input_datetime.start": st("input_datetime.start", "22:30:00"),
    "sensor.estimate": st("sensor.estimate", "2020-01-01T10:00:00+00:00", { device_class: "timestamp" }),
  });
  const entities = { measured: "sensor.meter", pause_reason: "sensor.why", resume_condition: "input_text.when", resume_time: "input_datetime.start", resume_estimate: "sensor.estimate" };
  const card = make("ev-charger-card", { device: "trydan", entities, show_controls: false }, h);
  assert.deepEqual(json(card._items.diag), [
    ["d_requested", "16 A", false], ["d_allowed", "Unknown", true], ["d_measured", "9.8 A", false], ["d_pause", "<b>Peak</b>", false],
    ["d_when", "House under 6 kW", false], ["d_resume", "22:30", false], ["d_estimate", "Unknown", true],
  ]);
  // Folded, the reason in the header; unfolded, read-only rows, `show_controls: false` or not.
  assert.match(card.shadowRoot.innerHTML, /data-k="diagnostics" aria-expanded="false"[\s\S]*&lt;b&gt;Peak&lt;\/b&gt;/);
  click(card, '[data-k="diagnostics"]');
  const html = card.shadowRoot.innerHTML;
  assert.match(html, /aria-expanded="true"[\s\S]*Scheduled resume<\/span><span class="dv">22:30<[\s\S]*Estimated resume<\/span><span class="dv na">Unknown</);
  assert.doesNotMatch(html, /<b>Peak/);
  assert.doesNotMatch(html.slice(html.indexOf('class="sl"')), /<button|<select/);
  assert.deepEqual(json(make("ev-charger-card", { device: "trydan", entities, show_diagnostics: false }, h)._items.diag), []);
  // A pause goes in the folded header before a limit, "None reported" never does.
  h.states["sensor.limit"] = st("sensor.limit", "none");
  const both = make("ev-charger-card", { device: "trydan", entities: { ...entities, limit_reason: "sensor.limit" } }, h);
  assert.match(both.shadowRoot.innerHTML, /<span class="dh"[^>]*>&lt;b&gt;Peak/);
  const none = make("ev-charger-card", { device: "trydan", entities: { limit_reason: "sensor.limit" } }, { ...h, states: { ...h.states, "switch.t_paused": { ...h.states["switch.t_paused"], state: "off" } } });
  assert.match(none.shadowRoot.innerHTML, /data-k="diagnostics"/);
  assert.doesNotMatch(none.shadowRoot.innerHTML, /class="dh"/);
  // The mini card, zoomed in, has it too.
  const mini = make("ev-charger-mini-card", { device: "trydan", entities }, h);
  assert.doesNotMatch(mini.shadowRoot.innerHTML, /data-k="diagnostics"/);
  mini._zoomed = true;
  mini._sig = null;
  mini._render();
  assert.match(mini.shadowRoot.innerHTML, /data-k="diagnostics"/);
  assert.doesNotMatch(make("ev-charger-card", { device: "charger" }).shadowRoot.innerHTML, /data-k="diagnostics"/, "a charger with nothing more to say renders as before");
});

// A V2C charger set to 16 A under an external limit, each reading updated some minutes ago.
const externalHass = (limit, measured, rows = []) => {
  const h = v2cHass("v2c", [["binary_sensor.t_connected", "connected", "on", { device_class: "plug" }], ["number.t_intensity", "intensity", "16", A], ...rows]);
  const at = (min) => new Date(Date.now() - min * 60000).toISOString();
  h.states["number.t_intensity"] = { ...h.states["number.t_intensity"], last_updated: at(3 * 1440) };
  h.states["input_number.cap"] = { ...st("input_number.cap", limit, AMP), last_updated: at(125) };
  h.states["sensor.meter"] = { ...st("sensor.meter", measured, AMP), last_updated: at(50), last_reported: at(2) };
  return h;
};
const external = { external_limit: "input_number.cap", measured: "sensor.meter" };

test("diagnostics: an external limit reads beside the setting and the measure, with their ages and no cause (#43)", () => {
  const card = make("ev-charger-card", { device: "trydan", entities: external }, externalHass("10", "8"));
  // Folded, no age; the rows it repeats are gone, and the charger gives no allowed current.
  assert.deepEqual(json(card._items.diag), [["currents", [["d_setting", "16 A", false, ""], ["d_external", "10 A", false, ""], ["d_measured", "8 A", false, ""]], false]]);
  assert.doesNotMatch(card.shadowRoot.innerHTML, /class="dh"/);
  click(card, '[data-k="diagnostics"]');
  // `last_reported` before `last_updated`.
  assert.deepEqual(json(card._items.diag[0][1].map((p) => p[3])), ["3 days ago", "2 hr. ago", "2 min. ago"]);
  assert.match(card.shadowRoot.innerHTML, /Charger setting<\/span><b>16 A<\/b>[\s\S]*External limit<\/span><b>10 A<\/b>[\s\S]*Measured current<\/span><b>8 A<\/b><span class="da">2 min. ago</);
  assert.deepEqual(json(card._hass.calls), []);
});

test("diagnostics: an external limit with no reading is unknown, without an age; 0 A is a reading", () => {
  const parts = (h, entities = external) => {
    const card = make("ev-charger-card", { device: "trydan", entities }, h);
    click(card, '[data-k="diagnostics"]');
    return json(card._items.diag[0][1]);
  };
  for (const none of ["unknown", "unavailable", ""]) assert.deepEqual(parts(externalHass(none, "8"))[1], ["d_external", "Unknown", true, ""]);
  assert.deepEqual(parts(externalHass("10", "8"), { external_limit: "sensor.missing" }).slice(1), [["d_external", "Unknown", true, ""], ["d_measured", "Unknown", true, ""]]);
  assert.equal(parts(externalHass("0", "0"))[1][1], "0 A");
  // A state without a date has no age; the phases give the latest of theirs, those without a reading aside.
  const h = externalHass("10", "8");
  delete h.states["input_number.cap"].last_updated;
  h.states["sensor.l2"] = { ...st("sensor.l2", "unavailable", AMP), last_updated: new Date().toISOString() };
  const phases = parts(h, { external_limit: "input_number.cap", measured: ["sensor.meter", "sensor.l2"] });
  assert.deepEqual(phases.slice(1), [["d_external", "10 A", false, ""], ["d_measured", "8 / — A", false, "2 min. ago"]]);
});

test("diagnostics: with an external limit, the dynamic control and the charger's own allowed current still show", () => {
  const dynamic = make("ev-charger-card", { device: "trydan", entities: external }, externalHass("10", "8", [["switch.t_dynamic", "dynamic", "on", {}]]));
  assert.equal(dynamic._items.diag[0][1][0][1], "16 A · dynamic control on");
  const { rows } = diagOf("easee", easee("charging", "ok"), { entities: { external_limit: "input_number.cap" } });
  assert.deepEqual(Object.keys(rows), ["currents", "d_allowed", "d_limit"]);
  assert.equal(rows.d_allowed, "16 A");
});

test("diagnostics: the ages go on by a timer while unfolded, drawn again only when one reads differently", () => {
  const { intervals, tick } = ev.window;
  intervals.clear();
  const card = make("ev-charger-card", { device: "trydan", entities: external }, externalHass("10", "8"));
  assert.equal(intervals.size, 0);
  click(card, '[data-k="diagnostics"]');
  assert.equal(intervals.size, 1);
  card.shadowRoot.innerHTML = "kept";
  tick();
  assert.equal(card.shadowRoot.innerHTML, "kept");
  card._hass.states["sensor.meter"].last_reported = new Date(Date.now() - 3 * 60000).toISOString();
  // Not under a press: once it is released.
  card._pressing = true;
  tick();
  assert.equal(card.shadowRoot.innerHTML, "kept");
  card._released();
  assert.match(card.shadowRoot.innerHTML, /3 min. ago/);
  click(card, '[data-k="diagnostics"]');
  assert.equal(intervals.size, 0);
  click(card, '[data-k="diagnostics"]');
  card.disconnectedCallback();
  assert.equal(intervals.size, 0);
  // Without an external limit, no timer.
  const plain = make("ev-charger-card", { device: "trydan", entities: { measured: "sensor.meter" } }, externalHass("10", "8"));
  click(plain, '[data-k="diagnostics"]');
  assert.equal(intervals.size, 0);
  plain.disconnectedCallback();
});
