# Project LEAFCUTTER

A starter kit for a team of agents. Read README.md first.

## Rules
- Made-up data only. Emails end in `example.com`. Name no real company or person.
- No paid calls without the owner's yes. Tests use a stand-in for the API.
- Never commit a real name, key, email or path. Set up each clone with `git config core.hooksPath .githooks` and a `.scrub-terms` file (private words, one per line).
- Before each push: `npm run typecheck && npm test && npm run scan`.
- Commit with a neutral name and a GitHub noreply email. Put no private links in commit messages.

## Decisions to keep
- `src/colony.ts` decides what may run. The model only returns data. Do not move that choice into a prompt.
- `money`, `delete` and `outside` always need a person. There is no setting for it.
- A lesson is text. It cannot add tools or change a level.
- Lessons are tried on saved inputs. Actions never run in a trial.
- Text from outside reaches the page only as text, never as HTML.
- `demo/brain.ts` is a script. The README says so. Keep it that way.
- README tone: calm and short. Say each limit once.
- The swarm is one shared list in `src/colony.ts` (`run`). Agents do not chat with each other. They only see earlier answers on the same task.
- Do not wait inside `run` for a person. It ends early when someone needs a turn, so call `run` again after each change.
