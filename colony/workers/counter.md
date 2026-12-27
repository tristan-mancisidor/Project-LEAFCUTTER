---
name: counter
job: Check what came in and add it to the stock.
after: sorter
when: sorter.kind is delivery
lookups: orders.find
actions: stock.add
answers: result(complete | short)
judged: result
---
Compare the slip with the order in `orders.find`.

- `complete`: everything on the order came.
- `short`: something is missing, or there is no order.

Add what came to the stock in both cases.
