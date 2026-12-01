import { expect, test } from "bun:test"
import { parseCsv, readCsv } from "./csv"

test("plain, quoted, doubled quotes, embedded commas and line breaks", () => {
    const text = 'a,b,c\n1,"x, y","say ""hi"""\n2,"line\nbreak",\r\n3,,\n'
    expect(parseCsv(text)).toEqual([
        ["a", "b", "c"],
        ["1", "x, y", 'say "hi"'],
        ["2", "line\nbreak", ""],
        ["3", "", ""],
    ])
})

test("no final line break, a byte order mark, empty last field", () => {
    expect(parseCsv("﻿a,b\n1,")).toEqual([["a", "b"], ["1", ""]])
})

test("readCsv keys rows by the header and rejects a ragged row", () => {
    expect(readCsv("a,b\n1,2\n")).toEqual([{ a: "1", b: "2" }])
    expect(() => readCsv("a,b\n1\n")).toThrow("row 2")
})
