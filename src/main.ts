import "@fontsource-variable/familjen-grotesk";
import "./style.css";
import { DAY, HORIZON, lookUp, offset, sunAt, sunDay, toLocal, toUtc, wrap } from "./sun";
import { gazetteer, official, placeAt, search, type Place } from "./places";
import { words, type Lang } from "./i18n";
import { createEngine } from "./engine";
import { drawAxis, drawRibbon, fit } from "./ribbon";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const FONT = '"Familjen Grotesk Variable", sans-serif';
const COLORS = ["#ffc46b", "#74dcc6", "#ff93a8", "#a9b8ff"];
const RAD = Math.PI / 180, MAX = 4, STORE = "suns-up";
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

type Spotted = Place & { color: string };
let places: Spotted[] = [];
let active = 0, view = 0, lang: Lang = "en", say = words.en;
// `day` may be a fraction while dragging. The clock belongs to the active place.
let day = 0, minutes = 0;
let playing: "day" | "year" | null = null;
let travel: { from: number; to: number; at: number; time: number } | null = null;
let fling = 0;
const here = () => places[active];
const today = () => Math.round(day);
const instant = () => toUtc(today(), minutes, here().tz);

// -------------------------------------------------------------------- memory
const starters: Place[] = [
  { name: "Stockholm", region: "", lat: 59.3294, lon: 18.0687, tz: "Europe/Stockholm" },
  { name: "Kiruna", region: "", lat: 67.8557, lon: 20.2251, tz: "Europe/Stockholm" },
  { name: "Cape Town", region: "", lat: -33.9258, lon: 18.4232, tz: "Africa/Johannesburg" },
];
try {
  const s = JSON.parse(localStorage.getItem(STORE) ?? "null");
  if (s?.lang === "sv") lang = "sv";
  if (Array.isArray(s?.places) && s.places.length) {
    for (const p of s.places.slice(0, MAX)) sunDay(p, 0); // throws on broken data
    places = s.places.slice(0, MAX);
    active = clamp(s.active | 0, 0, places.length - 1);
    view = s.view ? 1 : 0;
  }
} catch {
  places = [];
}
if (!places.length) places = starters.map((p, i) => ({ ...p, color: COLORS[i] }));
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ places, active, view, lang }));
  } catch {
    // Private mode: everything works, but places are forgotten.
  }
}

