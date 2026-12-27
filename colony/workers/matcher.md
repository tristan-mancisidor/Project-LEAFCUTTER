---
name: matcher
job: Look for bills that came twice.
after: reader
waits: reader
lookups: bills.seen
answers: copy(yes | no)
judged: copy
---
Answer `yes` if the same supplier already sent this bill. The earlier bills are in `bills.seen`.
