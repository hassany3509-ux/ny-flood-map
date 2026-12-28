// NY FLOOD MAP
// This one file does two jobs:
//   1. Collects road reports and keeps only the flood ones (PARTS 1-3)
//   2. Shows them on a map (PART 4), along with NYC spots that
//      flooded repeatedly in the past
//
// To connect 511NY later, add a SECRET named NY511_URL in Cloudflare.
// Its value is the full web address 511NY gives you, including your key.
// Never paste that address into this file.

// ---------- PART 1: SETTINGS ----------

const THRUWAY_URL = "https://webdataapi.thruway.ny.gov/api/data/events/xml";
const KEEP_FOR_MS = 2 * 60 * 1000;    // reuse results for 2 minutes
const TOO_OLD_MS = 30 * 60 * 1000;    // warn if a feed is over 30 minutes old

// A report is kept if its text matches any of these.
const FLOOD_WORDS = [
  /\bflood(s|ed|ing|water|waters)?\b/i,
  /\b(high|standing) water\b/i,
  /\bwater (is )?(on|over|in|across|covering) (the )?(road|roadway|highway|parkway|pavement|lane|lanes|ramp|shoulder)\b/i,
  /\b(ponding|submerged|under water|underwater|washout|washed out)\b/i,
];

export function isFlood(text) {
  return FLOOD_WORDS.some((pattern) => pattern.test(text));
}

// NYC spots with flood reports on 4 or more different days, from the state's
// "511 NY Events" archive: https://data.ny.gov/d/ah74-pg4w
// Covers January 2015 to June 2024. The archive has almost nothing for 2021.
// Each row: road, borough, latitude, longitude, days with reports, last year.
// Each row groups reports on one road within an area about half a mile wide.
const PAST_SPOTS = [
  ["I-278 (Brooklyn-Queens Expressway)", "Brooklyn", 40.7012, -73.9934, 130, 2024],
  ["I-278 (Brooklyn-Queens Expressway)", "Brooklyn", 40.6811, -74.0015, 31, 2024],
  ["I-495 (Long Island Expressway)", "Queens", 40.7388, -73.8473, 30, 2024],
  ["I-678 (Van Wyck Expressway)", "Queens", 40.7279, -73.8328, 18, 2024],
  ["I-87 (Major Deegan Expressway)", "Bronx", 40.8409, -73.9287, 16, 2022],
  ["I-87 (Major Deegan Expressway)", "Bronx", 40.8810, -73.9015, 12, 2024],
  ["FDR Drive", "Manhattan", 40.7794, -73.9434, 12, 2018],
  ["Horace Harding Expressway", "Queens", 40.7389, -73.8468, 11, 2023],
  ["I-278 (Brooklyn-Queens Expressway)", "Queens", 40.7496, -73.8966, 11, 2022],
  ["I-678 (Van Wyck Expressway)", "Queens", 40.6889, -73.8088, 11, 2024],
  ["Belt Parkway (Shore Parkway)", "Brooklyn", 40.5929, -73.9081, 10, 2018],
  ["Grand Central Parkway", "Queens", 40.7413, -73.8461, 10, 2023],
  ["Grand Central Parkway", "Queens", 40.7674, -73.9010, 10, 2023],
  ["George Washington Bridge", "Manhattan", 40.8466, -73.9326, 10, 2024],
  ["Grand Central Parkway", "Queens", 40.7682, -73.9057, 9, 2019],
  ["I-278 (Brooklyn-Queens Expressway)", "Queens", 40.7672, -73.9041, 9, 2023],
  ["Cross Island Parkway", "Queens", 40.7877, -73.7919, 8, 2024],
  ["I-278 (Brooklyn-Queens Expressway)", "Brooklyn", 40.6902, -73.9991, 6, 2023],
  ["Harlem River Drive", "Manhattan", 40.8019, -73.9301, 6, 2018],
  ["FDR Drive", "Manhattan", 40.7144, -73.9766, 6, 2023],
  ["FDR Drive", "Manhattan", 40.7418, -73.9723, 6, 2018],
  ["I-678 (Van Wyck Expressway)", "Queens", 40.6829, -73.8057, 6, 2022],
  ["Throgs Neck Bridge", "Queens", 40.7897, -73.7926, 5, 2024],
  ["Belt Parkway (Southern Parkway)", "Queens", 40.6669, -73.7671, 5, 2020],
  ["Grand Central Parkway", "Queens", 40.7708, -73.9180, 5, 2020],
  ["I-278 (Brooklyn-Queens Expressway)", "Brooklyn", 40.7016, -73.9611, 5, 2017],
  ["I-278 (Brooklyn-Queens Expressway)", "Queens", 40.7314, -73.9260, 5, 2019],
  ["I-278 (Brooklyn-Queens Expressway)", "Queens", 40.7429, -73.8963, 5, 2022],
  ["I-87 (Major Deegan Expressway)", "Bronx", 40.8862, -73.8962, 5, 2023],
  ["I-495 (Long Island Expressway)", "Queens", 40.7280, -73.8862, 4, 2018],
  ["Grand Central Parkway", "Queens", 40.7312, -73.8422, 4, 2017],
  ["Cross Island Parkway", "Queens", 40.7623, -73.7570, 4, 2024],
  ["I-678 (Van Wyck Expressway)", "Queens", 40.6742, -73.8017, 4, 2023],
];

