# The orchestrator and its workers

> **For agents.** How one session runs all the agents on Frank's PC (Frank, 2026-12-28). It is for the session Frank
> opens in copy 0. A worker reads only its task and AGENTS.md. What is going on now, and what comes next:
> `~/.f-light/orchestrator.md`, on the PC only.

One session, the orchestrator, talks with Frank. It gives each task to a worker of its own (the Agent tool), reviews what
comes back, and the worker ends. Nothing long-lived: a long conversation is read again at every step, and that was over
half of all the tokens used in the week to 2026-12-28.

## Starting
1. Read `~/.f-light/orchestrator.md`, then `git pull --rebase`.
2. If the dashboard does not answer (AGENTS.md, Tools), start it in the background with `pnpm console`, then the services listed there.
   They stop when the session that started them closes.
3. Schedule the check for twice a day (09:23 and 17:23): open pull requests, `pnpm bug-reports` (also `--from test`), what the
   others pushed. One line to Frank if there is nothing. A schedule lasts only as long as its session.
   That is for quiet times: also look for pull requests and reports at the start, and after each task (`gh pr list`).

## Giving a task
- **At most two workers at a time,** one in each copy (`cadet-env-1`, `cadet-env-2`). A third in copy 0 only for a small task
  while the orchestrator edits nothing. `cadet-env-gemini` is Frank's and Gemini's.
- **Its name** starts with the copy: "env1: helicopter cyclic step". `pnpm workers` shows it.
- **The cheapest model that will do,** and say the level:

  | Task | Model | Level |
  | --- | --- | --- |
  | Sorting bug reports, docs, texts, trying things on phones | Haiku | medium or high |
  | Code with a clear description, tests, tools | Sonnet | medium |
  | Lessons, the controller setup, performance, bugs nobody understands yet | Opus | medium |

- **What the task says,** as the worker knows nothing of the conversation: the folder, by its whole path, and to work only there;
  what to do and why, in Frank's words where they matter; the files and doc sections to begin with; what was already
  found out; what not to touch; how to check it; when it is done; to commit and `pnpm ship`; and to answer in under 200 words with
  commits, numbers, what was not tested and what is left.
- **The orchestrator does not measure, debug or drive devices itself:** that is a worker's task too. Its own conversation starts
  at about 64,000 tokens (a worker's at 38,000) and is summarized at about 115,000, so long work there is the dearest of all.
- **A task that a worker's conversation cannot hold is too big:** one summary on the way is normal, from the third on split it.
- **One task each.** Something new found on the way comes back in the answer, not as more work. A correction goes to the same
  worker while it is fresh (SendMessage); anything else to a new one.

## After it
Read the diff, not only the answer. Look at the pictures of anything drawn. What changes loading or drawing is measured on the
devices **before** the push, against the build before it: the Quest, and the S21 Ultra at 120 fps (`pnpm devices fast`,
[PERFORMANCE.md](PERFORMANCE.md)). Then update `~/.f-light/orchestrator.md`, and
[todo/FRANK.md](todo/FRANK.md) when Frank should try it.

## Fresh sessions
The orchestrator also starts afresh, when a big topic ends or, at the latest, when its conversation has been summarized twice (each
summary writes about 80,000 tokens again, and leaves room for only some ten steps before the next): write
`~/.f-light/orchestrator.md` first, then ask Frank to open a new session with "Read docs/ORCHESTRATOR.md and continue".

## For Frank
- `pnpm workers` shows what each worker does now, its model and its last step; `--watch` keeps it on screen. It reads their
  logs, so it costs no tokens and disturbs nobody. `~/.f-light/orchestrator.md` has the plan and the queue.
- For work you want to do together, step by step, open a session of its own, in a copy no worker uses.
