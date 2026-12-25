# Benchmark harness

A self-contained version of the CPU and memory benchmarks from
[js-framework-benchmark](https://github.com/krausest/js-framework-benchmark), for comparing one
Thane change against another on the same machine. It builds the benchmark app from the current
working tree, serves it, drives it in Chrome, and records the same trace-derived metrics the
official runner reports.

Use it for A/B decisions while optimising. Use the official repository for cross-framework
comparison and for a final check before a release.

| Command                     | What it answers                                                           |
| :-------------------------- | :------------------------------------------------------------------------ |
| `bun run bench`             | Total, script and paint time and memory of every benchmark, from traces   |
| `bun run bench:compare`     | The same, as tables from saved results                                    |
| `bun run bench:micro`       | Script time alone, to under a percent ([below](#script-time-alone))       |
| `bun run bench:same`        | Whether two bundles are one code, with nothing to measure ([below](#the-same-code-under-other-names)) |
| `bun run bench:first-paint` | When the page first paints on a cold load ([below](#first-paint))         |

## Requirements

- The Bun that Thane builds with (`engines.bun` in `package.json`): the harness builds with the
  Bun that runs it.
- Google Chrome installed. The official runner measures on Chrome, so the harness uses the same
  binary. Without it the harness falls back to the Chromium that Playwright bundles and says so;
  only compare runs taken on the same browser.

## Workflow

```bash
# 1. Capture the starting point before changing anything (full run, roughly 8 minutes)
bun run bench --label baseline

# 2. Make a change, then get a fast signal on the benchmarks it targets (about a minute)
bun run bench --label guard --quick --only 04,03

# 3. When it looks promising, take the definitive measurement: both builds, alternating
#    iterations, so drift on the machine affects them equally
bun run bench --label guard --interleave baseline

# 4. Print a comparison table from saved results at any time, for any labels
bun run bench:compare baseline guard
```

Each label owns a build in `bench/.build/<label>/` and results in `bench/results/<label>/`.
A label remembers the commit it was built from, so you can switch branches, build another label,
and interleave the two later. An interleaved run re-measures both labels and overwrites both
result folders, which is what you want: a comparison is only fair when both sides were measured
in the same session.

`--interleave` takes any number of existing labels. Every iteration measures each label once, and
starts one label later than the iteration before, so drift on the machine affects them all
equally. So does a state of the browser that comes back every few pages: partial update runs 1.5
times slower on every third page, and in a session of three labels measured in one fixed order
that was the same label every time. The comparison printed at the end uses the first interleaved
label as the baseline:

```bash
# Re-measure seven phases in one session (the current label is built or, with --no-build, reused)
bun run bench --label p6-rw --no-build --interleave p0-next,p1-w1,p2-w2,p3-w3a,p4-a1,p5-a2
bun run bench:compare p0-next p1-w1 p2-w2 p3-w3a p4-a1 p5-a2 p6-rw
```

### The nested app

`--app nested` builds and measures `bench/app-nested/` instead of the standard app. It renders
1,000 rows; each row has a text binding, a `when()` on a row property with a text binding inside,
and an inner keyed `repeat()` of 3 items with text bindings only. It exists to measure what nested
directives in rows cost, which the standard app cannot show. It is not part of the official
benchmark, so its numbers only compare with other labels of the nested app.

| Benchmark              | Operation                                         | Throttling |
| :--------------------- | :------------------------------------------------ | :--------- |
| `N1_create1k_nested`   | create 1,000 rows (after 5 create/clear warm-ups) | none       |
| `N2_toggle10th_nested` | flip the `when()` of every 10th row               | 4x         |
| `N3_inner10th_nested`  | replace the inner list of every 10th row          | 4x         |
| `N4_swap_nested`       | swap rows 2 and 999                               | 4x         |
| `N5_clear_nested`      | clear 1,000 rows                                  | 4x         |
| `N6_run-memory_nested` | memory after creating 1,000 rows                  | —          |

A label's build records which app it holds (`build-info.json`), so `--interleave` and
`--no-build` refuse a label that holds the other app. Give nested labels their own names, for
example with a `-n` suffix:

```bash
bun run bench --app nested --label p1-w1-n --interleave p0-next-n
```

### Options

| Option                | Effect                                                                           |
| :-------------------- | :------------------------------------------------------------------------------- |
| `--label <name>`      | Name for this build and its results (default `current`)                          |
| `--interleave <a,b>`  | Also re-measure existing builds, round-robin per iteration with this one         |
| `--app <name>`        | `standard` (default, the js-framework-benchmark app) or `nested` (see above)     |
| `--only <ids>`        | Comma-separated benchmark ids or substrings: `04`, `swap`, `memory`, `01,07`     |
| `--iterations <n>`    | Iterations per CPU benchmark (default 15, the official count; select row adds 10) |
| `--quick`             | 5 iterations and no extras, for a fast signal while iterating                    |
| `--no-build`          | Reuse `bench/.build/<label>` instead of rebuilding from the working tree          |
| `--build-only`        | Build `bench/.build/<label>` and stop, for a computer that measures (see below)   |
| `--chrome <path>`     | Chrome executable (also `BENCH_CHROME` in the environment)                        |
| `--headed`            | Show the browser window                                                           |
| `--port <n>`          | Port for the local server (default 8787)                                          |

`--only` re-measures just those benchmarks and merges them into the label's existing results, so
you can refresh one row of a table without re-running everything.

## Reading the results

While a run is in progress you see one line per iteration and, after each benchmark, the medians:

```
  04_select1k              guard           1/25  script    0.80  total    7.20  paint    5.80
  ...
  04_select1k              guard          median of 25:  script    0.80  total    7.20  paint    5.80
  07_create10k             guard           1/15  total  374.50  script   19.70  paint  348.70
```

An operation that takes under about 60 ms has its script time first, and that is the figure to
read for it. Total time runs from the click to the frame that shows the result, so it holds the
wait for that frame, and on a short operation the wait can be most of the figure: on cloud
machines remove row has read 40 ms in one session and 50 ms in the next, with the same code. On
a desktop every benchmark but create 10,000 rows is that short.

`bench:compare` prints one table per metric. The first label is the baseline and every other
label is reported relative to it:

```
script time (ms) — JavaScript executed for the operation
benchmark                  baseline      guard     vs baseline
---------------------------------------------------------------
01_run1k                       2.00       1.95     0.98x same
03_update10th1k_x16            2.00       0.90   0.45x faster
04_select1k                    0.80       0.30   0.38x faster
...
geometric mean                                        0.71x
```

- **Values are medians** over the iterations, in milliseconds (memory in MB). Lower is better.
- **Ratio** is `label / baseline`, so 0.45x means the change takes 45% of the baseline time.
- **faster / slower / same** comes from a Mann-Whitney U test over the raw iterations of both
  labels, so it accounts for how noisy each benchmark is, not only how far the medians moved.
  `same` means the difference is within run-to-run noise. Do not act on a `same`, however
  tempting the ratio looks; take an interleaved run instead and see whether it becomes a verdict.
- **frame?** stands in the total table in place of `faster` or `slower` where a short
  operation's totals differ by half a frame (8.3 ms) or more, and its script and paint times
  together by less than half of that. One label waited longer for the frame that shows its
  result, and that wait is not work the build does. Read the script table for that benchmark,
  and the paint table (`--all`).
- **Geometric mean** summarises all ratios in the table into one number, the same way the
  official results page does.

### Which metric to watch

- **script** is the JavaScript time the operation caused, including event dispatch and
  microtasks. This is the part the compiler and runtime control: it is the metric to optimise against.
- **total** is click to the end of the frame that shows the result. It is dominated by style,
  layout and paint, which every framework pays roughly equally, so it moves much less than script
  and is what the public leaderboard sorts by. It also holds the wait for that frame, so under
  about 60 ms it can move by a frame with the same work: read script first there.
- **paint** is the style, layout and paint work inside that window. It should stay flat; a change
  that moves it usually changed the DOM shape, not the script.
- **memory** is the JavaScript heap after the operation and a forced garbage collection. Memory
  benchmarks run once, as in the official runner, so treat small differences as noise.

CPU throttling is applied exactly as the official runner does it (4x for partial update, select
row, swap rows and clear rows; 2x for remove row), so those numbers are larger than the operation
takes on your machine but directly comparable with the public results.

### Files

- `bench/results/<label>/summary.json`: medians per benchmark, plus the commit, browser and time
  of the build. Read this when you want the numbers.
- `bench/results/<label>/<benchmark>.json`: every iteration's total, script and paint, with min,
  max, mean, median and standard deviation. Read this when a median looks odd and you want to see
  the spread.
- `bench/traces/<label>/<benchmark>_<n>.json`: the Chrome trace each iteration was computed
  from. Load one in the Chrome DevTools Performance panel or at https://ui.perfetto.dev to see
  exactly where the time went. This is the fastest way to understand a surprising number.

## Script time alone

`bun run bench:micro <baseline> <label> [<label>...] [--rounds 20]` times the script of each
operation and nothing else: a click made inside the page and timed with `performance.now()`, so
no style, layout or paint is in the figure. It shows a difference of a percent, which the traces
cannot.

```bash
bun run bench --label guard --quick --only 01     # a label needs a build
bun run bench:micro baseline guard                # 20 rounds, under two minutes for two labels
bun run bench:micro baseline guard --rounds 60    # the one to decide by
```

```
script only, ms per operation: median over 60 pages. Ratio: median of the per-round label/baseline, with its 95% interval.
create 1k          baseline 1.6738 | guard 1.6830 1.006x [1.000, 1.012] SLOWER
update every 10th  baseline 0.0211 | guard 0.0219 1.030x [1.022, 1.046] SLOWER
select             baseline 0.0022 | guard 0.0022 0.983x [0.972, 0.993] faster
swap               baseline 0.0059 | guard 0.0060 1.008x [0.996, 1.016] same
...
```

- A round loads every label once, in an order that rotates. A page gives one figure for each
  operation (the mean of the middle 80% of its samples), and a round one ratio for each label:
  its page against the baseline's page of that round. Samples of one page share its JIT and heap
  state, so they are not pooled.
- The interval is a bootstrap interval of the median of those ratios. `SLOWER` and `faster` are
  an interval that leaves 1.000 out; `same` is one that holds it.
- The operations that take microseconds (update, select, swap, remove) are timed once V8 has
  finished optimising them, and select, swap and remove ten clicks at a time. What such an
  operation costs on its first clicks is in the harness's figures, not here.
- It refuses to start on a machine that is busy, and prints `NOT IDLE` at the end when the
  machine became busy on the way. `--busy-ok` starts anyway.

## The same code under other names

The minifier names a bundle's bindings in the order it meets them, so a change that adds one import
renames most of what follows: two bundles differ in hundreds of places and run the same code.
`bun run bench:same <a> <b>` says whether names are all that two bundles differ in. Each argument
is a label, or the path of a bundle:

```bash
bun run bench:same baseline guard
# SAME CODE, other names: 4181 tokens, 1066 uses of bindings; 8700 and 8700 characters
```

| Output                   | Meaning                                                                          |
| :----------------------- | :------------------------------------------------------------------------------- |
| `IDENTICAL`              | The two files are equal                                                          |
| `SAME CODE, other names` | The same tokens in the same order, each binding used in the same places          |
| `DIFFERENT CODE`         | The first place that differs, with the tokens around it in both; the exit code is 1 |

Two bundles that are the same code need no measurement against each other. The check reads each
bundle's tokens in order and puts, for a name the bundle declares, the number of its binding (the
first one met is 0, the next 1). Everything else must be equal as written: keywords, punctuation,
literals, property names and globals.

## First paint

`bun run bench:first-paint <baseline> [<label>...] [--samples 50]` measures when the benchmark
page first paints on a cold load: the "first paint" of the official results. With `--app` it
measures any built app (below). The official run
takes it from one load, and one cold load moves by more between two runs than most changes are
worth. The lab takes 50 loads of each label, the labels in turn in an order that rotates, and
compares load against load of the same round.

The figure depends on how the page is served, so the lab serves it as the official server does:

- The stylesheet is a chain. `currentStyle.css` imports Bootstrap and `main.css`, so the page
  waits for two round trips of CSS before it paints. Nothing under `/css` is compressed.
- Every other file of 1,024 bytes or more is compressed with brotli at quality 11, again for
  each request. A smaller file is sent as it is.
- Each load has a browser of its own, started with the official runner's flags, that has loaded
  nothing before. It opens the page, waits for the network to go quiet, creates 1,000 rows as
  the official run does, and reads the page's `first-paint` entry.

It takes the figure two ways, because the official way measures more than the page:

- **In a browser just started,** as the official run takes it. The load is the first thing the
  browser does, so the figure holds the browser's own first frame. On a Windows desktop that is
  most of it: the page has loaded after 25 ms and its first paint comes after 240 to 300 ms, in
  two clusters 50 ms apart that the page has no part in.
- **In a browser that has drawn a blank page.** The figure is the page's own, and it is the one
  that shows what a change to the page did: its differences are read to about 3 ms.

```
cold loads on http://127.0.0.1:8792: 50 of each label each way, in turn
  v020: index.html 502 B, as it is; main-XIE3LBC4.js 9231 B, 3444 B as brotli
  base: index.html 504 B, as it is; main-L5PKZ7DC.js 8700 B, 3353 B as brotli

in a browser just started, as the official run takes it: the figure holds the browser's own first frame
first paint, ms from the start of the navigation: median of 50 loads, with its 95% interval
  v020                248.1 [244.9, 270.1]   mean 263.0, 232.2 to 346.5
  base                271.9 [247.9, 292.5]   mean 270.3, 233.8 to 313.6
against v020, load against load of the same round: median difference in ms, with its 95% interval
  base                 +4.7 [-0.8, +8.7]   same
(first contentful paint and LCP follow, each the same way)

in a browser that has drawn a blank page: the figure is the page's own
first paint, ms from the start of the navigation: median of 50 loads, with its 95% interval
  v020                 45.5 [44.1, 46.4]   mean 51.3, 40.9 to 76.8
  base                 50.4 [45.2, 56.8]   mean 54.1, 41.1 to 74.5
against v020, load against load of the same round: median difference in ms, with its 95% interval
  base                 +1.2 [-0.3, +3.9]   same
(first contentful paint and LCP follow, each the same way)
```

- `LATER` and `earlier` are an interval of the difference that leaves 0 out; `same` is one that
  holds it. Decide by the difference, not by the two medians: a page paints on one frame or on
  the next, so a median sits in one of two clusters and its interval can span both.
- `--only fresh` or `--only running` takes the figure one way, in half the time. Both ways, two
  labels take about four minutes.
- Each load also reads when the content shows: the first contentful paint (the first frame with
  text or an image) and the largest contentful paint before any input, Lighthouse's LCP. Each
  is printed as first paint is, with its differences. On the benchmark page at full speed the
  three are one frame: the page's first frame already holds its content.
- `--slow` slows the page as Lighthouse's mobile run does when it applies its throttling:
  562.5 ms of latency for each request, 1,474.56 kbit/s down and 675 up, and the processor four
  times slower. The browser starts at full speed; only the page is slowed. A load then takes
  a second or more. `--latency 150` gives the latency of a request another value: 562.5 ms is
  what Lighthouse applies for a link of 150 ms, and it is charged to every request.
- `--http2` serves over HTTP/2, as a static host does. Over HTTP/1.1 a browser asks one host
  for six files at a time, so an app of twenty files waits four times the latency for them; over
  HTTP/2 it asks for all of them at once. Use it with `--app` and `--slow` for an app of more
  than a few files. The lab makes a key and a certificate for `https://127.0.0.1` at each run,
  keeps them nowhere, and tells its browsers to accept them. The official run is HTTP/1.1, and
  the benchmark page is two files, so its figures do not need the option.
- `--app name=dir [name=dir...]` measures any built app in place of the benchmark page. Each
  folder is served at the root of a port of its own (8793 on) as a static host serves it: the
  file, else the folder's `index.html`, else the root `index.html`, and every text file of 1 KB
  or more as brotli, compressed once. `--path /about` opens another address, and
  `--ready <selector>` waits for an element before the figures are read; nothing is clicked.
  The browser resolves no host name (`--host-resolver-rules`), so the app reaches nothing off
  the machine: no backend, no font service.
- Every sample is saved under `bench/results/first-paint/`.
- Like `bench:micro` it refuses a busy machine (`--busy-ok` starts anyway). `--headed` shows the
  browsers.

## How it maps to the official benchmark

- The app in `bench/app/` is the same source as `frameworks/keyed/thane` in the benchmark
  repository, styled with the same Bootstrap stylesheet (vendored under `bench/css/`).
- The operations, warm-up sequences, throttling factors, iteration counts, Chrome flags and trace
  categories are ported from `webdriver-ts`. The trace analysis in `trace.ts` is a port of its
  `timeline.ts`, so total, script and paint are computed the same way.
- The first paint of the size benchmark has a lab of its own ([First paint](#first-paint)), which
  also prints the size of each file as it is sent.
- Not included: the startup benchmark (Lighthouse).
- Numbers drift with the Chrome version and differ between machines. Compare labels measured on
  the same machine and browser; `compare` warns when the browsers differ. For placement against
  other frameworks, run the official repository.

## On another computer

A computer that does nothing else gives steadier numbers, and this one can build and test meanwhile.
`bench:remote` runs a tool of this folder there over SSH:

```bash
bun run bench:remote setup bench@192.168.1.50            # once
bun run bench:remote run --label mine --interleave base  # builds here, measures there, prints it here
bun run bench:remote micro base mine
bun run bench:remote first-paint base mine
```

The arguments are the tool's own. One connection takes the builds they name and this folder's scripts there (about
0.3 MB), prints what the tool prints as it prints it, and brings the results back into
`bench/results/remote/<time>-<tool>-<id>/`: `log.txt` and the result files. The command ends with the run, and with its exit
code. A run waits there for the one before it, and until the computer has been idle for two seconds (under 5% of
its processors busy), so several can be started at once. A run that is stopped here stops there too, and nothing of a run
stays over there but the installed Playwright.

Compare only labels of one run: another computer is another scale, so the baseline is always measured there too.

**What the other computer needs:**

1. Linux or Windows, on the mains, that does not go to sleep. On Linux, set the processor to its full speed
   (`sudo cpupower frequency-set -g performance`); on Windows, the power plan "High performance".
2. An SSH server that lets this computer in with a key: `sudo apt install openssh-server`, or on Windows the optional
   feature "OpenSSH Server". Put this computer's public key into `~/.ssh/authorized_keys` there (`ssh-copy-id
   bench@192.168.1.50`) and connect once by hand, which remembers the host. A run never asks for a password: it fails
   where SSH would.
3. The same Bun as here, and Chrome (or `BENCH_CHROME` with the path of one).

Give it a user of its own without administrator rights: whoever has this computer's key can run programs as that user.
The address is kept in `bench/.remote.json`, which is not in the repository.

## Getting stable numbers

Plug the machine in, close anything heavy, and leave it alone during a run. Take the baseline and
the candidate in the same sitting, or use `--interleave`. Expect script times on the small
benchmarks to vary by about 0.1 to 0.2 ms between runs and totals by about 1 ms; the significance
test exists so you do not have to eyeball that.

Partial update has two speeds: every third page the harness opens runs it about 1.5 times slower
(34 ms against 22 ms in total on an 8-core desktop), whatever build the page holds. The rotating
order gives each label its share of those pages, so the medians compare, and a label's median is
then in the upper half of its fast pages. One iteration says nothing.
