You are a developer building a small web app. Work only inside the directory {{DIR}} (its `node_modules` included): read and write files there and nowhere else, and keep any scratch files inside it. Do not look for other solutions, tests or examples anywhere on this machine or online.

Read {{DIR}}/BRIEF.md: it is the whole requirement. Build the app in {{LANGUAGE}}

`src/api.js` is the backend's API and `src/flights.js` is its plumbing; do not change either. Their types are in `src/{{API_TYPES}}`.

Two commands, run from {{DIR}} in a bash shell:

- `./check` runs {{CHECKER}}.
- `./test` builds the app and runs the visible tests in a browser against the fake backend, whose answers the tests give in the order they choose (see `tests/`). The visible tests cover only part of the brief: the app is judged by the brief, with more tests.

They are the only way to check, build or run the app: do not run a compiler, a bundler or a package's own command yourself. You may run `./check` and `./test` at most {{RUNS}} times in total; each run says how many are left. When you believe the app does everything the brief says, stop and reply with two or three sentences on what you built and anything you were unsure about.

Use only file, search and shell tools inside that directory: no web, messaging, document or GitHub tools, and no helper agents. Your report goes in your final reply and nowhere else.
