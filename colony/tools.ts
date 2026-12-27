/**
 * What the workers can look up and do. This is the place to connect your own systems.
 *
 * A lookup only reads. An action changes something and has a risk:
 *   safe      a trusted worker does it alone
 *   money, delete, outside      a person says yes each time, at every level
 *
 * These samples only read and write files on this computer. No email is sent.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { said, type Answers, type Task, type Tools } from '../src/types.ts'

type Order = { order_no: string; supplier: string; items: string; total: string }
const orders = JSON.parse(readFileSync(new URL('./data/orders.json', import.meta.url), 'utf8')) as Order[]
const reader = (t: Task) => t.steps.reader && said(t.steps.reader)
/** The order number that the reader found, or the one on a delivery slip. */
const orderNo = (t: Task) => reader(t)?.order_no ?? /^order: *(\w+)/im.exec(t.text)?.[1]
const save = (dir: string, file: string, row: Answers) => appendFileSync(join(dir, file), JSON.stringify(row) + '\n', { mode: 0o600 })
/** A name stands in only for the exact address. Any other address is shown as it is. */
const SUPPLIERS = new Map([['bills@mossbank.example.com', 'Mossbank Pots'], ['accounts@quillwort.example.com', 'Quillwort Seeds'], ['office@tansy.example.com', 'Tansy Tools']])

export const tools: Tools = {
  lookups: {
    'orders.find': {
      about: 'The order that this document names.',
      run: ({ task }) => orders.find((o) => o.order_no === orderNo(task)) ?? null,
    },
    'bills.seen': {
      about: 'Bills that came in before this one.',
      run: ({ task, tasks }) => tasks.filter((t) => t.seq < task.seq).map(reader).filter((r) => !!r)
        .map(({ supplier, bill_no }) => ({ supplier, bill_no })),
    },
    'orders.open': {
      about: 'Orders that have no bill yet.',
      run: ({ tasks }) => {
        const billed = new Set(tasks.map((t) => reader(t)?.order_no))
        return orders.filter((o) => !billed.has(o.order_no))
      },
    },
  },
  actions: {
    'bills.file': {
      about: 'File this bill as checked.', risk: 'safe', args: { bill_no: 'the bill number' },
      ask: () => 'File this bill?',
      run: (args, { dir, task }) => save(dir, 'filed-bills.jsonl', { ...args, task: task.id }),
    },
    'stock.add': {
      about: 'Add goods to the stock list.', risk: 'safe', args: { items: 'what came, with the number of each' },
      ask: ({ items }) => `Add ${items} to the stock?`,
      run: (args, { dir, task }) => save(dir, 'stock.jsonl', { ...args, task: task.id }),
    },
    'replies.draft': {
      about: 'Save a draft answer to a customer. It is not sent.', risk: 'safe', args: { text: 'the answer' },
      ask: () => 'Save this draft?',
      run: (args, { dir, task }) => save(dir, 'drafts.jsonl', { ...args, task: task.id }),
    },
    'notes.save': {
      about: 'Save a note for the office.', risk: 'safe', args: { text: 'the note' },
      ask: () => 'Save this note?',
      run: (args, { dir, task }) => save(dir, 'notes.jsonl', { ...args, task: task.id }),
    },
    'supplier.email': {
      about: 'Write to a supplier.', risk: 'outside', args: { to: 'the address', subject: 'the subject', text: 'the email' },
      ask: ({ to }) => `Email ${SUPPLIERS.get(to!) ?? to}?`,
      run: (args, { dir, task }) => save(dir, 'outbox.jsonl', { ...args, task: task.id }),
    },
    'payments.send': {
      about: 'Pay a supplier.', risk: 'money', args: { to: 'the supplier', amount: 'the amount' },
      ask: ({ to, amount }) => `Pay ${to} $${amount}?`,
      run: () => { throw new Error('This sample cannot pay anyone.') },
    },
  },
}
