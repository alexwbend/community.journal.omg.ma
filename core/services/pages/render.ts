// A PDF page rendered for a vision model: 150 dpi, 16 levels of grey, as a PNG. The settings digits'
// vision_text.py chose: enough for the gazette's smallest print, and a small upload.
//
// pdf.js renders under Bun with @napi-rs/canvas (Skia, prebuilt for macOS and Linux glibc and musl,
// no system library needed), the canvas pdf.js's own Node support loads. The PNG is written here, in
// 4 bits per pixel of grey: @napi-rs/canvas only encodes RGBA, four times the size for the same image.
import { createCanvas } from "@napi-rs/canvas"
import { AnnotationMode, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs"
import { deflateSync } from "node:zlib"

export const DPI = 150
export const LEVELS = 16

export interface Rendered {
    png: Uint8Array
    width: number
    height: number
}

export async function render(page: PDFPageProxy, dpi = DPI): Promise<Rendered> {
    const viewport = page.getViewport({ scale: dpi / 72 })
    const width = Math.ceil(viewport.width)
    const height = Math.ceil(viewport.height)
    const canvas = createCanvas(width, height)
    const context = canvas.getContext("2d")
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, width, height)
    await page.render({
        canvas: canvas as any,
        canvasContext: context as any,
        viewport,
        background: "#ffffff",
        annotationMode: AnnotationMode.DISABLE,
    }).promise
    const { data } = context.getImageData(0, 0, width, height)
    return { png: greyPng(data, width, height), width, height }
}

// RGBA pixels → a 4-bit greyscale PNG. Grey is ITU-R 601 luma (as PIL's "L"), composited over white,
// then rounded to one of 16 evenly spaced levels.
export function greyPng(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Uint8Array {
    const stride = Math.ceil(width / 2) + 1 // a filter byte, then two pixels a byte
    const raw = new Uint8Array(stride * height)
    for (let y = 0; y < height; y++) {
        const row = y * stride // filter 0 (none)
        for (let x = 0; x < width; x++) {
            const at = (y * width + x) * 4
            const alpha = rgba[at + 3]! / 255
            const luma = 0.299 * rgba[at]! + 0.587 * rgba[at + 1]! + 0.114 * rgba[at + 2]!
            const grey = luma * alpha + 255 * (1 - alpha)
            const level = Math.round((grey / 255) * (LEVELS - 1))
            raw[row + 1 + (x >> 1)]! |= x & 1 ? level : level << 4
        }
    }
    const header = new Uint8Array(13)
    const view = new DataView(header.buffer)
    view.setUint32(0, width)
    view.setUint32(4, height)
    header.set([4, 0, 0, 0, 0], 8) // bit depth 4, colour type 0 (grey), deflate, filter 0, no interlace
    return concat([
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(raw, { level: 9 })),
        chunk("IEND", new Uint8Array()),
    ])
}

function chunk(type: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length)
    out.set(new TextEncoder().encode(type), 4)
    out.set(data, 8)
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
    return out
}

const CRC_TABLE = (() => {
    const table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        table[n] = c >>> 0
    }
    return table
})()

function crc32(data: Uint8Array): number {
    let crc = 0xffffffff
    for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
    return (crc ^ 0xffffffff) >>> 0
}

function concat(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}
