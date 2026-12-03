# Repeat the Blockworks grant test

This is the measurement behind Grant meter, the phone page in this repo. One series, one download, sized to a $100 Blockworks grant. The result to keep is the calendar span, the number of points, and the bytes that came back. The raw candles are thrown away after those totals are taken.

The grant is 10,000 credits at $0.01 each. Credits expire 30 days after the claim. This claim was made on 11 November 2026, so check the Blockworks account for the remaining balance and the expiry before spending. The build of this app did not spend credits. Every later run does.

Repo: https://github.com/jojotheawesomecow/grant-meter (private).

## The plan from 11 November 2026

Prices below were read that day from the public catalogs (`consumptionPricing.ratePerCostKey`, cost key time plus id). The page loads the live catalog on each visit and uses these rates only when that catalog does not load. If the live rate has changed, trust the number on the page, then the usage page after the run.

The download is the latest window, aligned to the bar size. It is a half-open range: start inclusive, end exclusive.

### Binance

The whole exchange, five-minute volume and trade count.

| Piece | Value |
| --- | --- |
| Series | `exchanges` at `5m`, 5 credits per point |
| Lookup | One markets row, 5 credits |
| Probe | 2 points, 10 credits |
| Download | 1,977 bars |
| Calendar span | 6 days, 20 hours, 45 minutes |
| Credits | 9,900 |
| Dollars | US$99.00 |

The page headline drops the minutes once the span is at least a day, so it shows "6 days 20 hours".

The known market id `6057-140-68` is BTC/USDT on Binance. The exchange series id is the `exchangeID` on that row. If that series comes back empty, the run uses the `bqen` series for the same market, still at 5 credits a point, and the page says it fell back.

Totals kept for the exchange series: sum of volume, sum of trade count. For the BTC/USDT fallback: last close price, sum of volume.

### Ethereum mainnet

One-day chain metrics: transactions, fees, addresses, TVL, stablecoins.

| Piece | Value |
| --- | --- |
| Series | `blockchains` at `1d`, 20 credits per point |
| Lookup | The ethereum row, 2 credits |
| Probe | 2 points, 40 credits |
| Download | 492 daily points |
| Calendar span | 492 days |
| Credits | 9,882 |
| Dollars | US$98.82 |

The network id is resolved at run time from `GET /query/tabular/blockchains/ethereum`. The slug works on that tabular route. The timeseries route needs the id.

Totals kept: sum of total transactions, sum of transaction fees in USD, last active addresses, last TVL in USD.

## How the size is chosen

The app aims at 9,900 credits and leaves the rest of the 10,000 untouched, so one extra point does not get the download rejected.

```
points = min(8900, floor((9900 - lookup credits - probe credits) / rate))
```

A single Blockworks request returns at most 9,000 points. Both of these downloads fit in one call. The code caps the plan at 8,900.

The API does not send a credit balance. The catalog rate is treated as credits per returned point. If a response header looks like a remaining balance (its name contains credit, quota, or balance, and remain, left, or available), that number can only shrink the plan, and 100 credits of slack are kept back. Make one download. A follow-up loop to use leftover credits is unsafe: if the real price were per request, looping would multiply the charge.

The Blockworks credit usage page is the charge that was recorded. The number on our page is the catalog estimate.

## What one run does

1. Load the public catalogs. They are cached for 10 minutes. No key is sent for this step.
2. Look up the entity.
3. Probe with `bounds=true`. That returns at most 2 points and is outside the 9,000-point cap. Binance uses `timeframe=1d`. Ethereum uses `timeframe=7d`.
4. Size the download from the credits already spent on the lookup and the probe.
5. Download that window with `start` and `end` as unix seconds.
6. On HTTP 429, wait once, at most 20 seconds, using `Retry-After` when it is present, then try the same window again.
7. If the first download is refused for credits (HTTP 402, or an error that mentions credit, quota, budget, or insufficient funds), try once at half the points.
8. If a successful window returns under 85% of the planned points and the gap still fits inside 9,900 credits, pull one top-up window immediately before the first timestamp.
9. While reading, skip `time` and `id`. Sum numeric metrics and keep the last value. Store the totals, the span, the point count, and the response bytes. Do not store the raw points.

The probe is left out of the span and the point total. Its credits still count.

Bytes are the JSON body length of the download responses. "Values" is the count of non-null metric cells, excluding time and id.

## Run it on a laptop

```bash
git clone https://github.com/jojotheawesomecow/grant-meter.git
cd grant-meter
npm install
```

Create `.env.local` in the project root. Git ignores `.env` and `.env.*`.

```
BLOCKWORKS_API_KEY=your-key-here
```

