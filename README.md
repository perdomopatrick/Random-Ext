# Random Extension

## Tabs in order:

### Video Controller (Speed and Volume)

- Adjust video *speed* from **0.1× to 10×** using a custom slider (exp to linear to exp).
- Adjust video *volume* from **0% to 10000%** using a custom slider (linear to exp).
- Includes **OFF** buttons to return to 1× speed or 100% volume.
- Saves set values to local storage

### Instant Calculator

- Supports mathematical expressions using `math.js`.
- Displays answers in real-time as you type.
- Includes a **Copy** button.
- Uses `math.evaluate()` from `math.js`. Thus, supports [functions](https://mathjs.org/docs/reference/functions.html) and [syntax](https://mathjs.org/docs/expressions/syntax.html). (Do not write `math.` only the function)

### Tally Counter

- Just a tally counter (no local storage).

### Price Conversion Tool

- Converts price and weight to _$/100g_.
- Converts price and volume to _$/100ml_.
- Calculates percentage discounts based on old and new prices.

### Google Maps route to GPX

- Extracts the Google Maps route of active tab to an Leaflet map and an image.
- Can export the route to an GPX file.

#### Libraries used (`lib` folder) (everything is *local*):
- `math.js` (version 15.2.0 min)
- `leaflet` (version 1.9.4)
- `leaflet-gpx` (version 2.2.0 min)
- `leaflet-image` (version 0.4.0 min) (don't allow for fractional zoomed images)

## Installation (Developer Mode)

1. Clone the repository
2. Go to `chrome://extensions` in on Chrome browser
3. Enable **Developer Mode** (top right)
4. Click **Load unpacked** and select the extension folder

##### _Made with Chrome in mind_
