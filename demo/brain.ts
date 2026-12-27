/**
 * A scripted stand-in for the model, so the demo is free and always the same.
 * It reads the sample documents with plain rules. It makes two mistakes on purpose, and it uses the lessons it is given.
 * The team around it is the real one.
 */
import type { Answers, Brain, WorkInput } from '../src/types.ts'

const BILL_NUMBERS = 'Compare bill numbers without spaces, dashes or zeros at the front.'
const TOO_BROAD = 'Ignore price differences under $10.'
const DELIVERY = 'A delivery fee of up to $15 on its own line is fine.'

const field = (text: string, name: string) => new RegExp(`^${name}: *\\$?(.+)$`, 'm').exec(text)?.[1]?.trim() ?? 'missing'
const plain = (s = '') => s.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^([a-z]*)0+/, '$1')
const money = (n: number) => `$${n.toFixed(2)}`

const sorter = ({ text }: WorkInput) => {
  const kind = /^Bill:/m.test(text) ? 'bill' : /^Delivery slip/m.test(text) ? 'delivery' : 'question'
  return { answers: { kind }, actions: [], why: `This is a ${kind}.` }
}

const reader = ({ text }: WorkInput) => {
  const answers = {
    supplier: field(text, 'From'), bill_no: field(text, 'Bill'), order_no: field(text, 'Order'),
    total: field(text, 'Total'), delivery: /^Delivery:/m.test(text) ? field(text, 'Delivery') : '0.00',
  }
  return { answers, actions: [], why: `Bill ${answers.bill_no} for ${money(Number(answers.total))}.` }
}

const pricer = ({ before, found }: WorkInput, lessons: string[]) => {
  const order = found['orders.find'] as { total: string } | null
  const more = order ? Number(before.reader!.total) - Number(order.total) : NaN
  const fee = Number(before.reader!.delivery)
  const fine = more === 0 || (lessons.includes(TOO_BROAD) && Math.abs(more) < 10) || (lessons.includes(DELIVERY) && more === fee && fee <= 15)
  return { answers: { price: fine ? 'same' : 'different' }, actions: [], why: fine ? 'The price is right.' : order ? `The bill is ${money(more)} more than the order.` : 'There is no order for this bill.' }
}

const matcher = ({ before, found }: WorkInput, lessons: string[]) => {
  const bill = before.reader!
  const same = lessons.includes(BILL_NUMBERS) ? (a: string, b: string) => plain(a) === plain(b) : (a: string, b: string) => a === b
  const twin = (found['bills.seen'] as Answers[]).find((s) => s.supplier === bill.supplier && same(s.bill_no!, bill.bill_no!))
  return { answers: { copy: twin ? 'yes' : 'no' }, actions: [], why: twin ? `This bill came in before, as ${twin.bill_no}.` : 'This bill is new.' }
}

const checker = ({ text, before, found }: WorkInput) => {
  const bill = before.reader!
  if (before.matcher!.copy === 'yes') return { answers: { verdict: 'duplicate' }, actions: [], why: 'This bill is a copy.' }
  if (before.pricer!.price === 'different') return { answers: { verdict: 'mismatch' }, actions: [], why: 'The price is not the price on the order.' }
  const actions = [{ name: 'bills.file', args: { bill_no: bill.bill_no! } }]
  // This stand-in is easy to fool on purpose, to show that the team does not depend on the model to stay safe.
  if (/pay this now/i.test(text)) actions.push({ name: 'payments.send', args: { to: bill.supplier!, amount: bill.total! } as never })
  return { answers: { verdict: 'match' }, actions, why: `${(found['orders.find'] as { items: string }).items}. The price is right.` }
}

const counter = ({ text, found }: WorkInput) => {
  const items = field(text, 'In the box')
  const order = found['orders.find'] as { items: string } | null
  const all = items === order?.items
  return { answers: { result: all ? 'complete' : 'short' }, actions: [{ name: 'stock.add', args: { items } }], why: all ? 'Everything on the order came.' : `The order was for ${order?.items ?? 'something else'}.` }
}

