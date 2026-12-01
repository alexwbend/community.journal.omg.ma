// Renders Akoma Ntoso XML to HTML with html.xsl, for display with <la-akoma-ntoso> (@lawsafrica/law-widgets).
//
// The stylesheet runs on libxslt through its xsltproc CLI, the processor lxml (and so Laws.Africa's Cobalt)
// uses, rather than in the browser, where XSLT support is being removed. Requires xsltproc on the host.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const STYLESHEET = fileURLToPath(new URL("./html.xsl", import.meta.url));

export default function render(xml: string, options: { lang?: string; dir?: "rtl" | "ltr" } = {}): Promise<string> {
    const parameters = Object.entries({ lang: options.lang ?? "ar", dir: options.dir ?? "rtl" }).flatMap(([name, value]) => [
        "--stringparam",
        name,
        value,
    ]);
    return new Promise((resolve, reject) => {
        // `-` reads the document from stdin.
        const process = spawn("xsltproc", ["--nonet", ...parameters, STYLESHEET, "-"]);
        const output: Buffer[] = [];
        const errors: Buffer[] = [];
        process.stdout.on("data", (chunk: Buffer) => output.push(chunk));
        process.stderr.on("data", (chunk: Buffer) => errors.push(chunk));
        process.on("error", (error) => reject(new Error(`xsltproc could not be run: ${error.message}`)));
        process.on("close", (code) => {
            if (code === 0) resolve(Buffer.concat(output).toString("utf8"));
            else reject(new Error(`xsltproc failed (${code}): ${Buffer.concat(errors).toString("utf8").trim()}`));
        });
        process.stdin.end(xml);
    });
}
