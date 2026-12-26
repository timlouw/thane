# The Agent Framework Benchmark

What it costs a coding agent to build one complete app in Thane and in seven other frameworks, React with and without
Next.js among them, and what a browser downloads of the result.

The benchmark is [Nolan Lawson's](https://nolanlawson.com/2026/10/28/the-ai-cost-of-javascript-frameworks/)
([its repository](https://github.com/nolanlawson/agent-framework-benchmark), read at commit `b95ada0`). An agent gets
a written spec of a Pokédex, with a list, filters, pages of details, reference screenshots and design tokens, and
builds it in the framework it is told to use until the 54 tests pass. The tests drive the app through its
accessibility tree. Thane is not in the published run, so it was run here on 25 and 26 December 2026, on one model:
38 sessions, 18 of them Thane's.

## The Results

Medians of three sessions; ReactiveScript had two. The cost is at the model's list price. The script and the times are
Lighthouse's, on the home page, with its default of a phone on a slow link.

| Framework             |      Cost | Least and most | Minutes | Tokens, millions | Lines of code | Script, KiB | Largest content, ms | Blocked by script, ms |
| :-------------------- | --------: | -------------: | ------: | ---------------: | ------------: | ----------: | ------------------: | --------------------: |
| Astro                 |     $2.84 |      2.63–3.01 |    11.6 |             3.62 |         1,392 |           1 |               1,657 |                     0 |
| Vue                   |     $3.07 |      2.90–3.08 |    12.0 |             2.96 |         1,665 |          42 |               1,203 |                     0 |
| **Thane**             | **$3.09** |      2.90–3.25 |    12.3 |             3.97 |         1,403 |      **15** |               1,657 |                     0 |
| React without Next.js |     $3.61 |      3.58–3.81 |    15.3 |             4.79 |         1,828 |         105 |               1,952 |                    10 |
| SvelteKit             |     $3.63 |      3.24–3.94 |    13.9 |             5.26 |         1,521 |          47 |               1,242 |                     0 |
| Next.js               |     $3.87 |      3.45–5.14 |    14.1 |             5.35 |         1,537 |         144 |               1,881 |                    55 |
| Angular               |     $4.57 |      4.17–4.70 |    17.2 |             6.85 |         2,068 |         102 |               1,955 |                    72 |
| ReactiveScript        |     $6.03 |      6.02–6.05 |    18.5 |            11.69 |         1,343 |          62 |               1,527 |                    12 |

The row of Thane is its last three sessions, with the guide and the fixes that the fifteen before them led to
([below](#what-thanes-sessions-led-to)). The other frameworks had no such rounds.

- **All 38 apps are right.** Each passed the whole suite again in a new sandbox that had only its `app` folder.
- **A Thane session costs what one with Vue does,** and 9% more than one with Astro. The ranges of the three overlap, so
  three sessions do not rank them. The dearest Thane session cost less than any with React, Next.js, Angular or
  ReactiveScript, and than two of the three with SvelteKit.
- **Among the frameworks that draw in the browser, the Thane apps send the least script:** 15 KiB, against 42 for the
  next one. Astro sends 1 KiB. It draws every page on the server, and sends a script for the filters and the table of
  moves alone.
- **SvelteKit and Vue show the largest content first,** after 1.2 seconds. The Thane apps draw in the browser and show
  theirs when Astro's do.
- **Every app of the table scores 98 to 100** for performance on the home page, and 100 for accessibility.

### React With and Without Next.js

|                         | Without Next.js | With Next.js |
| :---------------------- | --------------: | -----------: |
| Cost                    |           $3.61 |        $3.87 |
| Least and most          |       3.58–3.81 |    3.45–5.14 |
| Minutes                 |            15.3 |         14.1 |
| Lines of code           |           1,828 |        1,537 |
| **Script, KiB**         |         **105** |          144 |
| Largest content, ms     |           1,952 |        1,881 |
| First content, ms       |             786 |          801 |
| Blocked by script, ms   |              10 |           55 |
| Lighthouse, performance |              99 |           99 |

Told to use React, all three sessions chose Vite and React Router, and wrote a server that draws the pages. Next.js
brings that server, which saves about 290 lines, and sends 39 KiB more script. The ranges of the cost overlap.

## What Thane's Sessions Led To

Thane had eighteen sessions, in six rounds of three. What a round ran into was fixed or written down before the next
one.

| New in the round                                             |  Cost | Least and most | Turns | Tokens, millions | Read of Thane's own files, thousand characters |
| :----------------------------------------------------------- | ----: | -------------: | ----: | ---------------: | ---------------------------------------------: |
| 1. A guide of 2,000 words                                    | $4.51 |      4.14–4.61 |    35 |             7.05 |                                            163 |
| 2. A guide of 3,000 words, with a whole app                  | $3.95 |      3.25–3.99 |    31 |             5.41 |                                             68 |
| 3. A page can load its data before it shows                  | $3.67 |      3.33–3.80 |    31 |             5.58 |                                             43 |
| 4. The guide answers more of what the sessions looked up     | $3.51 |      3.08–3.55 |    27 |             4.23 |                                             31 |
| 5. Every type is in the guide, and the guide is a skill too  | $3.33 |      3.05–3.59 |    27 |             4.16 |                                             33 |
| 6. `thane serve` is fixed, and an API's address set at start | $3.09 |      2.90–3.25 |    26 |             3.97 |                                             39 |

The median fell in every round, by 31% in all. From the second round on, the ranges of neighbouring rounds overlap, so
one such step proves little by itself. The first round and the last are far apart.

- **The sessions read Thane's source, because they had never seen Thane.** A model has seen a great deal of the other
  frameworks. After the first guide each session read more than 100,000 characters of the package's types and source:
  the router, the command line's options, how styles are bundled. The guide holds what they looked for now, in 3,000
  words: a whole app, every type of the API, and how to run, build and publish.
- **A page's data came too late for its title and its place on the page.** All three sessions of the second round
  loaded it in the route's `canEnter`, and kept it in a store of their own. A page can have a load now:
  `definePage('/users/:id', load, ({ data }) => …)` ([Routing](../routing.md)).
- **An app's class with a component's name got that component's styles.** `class="product-card"` in one component took
  the `:host` rules of `ProductCard`. The class of a component's element is Thane's own now.
- **Two sessions gave up `thane serve --prod` for a server of their own, for three defects.** The site was gone while a
  build ran, any file that a tool wrote into `node_modules` started one, and an address with a dot
  (`/pokemon/mr.mime`) was a missing file. All three are fixed.
- **They met fewer of Thane's build errors.** Fourteen in the first two rounds, and four in the last four: a prop
  copied once in the setup (THANE417), a row's item taken apart (THANE010), a handler left out (THANE006), and a
  failed reload that nothing showed (THANE420).
- **They still write a server.** The spec's API has the data of one page spread over up to hundreds of answers. In
  three of the last six apps a server joins them, in about 400 lines. In the other three the browser does, and the
  server has 33 to 39 lines.
- **What is left is mostly not the framework's.** The tests pass after $2.13 of a Thane session, where Astro's take
  $1.96 and Vue's $2.56. After that a session compares its pages with the screenshots, margin by margin.
- **One of the last three apps moves as it loads:** its footer jumps down as a page's content comes in, for which its
  inner pages score 96 and 97. The guide says since how to keep it still.

The [thirteenth set of the defect benchmark](defects.md#a-thirteenth-set-thane-alone-with-the-longer-guide) was run
with the guide of the second round.

## How It Was Run

The spec, the tests, the data, the first line of the prompt and the measuring script are the original's. A session
was a fresh one, with no memory of another, in a Linux sandbox with its own files, processes and network and four
processors. Outside it, a session used its own repository, what its own commands had printed and scripts it had
written, and nothing else. Where the original gives an agent the skills that a
framework's authors publish, the session had them: those of Next.js, Angular and SvelteKit, and Thane's guide since the
fifth round. Cost and tokens are read from each session's transcript.

What is not as in the original:

- **The model is a newer one,** so the figures compare with each other and not with the published table.
- **Three sessions a framework, not five,** and up to four at once. ReactiveScript had two, which cost the same.
  SvelteKit, Next.js and Angular ran some hours before the others, beside Thane's first round.
- **Each cost counts from an even start.** A session that begins a moment after another finds the instructions that all
  sessions share in the cache, which is worth $0.09. They are counted as new for all.
- **The servers and plugins that some frameworks offer to a coding agent's client were left out,** which may cost
  Next.js, Angular, SvelteKit and Astro something.
- **Thane is a version that npm does not have yet.** The first four rounds installed it from a file, the last two with
  `npm install thane` from a copy of npm's registry that has it.
- **The lines of ReactiveScript include its `.rx` files,** which the original's script does not know.
- **The sandbox is not the original's container,** and the prompt has a few lines on how to reach it.
- **Lighthouse ran on two apps at a time,** each on processors of its own, with the frameworks mixed.

For scale, the published medians of three of them, with the older model and five sessions each: Next.js $3.14 and
142 KiB of script, SvelteKit $4.28 and 36 KiB, Angular $4.97 and 93 KiB.

← [Back to Docs](../README.md)