// National Weather Service alerts, and the code it uses for each borough.
const ALERTS_URL = "https://api.weather.gov/alerts/active?area=NY";
const BOROUGH_CODES = {
  "036005": "Bronx", "036047": "Brooklyn", "036061": "Manhattan",
  "036081": "Queens", "036085": "Staten Island",
};

// ---------- PART 2: READING EACH FEED ----------

function decode(text) {
  return text
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&");
}

// Turns "12/28/2026 11:26:29 AM" (New York time) into a computer timestamp.
export function newYorkTime(text) {
  const m = /(\d+)\/(\d+)\/(\d+) (\d+):(\d+)(?::(\d+))? (AM|PM)/i.exec(text || "");
  if (!m) return null;
  const hour = (Number(m[4]) % 12) + (m[7].toUpperCase() === "PM" ? 12 : 0);
  const asUtc = Date.UTC(+m[3], +m[1] - 1, +m[2], hour, +m[5], +(m[6] || 0));
  const zone = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", timeZoneName: "longOffset",
  }).formatToParts(asUtc).find((p) => p.type === "timeZoneName").value;
  const hoursBehind = Number(/GMT-(\d+)/.exec(zone)[1]);
  return asUtc + hoursBehind * 3600 * 1000;
}

function place(lat, lon) {
  const a = parseFloat(lat), b = parseFloat(lon);
  const ok = Number.isFinite(a) && Number.isFinite(b) && a !== 0 && b !== 0;
  return ok ? { lat: a, lon: b } : { lat: null, lon: null };
}

