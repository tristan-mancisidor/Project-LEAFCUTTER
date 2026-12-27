---
name: reader
job: Pull the facts from each bill.
after: sorter
when: sorter.kind is bill
answers: supplier, bill_no, order_no, total, delivery
judged: bill_no, order_no, total
---
Copy each fact as it is written on the bill.

- `total` and `delivery` are numbers with two decimals and no currency sign, such as `48.00`.
- If the bill shows no delivery fee, `delivery` is `0.00`.
- If a fact is not there, answer `missing`. Do not guess.
