# flakehunter

Finds flaky tests: the ones that sometimes pass and sometimes fail with the same code. A GitHub Action and a command line tool that works with any test runner that can write JUnit XML.

```
FLAKY  test › timer fires within 12 ms
       failed 4 of 20; true rate 8.1% to 42%; runs 5, 13, 16, 20
       4x took 12.5 ms
1 flaky, 0 broken, 1 stable
20 runs would catch a flake of 14% or more, 95% of the time
```

## As a GitHub Action

Run it at night rather than on every push, as it runs your tests many times.

```yaml
on:
  schedule: [{ cron: "17 4 * * *" }]
jobs:
  flaky:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: connorfurby/flakehunter@main
        with:
          command: pytest --junitxml=junit.xml
          runs: 30
```

Results appear on the run's summary page. Other inputs are in `action.yml`. Matching report files are deleted before each run.

## On your computer

```sh
npx github:connorfurby/flakehunter -n 30 -- pytest --junitxml=junit.xml
```

| Runner | Command |
|---|---|
| pytest | `pytest --junitxml=junit.xml` |
| Jest | `jest --reporters=jest-junit` |
| Node | `node --test --test-reporter=junit --test-reporter-destination=junit.xml` |
| Go | `gotestsum --junitfile junit.xml` |

## How it works

**How often does it really fail?** 4 failures in 20 runs does not prove a rate of 20%. flakehunter shows a 95% range (the Wilson interval), here 8% to 42%.

**How many runs are enough?** If a test fails 5% of the time, 10 runs all pass 60% of the time (0.95¹⁰), and you would wrongly call it stable. To catch it with 95% certainty you need 59 runs; for a 1% flake, 299. So the report always says what it could have missed.

**Broken is not flaky.** A test that fails every time is listed separately.

**To help reproduce a failure,** each run gets `FLAKEHUNTER_RUN` and `FLAKEHUNTER_SEED` in its environment. If your tests use random values, seed them with it.

## Development

`npm test`, then `npm run build`. Commit `dist/`: GitHub runs it directly.
