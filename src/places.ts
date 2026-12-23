import tzlookup from "tz-lookup";
import { fold } from "./fold.ts";
import type { Spot } from "./sun";

export interface Place extends Spot {
  name: string;
  region: string;
}
const round = (v: number) => Math.round(v * 1e4) / 1e4;

export const coords = (lat: number, lon: number, lang: string) => {
  const n = (v: number) => Math.abs(v).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${n(lat)}° ${lat < 0 ? "S" : "N"}, ${n(lon)}° ${lon < 0 ? (lang === "sv" ? "V" : "W") : lang === "sv" ? "Ö" : "E"}`;
};

// ------------------------------------------------------------- the gazetteer
// GeoNames ships with the app, largest places first. Nothing typed here leaves
// the browser. Once loaded, each line ends with folded names, main name first:
// ",cape town,kapstaden,le cap,".
interface Gazetteer {
  text: string;
  regions: string[];
  zones: string[];
}
let book: Promise<Gazetteer> | undefined;
export function gazetteer(): Promise<Gazetteer> {
  if (!book) {
    book = fetch(`${import.meta.env.BASE_URL}places.txt`).then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const all = await r.text(), end = all.indexOf("\n");
      const lines = all.slice(end + 1).split("\n").map((l) => {
        const extra = l.lastIndexOf("\t") + 1;
        return `${l.slice(0, extra)},${fold(l.slice(0, l.indexOf("\t")))},${l.slice(extra)},`;
      });
      return { text: `\n${lines.join("\n")}`, ...JSON.parse(all.slice(0, end)) };
    });
    book.catch(() => (book = undefined));
  }
  return book;
}
function read(g: Gazetteer, line: string, lang: string): Place {
  const [name, code, region, lat, lon, zone] = line.split("\t");
  let country = code;
  try {
    country = new Intl.DisplayNames(lang, { type: "region" }).of(code) ?? code;
  } catch {
    // An unknown code is still better than nothing.
  }
  return {
    name,
    region: [g.regions[+region], country].filter((v, i, a) => v && v !== name && a.indexOf(v) === i).join(", "),
    lat: +lat,
    lon: +lon,
    tz: g.zones[+zone],
  };
}
/** "59.33, 18.07" is also an answer. */
function typed(text: string, lang: string): Place | null {
  const m = text.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) return null;
  const lat = round(+m[1]), lon = round(+m[2]);
  return { name: coords(lat, lon, lang), region: "", lat, lon, tz: tzlookup(lat, lon) };
}
/** Search by any name. A comma narrows by region or country: "Paris, Texas". */
export async function search(text: string, lang: string): Promise<Place[]> {
  const point = typed(text, lang);
  if (point) return [point];
  const [head, ...tail] = text.split(",").map(fold);
  const area = tail.join(" ").trim();
  if (!head) return [];
  const g = await gazetteer(), lines = new Set<string>();
  // Exact names first, then names that begin with the text. The file order
  // puts the largest place first within each group.
  for (const [needle, limit] of [[`,${head},`, 60], [`,${head}`, 400]] as const)
    for (let at = g.text.indexOf(needle), n = 0; at >= 0 && n < limit; n++) {
      const end = (g.text.indexOf("\n", at) + 1 || g.text.length + 1) - 1;
      lines.add(g.text.slice(g.text.lastIndexOf("\n", at) + 1, end));
      at = g.text.indexOf(needle, end);
    }
  const list = [...lines].map((line) => {
    const [name, , , , , , people, keys] = line.split("\t");
    const main = fold(name), exact = keys.includes(`,${head},`);
    // A city known by the name beats a village spelled exactly like it.
    const rank = Math.log10(+people + 10) + (exact ? 2.5 : 0) + (main === head ? 2 : main.startsWith(head) || exact ? 0 : -3);
    return { place: read(g, line, lang), rank };
  });
  return list
    .filter(({ place }) => !area || ` ${fold(place.region)}`.includes(` ${area}`))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 6)
    .map((l) => l.place);
}

let spots: { lat: Float32Array; lon: Float32Array; people: Float32Array; lines: string[] } | undefined;
/** Names a point. `snap` moves it to the city, for clicks on the globe. */
export async function placeAt(lat: number, lon: number, lang: string, snap: boolean): Promise<Place> {
  lat = round(lat);
  lon = round(lon);
  const place: Place = { name: coords(lat, lon, lang), region: "", lat, lon, tz: tzlookup(lat, lon) };
  try {
    const g = await gazetteer();
    if (!spots) {
      const lines = g.text.trim().split("\n"), column = () => new Float32Array(lines.length);
      spots = { lat: column(), lon: column(), people: column(), lines };
      lines.forEach((line, i) => {
        const f = line.split("\t");
        spots!.lat[i] = +f[3];
        spots!.lon[i] = +f[4];
        spots!.people[i] = +f[6];
      });
    }
    let best = -1, score = Infinity;
    const squeeze = Math.cos((lat * Math.PI) / 180), reach = snap ? 70 : 25;
    for (let i = 0; i < spots.lines.length; i++) {
      const dy = spots.lat[i] - lat;
      if (Math.abs(dy) > 1) continue;
      const dx = (((spots.lon[i] - lon + 540) % 360) - 180) * squeeze;
      const km = Math.hypot(dx, dy) * 111.2;
      // A click covers many kilometres, so let larger places pull harder.
      const s = snap ? (km + 5) / Math.max(spots.people[i], 500) ** 0.3 : km;
      if (km < reach && s < score) [score, best] = [s, i];
    }
    if (best >= 0) {
      const near = read(g, spots.lines[best], lang);
      return snap ? near : { ...near, lat, lon, tz: place.tz };
    }
  } catch {
    // Without the list, coordinates will do as a name.
  }
  return place;
}

// ----------------------------------------------------------------- reference
export interface Official {
  rise: number | null;
  set: number | null;
}
const answers = new Map<string, Promise<Official>>();
/** Official times from MET Norway, to the minute. Two decimals are plenty. */
export function official(p: Place, date: string, offsetMs: number): Promise<Official> {
  const m = Math.abs(offsetMs) / 6e4,
    two = (v: number) => String(Math.floor(v)).padStart(2, "0");
  const zone = `${offsetMs < 0 ? "-" : "+"}${two(m / 60)}:${two(m % 60)}`;
  const url = `https://api.met.no/weatherapi/sunrise/3.0/sun?lat=${p.lat.toFixed(2)}&lon=${p.lon.toFixed(2)}&date=${date}&offset=${encodeURIComponent(zone)}`;
  let hit = answers.get(url);
  if (!hit) {
    hit = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const { properties: q } = await r.json();
      const ms = (v: any) => (v?.time ? Date.parse(v.time) : null);
      return { rise: ms(q.sunrise), set: ms(q.sunset) };
    });
    hit.catch(() => answers.delete(url));
    answers.set(url, hit);
  }
  return hit;
}
