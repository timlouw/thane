# The Agent Framework Benchmark

What it costs a coding agent to build one complete app in Thane, Next.js, SvelteKit and Angular, and what a browser
downloads of the result.

The benchmark is [Nolan Lawson's](https://nolanlawson.com/2026/10/28/the-ai-cost-of-javascript-frameworks/)
([its repository](https://github.com/nolanlawson/agent-framework-benchmark), read at commit `b95ada0`). An agent gets
a written spec of a Pokédex, with a list, filters, pages of details, reference screenshots and design tokens, and
builds it in the framework it is told to use until the 54 tests pass. The tests drive the app through its
accessibility tree. Thane is not in the published run, so it was run here on 25 December 2026: four frameworks,
three sessions of each, one model. Thane's guide was then made longer for what its sessions had looked for, and three
more Thane sessions were run with it the same evening.

## The Results

Medians of three sessions. The script and the times are Lighthouse's, on the home page, with its default of a phone on
a slow link, each the median of five visits.

|                                 | SvelteKit |   Next.js |     Thane | Thane, longer guide |   Angular |
| :------------------------------ | --------: | --------: | --------: | ------------------: | --------: |
| Sessions that pass all 54       |    3 of 3 |    3 of 3 |    3 of 3 |              3 of 3 |    3 of 3 |
| Cost, at the model's list price |     $3.63 |     $3.79 |     $4.42 |           **$3.95** |     $4.48 |
| Least and most                  | 3.15–3.86 | 3.36–5.14 | 4.05–4.61 |           3.25–3.99 | 4.17–4.61 |
| Minutes                         |      13.9 |      14.1 |      15.1 |                14.7 |      17.2 |
| Tokens, in millions             |      5.26 |      5.35 |      7.05 |                5.41 |      6.85 |
| Tokens written, in thousands    |        68 |        79 |        88 |                  78 |        92 |
| Lines of code                   |     1,521 |     1,537 |     1,695 |               1,562 |     2,068 |
| **Script, KiB**                 |        47 |       144 |    **18** |              **18** |       102 |
| Largest content, ms             |     1,242 |     1,881 |     1,657 |               1,731 |     1,955 |
| First content, ms               |     1,058 |       801 |       903 |                 903 |     1,355 |
| Blocked by script, ms           |         0 |        55 |         0 |                   0 |        72 |
| Lighthouse, performance         |       100 |        99 |       100 |                 100 |        99 |
| Lighthouse, accessibility       |       100 |       100 |       100 |                 100 |       100 |

- **All fifteen apps are right.** Each passed the whole suite again in a new sandbox that had only its `app` folder.
- **The Thane apps send the least script:** 18 KiB, against 47 for the next one. It blocks nothing.
- **With the longer guide a Thane session costs 11% less.** Each of the three cost less than the cheapest of the first
  three. It was about a fifth dearer than one with SvelteKit or Next.js, and is now 9% and 4% dearer. All three cost
  less than the cheapest Angular session. The ranges of Thane, SvelteKit and Next.js overlap, so three sessions do not
  rank those.
- **SvelteKit shows its largest content first.** It draws the page on the server. The Thane apps send the page's data
  inside its HTML and draw in the browser.

## What the First Thane Sessions Ran Into

- **They read Thane's source.** A model has seen a great deal of the other three and nothing of Thane. After the
  guide of 2,000 words, each session read more than 100 KB of the package's own types and source: the whole router,
  the command line's options, async computeds and how styles are bundled. The package does not hold the documentation,
  where most of that is written. How to serve a build from a server of one's own was written nowhere.
- **They wrote a server, and did not have to.** The spec wants `npm start` to serve the production build, and not with
  a development server. Next.js, SvelteKit and Angular bring a server for that. `thane serve --prod` serves one too,
  but the guide did not mention it, and no session ran it. Each wrote its own for Node, of 104 to 126 lines. It also
  puts a page's data into its HTML, and answers 404 for a page that is not there, which the spec encourages and no
  test asks for. Joining the API's answers into pages took another 340 to 410 lines, and the sessions of the other
  three wrote as much for it.
- **All three met one error without an answer.** A component that mounts itself, as a tree of evolutions does, has no
  type that TypeScript can work out. It printed three errors, and none said what to write. The build now prints one,
  with the type to write, and [the docs have the example](../components.md).
- **The other errors were Thane's own, and were each put right at once:** four times a prop copied once in the setup
  (THANE417), and once a typed parameter in a row (THANE010).

### What Was Done About It

Before the three later sessions:

- **The guide holds what the sessions looked for:** how to run, build and publish an app, that it needs no server of its
  own, a whole server for one that does, a filter kept in the address, a page by id with its own title, and how loading,
  routes and styles behave. It has under 3,000 words now.
- **Three defects of Thane that came to light with it are fixed.** `import.meta.env.THANE_…` had no type, and stopped the
  page when the variable was not set. A link back to a page that had written its own query did nothing. A first visit
  to a section of a page that is loaded lazily stayed at the top, for which two of the three sessions had written code
  of their own.
- **One of the three apps was changed to have no server:** the browser loads the data, and `npm start` is
  `thane serve --prod --port $PORT`. It passes all 54 tests.

## What the Longer Guide Changed

|                                                              | First three sessions | With the longer guide |
| :----------------------------------------------------------- | -------------------: | --------------------: |
| Thane's types and source read, thousand characters, median   |                  134 |                    52 |
| Turns, median                                                |                   35 |                    31 |
| Sessions stopped by a component that mounts itself           |                    3 |                     0 |
| Lines of the server that answers requests                    |           104 to 126 |             43 to 139 |

- **They still open the source, for less than half of what it was.** Most of it is the router's, and the three apps show
  what for: a page whose data is there before the page is shown, so that its title and the section in its address are
  right at once. All three wrote it the same way, a route's `canEnter` that loads the data. The guide does not say it.
- **They still wrote a server, for a reason that holds.** The API has the data of one page spread over up to hundreds of
  answers, and the server joins them into one. Two of the three are the guide's own server with that added, 43 and 70
  lines. The third has 139. None used `thane serve --prod`.
- **They found one more defect of Thane, fixed since.** A page that keeps its filter in the address, left on screen by a
  jump back over two or more entries to the address it had started at. One session had written code of its own for it.
- **One app moves as it loads:** it shows its frame before its data, where the other two have the data in the HTML. Its
  Lighthouse performance is 97.

The [thirteenth set of the defect benchmark](defects.md#a-thirteenth-set-thane-alone-with-the-longer-guide) was run
with the same guide.

## How It Was Run

The spec, the tests, the data, the first line of the prompt and the measuring script are the original's. A session
was a fresh one, with no memory of another, in a Linux sandbox with its own files, processes and network and four
processors. No session ran a command outside its sandbox. Where the framework's authors publish skills for coding
agents, the session had them (Next.js, Angular and SvelteKit do; Thane has its guide). Cost and tokens are read from
each session's transcript.

What is not as in the original:

- **The model is a newer one,** so the figures compare with each other and not with the published table.
- **Three sessions a framework, not five,** and up to four at once. The three with the longer guide ran some hours
  later, three at once, and the other frameworks were not run again beside them.
- **The servers and plugins that some frameworks offer to a coding agent's client were left out,** which may cost
  Next.js, Angular and SvelteKit something.
- **Thane was installed from a file:** its next version, which npm does not have yet.
- **The sandbox is not the original's container,** and the prompt has a few lines on how to reach it.
- **Lighthouse ran on two apps at a time,** each on processors of its own, with the frameworks mixed.

For scale, the published medians of the three, with the older model and five sessions each: Next.js $3.14 and 142 KiB
of script, SvelteKit $4.28 and 36 KiB, Angular $4.97 and 93 KiB. The published table has nine more frameworks; its
least script is 0 KiB (Astro), then 7 (no framework), 8 (Gracile with Lit) and 18 (Hono with htmx).

← [Back to Docs](../README.md)
