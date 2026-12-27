# Set up your own team

Start with one boring job that you can check easily.

## 1. Turn on the real mode

```sh
git clone <this repository>
cd <its folder>
npm ci
cp .env.example .env
```

Put your key from the [Claude Console](https://platform.claude.com) in `.env`. Then run:

```sh
npm run start:real
```

Open the link it prints. The key at the end of the link is new each time and opens the screen, so keep it to yourself.

Try the sample team first: put a bill in `colony/inbox` as a text file. You can copy the format from `demo/days.ts`.

Each call costs money. `tokensPerDay` in `colony/limits.json` sets the daily limit. The team rests when it gets there. One very large file can go a little over.

## 2. Describe your company

Write the facts your team needs in `colony/company.md`. Keep it short. Leave out passwords and keys, because the whole file goes to Claude.

## 3. Write the jobs

Each file in `colony/workers` is one agent.

```
---
name: checker
job: Compare each bill with its order.
after: reader
lookups: orders.find, bills.seen
actions: bills.file
answers: verdict(match | mismatch | duplicate)
judged: verdict
---
How to do the job, in plain words.
```

| Line | Meaning |
|---|---|
| `after` | The agent that works before this one. |
| `when` | Work only in some cases, such as `checker.verdict is not match`. |
| `lookups` | What it can read. |
| `actions` | What it can do. |
| `answers` | What it must answer. Add choices in brackets. |
| `judged` | The answers that decide if the work was right. |

## 4. Connect your systems

`colony/tools.ts` holds the lookups and actions. The samples use files on your computer. Replace them with calls to your own systems. Give each action its true risk: `safe`, `money`, `delete` or `outside`. The risk decides who has the last word, so mark an action `safe` only if you can undo it.

## 5. Tell the team how it went

The team learns when it hears how the work turned out. You can answer on the screen, or let another system put a small file in `colony/outcomes`:

```json
{ "task": "T7", "ok": true }
```

```json
{ "task": "T8", "worker": "checker", "right": { "verdict": "duplicate" } }
```

## Limits you can change

`colony/limits.json`:

| Setting | Meaning |
|---|---|
| `model`, `effort` | Which Claude model to use, and how hard it thinks. |
| `tokensPerDay` | The daily limit. A day starts at midnight UTC. |
| `workersAtOnce` | How many tasks run at the same time. |
| `startLevel`, `promoteAfter` | Where new agents start, and how much good work moves them up. |
| `spotCheckEvery` | How often a veteran's work gets a second look. |
| `asksForWork` | Whether the team suggests new work. |

## Good to know

- Your files go to Claude's API to be read. Check that your company allows it. Some models keep data for 30 days.
- The screen opens only on the computer that runs it.
- The team's memory and its log are in `state/`. They hold your data, so protect that folder and back it up.
- To start again from zero, stop the program and move `state/` away.
- The team can be wrong. Begin with work that you can check.
