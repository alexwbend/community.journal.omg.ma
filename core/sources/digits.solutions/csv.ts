// A CSV parser for digits.solutions' files (RFC 4180): fields may be quoted and then hold commas,
// doubled quotes and line breaks; rows end with LF or CRLF; a leading byte order mark is dropped.

// The rows of `text` as arrays of fields. A final line break does not start an empty row.
export function parseCsv(text: string): string[][] {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
    const rows: string[][] = []
    let row: string[] = []
    let i = 0
    const n = text.length
    while (i < n) {
        let field: string
        if (text.charCodeAt(i) === 34) {
            // Quoted: up to the closing quote, `""` standing for one.
            field = ""
            i++
            for (;;) {
                const quote = text.indexOf('"', i)
                if (quote < 0) throw new Error(`csv: unterminated quote at row ${rows.length + 1}`)
                field += text.slice(i, quote)
                if (text.charCodeAt(quote + 1) === 34) {
                    field += '"'
                    i = quote + 2
                } else {
                    i = quote + 1
                    break
                }
            }
            // Anything between the closing quote and the delimiter is kept as written.
            let end = i
            while (end < n && text[end] !== "," && text[end] !== "\n" && text[end] !== "\r") end++
            field += text.slice(i, end)
            i = end
        } else {
            let end = i
            while (end < n && text[end] !== "," && text[end] !== "\n" && text[end] !== "\r") end++
            field = text.slice(i, end)
            i = end
        }
        row.push(field)
        const next = text[i]
        if (next === ",") {
            i++
            if (i === n) row.push("")
        } else {
            if (next === "\r" && text[i + 1] === "\n") i++
            i++
            rows.push(row)
            row = []
        }
    }
    if (row.length > 0) rows.push(row)
    return rows
}

// The rows as objects keyed by the header row. A row of a different width is an error.
export function readCsv(text: string): Record<string, string>[] {
    const [header, ...rows] = parseCsv(text)
    if (!header) return []
    return rows.map((row, i) => {
        if (row.length !== header.length) throw new Error(`csv: row ${i + 2} has ${row.length} fields, the header ${header.length}`)
        return Object.fromEntries(header.map((name, j) => [name, row[j]!]))
    })
}
