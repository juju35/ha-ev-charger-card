// ── Charge diagnostics ───────────────────────────────────────────────────────
// Why a charge does not follow the current asked for: only what the charger's integration states, read from the entities
// it is known to have (by translation key, or by entity id for those without one). Nothing is worked out: a current is
// not derived from the power, nor a cause from a gap between two currents.
import { rcUnavailable } from "./helpers.js";
import { EV_NO_ERROR, evDeviceEntities, evNorm, evNum } from "./ev-charger.js";

// Per integration, the entity of each diagnostic role: `domain.translation_key`, or a pattern on the entity id. A list
// for the measured current: one entity per phase. `pause_switch`: a switch that holds the charge back while on.
// `dynamic_switch`: while it is on, the charger sets the current by itself and the one asked for may not apply.
// `requested` is the `limit` role unless said here.
export const EV_DIAG = {
  v2c: { pause_switch: "switch.paused", dynamic_switch: "switch.dynamic" },
  v2c_trydan: { pause_switch: "switch.paused", dynamic_switch: "switch.dynamic" },
  v2c_cloud: { measured: ["sensor.intensity_l1", "sensor.intensity_l2", "sensor.intensity_l3"], pause_switch: "switch.charging_pause", dynamic_switch: "switch.dynamic_mode" },
  // All off by default but the status. Output limit: the current signalled to the car; one sensor holds both reasons.
  easee: {
    requested: "sensor.dynamic_charger_limit", allowed: "sensor.output_limit", measured: ["sensor.current"],
    limit_reason: "sensor.easee_reason_no_current", pause_reason: "sensor.easee_reason_no_current", schedule: "switch.basic_schedule",
  },
  wallbox: { requested: "number.maximum_charging_current" },
  zaptec: {
    requested: "number.charger_max_current", allowed: "sensor.charge_current_set",
    measured: ["sensor.current_phase1", "sensor.current_phase2", "sensor.current_phase3"],
  },
  // Its current sensor has no translation key (the CT clamp's has one).
  ohme: { measured: [/^sensor\.(?!.*_ct_current).*_current$/], resume_time: "sensor.slot_list" },
  // Its total current adds the phases up: not a current per phase, left out.
  peblar: {
    requested: "number.charge_current_limit", limit_reason: "sensor.charge_current_limit_source",
    measured: ["sensor.current_phase_1", "sensor.current_phase_2", "sensor.current_phase_3"],
  },
  goecharger_api2: {
    requested: "number.amp", allowed: "sensor.acu", measured: ["sensor.nrg_4", "sensor.nrg_5", "sensor.nrg_6"], pause_reason: "sensor.modelstatus_value",
  },
  goecharger: {
    requested: "number.max_current", allowed: "sensor.allowed_current", measured: ["sensor.i_l1", "sensor.i_l2", "sensor.i_l3"], pause_reason: "sensor.charging_reason",
  },
  tesla_wall_connector: { measured: ["sensor.vehicle_current_a"] },
  wattpilot: { pause_reason: /^sensor\..*charging_?reason$/ },
  myenergi: { pause_reason: /^sensor\..*_status_detailed$/ },
  ocpp: { requested: /^number\..*_maximum_current$/, allowed: /^sensor\..*_current_offered$/, measured: [/^sensor\..*_current_import$/] },
};

