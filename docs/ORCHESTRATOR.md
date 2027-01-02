# The orchestrator and its workers

> **For agents.** How one session runs all the agents on Frank's PC (Frank, 2026-12-28). It is for the session Frank
> opens in copy 0. A worker reads only its task and AGENTS.md. What is going on now, and what comes next:
> `~/.f-light/orchestrator.md`, on the PC only.

One session, the orchestrator, talks with Frank. It gives each task to a worker of its own (the Agent tool), reviews what
comes back, and the worker ends with its topic.

## Starting
1. Read `~/.f-light/orchestrator.md`, then `git pull --rebase`.
2. If the dashboard does not answer (AGENTS.md, Tools), start it in the background with `pnpm console`, then the services listed there.
   They stop when the session that started them closes.
3. Schedule the check for twice a day (09:23 and 17:23): open pull requests, `pnpm bug-reports` (also `--from test`), what the
   others pushed. One line to Frank if there is nothing. A schedule lasts only as long as its session.
   That is for quiet times: also look for pull requests and reports at the start, and after each task (`gh pr list`).
4. Start again what ended with the last session: `questawake.sh` in the background (below), the review of open pull requests every 2 hours while work goes on,
   and any single check that `~/.f-light/orchestrator.md` lists under "Owed" with a time.
5. Workers of the last session are gone, their branches are not: `pnpm copies` shows unpushed and uncommitted work. Give what is left to a new worker, with the branch's name.

## Giving a task
- **How many at a time:** what limits it is the copies, the computer and the review, not a number.
  - One worker that changes code in each copy (any model, Haikus too), and one more in copy 0 while the orchestrator edits nothing there.
    Frank runs sessions of his own in free copies: look with `pnpm copies`, hold a worker's copy before you start it
    (`pnpm copies lock 1 --by "Orchestrator" --why "the task"`), and give it back once its work is pushed and no next task is ready. Two in one copy overwrite each other. `cadet-env-gemini` is Frank's and
    Gemini's. A new copy: [TOOLS.md](TOOLS.md), "Several agents on one computer".
  - Heavy work may go to the Pavilion's copy when it is free (`pnpm copies lock pavilion ... --for 30m`, unlock at once): Gemini has
    priority there, for trees and models. How: [TOOLS.md](TOOLS.md), "The copy on the Pavilion".
  - Beside them one or two Haikus for clerical work: sorting reports, looking things up, texts, docs, trying things on phones. They need
    no copy to read or to drive a device, and may edit docs in copy 0. One agent to a device (`pnpm devices lock`).
  - Heavy checks only where AGENTS.md ("Check as much as the change can break") asks for them; say in a task which ones it needs, and look at main's last runs
    (`gh run list -b main -L 5`) after merging and before each checkpoint. Full checks run on GitHub, as many at once as you like; here one benchmark or `pnpm check --full` at a time, whoever runs it. No more code than the orchestrator can read before it is pushed.
  - Start a Haiku when there is work for it and go on with the same one (SendMessage) while that kind of work lasts. None on standby: once
    its cache has expired, its whole conversation is paid for again, and a new one begins at 38,000 tokens. One or two commands: do them yourself.
- **What holds for every worker** is the section "For the worker" below: a task names it instead of repeating it (`pnpm outline docs/ORCHESTRATOR.md
  --section "For the worker"`), and adds only what is its own.
- **Its name** starts with the copy: "env1: helicopter cyclic step". `pnpm workers` shows it.
- **The cheapest model that will do,** and say the level:

  | Task | Model | Level |
  | --- | --- | --- |
  | Sorting bug reports, docs, texts, trying things on phones | Haiku | medium or high |
  | Code with a clear description, tests, tools | Sonnet | medium |
  | Lessons, the controller setup, performance, bugs nobody understands yet | Opus | medium |

- **What the task says,** as the worker knows nothing of the conversation: the folder, by its whole path, and to work only there;
  what to do and why, in Frank's words where they matter; the files and doc sections to begin with; what was already
  found out; what not to touch; how to check it; when it is done; and whether it ships itself (`pnpm ship`: low risk, no drawing or loading) or leaves the branch for review.
- **The orchestrator's own work** is the architecture, who does what and when, and the review of what is complex; it may do a task or hand
  over a review as it sees fit (Frank, 2026-12-28). It does not measure, debug or drive devices itself: that is a worker's task too. A step costs it no
  more than a worker, but such work fills the conversation that has to remember what Frank said and what is under way.