// ---------------------------------------------------------------------- text
const pad = (v: number) => String(v).padStart(2, "0");
const clock = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(Math.floor(m) % 60)}`;
const clockAt = (ms: number, tz: string) => clock(toLocal(Math.round(ms / 6e4) * 6e4, tz).minutes);
function span(ms: number) {
  const m = Math.round(ms / 6e4), h = Math.floor(m / 60);
  return h ? `${h} ${say.hour} ${m % 60} min` : `${m} min`;
}
function fine(ms: number) {
  const s = Math.round(ms / 1e3);
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
}
const dates = (locale: string) => ({
  long: new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
  short: new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }),
});
let when = dates("en-GB");
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The next day on which two places have equally long days. */
function equalDay(a: Place, b: Place, from: number) {
  const diff = (d: number) => sunDay(a, d).length - sunDay(b, d).length;
  let last = Math.sign(diff(from));
  if (!last) return null;
  for (let d = from + 1; d < from + 367; d++) {
    const s = Math.sign(diff(d));
    if (s && s !== last) return Math.abs(diff(d)) < Math.abs(diff(d - 1)) ? d : d - 1;
  }
  return null;
}

let shownKey = "";
function texts() {
  const p = here(), d = today(), s = sunDay(p, d);
  $("clock").innerHTML = clock(minutes);
  $("calendar").setAttribute("aria-valuenow", String(d));
  $("calendar").setAttribute("aria-valuetext", say.valueText(when.long.format(d * DAY), clock(minutes)));
  const key = `${d}|${active}|${places.map((q) => q.lat + q.name).join()}`;
  if (key === shownKey) return;
  shownKey = key;

  $("name").textContent = p.name;
  $("date").textContent = when.long.format(d * DAY);
  $<HTMLInputElement>("picker").value = new Date(d * DAY).toISOString().slice(0, 10);
  const later = s.kind === "normal" && toLocal(s.set, p.tz).day > d;
  $("times").innerHTML =
    s.kind === "normal"
      ? `<div><span>${say.rise}</span><b>${clockAt(s.rise, p.tz)}</b></div><div><span>${later ? say.late : say.set}</span><b>${clockAt(s.set, p.tz)}</b></div>`
      : `<div class="polar"><b>${s.kind === "up" ? say.up : say.down}</b></div>`;
  $("length").innerHTML =
    s.kind === "up" ? say.upAll : s.kind === "down" ? say.downAll : say.upFor(span(s.length));
  const delta = s.length - sunDay(p, d - 1).length;
  $("change").innerHTML =
    s.kind !== "normal"
      ? say.highest(s.noonAlt.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace("-", "−"), clockAt(s.noon, p.tz))
      : Math.abs(delta) < 1000
        ? say.same
        : say.change(fine(Math.abs(delta)), delta > 0);

  const other = places[active === 0 ? 1 : 0];
  if (other) {
    const gap = sunDay(other, d).length - s.length, eq = equalDay(p, other, d);
    $("versus").innerHTML =
      (Math.abs(gap) < 3e4
        ? say.equal(escape(other.name))
        : say.versus(escape(other.name), span(Math.abs(gap)), gap > 0)) +
      (eq ? say.meet(when.short.format(eq * DAY)) : "");
  } else $("versus").textContent = "";

  places.forEach((q, i) => {
    const t = sunDay(q, d), row = $("rows").children[i];
    if (!row) return;
    row.querySelector(".when")!.innerHTML =
      t.kind === "normal" ? `${clockAt(t.rise, q.tz)}–${clockAt(t.set, q.tz)}` : t.kind === "up" ? say.up : say.down;
    const gap = t.length - s.length;
    row.querySelector(".long")!.innerHTML =
      span(t.length) + (i === active ? "" : ` <em>${gap < 0 ? "−" : "+"}${`${Math.floor(Math.round(Math.abs(gap) / 6e4) / 60)}:${pad(Math.round(Math.abs(gap) / 6e4) % 60)}`}</em>`);
  });
  verify();
}

// MET Norway is only asked once you have settled on a day.
let waiting = 0, asked = 0;
function verify() {
  clearTimeout(waiting);
  const mine = ++asked;
  $("check").textContent = "";
  waiting = window.setTimeout(async () => {
    const p = here(), d = today(), s = sunDay(p, d), noon = toUtc(d, 720, p.tz);
    let line: string;
    try {
      const o = await official(p, new Date(d * DAY).toISOString().slice(0, 10), offset(noon, p.tz));
      const near = (a: number, b: number | null) => (b === null ? Number.isNaN(a) : Math.abs(a - b) <= 9e4);
      const time = (v: number | null) => (v === null ? say.none : clockAt(v, p.tz));
      line = near(s.rise, o.rise) && near(s.set, o.set) ? say.agrees : say.differs(time(o.rise), time(o.set));
    } catch {
      line = say.silent;
    }
    if (mine === asked) $("check").textContent = line;
  }, 700);
}

// -------------------------------------------------------------------- places
function buildRows() {
  $("rows").replaceChildren(
    ...places.map((p, i) => {
      const row = document.createElement("div");
      row.className = "row";
      row.style.setProperty("--c", p.color);
      row.innerHTML = `<div class="label"><button class="pick" aria-pressed="${i === active}">${escape(p.name)}</button>
        <button class="drop" aria-label="${escape(say.remove(p.name))}">×</button>
        <span class="when"></span><span class="long"></span></div><div class="strip"><canvas></canvas><s></s></div>`;
      row.classList.toggle("on", i === active);
      row.querySelector<HTMLElement>(".pick")!.onclick = () => choose(i);
      const drop = row.querySelector<HTMLButtonElement>(".drop")!;
      drop.hidden = places.length === 1;
      drop.onclick = () => remove(i);
      return row;
    }),
  );
  $("rows").dataset.count = String(places.length);
  shownKey = "";
  layout();
  dirty();
}
function choose(i: number) {
  // The same moment, read on the new place's clock.
  const l = toLocal(instant(), places[i].tz);
  halt();
  active = i;
  day = l.day;
  minutes = l.minutes;
  roam = false;
  save();
  buildRows();
}
function remove(i: number) {
  const l = i === active ? toLocal(instant(), places[i ? 0 : 1].tz) : null;
  places.splice(i, 1);
  if (i === active) active = 0;
  else if (i < active) active--;
  if (l) {
    halt();
    ({ day, minutes } = l);
    roam = false;
  }
  save();
  buildRows();
}
function add(p: Place) {
  const known = places.findIndex((q) => Math.hypot(q.lat - p.lat, q.lon - p.lon) < 0.02);
  if (known >= 0) return choose(known);
  if (places.length === MAX) {
    const l = toLocal(instant(), p.tz);
    toast(say.replaced(p.name, here().name));
    places[active] = { ...p, color: here().color };
    halt();
    ({ day, minutes } = l);
    roam = false;
    save();
    return buildRows();
  }
  places.push({ ...p, color: COLORS.find((c) => !places.some((q) => q.color === c))! });
  choose(places.length - 1);
}
let toasting = 0;
function toast(text: string) {
  $("toast").textContent = text;
  clearTimeout(toasting);
  toasting = window.setTimeout(() => ($("toast").textContent = ""), 5000);
}

// -------------------------------------------------------------------- search
const query = $<HTMLInputElement>("query"), hits = $("hits");
let found: Place[] = [], marked = 0, typing = 0, asking = 0;
function closeHits() {
  hits.hidden = true;
  query.setAttribute("aria-expanded", "false");
  query.removeAttribute("aria-activedescendant");
}
function showHits(message = "") {
  hits.hidden = false;
  query.setAttribute("aria-expanded", "true");
  hits.replaceChildren(
    ...(message ? [message] : found).map((p, i) => {
      const li = document.createElement("li");
      if (typeof p === "string") {
        li.textContent = p;
        li.className = "none";
        return li;
      }
      li.id = `hit${i}`;
      li.role = "option";
      li.ariaSelected = String(i === marked);
      li.innerHTML = `${escape(p.name)} <span>${escape(p.region)}</span>`;
      li.onpointerdown = (e) => {
        e.preventDefault();
        take(p);
      };
      return li;
    }),
  );
  if (!message) query.setAttribute("aria-activedescendant", `hit${marked}`);
}
function take(p: Place) {
  query.value = "";
  found = [];
  closeHits();
  query.blur();
  add(p);
}
query.oninput = () => {
  clearTimeout(typing);
  found = [];
  const text = query.value.trim();
  if (text.length < 2) return closeHits();
  typing = window.setTimeout(async () => {
    const mine = ++asking;
    try {
      const list = await search(text, lang);
      if (mine !== asking) return;
      found = list;
      marked = 0;
      showHits(found.length ? "" : say.missing(text));
    } catch {
      if (mine === asking) showHits(say.broken);
    }
  }, 80);
};
query.onkeydown = (e) => {
  if (e.key === "Escape") {
    closeHits();
    query.blur();
  } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && found.length) {
    e.preventDefault();
    marked = (marked + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length;
    showHits();
  }
};
query.onblur = closeHits;
query.onfocus = () => {
  gazetteer().catch(() => {});
  if (found.length) showHits();
};
$("find").onsubmit = (e) => {
  e.preventDefault();
  if (found[marked]) take(found[marked]);
};
$("mine").onclick = () =>
  navigator.geolocation.getCurrentPosition(
    async (g) => add(await placeAt(g.coords.latitude, g.coords.longitude, lang, false)),
    () => toast(say.denied),
    { timeout: 10000 },
  );

// --------------------------------------------------------------- time travel
function halt() {
  travel = null;
  fling = 0;
  if (playing) play(null);
}
function play(mode: typeof playing) {
  playing = mode;
  for (const b of document.querySelectorAll<HTMLElement>("[data-play]")) {
    const on = b.dataset.play === mode;
    b.setAttribute("aria-pressed", String(on));
    b.textContent = on ? say.pause : b.dataset.play === "day" ? say.playDay : say.playYear;
  }
  dirty();
}
function go(to: number) {
  halt();
  if (calm.matches) day = to;
  else travel = { from: day, to, at: performance.now(), time: 500 + Math.min(1100, Math.abs(to - day) * 5) };
  dirty();
}
function season(month: number) {
  // Equinox: the declination changes sign. Solstice: it turns.
  const year = new Date(today() * DAY).getUTCFullYear();
  let best = 0, score = Infinity;
  for (let h = 0; h < 14 * 24; h++) {
    const ms = Date.UTC(year, month, 15, h), dec = sunAt(ms).dec;
    const v = month === 5 ? -dec : month === 11 ? dec : Math.abs(dec);
    if (v < score) [score, best] = [v, ms];
  }
  return toLocal(best, here().tz).day;
}
function now() {
  const l = toLocal(Date.now(), here().tz);
  minutes = l.minutes;
  go(l.day);
}
for (const b of document.querySelectorAll<HTMLElement>("[data-play]"))
  b.onclick = () => {
    const mode = b.dataset.play as "day" | "year", on = playing !== mode;
    halt();
    if (on) play(mode);
  };
for (const b of document.querySelectorAll<HTMLElement>("[data-jump]"))
  b.onclick = () => (b.dataset.jump === "now" ? now() : go(season(+b.dataset.jump!)));
for (const b of document.querySelectorAll<HTMLElement>("[data-view]")) b.onclick = () => setView(+b.dataset.view!);
function setView(v: number) {
  view = v;
  for (const b of document.querySelectorAll<HTMLElement>("[data-view]")) b.setAttribute("aria-pressed", String(+b.dataset.view! === v));
  save();
  dirty();
}
const picker = $<HTMLInputElement>("picker");
picker.onclick = () => {
  try {
    picker.showPicker();
  } catch {
    // The field can still be typed in.
  }
};
picker.onchange = () => picker.valueAsNumber && go(Math.round(picker.valueAsNumber / DAY));

function shiftMinutes(by: number) {
  minutes += by;
  const over = Math.floor(minutes / 1440);
  minutes -= over * 1440;
  day += over;
}

// -------------------------------------------------------------- measurements
let W = 0, H = 0, stageH = 0, perDay = 3, stripX = 0, stripW = 0, stripH = 0;
function layout() {
  W = innerWidth;
  H = innerHeight;
  stageH = H - document.querySelector("footer")!.offsetHeight;
  document.body.style.setProperty("--foot", `${H - stageH}px`);
  const strip = document.querySelector<HTMLElement>(".strip")!, box = strip.getBoundingClientRect();
  stripX = box.left;
  stripW = box.width;
  stripH = box.height;
  perDay = Math.max(stripW / 365, 2.4);
  $("calendar").style.setProperty("--x", `${stripX - $("calendar").getBoundingClientRect().left + stripW / 2}px`);
}
addEventListener("resize", () => {
  layout();
  dirty();
});

// ------------------------------------------------------------------ gestures
const calendar = $("calendar");
let hold: { x: number; y: number; axis: "" | "x" | "y"; lastX: number; lastY: number; at: number; speed: number; h: number; top: number } | null = null;
calendar.onpointerdown = (e) => {
  if ((e.target as HTMLElement).closest("button") || e.button) return;
  halt();
  const strip = (e.target as HTMLElement).closest(".row")?.querySelector(".strip")?.getBoundingClientRect();
  hold = { x: e.clientX, y: e.clientY, axis: "", lastX: e.clientX, lastY: e.clientY, at: e.timeStamp, speed: 0, h: strip?.height ?? stripH, top: strip?.top ?? NaN };
  calendar.setPointerCapture(e.pointerId);
};
calendar.onpointermove = (e) => {
  if (!hold) return;
  const dx = e.clientX - hold.x, dy = e.clientY - hold.y;
  if (!hold.axis && Math.hypot(dx, dy) > 5) hold.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
  if (hold.axis === "x") {
    const step = (hold.lastX - e.clientX) / perDay, dt = Math.max(1, e.timeStamp - hold.at);
    day += step;
    hold.speed = mix(hold.speed, (step / dt) * 1000, 0.35);
  } else if (hold.axis === "y") shiftMinutes(((e.clientY - hold.lastY) / Math.max(hold.h, 90)) * 1440);
  if (hold.axis) {
    hold.lastX = e.clientX;
    hold.lastY = e.clientY;
    hold.at = e.timeStamp;
    dirty();
  }
};
calendar.onpointerup = (e) => {
  if (!hold) return;
  if (!hold.axis && e.clientX >= stripX) go(Math.round(day + (e.clientX - stripX - stripW / 2) / perDay));
  else if (hold.axis === "x" && e.timeStamp - hold.at < 60 && !calm.matches) fling = hold.speed;
  if (!fling && !travel) day = today();
  hold = null;
  dirty();
};
calendar.onpointercancel = () => {
  hold = null;
  day = today();
};
calendar.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    halt();
    day += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / perDay / 1.5;
    dirty();
  },
  { passive: false },
);
addEventListener("keydown", (e) => {
  const el = e.target as HTMLElement;
  if (el.matches("input") || e.metaKey || e.ctrlKey || e.altKey) return;
  const step = e.shiftKey ? 30 : 1;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    halt();
    day = today() + (e.key === "ArrowRight" ? step : -step);
  } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    if (playing) play(null);
    shiftMinutes((e.key === "ArrowDown" ? 10 : -10) * (e.shiftKey ? 6 : 1));
  } else return;
  e.preventDefault();
  dirty();
});

// -------------------------------------------------------------------- camera
const cam = { lat: 0, lon: 0 };
let roam = false; // true once the globe has been turned by hand
const sun = { dec: 0, lon: 0, alt: 0, az: 0 };
let dive = view, facing = 180;
const basis = () => {
  const a = cam.lat * RAD, o = cam.lon * RAD;
  return {
    eye: [Math.cos(a) * Math.cos(o), Math.cos(a) * Math.sin(o), Math.sin(a)],
    right: [-Math.sin(o), Math.cos(o), 0],
    up: [-Math.sin(a) * Math.cos(o), -Math.sin(a) * Math.sin(o), Math.cos(a)],
  };
};
const vector = (lat: number, lon: number) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const DIST = 5;
function globe() {
  const narrow = W < 760;
  const top = narrow ? $("check").getBoundingClientRect().top + 24 : 64;
  const room = Math.max(120, stageH - top);
  const r = Math.max(70, narrow ? Math.min(W * 0.44, room * 0.47) : Math.min(room * 0.45, W * 0.27));
  const zoom = 1 + dive * dive * 5;
  return { x: narrow ? W / 2 : W * 0.65, y: top + room / 2 - (narrow ? 0 : 8), r: r * zoom, focal: r * zoom * Math.sqrt(DIST * DIST - 1) };
}
function panorama() {
  const narrow = W < 760, horizon = stageH * (narrow ? 0.9 : 0.84);
  return { x: narrow ? W / 2 : W * 0.6, horizon, ppd: Math.max(W / 350, Math.min(W / (narrow ? 190 : 300), horizon / 98)), facing };
}
/** The gaze rests on the noon sun and only turns far enough to keep the sun in view. */
function gaze(az: number) {
  const v = panorama(), narrow = W < 760, base = here().lat >= 0 ? 180 : 0;
  const x = v.x + wrap(az - base) * v.ppd;
  return base + (x - clamp(x, W * (narrow ? 0.14 : 0.47), W * (narrow ? 0.86 : 0.93))) / v.ppd;
}

const world = $<HTMLCanvasElement>("world"), lines = $<HTMLCanvasElement>("lines");
let turn: { x: number; y: number; moved: boolean } | null = null;
lines.onpointerdown = (e) => {
  turn = { x: e.clientX, y: e.clientY, moved: false };
  lines.setPointerCapture(e.pointerId);
  if (view) halt();
};
lines.onpointermove = (e) => {
  if (!turn) return;
  const dx = e.clientX - turn.x, dy = e.clientY - turn.y;
  if (!turn.moved && Math.hypot(dx, dy) < 5) return;
  turn = { x: e.clientX, y: e.clientY, moved: true };
  if (view) shiftMinutes((dx / panorama().ppd) * 4 * (here().lat >= 0 ? 1 : -1));
  else {
    const g = globe();
    roam = true;
    cam.lon = wrap(cam.lon - (dx / g.r) / RAD);
    cam.lat = clamp(cam.lat + (dy / g.r) / RAD, -85, 85);
  }
  dirty();
};
lines.onpointerup = async (e) => {
  const click = turn && !turn.moved;
  turn = null;
  if (!click || view) return;
  const g = globe(), b = basis(), qx = (e.clientX - g.x) / g.focal, qy = (g.y - e.clientY) / g.focal;
  let d = b.eye.map((v, i) => -v + qx * b.right[i] + qy * b.up[i]);
  const len = Math.hypot(...d);
  d = d.map((v) => v / len);
  const o = b.eye.map((v) => v * DIST), k = dot(o, d), h = k * k - (DIST * DIST - 1);
  if (h < 0) return;
  const n = o.map((v, i) => v + d[i] * (-k - Math.sqrt(h)));
  const lat = Math.asin(n[2]) / RAD, lon = Math.atan2(n[1], n[0]) / RAD;
  toast(say.looking);
  const p = await placeAt(lat, lon, lang, true);
  toast("");
  add(p);
};
lines.onpointercancel = () => (turn = null);

// -------------------------------------------------------------- lines on top
function label(pen: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, strong: boolean) {
  pen.font = `${strong ? 600 : 500} ${strong ? 16 : 14}px ${FONT}`;
  pen.shadowColor = "rgba(4,7,18,.9)";
  pen.shadowBlur = 7;
  pen.fillStyle = color;
  pen.fillText(text, x, y);
  pen.shadowBlur = 0;
}
function drawSpaceLines(pen: CanvasRenderingContext2D, alpha: number) {
  const g = globe(), b = basis(), s = vector(sun.dec, sun.lon), edge = Math.sin(HORIZON * RAD);
  const project = (p: number[]) => {
    const z = DIST - dot(p, b.eye);
    return { x: g.x + (dot(p, b.right) / z) * g.focal, y: g.y - (dot(p, b.up) / z) * g.focal, seen: dot(p, b.eye) > 1 / DIST };
  };
  pen.lineCap = "round";
  places.forEach((p, i) => {
    // The place's path around the Earth in a day. The bright part is daytime.
    for (const lit of [false, true]) {
      pen.beginPath();
      let on = false;
      for (let l = 0; l <= 360; l += 1) {
        const v = vector(p.lat, l), q = project(v);
        if (q.seen && dot(v, s) > edge === lit) {
          if (on) pen.lineTo(q.x, q.y);
          else pen.moveTo(q.x, q.y);
          on = true;
        } else on = false;
      }
      pen.strokeStyle = p.color;
      pen.globalAlpha = alpha * (lit ? (i === active ? 1 : 0.8) : 0.28);
      pen.lineWidth = lit ? (i === active ? 2.6 : 1.8) : 1;
      pen.stroke();
    }
  });
  const ceiling = W < 760 ? $("check").getBoundingClientRect().bottom + 16 : 0;
  const taken: number[][] = [];
  places
    .map((p, i) => ({ p, i, q: project(vector(p.lat, p.lon)) }))
    .sort((a, c) => +(c.i === active) - +(a.i === active))
    .forEach(({ p, i, q }) => {
      if (!q.seen) return;
      pen.globalAlpha = alpha;
      pen.fillStyle = p.color;
      pen.strokeStyle = "#060a16";
      pen.lineWidth = 2;
      pen.beginPath();
      pen.arc(q.x, q.y, i === active ? 6 : 4.5, 0, 7);
      pen.fill();
      pen.stroke();
      let y = q.y - 12;
      while (taken.some((t) => Math.abs(t[0] - q.x) < 110 && Math.abs(t[1] - y) < 18)) y -= 19;
      // The coloured dot is enough when the name would run into the text.
      if (y < ceiling) return;
      taken.push([q.x, y]);
      label(pen, p.name, q.x + 10, y, "#fff", i === active);
    });
}
function drawGroundLines(pen: CanvasRenderingContext2D, alpha: number) {
  const v = panorama();
  const project = (az: number, alt: number) => ({ x: v.x + wrap(az - v.facing) * v.ppd, y: v.horizon - alt * v.ppd });
  pen.textAlign = "center";
  // Place names go first, then hours and compass points where there is room.
  const taken: number[][] = [];
  const room = (x: number, y: number, wide: number) => {
    if (taken.some((q) => Math.abs(q[0] - x) < wide && Math.abs(q[1] - y) < 19)) return false;
    taken.push([x, y]);
    return true;
  };
  const paths = places.map((p) => {
    const s = sunDay(p, today());
    return { s, points: Array.from({ length: 193 }, (_, k) => lookUp(s.noon + (k / 192 - 0.5) * DAY, p.lat, p.lon)) };
  });
  const free = W < 760 ? 60 : W * 0.4;
  const ceiling = W < 760 ? $("check").getBoundingClientRect().bottom + 18 : 84;
  const names = paths.map(({ points }) => {
    // The name sits at the highest visible point of the path, clear of the text on the left.
    const q = points
      .filter((a) => a.alt > 0)
      .map((a) => project(a.az, a.alt))
      .filter((q) => q.x > free && q.x < W - 80)
      .sort((a, c) => a.y - c.y)[0];
    if (!q) return null;
    for (const by of [-14, 26, -34, 46, 66, 86]) {
      const y = Math.max(ceiling, q.y + by);
      if (room(q.x, y, 95)) return { x: q.x, y };
    }
    return null;
  });
  pen.globalAlpha = alpha * 0.85;
  for (const [side, az] of [0, 90, 180, 270].entries()) {
    const q = project(az, 0);
    pen.fillStyle = "#fff";
    pen.fillRect(q.x - 0.5, q.y - 5, 1, 5);
    label(pen, say.compass[side], q.x, q.y + 18, "#fff", false);
  }
  places.forEach((p, i) => {
    const { s, points } = paths[i], main = i === active;
    for (const lit of [false, true]) {
      if (!lit && !main) continue;
      pen.beginPath();
      let last: { x: number } | null = null;
      for (const a of points) {
        const q = project(a.az, a.alt);
        if (a.alt > HORIZON === lit) {
          if (last && Math.abs(last.x - q.x) < 170 * v.ppd) pen.lineTo(q.x, q.y);
          else pen.moveTo(q.x, q.y);
          last = q;
        } else last = null;
      }
      pen.strokeStyle = p.color;
      pen.globalAlpha = alpha * (lit ? (main ? 0.95 : 0.75) : 0.2);
      pen.lineWidth = main && lit ? 2.2 : 1.4;
      pen.stroke();
    }
    if (main && s.kind !== "down") {
      for (let h = 0; h < 24; h += 3) {
        const a = lookUp(toUtc(today(), h * 60, p.tz), p.lat, p.lon);
        if (a.alt < 2) continue;
        const q = project(a.az, a.alt);
        pen.globalAlpha = alpha;
        pen.fillStyle = p.color;
        pen.beginPath();
        pen.arc(q.x, q.y, 3, 0, 7);
        pen.fill();
        if ((W < 760 || q.x > W * 0.36) && q.y + 26 < v.horizon && room(q.x, q.y + 20, 60)) label(pen, pad(h), q.x, q.y + 20, "#fff", false);
      }
    }
    const at = names[i];
    if (at) {
      pen.globalAlpha = alpha;
      label(pen, p.name, at.x, at.y, p.color, main);
    }
    if (!main) {
      const a = lookUp(instant(), p.lat, p.lon);
      if (a.alt > HORIZON) {
        const q = project(a.az, a.alt);
        pen.globalAlpha = alpha;
        pen.fillStyle = p.color;
        pen.beginPath();
        pen.arc(q.x, q.y, 6, 0, 7);
        pen.fill();
      }
    }
  });
  pen.textAlign = "left";
}

// -------------------------------------------------------------------- frames
let queued = 0, before = 0, first = true, quality = 1, slow = 0;
function dirty() {
  if (!queued) queued = requestAnimationFrame(frame);
}
const engine = createEngine(world, dirty);
if (!engine) document.body.classList.add("plain");

function frame(t: number) {
  queued = 0;
  const gapMs = t - before, dt = Math.min(0.05, gapMs / 1000);
  before = t;
  let moving = false;
  if (playing === "day") shiftMinutes(dt * 90);
  if (playing === "year") day += dt * 15;
  if (travel) {
    const k = clamp((performance.now() - travel.at) / travel.time);
    day = mix(travel.from, travel.to, k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);
    if (k === 1) {
      day = travel.to;
      travel = null;
    }
  }
  if (fling) {
    day += fling * dt;
    fling *= Math.exp(-dt * 3.2);
    if (Math.abs(fling) < 2) {
      fling = 0;
      day = today();
    }
  }
  moving = !!(playing || travel || fling);

  // Sun and camera glide to their targets, also when the date flips mid-drag.
  const ms = instant(), aim = sunAt(ms), p = here(), sky = lookUp(ms, p.lat, p.lon);
  const ease = first || calm.matches ? 1 : 1 - Math.exp(-dt * 16), pan = first || calm.matches ? 1 : 1 - Math.exp(-dt * 4.5);
  let rest = 0;
  const glide = (from: number, to: number, k: number, round = false) => {
    const d = round ? wrap(to - from) : to - from;
    rest = Math.max(rest, Math.abs(d));
    return Math.abs(d) < 0.01 ? to : round ? wrap(from + d * k) : from + d * k;
  };
  sun.dec = glide(sun.dec, aim.dec, ease);
  sun.lon = glide(sun.lon, aim.lon, ease, true);
  sun.alt = glide(sun.alt, sky.alt, ease);
  sun.az = glide(sun.az, sky.az, ease, true);
  if (!roam) {
    cam.lat = glide(cam.lat, p.lat * 0.62, pan);
    cam.lon = glide(cam.lon, p.lon, pan, true);
  }
  facing = glide(facing, gaze(sky.az), pan, true);
  const gapView = view - dive;
  dive = Math.abs(gapView) < 0.002 || calm.matches ? view : dive + gapView * (1 - Math.exp(-dt * 4));
  moving ||= rest > 0.01 || dive !== view;

  texts();
  const cross = clamp((dive - 0.35) / 0.5), blend = cross * cross * (3 - 2 * cross);
  document.body.dataset.view = String(view);
  if (engine) {
    const g = globe(), v = panorama(), b = basis(), scale = Math.min(devicePixelRatio, 1.75) * quality;
    const a = sun.alt, az = sun.az * RAD;
    // The eye adapts: the lower the sun, the longer the exposure.
    const expose = 1.15 * Math.exp(Math.log(26) * clamp((9 - a) / 24) ** 1.35);
    const ground = [Math.cos(a * RAD) * Math.sin(az), Math.cos(a * RAD) * Math.cos(az), Math.sin(a * RAD)];
    const space = vector(sun.dec, sun.lon);
    const draw = (which: number) =>
      engine.draw(W, H, scale, {
        view: which, focal: g.focal * scale, dist: DIST, ppd: v.ppd * scale, facing: v.facing,
        horizon: (H - v.horizon) * scale, centre: [(which ? v.x : g.x) * scale, (H - g.y) * scale],
        expose, dark: clamp((-3 - a) / 12), time: calm.matches ? 0 : t / 1000,
        sun: which ? ground : space, right: b.right, up: b.up, eye: b.eye,
      }, mix(0.1, 0.14, which));
    draw(dive > 0.5 ? 1 : 0);
    // The views switch through a short darkness, like a blink on the way down.
    world.style.opacity = String(clamp(Math.abs(dive - 0.5) * 5));
  }
  const { pen } = fit(lines);
  if (dive < 0.4) drawSpaceLines(pen, clamp(1 - dive * 3));
  if (dive > 0.6) drawGroundLines(pen, clamp(dive * 3 - 2));

  document.querySelectorAll<HTMLElement>(".row").forEach((row, i) => {
    drawRibbon(row.querySelector("canvas")!, places[i], day, perDay);
    const at = i === active ? minutes : toLocal(ms, places[i].tz).minutes;
    row.querySelector("s")!.style.top = `${(at / 1440) * 100}%`;
  });
  drawAxis($<HTMLCanvasElement>("axis"), day, perDay, FONT, lang);

  // Trade resolution for smooth motion if the computer cannot keep up.
  if (!first && gapMs < 1500 && moving) {
    slow = mix(slow, Math.min(gapMs, 100), 0.06);
    if (slow > 42 && quality > 0.5) {
      quality -= 0.125;
      slow = 16;
    }
  }
  first = false;
  if (moving || (view === 1 && !calm.matches && !document.hidden)) dirty();
}
document.addEventListener("visibilitychange", dirty);

function speak(to: Lang) {
  lang = to;
  say = words[to];
  when = dates(to === "sv" ? "sv" : "en-GB");
  document.documentElement.lang = to;
  for (const el of document.querySelectorAll<HTMLElement>("[data-t]")) el.textContent = say[el.dataset.t as "now"];
  for (const el of document.querySelectorAll<HTMLElement>("[data-l]")) el.setAttribute("aria-label", say[el.dataset.l as "now"]);
  query.placeholder = say.add;
  $("lang").lang = to === "sv" ? "en" : "sv";
  play(playing);
  buildRows();
}
$("lang").onclick = () => {
  speak(lang === "en" ? "sv" : "en");
  save();
};

({ day, minutes } = toLocal(Date.now(), here().tz));
speak(lang);
setView(view);
document.fonts.ready.then(() => {
  layout();
  dirty();
});
