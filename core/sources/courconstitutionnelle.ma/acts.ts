// The acts a decision judges, read out of its document: the mention kept as the ruling made it
// (kind and number as cited, the words around it), and the work's identity as the citation
// graph's naming convention reads it — the same (doctype, number) the refs pass
// (enrichers/refs.ts) resolves acts by — so a later resolution can walk these links to the
// corpus' own acts. Pure: the extractor never touches the database, and its reading of a
// document is testable on its own, the way services/akn/refs is.
//
// What it looks for, over the three institutional eras the rulings were written in: the act
// under review is named in the opening recital — the referral — which every era opens with,
// each in its own formula:
//
//   cour    (2017–, instance 4): بعد اطلاعها على القانون التنظيمي رقم 026.26، … المحال إليها
//   conseil (1994–2017, 3): بعد اطلاعه على القانون التنظيمي رقم 21.16، … المحال على المجلس
//   chambre (1963–1994, 2): يحيل بمقتضاها على الغرفة الدستورية نص قانون تنظيمي رقم 93-29
//
// The referral sits before the grounds ("وبناء على الدستور…", or era two's "نظرا للظهير
// الشريف…" recitals) and before the reasoning ("حيث إن…"), so the scan window is the head of the
// ruling, cut at whichever comes first. Only laws are captured (a قانون or قانون تنظيمي): the
// court reviews laws and refers to the dahirs it bases itself on, so a dahir mention inside the
// window is never the act judged — dahir cites inside the referral (بمثابة قانون رقم 1.77.216)
// ride the same excused phrase their amendment, too. A mention whose citation phrase carries the
// amendment of an earlier act (بتغيير وتتميم…رقم) is that amended act, not the judged one.

export interface ActLink {
    kind: string // "loi organique" | "loi": the corpus' index vocabulary (services/index/types.ts)
    number: string // exactly as the ruling cites it: "026.26", "93-29"
    mention: string // the ruling's words around the citation, as stored, for review
    targetDoctype: string // the FRBR naming convention's act type: "loi"
    targetNumber: string // the work's number as the convention writes it: "26-26", "29-93"
}

// A law the referral names: the kind word(s), optionally ال, with التنظيمي marking an organic
// law, and the numeral the ruling cites it by. The kind word must not ride inside a longer word
// (بالقانون of "كما وقع تغييره وتتميمه بالقانون التنظيمي رقم 33.15" is not a mention).
const MENTION =
    /(^|[^\p{L}])و?(?:ال)?قانون(?:\s+(?:ال)?تنظيمية?)?\s+(?:ال)?(?:رقم|عدد)\s+(\d{1,4}(?:[.\-]\d{1,4})+)/gu

// The words that only ever introduce an act other than the one judged — an amendment of an
// earlier act, or a cited ground — within reach of the mention. Matched within the ~24
// characters before the kind word, so the excusing distance ("المحدث بموجبه نظام المعاشات
// المدنية، والقانون رقم 72.14") does not eat a co-judged act.
const EXCUSED = /(?:تغيير|تتميم|يغير|المحدث|المعتبر|بمثابة|كما وقع|نظرا|بناء|طبقا)/

// The work's number as the naming convention writes it (dots to dashes, leading zeros gone);
// the chambre era's typewriter put its citations in reverse ("93-29" for the 29th organic law
// of 1993, "176-77-1" for dahir 1.77.176), so a two-group chamber citation is turned the right
// way round first — that is the order the BO and the corpus number these acts by.
function workNumber(number: string, reverse: boolean): string {
    const groups = number.split(/[.\-]/).filter(Boolean)
    const ordered = reverse && groups.length === 2 ? [groups[1]!, groups[0]!] : groups
    return ordered.map((group) => group.replace(/^0+(?=\d)/, "")).join("-")
}

// The head of the ruling, cut where the referral ends: where the grounds begin (وبناء), or the
// chambre era has no such line and its reasoning (حيث) closes the recitals instead.
function referral(text: string): string {
    const index = text.search(/(?:\u0648?\u0628\u0646[\u0627\u0621]|\u062D\u064A\u062B)/)
    return index === -1 ? text : text.slice(0, index)
}

// The acts the ruling judges, in the order it names them. A referral that never leads with a
// law's own number (the chambre era referring a chamber's internal rules, the cour era citing
// its annual finance laws by year, not by the number the BO prints them under) gives an empty
// list — the honest reading, kept rather than a guess.
export function judgedActs(document: string, instance: number): ActLink[] {
    const text = document
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    const window = referral(text)
    const reverse = instance === 2

    const acts: ActLink[] = []
    const cited = new Set<string>()
    for (const mention of window.matchAll(MENTION)) {
        const found = mention[0]!
        if (EXCUSED.test(text.slice(Math.max(0, mention.index! - 24), mention.index!))) continue
        const number = found.match(MENTION_NUMBER)![0]
        if (cited.has(number)) continue
        cited.add(number)
        acts.push({
            kind: /تنظيمي/.test(found) ? "loi organique" : "loi",
            number,
            mention: text.slice(mention.index!, mention.index! + MENTION_END).trim(),
            targetDoctype: "loi",
            targetNumber: workNumber(number, reverse),
        })
    }
    return acts
}

const MENTION_NUMBER = /\d{1,4}(?:[.\-]\d{1,4})+/
const MENTION_END = 100