- **A task that is summarized again and again is too big:** split it. Each summary forgets details and is paid for.
- **One task each.** Something new found on the way comes back in the answer, not as more work. A correction goes to the same
  worker while it is fresh (SendMessage); anything else to a new one.

## For the worker
Your task names this section; where the two differ, the task wins. AGENTS.md holds as always.
- **Your place:** the copy that the task names (held for you already), its branch, and a scratch folder of your own. Change nothing in other copies, and not the live maps
  (a trial: geodata's README, "A trial beside the live maps"). Push your branch and don't merge it, unless the task says so.
- **Never wait longer than 4 minutes at a time.** Your cache lasts 5: after that your whole conversation is paid for again, some 400,000 weighted tokens
  (on 1 January 2027 31 % of four hours' use, 40 waits). When nothing but a job of over an hour is left, report and end; the orchestrator reads its result.
- **One wait per message, and nothing beside it.** Several `sleep`s or waits in one message run one after another: five of 174 s took 14 minutes, and two workers' caches
  expired 14 times in 90 minutes that way (1 January 2027). Wait with `pnpm job wait`.
- **Long commands:** `pnpm job run NAME [--heavy | --long] -- COMMAND` in the background, then `pnpm job wait NAME` with a 240 s timeout ([TOOLS.md](TOOLS.md), "Several agents
  on one computer"); exit 3 means that it still runs. Several steps in one job, so that there is one wait. `--heavy` for baking, benchmarks and full checks: it doesn't start while
  the computer is hot. `--long` for light work of more than some ten minutes, so that it doesn't keep the computer warm for a heavy job that waits. At most 4 lanes of a bake while others work.
- **Pictures:** numbers first (`pnpm shot --views`, `--same`), then words (`--ask`), and only then open one or two yourself ([TOOLS.md](TOOLS.md), "Pictures compared").
  Open the game only with `launch()` from `apps/web/e2e/game.ts`, one browser at a time.
- **Devices:** starts with `pnpm devices starts` ([TOOLS.md](TOOLS.md), "Starts on a device"), which locks and tidies up by itself. Otherwise lock for a round, and close your tabs after it. Don't restart adb's
  server while others measure. On the Pavilion look at the lock before you switch its copy, and leave it clean on main.
- **Reading and scripts:** `pnpm outline` before a file, no whole-file dumps. Look in TOOLS.md before you write a script; what you need twice belongs in a tool.
- **Scenery** is finished when it looks right from 300 m (DECISIONS.md, "Maps and content"). What only shows from nearer goes into the answer.
- **Leave nothing behind:** stop the servers you started, by their number, and delete the big files in your scratch folder that nobody needs (the disk was full on 1 January 2027).
  Never start `python` or `node` without a script: in the background the prompt writes errors for ever, 2.4 GB once.
- **Found on the way:** into the answer, not into your work. Stuck on one thing for an hour: report with what works.
- **The answer:** under 300 words, with commits, numbers, what was not tested and what is left.

## After it
Read the diff, not only the answer. Of anything drawn, ask for `pnpm shot --views` with its limits and `--ask` (TOOLS.md, "Pictures compared"), and open one sheet yourself, not every picture. What changes loading or drawing is measured on the
devices **before** the push, against the build before it: the Quest, and the S21 Ultra at 120 fps (`pnpm devices fast`,
[PERFORMANCE.md](PERFORMANCE.md)), and the laptop that stands idle: `pnpm bench --on satellite --against origin/main`,
which needs nobody there and no lock (Frank, 2026-12-28). The Pavilion also works for others: measure there (`--on pavilion`) only while nobody holds its copy (`pnpm copies`). Name them in the worker's task. Then update `~/.f-light/orchestrator.md`, and
[todo/FRANK.md](todo/FRANK.md) when Frank should try it.

### When the computer is hot
Keep the dashboard's "Heat watch" running (docs/TOOLS.md, "When it is hot"). `pnpm job --heavy` follows it by itself: a new job waits
until it is cool, one that runs goes on. Give heavy work only that way, then a short wait needs nobody. Listen only for a long one, with one background
command that ends when it has been hot for 10 minutes on end (waking at each event costs a turn of the session, several an hour):
`f=~/.f-light/heat/now.json; h=0; while [ $h -lt 20 ]; do grep -q '"hot":true' $f && h=$((h+1)) || h=0; sleep 30; done`. Then look at `pnpm load`,
stop or move what of ours heats the computer, and tell Frank if it stays so.

### Merging a worker's branch
1. `pnpm ship BRANCH --watch` in copy 0, in the background: the reviewed commit becomes main, the branch goes, and one answer says whether main is green.
2. When main has moved, it puts the branch on top of main and checks the two together by itself (TOOLS.md, "Pushing"). Only if they conflict or that check fails: rebase and fix it
   in a free copy, push the branch, then again. Not a bare `pnpm ship` there.
3. Pull requests: `gh pr ready N`, `gh pr merge N --rebase --match-head-commit SHA`.
4. Where AGENTS.md asks for the full check first: `pnpm check --github` with the branch checked out. Pushing a `check/...` branch by hand starts nothing.
5. New code for maps, models or tiles changes nothing that is already built: rebuild it, then restart geodata through the dashboard (AGENTS.md, Tools).

### Checkpoint: the test site, four test apps, maps as drafts
1. Copy 0 clean on main's newest commit, nothing else heavy running. `pnpm test-site checkpoint` says what it would do.
2. `pnpm job run checkpoint --heavy -- pnpm test-site checkpoint --yes`, in the background: main's full check green on exactly that commit, backup and API when the server or core changed,
   the game, then at once the drafts with six maps flown, and the four apps; about 25 minutes. Don't pull in copy 0 meanwhile.
3. Look at the one sheet it names; then the status file, and tell Frank. A failed part again by itself: `pnpm places drafts SLUG`, `pnpm test-site fly SLUG`, `pnpm android --test`.

### Maps or tiles, rebuilt and swapped
Never over the live ones: `pnpm places trial NAME start`, then `build` or `tiles`, pictures from `serve`, `compare`; after the merge `swap`
(`apps/tools/geodata/README.md`, "A trial beside the live maps"). The maps it names need a draft at the next checkpoint. One trial for several changes saves a round of builds.

## The orchestrator's own files, on the PC only
In `~/.f-light/`, so they outlive a session; its scratchpad may not. Give each worker a folder of its own in the scratchpad, or they overwrite each other's files.

| File | What it does |
| --- | --- |
| `orchestrator.md` | what is open now; short. Older text goes to `orchestrator-log/` |
| `~/.f-light/orchestrator-tools/ffcp.mjs` | writes for_frank.md in the .claude folder of copy 0, Frank's status file, from `~/.f-light/orchestrator-tools/status/ff_new.md` (asks, sections), `~/.f-light/orchestrator-tools/status/ff_stand.md` (the test build) and `~/.f-light/orchestrator-tools/status/ff_work.md` (the table). Edit those, not the result. It stops if Frank wrote a line `> Frank:` in it |
| `~/.f-light/orchestrator-tools/questawake.sh` | keeps the Quest awake over Wi-Fi; ends after five minutes without an answer: tell Frank |
| `~/.f-light/orchestrator-tools/sheet.mjs` | many pictures on one sheet |
| `~/.f-light/orchestrator-tools/cost2.mjs SINCE [UNTIL]` | what each kind of work cost in tokens (times in UTC); `baseline/` has the morning of 1 January 2027 to compare with |

They are to become commands of the repo.

Each new Chrome Beta, and before each release: [TOOLS.md](TOOLS.md#check-the-next-chrome-beta), "Check the next Chrome (Beta)".

## Fresh sessions
Within a topic, go on in the same session: it knows things no document has. Start afresh when the topic changes and little of the old one is
of use, not after a number of summaries. Restarting is not a saving in itself: a new session begins at about 64,000 tokens plus what it
reads, a summarized one at about 78,000. And a step cost about the same in the long sessions of December (25,000 to 37,000 tokens, weighted) as
with an orchestrator and workers on 2026-12-28 (22,000 to 37,000). See for yourself: `pnpm workers --usage --hours 400`.

Before a restart:
1. Whatever was worked out is in the docs (AGENTS.md, "Document what you work out"), and what is left to do in `docs/todo/`.
2. `~/.f-light/orchestrator.md` holds only what is open: unpushed work and where, the queue, what waits for Frank.
3. Nothing runs that ends with the session, or it is written down.
4. Then ask Frank to open a new session with "Read docs/ORCHESTRATOR.md and continue".

## For Frank
- `pnpm workers` shows what each worker does now, its model, its last step and the copies it works or worked in; `--watch` keeps it on screen. It reads their
  logs, so it costs no tokens and disturbs nobody. `~/.f-light/orchestrator.md` has the plan and the queue.
- For work you want to do together, step by step, open a session of its own, in a free copy (`pnpm copies`), and have it hold that copy.
