export function tick(): number {
  setTimeout(() => {}, 10)
  return Date.now() + Math.random()
}