// What a reason or a status of an integration says: `limit` (the charge is reduced) or `pause` (held back), then where it
// comes from and what the charge waits for, each only when the word itself says so. Words without punctuation; one not
// listed is shown as it is, with no origin.
const GO_E = {
  notchargingbecauseovertemperature: "pause charger", notchargingbecauseaccesscontrolwait: "pause - authorization",
  notchargingbecauseforcestateoff: "pause manual", notchargingbecauseforcedstateoff: "pause manual",
  notchargingbecausescheduler: "pause schedule schedule", notchargingbecauseenergylimit: "pause",
  notchargingbecauseminpauseduration: "pause charger min_pause", notchargingbecauseminimumpauseduration: "pause charger min_pause",
  notchargingbecausephaseswitch: "pause charger", notchargingbecauseerror: "pause charger",
  notchargingbecauseloadmanagementdoesntwant: "pause balancing power", notchargingbecauseocppdoesntwant: "pause external",
};
export const EV_REASONS = {
  easee: {
    limitedbyequalizer: "limit home", limitedbyloadbalancing: "limit balancing", limitedbyschedule: "limit schedule", limitedbycar: "limit vehicle",
    limitedbycablerating: "limit cable", limitedbycircuitfuse: "limit installation", limitedbycircuitmaxlimit: "limit installation",
    limitedbycircuitdynamiclimit: "limit installation", limitedbychargermaxlimit: "limit charger", limitedbychargerdynamiclimit: "limit charger",
    limitedbyofflinesetting: "limit charger", limitedbylocaladjustment: "limit",
    eqtoolowcurrent: "pause home power", waitinginqueue: "pause", waitinginfully: "pause",
    circuitfusetoolow: "pause installation", maxcircuitcurrenttoolow: "pause installation", maxdynamiccircuitcurrenttoolow: "pause installation",
    maxdynamicofflinefallbackcircuitcurrenttoolow: "pause installation", illegalgridtype: "pause installation", phasenotconnected: "pause installation",
    maxchargercurrenttoolow: "pause charger", maxdynamicchargercurrenttoolow: "pause charger", chargerdisabled: "pause charger",
    chargerinerrorstate: "pause charger", notconnectedtomaster: "pause charger",
    pendingschedule: "pause schedule schedule", pendingauthorization: "pause - authorization",
    carnotcharging: "pause vehicle", notrequestingcurrent: "pause", nocurrentrequest: "pause", evbehavingerratic: "pause vehicle",
    // Its status says some of it too, on by default.
    pausedduetoequalizer: "pause home power", awaitingloadbalancing: "pause balancing power", awaitingscheduledstart: "pause schedule schedule",
    awaitingsmartstart: "pause", awaitingauthorization: "pause - authorization", awaitingauthentication: "pause - authorization",
    erraticev: "pause vehicle",
  },
  wallbox: {
    waitinginqueuebypowerboost: "pause home power", waitinginqueuebypowersharing: "pause balancing power", waitinginqueuebyecosmart: "pause solar solar",
    scheduled: "pause schedule schedule", waitingforcardemand: "pause vehicle vehicle", lockedcarconnected: "pause",
  },
  peblar: {
    dynamicloadbalancing: "limit home", householdpowerlimit: "limit home", grouploadbalancing: "limit balancing", installationlimit: "limit installation",
    chargingcable: "limit cable", solarcharging: "limit solar", localscheduledcharging: "limit schedule", currentlimiter: "limit manual",
    hardwarelimitation: "limit charger", hightemperature: "limit charger", internalpowerlimit: "limit vehicle", overcurrentprotection: "limit charger",
    externalpowerlimit: "limit external", localmodbusapi: "limit external", localrestapi: "limit external", ocppsmartcharging: "limit external",
  },
  ohme: { pendingapproval: "pause - authorization" },
  tesla_wall_connector: { chargingreduced: "limit" },
  goecharger_api2: GO_E,
  goecharger: {
    overtemperature: "pause charger", accesscontrolwait: "pause - authorization", forcestateoff: "pause manual", scheduler: "pause schedule schedule",
    energylimit: "pause", minpauseduration: "pause charger min_pause", phaseswitch: "pause charger", error: "pause charger",
    loadmanagement: "pause balancing power", ocpp: "pause external",
    ...Object.fromEntries(
      ["forcestateon", "awattarpricelow", "automaticstop", "automaticstoptestcharge", "automaticstopnotenoughtime", "automaticstopnoclock", "pvsurplus", "fallbackgoedefault",
        "fallbackgoescheduler", "fallbackdefault", "carcompatibilitykeepalive", "chargepausenotallowed", "dischargingpvbattery"].map((k) => [k, "none"]),
    ),
  },
  wattpilot: GO_E,
  myenergi: {
    waitingforsurplus: "pause solar solar", waitingforev: "pause vehicle vehicle", evispreventingcharging: "pause vehicle", waitingforschedule: "pause schedule schedule",
  },
  ocpp: { suspendedev: "pause vehicle", suspendedevse: "pause charger" },
};
// go-e and Wattpilot give the reason of a running charge in the same sensor (*Charging because…*, *Laden …*).
const EV_RUNNING = /^(chargingbecause|laden)/;
export const evReason = (hass, st) => {
  if (!st || rcUnavailable(st)) return undefined;
  const n = evNorm(st.state).replace(/_/g, "").replace("becauseof", "because");
  if (EV_NO_ERROR.test(evNorm(st.state)) || EV_RUNNING.test(n)) return { type: "none" };
  const known = EV_REASONS[hass.entities?.[st.entity_id]?.platform]?.[n];
  if (!known) return {};
  const [type, origin, when] = known.split(" ");
  return { type, origin: origin === "-" ? undefined : origin, when };
};

