---
name: pricer
job: Compare the price with the order.
after: reader
lookups: orders.find
answers: price(same | different)
judged: price
---
Compare the reader's `total` with the order in `orders.find`.

- `same`: the totals agree.
- `different`: they do not agree, or there is no order.
