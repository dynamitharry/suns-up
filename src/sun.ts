// Solar position after NOAA's formulas (Meeus). Everything is computed locally, so
// you can drag through a whole year at full frame rate. Days count from 1970.
export const DAY = 864e5;
const RAD = Math.PI / 180;
/** The upper limb of the sun at the horizon, with standard refraction. */
export const HORIZON = -0.833;

export interface Spot {
  lat: number;
  lon: number;
  tz: string;
}

export function sunAt(ms: number) {
  const T = (ms / DAY + 2440587.5 - 2451545) / 36525;
  const L = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = (357.52911 + T * (35999.05029 - 0.0001537 * T)) * RAD;
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C =
    Math.sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M) * 0.000289;
  const omega = (125.04 - 1934.136 * T) * RAD;
  const lambda = (L + C - 0.00569 - 0.00478 * Math.sin(omega)) * RAD;
  const eps =
    (23 + (26 + (21.448 - T * (46.815 + T * 0.00059)) / 60) / 60 + 0.00256 * Math.cos(omega)) * RAD;
  const y = Math.tan(eps / 2) ** 2;
  const l = L * RAD;
  /** Equation of time in minutes. */
  const eot =
    (4 / RAD) *
    (y * Math.sin(2 * l) -
      2 * e * Math.sin(M) +
      4 * e * y * Math.sin(M) * Math.cos(2 * l) -
      0.5 * y * y * Math.sin(4 * l) -
      1.25 * e * e * Math.sin(2 * M));
  /** Declination in degrees: the latitude where the sun is overhead. */
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda)) / RAD;
  const utcMin = (((ms % DAY) + DAY) % DAY) / 6e4;
  return { dec, eot, lon: wrap(-(utcMin + eot - 720) / 4) };
}

export const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** The sun's altitude and compass bearing seen from a place. */
export function lookUp(ms: number, lat: number, lon: number) {
  const s = sunAt(ms);
  const h = (lon - s.lon) * RAD,
    p = lat * RAD,
    d = s.dec * RAD;
  const sin = Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h);
  const az = Math.atan2(
    -Math.cos(d) * Math.sin(h),
    Math.sin(d) * Math.cos(p) - Math.cos(d) * Math.sin(p) * Math.cos(h),
  );
  return { alt: Math.asin(Math.max(-1, Math.min(1, sin))) / RAD, az: (az / RAD + 360) % 360 };
}

// ---------------------------------------------------------------- time zones
const formats = new Map<string, Intl.DateTimeFormat>();
/** Local time minus UTC, in milliseconds. */
export function offset(ms: number, tz: string) {
  let f = formats.get(tz);
  if (!f)
    formats.set(
      tz,
      (f = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      })),
    );
  const v: Record<string, number> = {};
  for (const p of f.formatToParts(ms)) v[p.type] = +p.value;
  return Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute, v.second) - Math.floor(ms / 1e3) * 1e3;
}
export function toUtc(day: number, minutes: number, tz: string) {
  const wall = day * DAY + minutes * 6e4;
  return wall - offset(wall - offset(wall, tz), tz);
}
export function toLocal(ms: number, tz: string) {
  const wall = ms + offset(ms, tz);
  const day = Math.floor(wall / DAY);
  return { day, minutes: (wall - day * DAY) / 6e4 };
}

// -------------------------------------------------------------- rise and set
export interface SunDay {
  kind: "normal" | "up" | "down";
  noon: number;
  noonAlt: number;
  rise: number;
  set: number;
  /** Time above the horizon in milliseconds. */
  length: number;
}
const cache = new Map<string, SunDay>();
export function sunDay(at: Spot, day: number): SunDay {
  const key = `${at.lat},${at.lon},${at.tz},${day}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // The solar noon closest to 12:00 local time belongs to the day. This holds
  // even where the time zone is far from the longitude (Kiribati).
  let noon = toUtc(day, 720, at.tz);
  for (let i = 0; i < 3; i++) noon -= wrap(at.lon - sunAt(noon).lon) * 24e4;
  const noonAlt = lookUp(noon, at.lat, at.lon).alt;
  const half = (ms: number) => {
    const d = sunAt(ms).dec * RAD,
      p = at.lat * RAD;
    const c = (Math.sin(HORIZON * RAD) - Math.sin(p) * Math.sin(d)) / (Math.cos(p) * Math.cos(d));
    return Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
  };
  const middle = half(noon);
  let out: SunDay;
  if (middle <= 0) out = { kind: "down", noon, noonAlt, rise: NaN, set: NaN, length: 0 };
  else if (middle >= 180) out = { kind: "up", noon, noonAlt, rise: NaN, set: NaN, length: DAY };
  else {
    const seek = (sign: number) => {
      let ms = noon + sign * middle * 24e4;
      // Repeat with the sun's position at the event itself, not at noon.
      for (let i = 0; i < 4; i++)
        ms = noon + sign * half(ms) * 24e4 - (sunAt(ms).eot - sunAt(noon).eot) * 6e4;
      return ms;
    };
    const rise = seek(-1),
      set = seek(1);
    out = { kind: "normal", noon, noonAlt, rise, set, length: set - rise };
  }
  if (cache.size > 6000) cache.clear();
  cache.set(key, out);
  return out;
}