// The entity of each diagnostic role on the charger's device, `entities` first; a list for `measured`.
// `external_limit`, the ceiling an external manager sends, only comes from `entities`.
export const EV_DIAG_ROLES = ["requested", "allowed", "external_limit", "measured", "limit_reason", "pause_reason", "resume_condition", "resume_time", "resume_estimate"];
export const evDiagFind = (hass, device, roles, overrides = {}) => {
  const ids = (device ? evDeviceEntities(hass)[device] || [] : []).filter((id) => hass.states[id]);
  const spec = EV_DIAG[ids.map((id) => hass.entities[id].platform).find((p) => EV_DIAG[p])] || {};
  const find = (key) =>
    key instanceof RegExp
      ? ids.find((id) => key.test(id) && EV_DIAG[hass.entities[id].platform] === spec)
      : ids.find((id) => EV_DIAG[hass.entities[id].platform] === spec && `${id.split(".")[0]}.${hass.entities[id].translation_key}` === key);
  const r = {};
  for (const [role, key] of Object.entries(spec)) r[role] = Array.isArray(key) ? key.map(find).filter(Boolean) : find(key);
  if (overrides.limit || !r.requested) r.requested = roles.limit;
  for (const role of EV_DIAG_ROLES) if (overrides[role]) r[role] = overrides[role];
  r.measured = [r.measured || []].flat();
  return r;
};

// A current in A, null when the entity gives none.
export const evAmps = (st) => {
  const v = evNum(st);
  return v != null && st.attributes.unit_of_measurement === "mA" ? v / 1000 : v;
};

// How long ago Home Assistant last had a reading of an entity, in words; of several (the phases), the latest. Empty when
// none gives a reading.
export const evAge = (lang, list) => {
  const at = Math.max(...list.filter((st) => evAmps(st) != null).map((st) => Date.parse(st.last_reported ?? st.last_updated)).filter(Number.isFinite));
  if (!Number.isFinite(at)) return "";
  const min = Math.floor((Date.now() - at) / 60000);
  const words = new Intl.RelativeTimeFormat(lang, { numeric: min < 1 ? "auto" : "always", style: "short" });
  if (min < 1) return words.format(0, "second");
  return min < 60 ? words.format(-min, "minute") : min < 1440 ? words.format(-Math.floor(min / 60), "hour") : words.format(-Math.floor(min / 1440), "day");
};

// Milliseconds a time zone is ahead of UTC at a given time.
export const evZoneOffset = (ms, timeZone) => {
  const p = {};
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  for (const { type, value } of parts.formatToParts(new Date(ms))) p[type] = Number(value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
};

// A date and time as text, in ms (NaN when it is none). Without an offset it is Home Assistant's time, not the browser's.
export const evParseDate = (text, timeZone) => {
  const iso = text.replace(" ", "T");
  if (!timeZone || /(Z|[+-]\d\d:?\d\d)$/i.test(iso)) return Date.parse(iso);
  const utc = Date.parse(`${iso}Z`);
  if (!Number.isFinite(utc)) return utc;
  try {
    return utc - evZoneOffset(utc - evZoneOffset(utc, timeZone), timeZone);
  } catch {
    return Date.parse(iso);
  }
};

// A moment as the charger gives it: a date and time in the user's format (null once past: the charge did not resume
// then), *22:00:00* as *22:00*, any other text (Ohme's slots) as it is.
export const evMoment = (hass, lang, raw) => {
  const text = String(raw ?? "").trim();
  if (!text || text === "unknown" || text === "unavailable") return null;
  if (/^\d{1,2}:\d{2}:\d{2}$/.test(text)) return text.slice(0, -3);
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text)) return text;
  const at = evParseDate(text, hass.config?.time_zone);
  if (!(at > Date.now())) return null;
  const { time_format: format, time_zone: zone } = hass.locale || {};
  return new Intl.DateTimeFormat(lang, {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    ...(format === "12" || format === "24" ? { hour12: format === "12" } : {}),
    ...(zone === "server" && hass.config?.time_zone ? { timeZone: hass.config.time_zone } : {}),
  }).format(at);
};
