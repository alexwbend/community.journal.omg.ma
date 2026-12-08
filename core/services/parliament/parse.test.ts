// The parsing helpers of the three parliamentary sources (parse.ts), against the markup the
// sites publish — the fixtures are the sites' own shapes, as probed 2026-12-08: the lower
// house's cards and text pages, the upper house's tables and study stages, parlement.ma's
// debates engine. Run with `bun test services/parliament`.
import { describe, expect, test } from "bun:test"
import {
    documentKindOf,
    extensionOf,
    isDocumentUrl,
    parseArabicDate,
    parseIsoDate,
    readingOf,
    textOf,
    workKindOf,
    workNumberOf,
} from "./parse"

describe("work kinds", () => {
    test("a bill is a bill, however long its title", () => {
        expect(workKindOf("مشروع قانون رقم 05.26 يتعلق بنظام الأرصاد الجوية والمناخ")).toBe("bill")
    })
    test("the finance bill names no kind in its title's opening words but its kind words", () => {
        expect(workKindOf("مشروع قانون المالية رقم 60.26 للسنة المالية 2027")).toBe("bill")
    })
    test("organic bills and proposals, decree bills and frameworks", () => {
        expect(workKindOf("مشروع قانون تنظيمي رقم 36.24 بتغيير وتتميم القانون التنظيمي رقم 066.13")).toBe("organic-bill")
        expect(workKindOf("مقترح قانون تنظيمي يرمي إلى تتميم القانون التنظيمي رقم 02.12")).toBe("organic-proposal")
        expect(workKindOf("مشروع مرسوم بقانون رقم 2.25.302 بتغيير القانون رقم 52.20")).toBe("decree-bill")
        expect(workKindOf("مشروع قانون - إطار حول حماية البيئة")).toBe("framework-bill")
    })
    test("a member's proposal without a number is still a proposal", () => {
        expect(workKindOf("مقترح قانون يتعلق بالإثراء غير المشروع")).toBe("proposal")
    })
    test("a work page title the vocabulary does not know", () => {
        expect(workKindOf("مداولات مجلس النواب")).toBe(null)
    })
})

describe("work numbers", () => {
    test("the li n right after the kind of text is the work's own", () => {
        expect(workNumberOf("مشروع قانون رقم 29.24 يتعلق بإحداث الوكالة الوطنية لحماية الطفولة")).toBe("29.24")
        expect(workNumberOf("مشروع قانون المالية رقم 60.26 للسنة المالية 2027")).toBe("60.26")
        expect(workNumberOf("مشروع مرسوم بقانون رقم 2.25.302 بتغيير القانون رقم 52.20 المتعلق بإحداث الوكالة")).toBe("2.25.302")
        expect(workNumberOf("مشروع قانون التصفية رقم 04.26 المتعلق بتنفيذ قانون المالية")).toBe("04.26")
    })
    test("a number the title names later cites another text, and is not the work's own", () => {
        expect(workNumberOf("مقترح قانون بتغيير المادتين 77 و234 من القانون رقم 58.25 المتعلق بالمسطرة")).toBe(null)
        // A proposal amending an article of an organic law cites it — its own title names no number
        expect(workNumberOf("مقترح قانون يقضي بتغيير الفصل 32 من القانون رقم 011.71")).toBe(null)
    })
})

describe("readings", () => {
    test("the houses' own headings", () => {
        expect(readingOf("القراءة الاولى")).toBe(1)
        expect(readingOf("القراءة الأولى:")).toBe(1)
        expect(readingOf("القراءة الثانية")).toBe(2)
        expect(readingOf("مراحل الدراسة")).toBe(null)
    })
})

describe("document kinds", () => {
    test("the lower house's labels", () => {
        expect(documentKindOf("النص كما أودع بمكتب المجلس")).toBe("tabled")
        expect(documentKindOf("تقرير اللجنة (الجزء الأول - نسخة محينة")).toBe("committee-report")
        expect(documentKindOf("تقرير اللجنة - قراءة ثانية")).toBe("committee-report")
    })
    test("the upper house's labels", () => {
        expect(documentKindOf("مشروع القانون كما أحيل على مجلس المستشارين ن (القراءة الأولى)")).toBe("referred")
        expect(documentKindOf("مشروع القانون كما وافق عليه مجلس المستشارين")).toBe("adopted")
    })
})

describe("dates", () => {
    test("Morocco's month names beside the standard ones", () => {
        expect(parseArabicDate("الجمعة 23 أكتوبر 2026")).toEqual(new Date(Date.UTC(2026, 9, 23)))
        expect(parseArabicDate("بتاريخ 04 شتنبر 2025؛")).toEqual(new Date(Date.UTC(2025, 8, 4)))
        expect(parseArabicDate("الاثنين 7 دجنبر 2026")).toEqual(new Date(Date.UTC(2026, 11, 7)))
        expect(parseArabicDate("في 19 نونبر 2025")).toEqual(new Date(Date.UTC(2025, 10, 19)))
    })
    test("the listings' ISO dates", () => {
        expect(parseIsoDate("2026-02-03")!.getTime()).toBe(Date.UTC(2026, 1, 3))
    })
    test("prose without a date gives none", () => {
        expect(parseArabicDate("وافقت اللجنة على مشروع القانون بالإجماع")).toBe(null)
    })
})

describe("text of a fragment", () => {
    test("tags, entities and whitespace come off", () => {
        expect(textOf("<p class=\"rtejustify\"><span style=\"font-size:16px;\">مشروع&nbsp;قانون </span>رقم</p>")).toBe("مشروع قانون رقم")
    })
    test("numeric entities decode too (a decoded NBSP is whitespace, and trims)", () => {
        expect(textOf("&#160;عداد&#58;")).toBe("عداد:")
    })
})

describe("what counts as a document", () => {
    test("files under /sites/default/files and by extension", () => {
        expect(isDocumentUrl(new URL("https://www.chambredesrepresentants.ma/sites/default/files/loi/60.26.pdf"))).toBe(true)
        expect(isDocumentUrl(new URL("https://www.chambredesconseillers.ma/docs/نصوص تشريعية/مشروع قانون 29.24.pdf"))).toBe(true)
    })
    test("pages and images of the sites are not documents", () => {
        expect(isDocumentUrl(new URL("https://www.chambredesrepresentants.ma/ar/النصوص-التشريعية/mshrw-qanwn"))).toBe(false)
        expect(isDocumentUrl(new URL("https://www.chambredesrepresentants.ma/sites/default/files/styles/7.png"))).toBe(false)
        expect(isDocumentUrl(new URL("https://www.parlement.ma/ar/node/11"))).toBe(false)
    })
    test("the extension behind the R2 key", () => {
        expect(extensionOf("https://www.chambredesrepresentants.ma/sites/default/files/loi/60.26.pdf")).toBe("pdf")
        expect(extensionOf("https://www.parlement.ma/docs/عدد 89.pdf?download=1")).toBe("pdf")
    })
})
