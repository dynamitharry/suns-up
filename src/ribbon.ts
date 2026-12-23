// A year as a picture: each column is a day, each row a time of day, and
// the colour is that of the sky at that solar altitude.
import { DAY, sunAt, toUtc, type Spot } from "./sun";

const stops: [number, number, number, number][] = [
  [-90, 7, 10, 26], [-18, 9, 14, 36], [-12, 18, 25, 66], [-6, 52, 44, 108],
  [-3, 122, 60, 118], [-0.9, 226, 104, 74], [-0.7, 255, 170, 84], [4, 255, 205, 128],
  [14, 250, 226, 178], [32, 186, 219, 232], [60, 122, 186, 228], [90, 92, 164, 220],
];
const ramp = new Uint32Array(1801);
for (let i = 0, k = 0; i <= 1800; i++) {
  const alt = i / 10 - 90;
  while (k < stops.length - 2 && alt > stops[k + 1][0]) k++;
  const [a, b] = [stops[k], stops[k + 1]], t = (alt - a[0]) / (b[0] - a[0]);
  const [r, g, u] = [1, 2, 3].map((n) => Math.round(a[n] + (b[n] - a[n]) * t));
  ramp[i] = (255 << 24) | (u << 16) | (g << 8) | r;
}
const RAD = Math.PI / 180, ROWS = 288;
const tiles = new Map<string, HTMLCanvasElement>();

/** One calendar year, with an extra day at each edge to hide the seam. */
function tile(at: Spot, year: number) {
  const key = `${at.lat},${at.lon},${at.tz},${year}`;
  let c = tiles.get(key);
  if (c) return c;
  const first = Date.UTC(year, 0, 1) / DAY, days = Date.UTC(year + 1, 0, 1) / DAY - first;
  c = document.createElement("canvas");
  c.width = days + 2;
  c.height = ROWS;
  const pen = c.getContext("2d")!, img = pen.createImageData(c.width, ROWS);
  const px = new Uint32Array(img.data.buffer), p = at.lat * RAD;
  for (let x = 0; x < c.width; x++) {
    const noon = toUtc(first + x - 1, 720, at.tz), s = sunAt(noon), d = s.dec * RAD;
    const a = Math.sin(p) * Math.sin(d), b = Math.cos(p) * Math.cos(d);
    for (let y = 0; y < ROWS; y++) {
      const h = (at.lon - s.lon + ((y + 0.5) / ROWS - 0.5) * 360) * RAD;
      px[y * c.width + x] = ramp[Math.round((Math.asin(Math.max(-1, Math.min(1, a + b * Math.cos(h)))) / RAD + 90) * 10)];
    }
  }
  pen.putImageData(img, 0, 0);
  if (tiles.size > 40) tiles.clear();
  tiles.set(key, c);
  return c;
}
export function fit(c: HTMLCanvasElement) {
  const w = c.clientWidth, h = c.clientHeight, r = devicePixelRatio;
  if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) {
    c.width = Math.round(w * r);
    c.height = Math.round(h * r);
  }
  const pen = c.getContext("2d")!;
  pen.setTransform(r, 0, 0, r, 0, 0);
  pen.clearRect(0, 0, w, h);
  return { pen, w, h };
}
/** The column for `day` sits in the middle. */
export function drawRibbon(c: HTMLCanvasElement, at: Spot, day: number, perDay: number) {
  const { pen, w, h } = fit(c);
  const from = day + 0.5 - w / 2 / perDay, to = day + 0.5 + w / 2 / perDay;
  const y0 = new Date(from * DAY).getUTCFullYear(), y1 = new Date(to * DAY).getUTCFullYear();
  pen.imageSmoothingQuality = "high";
  for (let y = y0; y <= y1; y++) {
    const first = Date.UTC(y, 0, 1) / DAY, t = tile(at, y);
    pen.drawImage(t, 1, 0, t.width - 2, ROWS, (first - from) * perDay, 0, (t.width - 2) * perDay + 0.5, h);
  }
  pen.fillStyle = "rgba(6,10,22,.28)";
  for (const hour of [6, 12, 18]) pen.fillRect(0, (h * hour) / 24, w, 0.5);
}
const months = new Map<string, Intl.DateTimeFormat>();
export function drawAxis(c: HTMLCanvasElement, day: number, perDay: number, font: string, lang: string) {
  let month = months.get(lang);
  if (!month) months.set(lang, (month = new Intl.DateTimeFormat(lang, { month: "short", timeZone: "UTC" })));
  const { pen, w } = fit(c);
  const from = day + 0.5 - w / 2 / perDay;
  const start = new Date(from * DAY);
  pen.font = `500 13px ${font}`;
  pen.textBaseline = "middle";
  for (let i = 0; i < 15; i++) {
    const ms = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1);
    const x = (ms / DAY - from) * perDay;
    if (x > w) break;
    const jan = new Date(ms).getUTCMonth() === 0;
    pen.fillStyle = "rgba(233,236,248,.35)";
    pen.fillRect(x, 0, 1, jan ? 20 : 6);
    pen.fillStyle = jan ? "#fff" : "rgba(233,236,248,.78)";
    // The clock sits mid-axis and needs clear space.
    if (x + 48 > w / 2 - 30 && x < w / 2 + 28) continue;
    pen.fillText(jan ? String(new Date(ms).getUTCFullYear()) : month.format(ms).replace(".", ""), x + 6, 13);
  }
}
