// Builds public/places.txt from the GeoNames dumps cities1000.txt and
// admin1CodesASCII.txt (https://download.geonames.org/export/dump/, CC BY 4.0).
// Usage: node tools/places.ts <folder with both files>
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fold } from "../src/fold.ts";

const folder = process.argv[2];
const lines = (file: string) => readFileSync(`${folder}/${file}`, "utf8").trim().split("\n").map((l) => l.split("\t"));
const admin = new Map(lines("admin1CodesASCII.txt").map((r) => [r[0], r[1]]));
const regions: string[] = [], zones: string[] = [];
const at = (list: string[], v: string) => (list.includes(v) ? list.indexOf(v) : list.push(v) - 1);
const gone = new Set(["PPLH", "PPLW", "PPLQ", "PPLCH"]);
const rows = lines("cities1000.txt")
  .filter((r) => !gone.has(r[7]) && (+r[14] >= 1500 || /^PPL(C|A2?)$/.test(r[7])) && (r[7] !== "PPLX" || +r[14] >= 50000))
  .sort((a, b) => +b[14] - +a[14])
  .map((r) => {
    // Every script for large cities, Latin spellings for towns, and only the
    // place's own name for villages. This keeps the download small.
    const people = +r[14];
    const others = (people >= 20000 ? r[3].split(",") : []).filter((n) => people >= 500000 || /^[\p{Script=Latin}\p{M}\s'’.-]+$/u.test(n));
    const keys = [...new Set([r[1], r[2], ...others].map(fold))].filter((k) => k.length > 1);
    // Spelling variants that only extend a key add nothing to a prefix search.
    const useful = keys.filter((k, i) => i === 0 || !keys.some((o, j) => j !== i && o.startsWith(k) && o.length - k.length < 4));
    return [r[1], r[8], at(regions, admin.get(`${r[8]}.${r[10]}`) ?? ""), +(+r[4]).toFixed(3), +(+r[5]).toFixed(3), at(zones, r[17]), +(+r[14]).toPrecision(2), useful.slice(1).join(",")].join("\t");
  });
const text = [JSON.stringify({ regions, zones }), ...rows].join("\n");
writeFileSync(new URL("../public/places.txt", import.meta.url), text);
console.log(`${rows.length} places, ${(text.length / 1e6).toFixed(1)} M characters, ${(gzipSync(text).length / 1e6).toFixed(2)} MB gzipped`);
