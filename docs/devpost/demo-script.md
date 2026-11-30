# Obituario: demo video script (draft, about 2:50)

Target length: under 3:00. Recording, editing and upload are left to the team.

**Before recording**
- Open https://dictadoor.github.io/obituario/ in a browser at 1280 px.
- Open Kiro on this repository with `npm run build` already done, `.kiro/settings/mcp.json` in place (copied from `docs/kiro-mcp.json`), and the Obituario MCP server connected.
- Countdowns use today's date, so the day counts on screen will differ from the numbers below. Read them from the screen.

| Time | Screen | Voice-over |
| --- | --- | --- |
| 0:00–0:15 | The masthead, the candle flickering. | "Every repository has a dependency that is quietly running out of time. Obituario reads your repo and prints its obituaries." |
| 0:15–0:40 | Click **Read the demo edition**. Scroll to the **Endangered** notice for **ubuntu 22.04**, the container base image. Hold on its countdown and on `Dockerfile:6`. | "Here's one that isn't dead yet. Ubuntu 22.04, the base image of this service. About six months remain. And it tells me exactly where: `Dockerfile`, line 6. The same runner is in the CI workflow, line 5." |
| 0:40–1:05 | Click **Read the migration plan** on that notice. Hold on the EARS text naming **ubuntu 26.04**. Click **Download Markdown**, then **Copy as Markdown**. | "Every notice has a plan, written as EARS requirements: where Ubuntu 22.04 reaches end of life, the developer shall migrate to 26.04, a release that is supported today. I can drop it straight into a ticket." |
| 1:05–1:25 | Close the dialog. Scroll up to the **Deceased** notices: **nodejs 18** at `.nvmrc:1` and `package.json:5`, and **text-davinci-003** at `src/oracle.ts:2`. Point at the source links. | "Some are already gone: Node 18, and an OpenAI model retired in 2024. Every date comes from endoflife.date or the provider's own deprecation page. If there's no data, it says unknown. It never guesses." |
| 1:25–1:50 | Switch to Kiro. Open `tests/fixtures/sample-repo/.nvmrc` and have the agent save it (or ask Kiro to touch the file). Show the hook firing and the agent reporting **"DEAD nodejs 18 … migrate to 26 · tests/fixtures/sample-repo/.nvmrc:1"**. | "Inside Kiro, a save hook checks every dependency file the agent touches. The moment Node 18 is saved, the agent is warned, with the line and the version to move to." |
| 1:50–2:15 | In Kiro chat: "Call Obituario's check_eol tool for nodejs, cycle 18." Show the tool call and its result. | "The same engine is an MCP server. I can ask Kiro directly: check_eol for Node 18. Status, dates, successor, source and plan, from one tool call." |
| 2:15–2:40 | Back in the browser, paste `https://github.com/Dictadoor/obituario` and press **Read the omens**. When the notices appear, point at the "at commit …" line, click a `file:line` link, then reload the page. | "It reads any public GitHub repo at one exact commit, with no token. Each line links back to GitHub, and the link I share keeps that commit." |
| 2:40–2:50 | Click **Español**, then end on the masthead. | "In English and Spanish, accessible by keyboard and at phone width. Obituario: read the omens before they're written about you." |

**Shots to have ready if a live step fails**
- `docs/evidence/github-scan-1280.png`: GitHub scan of this repository.
- `docs/evidence/plan-actions-1280.png`: migration dialog after Copy and Download.
- `docs/evidence/hook-notice-delivered.txt`: the notice the hook delivered to the agent.
- `docs/evidence/mcp-kiro-chat.md`: the `check_eol` result from Kiro chat.
