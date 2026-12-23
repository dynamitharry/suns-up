# Suns up

A calendar for daylight. Pick places on Earth and see when the sun rises and sets, on any day.

```sh
npm install
npm run dev
```

- **Space:** the globe with its true line between day and night. The ring around it is the place's path through the day, and the bright part is daytime. Drag to turn, click to add a place.
- **Horizon:** the sky from the place, with the sun's path for the day. Drag sideways to move the sun.
- **The calendar:** each column is a day, coloured like the sky at that hour. Drag sideways for the date, up and down for the time. The arrow keys do the same, and Shift takes longer steps.
- Up to four places are compared with the selected one. The interface is in English, with Swedish as an option.

`npm test` checks the calculation against times from MET Norway. `npm run build` writes a static site to `dist`, and pushing to `main` deploys it to GitHub Pages.

## How it is calculated

The sun's position is computed in the browser with NOAA's formulas (`src/sun.ts`). Sunrise and sunset mean that the upper edge of the sun crosses a clear horizon at sea level (−0.833°). Mountains and buildings are not included.

Place search also runs in the browser, against a list of about 125,000 places that ships with the app and loads when you use it. What you type is never sent anywhere. Villages too small for the list can be added with coordinates, such as `68.35, 18.83`.

The only outside service is MET Norway. When you settle on a day, the selected place's coordinates (two decimals) and date are sent there to check the times.

To refresh the places, unpack `cities1000.zip` and `admin1CodesASCII.txt` from [GeoNames](https://download.geonames.org/export/dump/) in a folder and run `node tools/places.ts <folder>`.

## Sources and licences

- Places: [GeoNames](https://www.geonames.org/), CC BY 4.0, shortened and reformatted
- Reference times: [MET Norway Sunrise API](https://api.met.no/weatherapi/sunrise/3.0/documentation), CC BY 4.0
- Earth images: NASA Blue Marble and Black Marble, by way of the npm package `three-globe`
- Typeface: Familjen Grotesk, SIL Open Font License
- The lens (bloom, film curve, grain) is adapted from [Phase Studio](https://github.com/dynamitharry/phase-studio)

Suns up is licensed under [AGPL-3.0-or-later](LICENSE).