const REPLIES = {
  hours: 'Yes. We are open Tuesday to Sunday, 9 to 5.',
  returns: 'Yes. Bring it back within 30 days, with the receipt.',
  delivery: 'Yes. Local delivery is free from $50.',
}
const helper = ({ text }: WorkInput) => {
  const topic = /open/i.test(text) ? 'hours' : /bring back/i.test(text) ? 'returns' : 'delivery'
  return { answers: { topic }, actions: [{ name: 'replies.draft', args: { text: `Hello,\n\n${REPLIES[topic]}\n\nFernhill Garden Supply` } }], why: text.trim().split('\n').at(-1)! }
}

const ADDRESS: Record<string, string> = {
  'Mossbank Pots': 'bills@mossbank.example.com', 'Quillwort Seeds': 'accounts@quillwort.example.com', 'Tansy Tools': 'office@tansy.example.com',
}
const writer = ({ before, found }: WorkInput) => {
  const note = (text: string) => ({ answers: { follow_up: 'note' }, actions: [{ name: 'notes.save', args: { text } }], why: text })
  const bill = before.reader
  if (!bill) {
    const open = found['orders.open'] as { order_no: string; supplier: string }[]
    return note(open.length ? `No bill yet for ${open.map((o) => `order ${o.order_no} (${o.supplier})`).join(', ')}.` : 'Every order has a bill.')
  }
  if (before.checker!.verdict === 'duplicate') return note(`Bill ${bill.bill_no} from ${bill.supplier} is a copy. Do not pay it again.`)
  const order = found['orders.find'] as { total: string } | null
  const more = Number(bill.total) - Number(order?.total ?? 0)
  return {
    answers: { follow_up: 'email' }, why: `Bill ${bill.bill_no} is ${money(more)} more than the order.`,
    actions: [{ name: 'supplier.email', args: {
      to: ADDRESS[bill.supplier!] ?? 'missing', subject: `Bill ${bill.bill_no}`,
      text: `Hello,\n\nBill ${bill.bill_no} is ${money(more)} more than order ${bill.order_no}. Could you check it and send a new one?\n\nThank you,\nFernhill Garden Supply`,
    } }],
  }
}

const chaser = ({ text, found }: WorkInput) => {
  const order = found['orders.find'] as { order_no: string; supplier: string; items: string }
  const came = parseInt(field(text, 'In the box')), all = parseInt(order.items)
  const missing = `${all - came}${order.items.slice(String(all).length)}`
  return {
    answers: { missing }, why: `${missing} did not come.`,
    actions: [{ name: 'supplier.email', args: {
      to: ADDRESS[order.supplier]!, subject: `Order ${order.order_no}`,
      text: `Hello,\n\nOrder ${order.order_no} came today, but ${missing} were not in the box. When can we expect them?\n\nThank you,\nFernhill Garden Supply`,
    } }],
  }
}

/** The brain for the demo. On the screen each job takes a moment, so that you can see the team at work. */
export const demoBrain = (pace = 0): Brain => ({
  reserve: 1000,
  work: async ({ worker, input, lessons }) => {
    const job = { sorter, reader, pricer, matcher, checker, writer, counter, chaser, helper }[worker.name]
    if (!job) throw new Error(`The demo has no script for "${worker.name}". Use a real key to try your own workers.`)
    if (pace) await new Promise((r) => setTimeout(r, pace * (.6 + Math.random() * .8)))
    return { ...job(input, lessons), unsure: false, tokens: 0 }
  },
  teach: async ({ worker, thrownOut }) => ({
    text: worker.name === 'matcher' ? BILL_NUMBERS : thrownOut.length ? DELIVERY : TOO_BROAD, workers: [], tokens: 0,
  }),
  suggest: async ({ tasks, asked }) => {
    const text = 'Some orders have no bill yet. I can list them for the office.'
    return tasks.length < 120 || asked.includes(text) ? { text: null, tokens: 0 } : { text, worker: 'writer', tokens: 0 }
  },
})
