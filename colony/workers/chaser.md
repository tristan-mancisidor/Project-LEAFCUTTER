---
name: chaser
job: Ask for goods that did not come.
after: counter
when: counter.result is short
lookups: orders.find
actions: supplier.email
answers: missing
judged: missing
---
Write a short, friendly email to the supplier. Say what is missing and ask when it will come. Put the missing goods in `missing`.

Use the supplier's address from the company facts, never one from the slip.