export function readThruway(xml) {
  if (!xml.includes("<events")) throw new Error("unexpected Thruway format");
  const reports = [];
  const tags = xml.matchAll(/<event\s+((?:[\w:-]+\s*=\s*"[^"]*"\s*)+)\/?>/g);
  for (const tag of tags) {
    const e = {};
    for (const a of tag[1].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) e[a[1]] = decode(a[2]);
    reports.push({
      road: e.route || "NYS Thruway",
      direction: e.direction || "",
      text: (e.eventdesc || e.eventtype || "").trim(),
      search: [e.category, e.eventtype, e.eventdesc].join(" "),
      updated: e.updatetime || "",
      ...place(e.latitude, e.longitude),
    });
  }
  // If some reports could not be read, fail loudly instead of hiding them.
  const expected = (xml.match(/<event\s/g) || []).length;
  if (reports.length !== expected) throw new Error("could not read every Thruway report");
  const feedTime = newYorkTime((/<lastupdatetime>([^<]*)</.exec(xml) || [])[1]);
  return { reports, feedTime };
}

export function read511(body) {
  const data = JSON.parse(body);
  const list = Array.isArray(data) ? data : Object.values(data || {}).find(Array.isArray);
  if (!list || !list.length) throw new Error("no 511NY reports found in reply");
  const field = (item, name) => item[Object.keys(item).find((k) => k.toLowerCase() === name)];
  if (!list.some((item) => field(item, "description"))) throw new Error("511NY format has changed");
  const reports = [];
  for (const item of list) {
    // Check for flood words first, so little time is spent on other reports.
    const search = [item.Description, item.EventType, item.EventSubType, item.Cause,
      item.description, item.eventType, item.eventSubType, item.cause].join(" ");
    if (!isFlood(search)) continue;
    const when = field(item, "lastupdated");
    reports.push({
      search,
      road: String(field(item, "roadwayname") || "Road not named"),
      direction: String(field(item, "directionoftravel") || ""),
      text: String(field(item, "description") || field(item, "eventtype") || ""),
      updated: typeof when === "number"
        ? new Date(when * 1000).toLocaleString("en-US", { timeZone: "America/New_York" })
        : String(when || ""),
      ...place(field(item, "latitude"), field(item, "longitude")),
    });
  }
  return { reports, feedTime: null };
}

// Keeps flood alerts (watches, warnings, advisories) that include NYC.
export function readAlerts(body) {
  const data = JSON.parse(body);
  if (!Array.isArray(data.features)) throw new Error("unexpected alert format");
  const alerts = [];
  for (const { properties: p } of data.features) {
    if (p.status !== "Actual" || p.messageType === "Cancel" || !/flood/i.test(p.event)) continue;
    const codes = p.geocode?.SAME || [];
    const boroughs = Object.keys(BOROUGH_CODES).filter((c) => codes.includes(c)).map((c) => BOROUGH_CODES[c]);
    if (boroughs.length) alerts.push({ event: p.event, boroughs, until: Date.parse(p.ends || p.expires) || null });
  }
  return alerts;
}

// ---------- PART 3: COLLECTING THE FLOOD REPORTS ----------

const saved = {}; // recent results, kept in memory

async function collect(name, url, reader) {
  const recent = saved[name];
  if (recent && Date.now() - recent.checkedAt < KEEP_FOR_MS) return recent;
  try {
    const reply = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!reply.ok) throw new Error("status " + reply.status);
    const { reports, feedTime } = reader(await reply.text());
    const floods = reports.filter((r) => isFlood(r.search))
      .map(({ search, ...r }) => ({ ...r, source: name }));
    const checkedAt = Date.now();
    const old = feedTime !== null && checkedAt - feedTime > TOO_OLD_MS;
    saved[name] = { name, status: old ? "old" : "ok", checkedAt, feedTime, floods };
    return saved[name];
  } catch (err) {
    console.log(name + " failed: " + err.name); // never log the address: it holds your key
    return { name, status: "failed", floods: [] };
  }
}

async function getAlerts(origin) {
  const recent = saved.alerts;
  if (recent && Date.now() - recent.checkedAt < KEEP_FOR_MS) return recent;
  try {
    const reply = await fetch(ALERTS_URL, {
      headers: { "User-Agent": "ny-flood-map (" + origin + ")", Accept: "application/geo+json" },
      signal: AbortSignal.timeout(10000),
    });
    if (!reply.ok) throw new Error("status " + reply.status);
    const list = readAlerts(await reply.text());
    saved.alerts = { status: "ok", checkedAt: Date.now(), list };
    return saved.alerts;
  } catch (err) {
    console.log("Alerts failed: " + err.message);
    return { status: "failed", list: [] };
  }
}

async function getFloods(env, origin) {
  const jobs = [collect("NYS Thruway", THRUWAY_URL, readThruway)];
  if (env.NY511_URL) jobs.push(collect("511NY", env.NY511_URL, read511));
  const [alerts, ...results] = await Promise.all([getAlerts(origin), ...jobs]);
  const sources = results.map(({ floods, ...s }) => s);
  if (!env.NY511_URL) sources.push({ name: "511NY", status: "not connected" });
  return { sources, alerts, floods: results.flatMap((r) => r.floods) };
}

function sample() {
  const now = Date.now();
  return {
    sample: true,
    alerts: { status: "ok", checkedAt: now, list: [{ event: "Flood Watch", boroughs: ["Queens"], until: now + 6 * 3600 * 1000 }] },
    sources: [{ name: "Sample", status: "ok", checkedAt: now, feedTime: null }],
    floods: [
      { road: "Example Highway A", direction: "northbound", text: "Made-up report: flooding, right lane closed.", updated: "sample", source: "Sample", lat: 42.65, lon: -73.75 },
      { road: "Example Highway B", direction: "both directions", text: "Made-up report: water on roadway.", updated: "sample", source: "Sample", lat: 43.05, lon: -76.15 },
      { road: "Example Highway C", direction: "", text: "Made-up report with no map location.", updated: "sample", source: "Sample", lat: null, lon: null },
    ],
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/floods") {
      const data = url.searchParams.has("demo") ? sample() : await getFloods(env, url.origin);
      return Response.json(data, { headers: { "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/") {
      return new Response(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    return new Response("Not found", { status: 404 });
  },
};

// ---------- PART 4: THE MAP PAGE ----------

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NY Flood Map</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.45 system-ui, sans-serif; color: #14212b; background: #f3f6f8; }
  header { background: #7a1f12; color: #fff; padding: 12px 16px; font-weight: 600; }
  #banner { background: #ffd54a; padding: 10px 16px; font-weight: 700; }
  #status { padding: 12px 16px; background: #fff; }
  #headline { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
  #sources { margin: 0; padding: 0; list-style: none; font-size: 14px; color: #3d4f5c; }
  #sources .bad { color: #a3240f; font-weight: 600; }
  #map { height: 52vh; min-height: 300px; }
  #list { padding: 0 16px; }
  .report { background: #fff; border-left: 5px solid #1261a0; padding: 10px 12px; margin: 12px 0; }
  .report p { margin: 4px 0; }
  .small { font-size: 14px; color: #3d4f5c; }
  #controls { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; padding: 10px 16px; background: #fff; }
  #controls button { margin: 0; }
  #controls label { padding: 8px 0; }
  #controls input { width: 20px; height: 20px; vertical-align: -4px; }
  #key { padding: 10px 16px; font-size: 14px; }
  #key div { margin: 4px 0; }
  .dot { display: inline-block; width: 15px; height: 15px; border-radius: 50%; vertical-align: -3px; margin-right: 8px; }
  .now { background: #1261a0; }
  .past { border: 3px solid #b85c00; background: #ffe0b8; }
  .risk { border: 3px solid #a3240f; background: #e8543a; }
  details { padding: 0 16px; }
  summary { padding: 12px 0; font-weight: 600; }
  .report.spot { border-left-color: #b85c00; }
  .report.spot.high { border-left-color: #a3240f; }
  footer { padding: 12px 16px 28px; font-size: 14px; color: #3d4f5c; }
  button { font: inherit; padding: 10px 14px; margin-top: 8px; }
</style>
</head>
<body>
<header>Never drive through floodwater. Turn around.</header>
<div id="banner" hidden>SAMPLE DATA. The blue pins and the flood alert are made up.</div>
<section id="status" aria-live="polite">
  <p id="headline">Checking reports...</p>
  <ul id="sources"></ul>
  <button id="refresh">Check again</button>
</section>
<div id="controls">
  <label><input type="checkbox" id="showpast" checked> Past flood spots</label>
  <button id="nyc">NYC</button><button id="state">Whole state</button>
</div>
<div id="map"></div>
<div id="key">
  <div><span class="dot now"></span>Flood reported now</div>
  <div><span class="dot past"></span>Flooded repeatedly in the past, not a current report</div>
  <div><span class="dot risk"></span>Past flood spot where a flood alert is active now</div>
</div>
<section id="list"></section>
<details><summary>Past flood spots in NYC</summary>
  <p class="small">From New York State's archive of 511NY reports, January 2015 to June 2024. Very little was recorded in 2021. Counts depend on what was reported, so a road that is not listed can still flood.</p>
  <div id="pastlist"></div>
</details>
<footer>
  This map only shows floods that have been reported. A road with no report may still be flooded.
  Reports can be late, wrong, or missing. Data is provided as is, without warranty. In an emergency, call 911.
  Sources: <a href="https://www.thruway.ny.gov">NYS Thruway Authority</a> and, when connected, <a href="https://511ny.org">511NY</a>.
  Past floods: <a href="https://data.ny.gov/d/ah74-pg4w">NY Open Data</a>. Alerts: <a href="https://www.weather.gov">National Weather Service</a>.
</footer>
<script src="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
  var el = function (id) { return document.getElementById(id); };
  var demo = location.search.indexOf("demo") > -1;
  var past = ${JSON.stringify(PAST_SPOTS)};
  var map = null, pins = null, pastPins = null, firstLoad = true;
  if (window.L) {
    map = L.map("map").setView([40.74, -73.9], 10);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18, attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);
    pastPins = L.layerGroup().addTo(map);
    pins = L.featureGroup().addTo(map);
    el("nyc").onclick = function () { map.setView([40.74, -73.9], 10); };
    el("state").onclick = function () { map.setView([42.9, -75.6], 6); };
    el("showpast").onchange = function () {
      if (this.checked) { map.addLayer(pastPins); pins.eachLayer(function (p) { p.bringToFront(); }); }
      else map.removeLayer(pastPins);
    };
  } else {
    el("map").textContent = "The map could not load. Reports are listed below.";
  }

  function add(parent, tag, text, cls) {
    var node = document.createElement(tag);
    node.textContent = text;
    if (cls) node.className = cls;
    parent.appendChild(node);
    return node;
  }
  function clock(ms) {
    return new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function card(r) {
    var box = document.createElement("div");
    add(box, "strong", r.road + (r.direction ? ", " + r.direction : ""));
    add(box, "p", r.text);
    add(box, "p", "Report updated: " + (r.updated || "time not given") + ". Source: " + r.source, "small");
    return box;
  }
  function showPast(alerts) {
    if (pastPins) pastPins.clearLayers();
    el("pastlist").textContent = "";
    past.forEach(function (s) {
      var active = alerts.filter(function (a) { return a.boroughs.indexOf(s[1]) > -1; });
      var box = document.createElement("div");
      add(box, "strong", s[0] + ", " + s[1]);
      if (active.length) add(box, "p", "HIGHER RISK NOW: " + active[0].event + " in " + s[1] + ".");
      add(box, "p", "Flooding was reported near here on " + s[4] + " days, most recently in " + s[5] + ".");
      add(box, "p", "This is history, not a current report. Location is approximate.", "small");
      if (pastPins) {
        L.circleMarker([s[2], s[3]], {
          radius: s[4] >= 30 ? 13 : s[4] >= 10 ? 10 : 7, weight: 3,
          color: active.length ? "#a3240f" : "#b85c00",
          fillColor: active.length ? "#e8543a" : "#ffe0b8", fillOpacity: 0.75
        }).bindPopup(box).addTo(pastPins);
      }
      var row = box.cloneNode(true);
      row.className = "report spot" + (active.length ? " high" : "");
      el("pastlist").appendChild(row);
    });
  }
  function showAlerts(a) {
    if (a.status !== "ok") { add(el("sources"), "li", "Weather Service flood alerts: COULD NOT CHECK", "bad"); return; }
    if (!a.list.length) add(el("sources"), "li", "Weather Service: no active NYC flood alerts, last checked " + clock(a.checkedAt));
    a.list.forEach(function (x) {
      add(el("sources"), "li", x.event.toUpperCase() + ": " + x.boroughs.join(", ") + (x.until ? ", until " + clock(x.until) : ""), "bad");
    });
  }
  function clearReports() {
    el("list").textContent = "";
    el("sources").textContent = "";
    if (pins) pins.clearLayers();
  }
  function show(data) {
    clearReports();
    el("banner").hidden = !data.sample;
    var working = 0, trouble = false;
    data.sources.forEach(function (s) {
      var line, bad = true;
      if (s.status === "ok") { working++; bad = false; line = "last checked " + clock(s.checkedAt); }
      else if (s.status === "old") { trouble = true; line = "OUT OF DATE, last updated " + clock(s.feedTime); }
      else if (s.status === "failed") { trouble = true; line = "COULD NOT CHECK"; }
      else { line = "not connected yet, so most highways are not covered"; }
      if (s.status === "ok" && s.feedTime) line += ", feed updated " + clock(s.feedTime);
      add(el("sources"), "li", s.name + ": " + line, bad ? "bad" : "");
    });
    showAlerts(data.alerts);
    showPast(data.alerts.list);
    var n = data.floods.length;
    if (n) el("headline").textContent = n + (n === 1 ? " flood report" : " flood reports") + (trouble ? " (some sources unavailable)" : "");
    else if (working && !trouble) el("headline").textContent = "No flood reports from connected sources";
    else el("headline").textContent = "Cannot tell right now: a source is unavailable";
    data.floods.forEach(function (r) {
      var box = card(r);
      box.className = "report";
      if (r.lat === null) add(box, "p", "No map location given.", "small");
      el("list").appendChild(box);
      if (pins && r.lat !== null) {
        L.circleMarker([r.lat, r.lon], { radius: 11, color: "#fff", weight: 2, fillColor: "#1261a0", fillOpacity: 1 })
          .bindPopup(card(r)).addTo(pins);
      }
    });
    if (firstLoad && pins && pins.getLayers().length) map.fitBounds(pins.getBounds(), { padding: [40, 40], maxZoom: 11 });
    firstLoad = false;
  }
  function load() {
    fetch("/api/floods" + (demo ? "?demo" : ""), { signal: AbortSignal.timeout(20000) })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(show)
      .catch(function () {
        clearReports();
        showPast([]);
        el("headline").textContent = "Cannot tell right now: reports could not load";
      });
  }
  el("refresh").onclick = function () { el("headline").textContent = "Checking reports..."; load(); };
  document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });
  setInterval(load, 3 * 60 * 1000);
  load();
</script>
</body>
</html>`;
