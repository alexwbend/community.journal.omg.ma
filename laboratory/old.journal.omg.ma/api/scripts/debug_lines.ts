import Markleft, { detectTables } from '../parser/markleft2.ts'

const m = new Markleft('https://www.sgg.gov.ma/BO/AR/3111/2026/BO_7486_Ar.pdf')
const frags = await m.parse()

console.log('Total rects:', m.rects.length)
console.log('Total lines:', m.lines.length)

const pages = [...new Set(m.lines.map(l => l.page))].sort((a,b)=>a-b)
console.log('Pages with lines:', pages)

for (const page of [5,6,7,8,9]) {
    const pageLines = m.lines.filter(l => l.page === page)
    const hLines = pageLines.filter(l => Math.abs(l.y2 - l.y1) < 3)
    const vLines = pageLines.filter(l => Math.abs(l.x2 - l.x1) < 3 && Math.abs(l.y2-l.y1) <= 120)
    console.log(`\nPage ${page}: ${pageLines.length} lines, ${hLines.length} H, ${vLines.length} V (filtered)`)
    
    // Show V line spans
    const vSpans: Record<number, {yMin:number,yMax:number}[]> = {}
    for (const l of vLines) {
        const x = Math.round((l.x1+l.x2)/2)
        const yMin = Math.min(l.y1,l.y2), yMax = Math.max(l.y1,l.y2)
        const span = yMax - yMin
        ;(vSpans[x] = vSpans[x] || []).push({yMin,yMax})
        console.log(`  V: x=${x.toFixed(1)} span=${span.toFixed(1)} [${yMin.toFixed(1)}..${yMax.toFixed(1)}]`)
    }
    // Show H line spans
    for (const l of hLines) {
        const y = (l.y1+l.y2)/2
        const span = Math.abs(l.x2-l.x1)
        console.log(`  H: y=${y.toFixed(1)} x=[${Math.min(l.x1,l.x2).toFixed(1)}..${Math.max(l.x1,l.x2).toFixed(1)}] span=${span.toFixed(1)}`)
    }
}

const tables = detectTables(m.rects, m.lines, frags)
console.log('\nTotal tables detected:', tables.length)
for (const t of tables) {
    console.log(`  Page ${t.page}: ${t.rows}×${t.cols} (${t.cells.length} cells)`)
}
