# Project LEAFCUTTER

**A swarm of AI agents that takes on repetitive work, and gets better at it by learning from its own mistakes.**

Every organization has work that is boring, constant and easy to get wrong: matching bills to orders, sorting requests, chasing missing details. LEAFCUTTER is a free starter kit for handing that work to a swarm of agents. You describe the jobs in plain words. The agents share the work, share what they learn, and ask for more when they run out.

## What it does for you

- **Clears routine work.** Files go in, and each agent does its part and passes the work on.
- **Makes fewer repeat mistakes.** When something goes wrong, the team writes a lesson and tests it before anyone uses it.
- **Needs less of your time as it goes.** Agents check in often at first, and less as their work holds up.
- **Shows its work.** Every step is in a log, so you can see what happened and why.

## Who it is for

- **Companies.** One IT person can set it up. Start with one job, then add more.
- **Nonprofits, schools and small groups.** Give the paperwork to the team and keep people on the work that needs people.
- **Individuals.** It runs on one computer. Use it for your own bills, forms or freelance paperwork.

![The sample swarm at work. Nine kinds of agent share 36 documents, and several copies of the matcher and the pricer are busy at once.](docs/screen.png)

## Try it

You need [Node](https://nodejs.org) 22.18 or newer. The demo is free and needs no account.

```sh
npm start
```

Open the link it prints. Nine kinds of agent start work at a made-up garden shop. Over three days, 120 documents land in the inbox. A document is a small text file, and there are three kinds:

- a **bill** from a supplier
- a **delivery slip** that lists what came in a box
- a **question** from a customer

For your own work, a document can be any text file that needs work.

For the same week in the terminal, run `npm run demo`.

## How it works

```mermaid
flowchart LR
  I[Inbox] --> S[Sorter]
  S -->|bill| R[Reader]
  R --> P[Pricer] --> C[Checker]
  R --> M[Matcher] --> C
  C -->|not right| W[Writer]
  S -->|delivery| N[Counter] -->|short| H[Chaser]
  S -->|question| A[Helper]
```

- **One shared list.** Every free agent takes the next job that is ready. Many kinds of agent, and many copies of one, work at the same time.
- **A job is a file.** Each agent is one page of plain text in [`colony/workers`](colony/workers). Add a page to add an agent. The page says whose answers it needs, and the swarm finds the order by itself.
- **Mistakes become lessons.** The team writes a lesson, tries it on past work, and keeps it only if nothing gets worse. Every copy has it at once.
- **Trust is earned.** A new agent does a few jobs and waits for a look. Good work earns it more room.
- **They ask for more.** When the inbox is empty, the team suggests what to do next.

In the sample week, the work grows from 24 documents a day to 60. The questions for a person go from 9 to 4.

## Use it for your own work

[SETUP.md](SETUP.md) takes you from the demo to your own team. The real mode uses [Claude](https://platform.claude.com) and your own API key. It has been tested against a stand-in for the API, but not yet with the real one, so start small and check the first results.

## Built on

- One runtime dependency, the Claude SDK. The rest is about a thousand lines of code that you can read in one sitting.
- Agents only have the tools on their own list. Money, deletions and messages to other people go through a person.
- A daily token limit, a stop button and a log of every step.

The demo uses a script in place of the model, so it is always the same. The company, the bills and the people in it are made up.

The name comes from leafcutter ants, which share the work and [learn from their mistakes](https://pmc.ncbi.nlm.nih.gov/articles/PMC5342182) too.

## License

[MIT](LICENSE). Claude, made by Anthropic, helped to write this project.
