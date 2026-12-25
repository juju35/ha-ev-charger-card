// The mock home of the screenshots and animations: one charger in the garage and the car's battery.
const st = (entity_id, state, attributes = {}) => ({ entity_id, state, attributes, last_changed: new Date().toISOString() });

// `scene`: charging, waiting (plugged in, off-peak), paused (plugged in, held back), done, idle (no car), error;
// `settings`: the charger has a few settings of its own too (switches, a mode select, a number); `cars`: a second car.
const SCENES = {
  charging: { status: "charging", power: "7.2", soc: "68", time: "1.7", energy: "12.4", cost: "2.30", error: "no_error" },
  waiting: { status: "awaiting_start", power: "0", soc: "31", time: "0", energy: "38.6", cost: "7.10", error: "no_error", limit: "16" },
  paused: { status: "paused", power: "0", soc: "42", time: "0.8", energy: "6.3", cost: "1.20", error: "no_error", limit: "16" },
  done: { status: "completed", power: "0", soc: "100", time: "5.63", energy: "41.2", cost: "7.60", error: "no_error", limit: "16" },
  idle: { status: "disconnected", power: "0", soc: "100", time: "0", energy: "41.2", cost: "7.60", error: "no_error", limit: "16" },
  error: { status: "error", power: "0", soc: "54", time: "0.4", energy: "3.1", cost: "0.60", error: "Earth fault", limit: "16" },
};

// `diag`: the charger's diagnostic sensors, Easee's (its translation keys and states).
const DIAG = {
  limited: { status: "charging", power: "3.6", allowed: "16", measured: "15.6", reason: "limited_by_equalizer", schedule: "off" },
  paused: { status: "awaiting_scheduled_start", power: "0", allowed: "0", measured: "0", reason: "pending_schedule", schedule: "on" },
};
const DIAG_TEXT = { limited_by_equalizer: "Limited by Equalizer", pending_schedule: "Pending schedule", awaiting_scheduled_start: "Waiting for scheduled start" };
const DIAG_KEYS = {
  "sensor.garage_output_limit": "output_limit",
  "sensor.garage_current": "current",
  "sensor.garage_reason_for_no_current": "easee_reason_no_current",
  "switch.garage_basic_schedule": "basic_schedule",
};
const diagStates = (d) => {
  const amps = { device_class: "current", unit_of_measurement: "A" };
  return {
    "sensor.garage_output_limit": st("sensor.garage_output_limit", d.allowed, { ...amps, friendly_name: "Wallbox Output limit" }),
    "sensor.garage_current": st("sensor.garage_current", d.measured, { ...amps, friendly_name: "Wallbox Current" }),
    "sensor.garage_reason_for_no_current": st("sensor.garage_reason_for_no_current", d.reason, { device_class: "easee__reason_no_current", friendly_name: "Wallbox Reason for no current" }),
    "switch.garage_basic_schedule": st("switch.garage_basic_schedule", d.schedule, { schedule_chargeStartTime: "22:00", friendly_name: "Wallbox Basic schedule" }),
  };
};

export const setup = (s) => {
  const v = { ...SCENES[s.scene], ...DIAG[s.diag] };
  const states = {
    "sensor.garage_status": st("sensor.garage_status", v.status, { friendly_name: "Wallbox Status" }),
    "sensor.garage_power": st("sensor.garage_power", v.power, { device_class: "power", unit_of_measurement: "kW" }),
    "sensor.garage_session_energy": st("sensor.garage_session_energy", v.energy, { device_class: "energy", unit_of_measurement: "kWh", friendly_name: "Wallbox Session energy" }),
    "sensor.garage_lifetime_energy": st("sensor.garage_lifetime_energy", "2840", { device_class: "energy", unit_of_measurement: "kWh", state_class: "total_increasing", friendly_name: "Wallbox Lifetime energy" }),
    "number.garage_charger_limit": st("number.garage_charger_limit", v.limit || "32", { unit_of_measurement: "A", min: 6, max: 32, step: 1, friendly_name: "Wallbox Charger limit" }),
    "switch.garage_charger_enabled": st("switch.garage_charger_enabled", v.status === "charging" ? "on" : "off", { friendly_name: "Wallbox Charger enabled" }),
    "lock.garage_cable_locked": st("lock.garage_cable_locked", s.scene === "idle" ? "unlocked" : "locked", { friendly_name: "Wallbox Cable locked" }),
    "sensor.garage_error": st("sensor.garage_error", v.error, { friendly_name: "Wallbox Error" }),
    "sensor.garage_charging_time": st("sensor.garage_charging_time", v.time, { device_class: "duration", unit_of_measurement: "h", friendly_name: "Wallbox Charging time" }),
    "sensor.garage_session_cost": st("sensor.garage_session_cost", v.cost, { device_class: "monetary", unit_of_measurement: "€", friendly_name: "Wallbox Session cost" }),
    "sensor.car_battery": st("sensor.car_battery", v.soc, { device_class: "battery", unit_of_measurement: "%" }),
    ...(s.cars && { "sensor.car2_battery": st("sensor.car2_battery", "45", { device_class: "battery", unit_of_measurement: "%" }) }),
    ...(s.diag && diagStates(DIAG[s.diag])),
    ...(s.settings && {
      "switch.garage_dynamic_charging": st("switch.garage_dynamic_charging", "on", { friendly_name: "Wallbox Dynamic charging" }),
      "switch.garage_schedule": st("switch.garage_schedule", "off", { friendly_name: "Wallbox Schedule" }),
      "select.garage_dynamic_mode": st("select.garage_dynamic_mode", "Solar surplus", { options: ["Grid and solar", "Solar surplus", "Solar only"], friendly_name: "Wallbox Dynamic mode" }),
      "number.garage_minimum_current": st("number.garage_minimum_current", "6", { unit_of_measurement: "A", min: 6, max: 16, step: 1, friendly_name: "Wallbox Minimum current" }),
    }),
  };
  const entities = Object.fromEntries(Object.keys(states).map((id) => [id, { entity_id: id, device_id: id.startsWith("sensor.car") ? "car" : "charger", platform: "easee", ...(DIAG_KEYS[id] && { translation_key: DIAG_KEYS[id] }) }]));
  return {
    hass: {
      states,
      entities,
      devices: { charger: { area_id: "garage", name: "Wallbox", model: "Pulsar Plus" }, car: { name: "Car" } },
      areas: { garage: { area_id: "garage", name: "Garage" } },
      language: "en",
      locale: { language: "en" },
      themes: { darkMode: s.theme === "dark" },
      ...(s.diag && { formatEntityState: (state, value = state.state) => DIAG_TEXT[value] ?? value }),
    },
    config: { device: "charger", battery: "sensor.car_battery", ...s.config },
    open: s.open,
  };
};
