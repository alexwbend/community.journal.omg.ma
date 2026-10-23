import Markleft from '../parser/markleft2.ts'

const m = new Markleft('https://www.sgg.gov.ma/BO/AR/3111/2026/BO_7486_Ar.pdf')
const frags = await m.parse()

for (const pg of [5, 6, 7, 8, 9, 10]) {
  const lines = m.lines.filter(l => l.page === pg)
  const horiz = lines.filter(l => Math.abs(l.y2 - l.y1) < 2)
  const vert  = lines.filter(l => Math.abs(l.x2 - l.x1) < 2)
  console.log(`\nPage ${pg}: ${lines.length} lines  ${horiz.length} horiz  ${vert.length} vert`)

  const hYs = [...new Set(horiz.map(l => Math.round(l.y1)))].sort((a,b) => b-a)
  const vXs = [...new Set(vert.map(l => Math.round(l.x1)))].sort((a,b) => a-b)
  console.log(`  H Y values: ${hYs.join(', ')}`)
  console.log(`  V X values: ${vXs.join(', ')}`)

  for (const l of horiz.slice(0, 6)) {
    const x1 = Math.min(l.x1, l.x2), x2 = Math.max(l.x1, l.x2)
    console.log(`  h: y=${l.y1.toFixed(1)}  x=[${x1.toFixed(1)}..${x2.toFixed(1)}]  len=${(x2-x1).toFixed(1)}`)
  }
  for (const l of vert.slice(0, 6)) {
    const y1 = Math.min(l.y1, l.y2), y2 = Math.max(l.y1, l.y2)
    console.log(`  v: x=${l.x1.toFixed(1)}  y=[${y1.toFixed(1)}..${y2.toFixed(1)}]  len=${(y2-y1).toFixed(1)}`)
  }
}
