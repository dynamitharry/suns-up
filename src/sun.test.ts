// Reference: MET Norway Sunrise API 3.0, fetched 2026-12-23. Times are to the minute.
import test from "node:test";
import assert from "node:assert/strict";
import { sunDay, toUtc, toLocal, lookUp, DAY } from "./sun.ts";

const cases: [string, number, number, string, string, string | null, string | null, number][] = [
  ["Stockholm in winter", 59.3293, 18.0686, "Europe/Stockholm", "2026-12-23", "2026-12-23T08:44+01:00", "2026-12-23T14:49+01:00", 7.24],
  ["Kiruna, polar night", 67.8557, 20.2251, "Europe/Stockholm", "2026-12-23", null, null, -1.29],
  ["Kiruna, midnight sun", 67.8557, 20.2251, "Europe/Stockholm", "2026-06-21", null, null, 45.58],
  ["Cape Town", -33.9258, 18.4232, "Africa/Johannesburg", "2026-12-23", "2026-12-23T05:32+02:00", "2026-12-23T19:57+02:00", 79.5],
  ["Kiritimati UTC+14", 1.8721, -157.4278, "Pacific/Kiritimati", "2026-03-10", "2026-03-10T06:37+14:00", "2026-03-10T18:42+14:00", 83.92],
  ["Reykjavik, sunset after midnight", 64.1355, -21.8954, "Atlantic/Reykjavik", "2026-06-20", "2026-06-20T02:55+00:00", "2026-06-21T00:03+00:00", 49.3],
  ["Ushuaia", -54.8, -68.3, "America/Argentina/Ushuaia", "2026-06-21", "2026-06-21T09:58-03:00", "2026-06-21T17:11-03:00", 11.76],
  ["New York, the day clocks change", 40.7143, -74.006, "America/New_York", "2026-11-01", "2026-11-01T06:26-05:00", "2026-11-01T16:52-05:00", 34.7],
];
for (const [name, lat, lon, tz, date, rise, set, height] of cases)
  test(name, () => {
    const day = Date.parse(date) / DAY;
    const s = sunDay({ lat, lon, tz }, day);
    assert.ok(Math.abs(s.noonAlt - height) < 0.05, `altitude ${s.noonAlt}`);
    if (!rise || !set) return assert.equal(s.kind, height > 0 ? "up" : "down");
    for (const [mine, theirs] of [[s.rise, rise], [s.set, set]] as const) {
      const off = (mine - Date.parse(theirs)) / 1e3;
      assert.ok(Math.abs(off) <= 60, `${off} s off`);
    }
    assert.ok(Math.abs(lookUp(s.rise, lat, lon).alt + 0.833) < 0.01);
  });
test("local time there and back", () => {
  const day = Date.parse("2026-07-01") / DAY;
  assert.deepEqual(toLocal(toUtc(day, 615, "Asia/Kolkata"), "Asia/Kolkata"), { day, minutes: 615 });
});
