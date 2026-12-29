# Performance benchmarks

Each labeled run writes JSON to `results/`. See [ADR-017](../docs/decisions.md#adr-017-performance-architecture) for the architecture.

## Reproduce

Run the repository setup and install Playwright Chromium before running the browser benchmark.

```bash
docker compose -f bench/compose.bench.yml up -d --wait
bench/reset-db.sh
ITER=100 bench/run-api.sh current
RUNS=7 bench/run-web.sh current
SAME_ORIGIN=1 RUNS=7 bench/run-web.sh current-same-origin
```

The benchmark uses dedicated Postgres and Redis instances with about 5,000 users and 270,000 post rows. Postgres keeps its data in memory (tmpfs), so stopping the container empties the database: run `bench/reset-db.sh` after every start. Leave the container running between runs when comparing variants, so they use the same data. Use `SCENARIO='post cold'` to time one browser scenario or `trace-web.mjs` to print a single load's request waterfall.

## API

The API benchmark adds 1 ms of database latency and 0.5 ms of Redis latency each way. It measures 24 endpoint scenarios plus a parallel home request burst and a 32-client read mix. The baseline sampled 150 requests per endpoint and the final run sampled 100. Response byte counts cover compressed bodies and estimated HTTP response headers.

[Baseline](results/api-baseline.json) · [Final run](results/api-verified.json)

| Metric                              |             Baseline → final |
| ----------------------------------- | ---------------------------: |
| Sum of 24 median latencies          |         1,188.01 → 139.75 ms |
| Sum of 24 p95 latencies             |         1,371.13 → 171.78 ms |
| Sum of compressed response bodies   |            36,982 → 36,563 B |
| Sum of response headers             |            28,686 → 14,326 B |
| Sum of response bytes               |            65,668 → 50,889 B |
| Sum of SQL statements per request   |                 229.1 → 60.3 |
| Home request burst p50 / p95        | 60.9 → 6.89 / 85.15 → 9.8 ms |
| Home request burst response bytes   |             11,691 → 8,040 B |
| Throughput at 32 concurrent clients |            950 → 2,466 req/s |
| Latency at 32 clients p50 / p99     | 31.2 → 12.81 / 84 → 20.25 ms |

| Endpoint           |       p50 (ms) |      p95 (ms) |       p99 (ms) | SQL statements |
| ------------------ | -------------: | ------------: | -------------: | -------------: |
| auth/me            |    8.87 → 4.32 |   9.79 → 5.28 |    11.18 → 7.1 |          1 → 1 |
| feed for-you p1    |   58.53 → 6.52 |  65.99 → 7.79 |   70.16 → 9.07 |         16 → 2 |
| feed for-you p2    |   39.13 → 6.18 |  43.69 → 7.12 |   44.95 → 7.33 |          8 → 2 |
| feed following p1  |   85.86 → 7.26 |  95.05 → 8.32 |     97.6 → 8.7 |         17 → 2 |
| post detail        |   32.82 → 4.66 |  36.86 → 5.51 |   37.82 → 5.95 |          7 → 2 |
| post replies       |   58.06 → 5.24 |  65.99 → 6.72 |    69.6 → 7.38 |         13 → 3 |
| quote post detail  |   55.82 → 5.39 |  60.79 → 6.25 |   62.79 → 7.44 |         15 → 2 |
| profile user       |    21.6 → 4.49 |  27.29 → 6.14 |   27.96 → 7.61 |          6 → 2 |
| profile posts tab  |   50.98 → 6.51 |  56.52 → 7.93 |   59.51 → 9.75 |         13 → 3 |
| profile media tab  |   43.37 → 5.04 |  49.95 → 6.35 |   53.15 → 8.24 |         15 → 3 |
| profile likes tab  |   68.98 → 6.16 |   78.2 → 7.87 |   82.93 → 8.09 |         20 → 3 |
| followers list     |   25.21 → 6.01 |  28.23 → 7.41 |   32.56 → 7.75 |         10 → 3 |
| trends             |   11.65 → 4.38 |  15.09 → 5.97 |      16 → 7.81 |          1 → 1 |
| suggested users    |   54.78 → 4.71 |  70.93 → 6.17 |   77.54 → 6.65 |          9 → 2 |
| notifications      |   24.25 → 5.69 |  26.68 → 6.84 |   28.39 → 7.05 |          6 → 2 |
| notif unread-count |   13.22 → 4.35 |   15.8 → 5.75 |   16.71 → 6.19 |          2 → 2 |
| conversations      |   22.74 → 5.47 |   25.3 → 6.78 |   27.08 → 8.03 |          5 → 2 |
| dm unread-count    |   12.15 → 4.06 |  14.56 → 5.18 |   16.83 → 6.41 |          2 → 2 |
| dm thread          |   26.77 → 4.06 |  34.27 → 6.23 |  36.23 → 10.18 |          6 → 2 |
| bookmarks          |   35.77 → 4.76 |   40.29 → 5.7 |   43.59 → 5.99 |          8 → 2 |
| hashtag feed       |   57.21 → 6.32 |  62.48 → 7.46 |   72.87 → 7.89 |         16 → 2 |
| post search        | 290.64 → 13.03 | 301.88 → 14.3 | 306.22 → 16.09 |         10 → 2 |
| user search        |   44.34 → 7.25 |  57.98 → 9.03 |  59.75 → 11.06 |          9 → 2 |
| like toggle        |   45.26 → 7.89 |  87.52 → 9.68 |   92.6 → 11.07 |    14.1 → 11.3 |

The SQL totals include authentication and statements executed inside stored functions. A like change takes one database round trip after authentication.

## Browser

Chromium uses a 390 × 844 viewport, 40 ms RTT, 12 Mbps download and 4× CPU throttling. The baseline is the median of five runs and the final measurement is the median of seven. Ready time records when the first real content enters the DOM. FCP and LCP are browser paint timings. Blocking time sums the portion of each main-thread task above 50 ms during the sample.

The transfer count uses Chrome's encoded bytes for completed responses. It excludes third-party images and the open realtime stream. The request count includes CORS preflights, though their bytes are unavailable in these captures. The SPA navigation baseline is omitted because its selector matched the home timeline before leaving the page.

[Baseline](results/web-baseline.json) · [Final cross-origin run](results/web-final.json) · [Final same-origin run](results/web-final-same-origin.json)

| Scenario                 | Ready (ms) |  FCP (ms) |  LCP (ms) | Blocking (ms) | Transfer (KiB) | Requests |
| ------------------------ | ---------: | --------: | --------: | ------------: | -------------: | -------: |
| home cold                |  900 → 264 | 276 → 144 | 948 → 316 |         5 → 0 |  353.1 → 151.9 |  58 → 22 |
| home warm (repeat visit) |  367 → 188 |  140 → 76 | 396 → 212 |         0 → 0 |      8.8 → 4.1 |  51 → 15 |
| post cold                |  813 → 284 | 268 → 140 | 836 → 348 |       11 → 21 |  352.1 → 151.5 |  57 → 23 |
| profile cold             |  905 → 271 | 272 → 148 | 944 → 324 |         0 → 0 |  364.3 → 154.0 |  60 → 24 |
| notifications cold       |  731 → 290 | 268 → 140 | 768 → 320 |         0 → 0 |  320.4 → 135.9 |  51 → 22 |

- Opening `/` reached the home feed in 298 ms versus 328 ms in the control. The startup script begins the home request early, and the entry sets the canonical URL before mounting the router. [Control run](results/web-pre-final-control.json)
- Home-to-profile navigation reached real content in 72 ms across 2 requests and 6.5 KiB, with no preflight.
- Cold home used 15 requests on the same-origin proxy versus 22 across origins. Same-origin had no preflights. Ready times were 270 ms and 264 ms respectively.
- The cold post's composer and first reply were ready in 284 ms across origins. On the same-origin proxy that milestone moved from 297 ms to 286 ms, and blocking time moved from 31 ms to 17 ms. [Thread control](results/web-pre-final-thread.json)
