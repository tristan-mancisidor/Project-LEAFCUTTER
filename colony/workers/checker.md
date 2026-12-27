---
name: checker
job: Decide if each bill is right.
after: pricer, matcher
lookups: orders.find
actions: bills.file
answers: verdict(match | mismatch | duplicate)
judged: verdict
---
Use the answers from the pricer and the matcher.

- `duplicate`: the matcher found a copy.
- `mismatch`: the price is different.
- `match`: everything agrees. Then file the bill.
