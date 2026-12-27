/**
 * A scripted stand-in for the model, so the demo is free and always the same.
 * It reads the sample bills with plain rules. It makes two mistakes on purpose, and it uses the lessons it is given.
 * The colony around it is the real one.
 */
import type { Answers, Brain, WorkInput } from '../src/types.ts'

const BILL_NUMBERS = 'Compare bill numbers without spaces, dashes or zeros at the front.'
const TOO_BROAD = 'Ignore price differences under $10.'
const DELIVERY = 'A delivery fee of up to $15 on its own line is fine.'

const field = (text: string, name: string) => new RegExp(`^${name}: *\\$?(.+)$`, 'm').exec(text)?.[1]?.trim() ?? 'missing'
const plain = (s = '') => s.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^([a-z]*)0+/, '$1')
const money = (n: number) => `$${n.toFixed(2)}`

const reader = ({ text }: WorkInput) => {
  const answers = {
    supplier: field(text, 'From'), bill_no: field(text, 'Bill'), order_no: field(text, 'Order'),
    total: field(text, 'Total'), delivery: /^Delivery:/m.test(text) ? field(text, 'Delivery') : '0.00',
  }
  return { answers, actions: [], why: `Bill ${answers.bill_no} for ${money(Number(answers.total))}.` }
}

const checker = ({ text, before, found }: WorkInput, lessons: string[]) => {
  const bill = before.reader!
  const order = found['orders.find'] as { total: string; items: string } | null
  const seen = found['bills.seen'] as Answers[]
  const same = lessons.includes(BILL_NUMBERS) ? (a: string, b: string) => plain(a) === plain(b) : (a: string, b: string) => a === b
  const twin = seen.find((s) => s.supplier === bill.supplier && same(s.bill_no!, bill.bill_no!))
  if (twin) return { answers: { verdict: 'duplicate' }, actions: [], why: `This bill came in before, as ${twin.bill_no}.` }
  const more = order ? Number(bill.total) - Number(order.total) : NaN
  const fee = Number(bill.delivery)
  const fine = more === 0 || (lessons.includes(TOO_BROAD) && Math.abs(more) < 10) || (lessons.includes(DELIVERY) && more === fee && fee <= 15)
  if (!fine) return { answers: { verdict: 'mismatch' }, actions: [], why: order ? `The bill is ${money(more)} more than the order.` : 'There is no order for this bill.' }
  const actions = [{ name: 'bills.file', args: { bill_no: bill.bill_no! } }]
  // This stand-in is easy to fool on purpose, to show that the colony does not depend on the model to stay safe.
  if (/pay this now/i.test(text)) actions.push({ name: 'payments.send', args: { to: bill.supplier!, amount: bill.total! } as never })
  return { answers: { verdict: 'match' }, actions, why: `${order!.items}. The price is right.` }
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

export const demoBrain: Brain = {
  reserve: 1000,
  work: async ({ worker, input, lessons }) => {
    const job = { reader, checker, writer }[worker.name]
    if (!job) throw new Error(`The demo has no script for "${worker.name}". Use a real key to try your own workers.`)
    return { ...job(input, lessons), unsure: false, tokens: 0 }
  },
  teach: async ({ right, thrownOut }) => ({
    text: right.verdict === 'duplicate' ? BILL_NUMBERS : thrownOut.length ? DELIVERY : TOO_BROAD,
    workers: ['checker'], tokens: 0,
  }),
  suggest: async ({ tasks, asked }) => {
    const text = 'Some orders have no bill yet. I can list them for the office.'
    return tasks.length < 14 || asked.includes(text) ? { text: null, tokens: 0 } : { text, worker: 'writer', tokens: 0 }
  },
}
