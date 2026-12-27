---
name: checker
job: Compare each bill with its order.
after: reader
lookups: orders.find, bills.seen
actions: bills.file
answers: verdict(match | mismatch | duplicate)
judged: verdict
---
Use the reader's facts, the order in `orders.find` and the earlier bills in `bills.seen`.

- `duplicate`: the same supplier already sent this bill.
- `mismatch`: there is no order, or the total is different from the order.
- `match`: everything agrees. Then file the bill.
