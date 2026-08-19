# daily-topics

A tiny personal CLI. Run it at the end of your working day, inside any git repo,
and it lists every technical topic, library, pattern, or concept your code
touched that day — commits and any uncommitted work-in-progress. You review
the list yourself and decide what to actually dig into.

No email, no team dashboard, no automation running in the background. It only
runs when you run it, and results go to your own machine.

## 1. Setup (one-time)

```bash
cd daily-topics
npm install
cp .env.example .env
```

Open `.env` and add your Anthropic API key (get one at
https://console.anthropic.com/settings/keys):

```
ANTHROPIC_API_KEY=sk-ant-...
```

Then either load it in your shell, or export it in your shell profile
(`~/.zshrc` / `~/.bashrc`) so it's always available:

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

### Make it runnable from anywhere (recommended)

```bash
npm link
```

This makes the `daily-topics` command available globally, so you can run it
from inside any repo without typing a path.

## 2. Usage

At the end of your day, from inside whichever repo you worked in:

```bash
daily-topics
```

(Or, without linking: `node /path/to/daily-topics/src/index.js`)

It will:

1. Find everything you committed today (`git log --since=midnight`, filtered
   to your own commits)
2. Include any staged/unstaged changes you haven't committed yet
3. Send the combined diff to Claude, asking only for a factual list of
   topics/technologies/patterns present — no scoring, no judgment
4. Print the list to your terminal
5. Append it to a local log at `~/daily-topics-log/YYYY-MM-DD.md`

If you touch multiple repos in a day, just run the command again from inside
each one — entries append to the same daily log file, tagged by repo name.

### Checking a different day

By default it checks today. To check another day:

```bash
daily-topics --since=yesterday
daily-topics --since=2d              # 2 days ago
daily-topics --since=2026-08-15      # a specific date
```

Note: for past days, only committed changes are included (uncommitted
work-in-progress only makes sense for "today," since it reflects your
current working directory, not what it looked like on a past date).

## 3. Sample output

```
============================================================
Topics touched today — payments-service
============================================================

Backend/API
- Idempotency keys on POST endpoints
- Express middleware chaining
- Zod schema validation

Database
- Postgres partial indexes
- Prisma transaction blocks

Patterns/Architecture
- Repository pattern
- Optimistic locking

Testing
- Supertest integration tests
- Mocking Stripe webhooks

Saved to: /Users/you/daily-topics-log/2026-08-18.md
```

## 4. Privacy notes

- The only external call this makes is to the Anthropic API, sending your
  diff content so it can extract topics. Nothing is sent to your team, your
  company's systems, or anywhere else.
- If your company has restrictions on sending code to external APIs, check
  with your team before using this on work repos — you may want to restrict
  it to personal/side projects, or self-host the topic-extraction step with
  an internal model instead.
- Large diffs are truncated to keep prompt size reasonable (default 60k
  characters, configurable in `src/index.js` via `MAX_DIFF_CHARS`).

## 5. Ideas for later (not built yet)

- A weekly rollup script that summarizes the week's daily logs into recurring
  themes ("you touched Postgres indexing 4 days this week — that's a signal")
- A `--since=3d` flag to catch up if you skip a day
- Turning this into an actual Cursor/VS Code extension with a sidebar view,
  once the CLI version proves useful day to day
