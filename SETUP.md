# Set up your own team

Start with one boring job that you can check easily.

## 1. Turn on the real mode

```sh
git clone <this repository>
cd <its folder>
npm ci --ignore-scripts
cp .env.example .env
```

Put your key from the [Claude Console](https://platform.claude.com) in `.env`. Then run:

```sh
npm run start:real
```

Open the link it prints. The key at the end of the link is new each time and opens the screen, so keep it to yourself.

Try the sample team first: put a bill, a delivery slip or a question in `colony/inbox` as a text file. You can copy the format from `demo/days.ts`.

Each call costs money, and a bill in the sample takes five calls or more. `tokensPerDay` in `colony/limits.json` sets the daily limit. The team rests when it gets there. Large files can go a little over, so set a spend limit in the Claude Console too.

## 2. Describe your organization

Write the facts your team needs in `colony/company.md`. For your own use, write about your household or your business instead. Keep it short. Leave out passwords and keys, because the whole file goes to Claude.

## 3. Write the jobs

Each file in `colony/workers` is one agent.

```
---
name: checker
job: Decide if each bill is right.
after: pricer, matcher
lookups: orders.find
actions: bills.file
answers: verdict(match | mismatch | duplicate)
judged: verdict
---
How to do the job, in plain words.
```

| Line | Meaning |
|---|---|
| `after` | The agents whose answers it needs. It starts when all of them are ready. |
| `waits` | Start only when this agent is done with every earlier task. Use it for work that compares tasks. |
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
| `agentsAtOnce` | How many agents work at the same time, all kinds together. |
| `startLevel`, `promoteAfter` | Where new agents start, and how much good work moves them up. A new agent also stops at this many open questions. |
| `spotCheckEvery` | How often a veteran's work gets a second look. |
| `asksForWork` | Whether the team suggests new work. |

## Good to know

- Your files go to Claude's API to be read. If it is not your own data, check that you are allowed to send it. Some models keep data for 30 days.
- Files in `colony/inbox` and `colony/outcomes` steer the team. Let only people and systems you trust write there.
- A file can try to trick the team into a wrong answer. Such a file cannot give an agent new tools or skip a person's yes. Read new lessons now and then, and undo any that look odd.
- The screen opens only on the computer that runs it.
- The team's memory and its log are in `state/`. They hold your data, so protect that folder and back it up. The log shows if a line was changed, but not if lines were cut from the end.
- To start again from zero, stop the program and move `state/` away.
- The team can be wrong. Begin with work that you can check.
