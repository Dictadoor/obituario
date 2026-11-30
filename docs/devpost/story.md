# Obituario: Devpost project story (draft)

**Category:** Costume Contest, Kiroween 2026
**Tagline:** A candlelit broadsheet of premonitions for your dependencies.
**Live app:** https://dictadoor.github.io/obituario/
**Code:** https://github.com/Dictadoor/obituario

## Inspiration

Every team has a Dockerfile that still says `FROM ubuntu:22.04` and a workflow that nobody has looked at in two years. End-of-life dates are published, but they live on a dozen vendor pages and nobody reads them until a security scanner or a cloud provider forces the issue. We wanted those dates to arrive the way bad news used to: printed, in black ink, by candlelight, with a name, a date and a place.

## What it does

Obituario reads a repository and publishes an evening edition of obituaries for its runtimes, container base images, CI runners, AWS Lambda runtimes and AI model IDs.

Each notice gives:

- a status: Deceased, Critical, Endangered, Alive or Unknown, always as a word plus a symbol;
- a countdown, such as "Died 579 days ago" or "183 days remain";
- the exact `file:line` where the dependency is declared, linked to that line on GitHub at the commit that was scanned;
- the end-of-life date and, where it differs, the end of active support;
- the source of the date;
- a migration plan written as EARS requirements, naming a version that is still supported. For Node.js 18 that is Node.js 26, never the last patch of 18.

You can scan a public GitHub URL, a branch, tag or commit, a ZIP or a folder (read in the browser, never uploaded), or an offline demo edition. Every scan can be shared as a link. A link with an explicit commit SHA (`?repo=owner/repo/tree/<sha>`) keeps that exact commit, so reloading or sharing it scans the same code. A link to a repository or branch reads its latest commit each time it is opened, and the page shows which commit that was. Plans can be copied or downloaded as Markdown. The broadsheet is in English and Spanish.

Dates come only from endoflife.date and the AI providers' own deprecation pages. When there is no data, the notice says Unknown. Nothing is guessed.

## The costume

The whole interface is dressed as a 19th-century broadsheet read by candlelight:

- **Masthead:** a small-caps title with a flickering candle (still for anyone who prefers reduced motion), an "Evening edition" dateline, double rules and paper-coloured columns.
- **Notices:** set like obituaries, with a cross for the deceased, an hourglass for the critical and a waning moon for the endangered.
- **Migration plan:** opens as a sheet laid over the page.

The costume is not allowed to cost accessibility. axe-core finds no WCAG 2.2 AA violations on any screen at desktop and phone widths. Every colour pair is tested for contrast. Status never relies on colour. The whole page works by keyboard and holds together at 320 px.

## How we built it with Kiro

- **Specs first.** We wrote the requirements, design and task list in `.kiro/specs/obituario/` before any code. The design fixed the core: pure scanners, an injected clock, injected HTTP and file access, and dates only from endoflife.date. The steering file held the non-negotiables for every session. We built in five gated phases. At each gate the task list was audited against the real files and test runs, and its checkmarks cite commits, CI runs and evidence files.
- **Hooks.** A Kiro save hook checks any dependency declaration file the agent saves. Getting the warning to actually reach the agent took real work. Kiro runs the command hook but does not forward its output; we proved that with three logged attempts. So the command writes its verdict to a file, and a companion agent hook tells Kiro to read it. Saving `.nvmrc` with Node.js 18 now puts "DEAD nodejs 18 … migrate to 26" in front of the agent.
- **MCP.** The same core is exposed to Kiro as an MCP server with three tools: `scan_repo`, `check_eol` and `check_text`. Asked in Kiro chat about Node.js 18, `check_eol` returns the status, the dates, the successor, the source and the EARS plan.

The repository includes the recorded evidence for each of these in `docs/evidence/`.

## Challenges we ran into

- **Browsers cannot read GitHub ZIP downloads from another site.** GitHub's ZIP download server answers only its own origin. We measured that, then built a second transport: resolve the ref to a commit SHA, read the file tree from the API, and fetch only the files a scanner can use, all pinned to that commit.
- **A file that was "too large" at 8 bytes.** GitHub serves small text files gzip-compressed with a larger `Content-Length`. Only a real browser run exposed it; our tests had passed. The size cap now counts decoded bytes as they stream.
- **Telling GitHub's archive wrapper from a real folder.** GitHub and a local `git archive` both write the commit SHA into the ZIP comment, so the comment alone is not proof. A folder whose name ends in that SHA is GitHub's and is removed. For anything else, such as `repo-main/` or a real `infra-prod/`, the app asks the user instead of guessing.
- **Honest migration advice.** "Upgrade to 18.20.8" is not advice for a runtime that died in 2025. Successors are now picked from each product's live release list, and only from versions supported today.

## Accomplishments we're proud of

- **Evidence for every claim.** Every date on screen comes from a cited source, and every unknown is labelled as unknown.
- **Tests and checks.** 688 automated tests (95.0 % line coverage), plus real-browser checks of the deployed site: demo, live GitHub scan, an explicit `/tree/<sha>` link that scans the same commit after a reload, ZIP uploads, and plan copy and download.
- **Kiro integration that actually runs.** A hook and an MCP server, each verified with recorded evidence.

## What we learned

- A hook that runs is not the same as a hook the agent hears.
- Tests against fakes miss what real browsers and real servers do. Measure the headers.
- A costume works best when it carries information: the obituary format makes urgency readable at a glance.

## What's next

- Package dependency trees, not just runtimes.
- A GitHub Action that posts the broadsheet on pull requests.

## Built with

TypeScript, React, Vite, Vitest, fast-check, fflate, axe-core, Playwright (playwright-core), GitHub Pages, GitHub Actions, endoflife.date, Kiro (specs, steering, hooks and MCP).
