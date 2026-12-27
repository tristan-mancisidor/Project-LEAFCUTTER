/** A line of ants. They walk out empty and come home with a leaf. */
export function trail(canvas) {
  const ctx = canvas.getContext('2d')
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const ants = Array.from({ length: 34 }, (_, i) => ({ at: i / 34, off: Math.sin(i * 12.9) * 5, size: .85 + (i * 7 % 5) / 12 }))
  let width = 0, speed = 1, rest = 1, last = 0
  const css = (name) => { const d = document.createElement('i'); d.style.color = `var(${name})`; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c }
  let color
  const look = () => {
    const r = devicePixelRatio || 1
    width = canvas.clientWidth
    canvas.width = width * r; canvas.height = 110 * r
    ctx.setTransform(r, 0, 0, r, 0, 0)
    color = { ant: css('--ant'), leaf: css('--leaf') }
    if (still.matches) paint(0)
  }
  const path = (x) => 56 + Math.sin(x / 170) * 17 + Math.sin(x / 61) * 5

  function ant(a, t) {
    const home = a.at > .5
    const x = (home ? 2 - a.at * 2 : a.at * 2) * (width + 80) - 40
    const y = path(x) + (home ? 11 : -11) + a.off
    const turn = Math.atan2(path(x + 2) - path(x - 2), 4) + (home ? Math.PI : 0)
    ctx.save()
    ctx.translate(x, y); ctx.rotate(turn); ctx.scale(a.size, a.size)
    ctx.strokeStyle = ctx.fillStyle = color.ant
    ctx.lineWidth = .9
    const step = Math.sin(t / 55 + a.at * 900) * 1.8
    ctx.beginPath()
    for (const [i, lx] of [-1.5, .5, 2.5].entries()) for (const side of [-1, 1]) {
      const s = (i % 2 ? step : -step) * side
      ctx.moveTo(lx, 0); ctx.lineTo(lx + s + (i - 1) * 1.5, side * 5)
    }
    ctx.moveTo(6, 0); ctx.lineTo(9.5, -2.6); ctx.moveTo(6, 0); ctx.lineTo(9.5, 2.6)
    ctx.stroke()
    for (const [cx, rx, ry] of [[-4.4, 3.2, 2.2], [.6, 2, 1.3], [4.8, 2, 1.8]]) { ctx.beginPath(); ctx.ellipse(cx, 0, rx, ry, 0, 0, 7); ctx.fill() }
    if (home) {
      ctx.fillStyle = color.leaf
      ctx.beginPath(); ctx.moveTo(4, 0); ctx.quadraticCurveTo(3, -11, 13, -12); ctx.quadraticCurveTo(17, -3, 4, 0); ctx.fill()
    }
    ctx.restore()
  }
  function paint(t) { ctx.clearRect(0, 0, width, 110); for (const a of ants) ant(a, t) }
  function frame(t) {
    const gone = Math.min(t - last, 50); last = t
    speed += (rest - speed) * .012
    for (const a of ants) a.at = (a.at + gone * .000014 * speed) % 1
    if (!still.matches) paint(t)
    requestAnimationFrame(frame)
  }
  addEventListener('resize', look)
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', look)
  look()
  requestAnimationFrame(frame)
  return { hurry: () => { speed = 5 }, /** The more agents work, the faster the line moves. */ crowd: (n) => { rest = 1 + n / 3 } }
}