Get a key at https://app.blockworks.com/account/api. The header the API expects is `X-Blockworks-API-Key`. The base URL is `https://api.blockworks.com`.

The server also accepts `blockworks-api-key.txt` in the project root when the environment variable is empty. The file can be a line `BLOCKWORKS_API_KEY=...`, or a file whose only line is the key. That path is not gitignored. Use `.env.local` and do not commit a key.

Start the app with the hosted-identity variables unset, so the local simulated viewer is used:

```bash
env -u DATABASE_URL -u CURSOR_APP_ID -u VERCEL npm run dev
```

Open http://127.0.0.1:3000. Pick Binance or Ethereum. Tick "Spend up to 9,900 of the 10,000 credits". Press "Spend the grant". Leave the tab open until the result card appears.

Check the math without spending anything:

```bash
npm test
```

Locally, with `DATABASE_URL` unset, runs are stored in PGlite. A published app uses Postgres (`cursor-app.json` sets `"database": "postgres"`). The table is `runs` in `migrations/001_runs.sql`, applied by `scripts/migrate.mjs` during `npm run build`.

## Run it from a phone

A browser cannot call the API with the key header. The API does not return `Access-Control-Allow-Origin` for that request. The key has to stay on the server.

Start a Cursor cloud agent on this repository, then:

1. Bind the secret `BLOCKWORKS_API_KEY`. Add the value in Cursor's secrets prompt. Do not paste the key into chat.
2. Publish the app as Private (or team, if that choice is offered). The app is the repository root. A sensible name is `grant-meter`.
3. Open the published page on the phone, pick a series, confirm, and tap Spend the grant. Leave the page open.

Preview deployments refuse to spend. The response is "Previews do not spend the grant. Open the published app."

`cursor/identity.js` is generated. Leave it alone. `cursor/identity.dev.js` is only the local simulated viewer.

## If the request drops

The spend route allows 60 seconds. Each Blockworks call times out at 45 seconds. If the phone loses the connection, the page says to check Recent runs and the Blockworks usage page. Do that before pressing the button again. A second press can start a second charge.

Guards on the route:

- 8 attempts per person per hour.
- 2 finished runs per person per 24 hours.
- One running run per person. A running row older than 3 minutes is marked failed.
- The post must be `application/json` and must send `x-grant-meter: 1`, with `{ "target": "binance" | "ethereum", "confirm": true }`.

## What to write down

From the result card: entity name, whether it fell back, span, first and last timestamps (shown in Europe/London), points, credits, dollars, downloaded bytes, value count, and the headline totals.

From the Blockworks account credit usage page: the credits actually charged, and the balance left.

| | Binance planned | Binance measured | Ethereum planned | Ethereum measured |
| --- | --- | --- | --- | --- |
| Span | 6 days 20 hours 45 minutes | | 492 days | |
| Points | 1,977 | | 492 | |
| Credits, catalog | 9,900 | | 9,882 | |
| Credits, usage page | | | | |
| Bytes | | | | |

## The calls, if you need to see them

Use the app for the spend. These are the same requests it makes. Send `X-Blockworks-API-Key` on every one except the catalogs.

Catalogs, no key:

- `GET /query/timeseries/catalog?publicOnly=true`
- `GET /query/tabular/catalog?publicOnly=true`

Binance:

- `GET /query/tabular/markets/6057-140-68?selections=marketID,exchangeID,exchangeName,exchangeSlug,baseAssetSymbol,quoteAssetSymbol`
- `GET /query/timeseries/exchanges/5m/{exchangeID}?bounds=true&timeframe=1d`
- If that probe has no points: `GET /query/timeseries/bqen/5m/6057-140-68?bounds=true&timeframe=1d`
- Download: the same timeseries path with `start` and `end` in unix seconds.

Ethereum:

- `GET /query/tabular/blockchains/ethereum?selections=networkID,name,slug`
- `GET /query/timeseries/blockchains/1d/{networkID}?bounds=true&timeframe=7d`
- Download: the same timeseries path with `start` and `end`.

Useful response facts:

- The body is `{ error, data }`. Timeseries points are arrays. `point[0]` is unix seconds UTC. `point_schema` is in the same order.
- Granularity is a path token: `5m`, `1h`, `1d`, `1w`. There is no `1y` token. Use `start` and `end` for a window.
- An unknown series key returns 200 with an empty point list.
- Models that need a key return 401 when called without one. An invalid key returns 403, including on public models. 403 can also mean the key is missing `exchanges-dataset`, `blockchains-dataset`, or `markets-dataset`.
- The free plan allows 200 requests a minute. One run is a handful. Watch `X-RateLimit-*` and `Retry-After`.
