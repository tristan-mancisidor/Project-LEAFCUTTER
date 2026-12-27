# Project LEAFCUTTER

**A small colony of AI agents that shares the work and learns from its mistakes.**

Leafcutter ants run farms with no one in charge. Each ant has a job. When a leaf turns out to be bad for the garden, the ants learn from [the colony's waste pile](https://pmc.ncbi.nlm.nih.gov/articles/PMC5342182) and stop bringing it home.

This is a starter kit for a team of agents that works the same way. Give each agent a job, point the team at your work, and let it get better at it.

![One question from the team: Email Quillwort Seeds? A line of ants walks above it.](docs/screen.png)

## Try it

You need [Node](https://nodejs.org) 22.18 or newer. The demo is free and needs no account.

```sh
npm start
```

Open the link it prints. A new team starts work at a made-up garden shop, and you see its first three days. For the same week in the terminal, run `npm run demo`.

## How it works

```mermaid
flowchart LR
  I[Inbox] --> R[Reader] --> C[Checker] --> W[Writer]
  C --> D[Done]
  W --> D
  D -->|a mistake| P[Waste pile]
  P --> L[New lesson]
  L -->|try it on past work| T{Better?}
  T -->|yes| B[Lesson book]
  T -->|no| P
  B --> R & C & W
```

- **A job is a file.** Each agent is one page of plain text in [`colony/workers`](colony/workers). Add a page and the team grows.
- **Mistakes become lessons.** The team writes a lesson, tries it on past work, and keeps it only if nothing gets worse. Every agent that needs the lesson gets it.
- **Trust is earned.** New agents check in often. Good work earns them more room.
- **They ask for more.** When the inbox is empty, the team suggests what to do next.

## Use it for your own work

[SETUP.md](SETUP.md) takes you from the demo to your own team. The real mode uses [Claude](https://platform.claude.com) and your own API key.

## Built on

- One runtime dependency, the Claude SDK. The rest is about a thousand lines you can read in one sitting.
- Agents only have the tools on their own list. Money, deletions and messages that leave the company go through a person.
- A daily token limit, a stop button and a log of every step.

The demo uses a script in place of the model, so it is always the same. The company, the bills and the people in it are made up.

## License

[MIT](LICENSE). Claude, made by Anthropic, helped to write this project.
