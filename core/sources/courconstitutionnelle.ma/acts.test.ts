import { expect, test } from "bun:test"
import { judgedActs, type ActLink } from "./acts"

const numbers = (links: ActLink[]) => links.map((link) => `${link.kind} ${link.number} → ${link.targetDoctype}/${link.targetNumber}`)

test("the referral names the law under review; the law it amends is not the acted one", () => {
    // 2142: قرار رقم 278/26, the referral that opens an organic law's review (cour formula).
    const ruling = `<p>&nbsp;</p><p>المحكمة الدستورية، بعد اطلاعها على القانون التنظيمي رقم 026.26، القاضي بتغيير وتتميم القانون التنظيمي رقم 02.12 المتعلق بالتعيين في المناصب العليا، المحال إليها بمقتضى رسالة السيد رئيس الحكومة، وذلك من أجل البت في مطابقته للدستور؛ وبناء على الدستور، الصادر بتنفيذه الظهير الشريف رقم 1.11.91</p>`
    expect(numbers(judgedActs(ruling, 4))).toEqual(["loi organique 026.26 → loi/26-26"])
})

test("a claim referring three co-judged laws keeps all three, skips their amended acts", () => {
    // 1015: قرار رقم 16/1015 م.د, a demanded referral against three laws at once (conseil formula):
    // each amends an earlier act, and one amended act is dahir-shaped (بمثابة قانون).
    const ruling =
        "المجلس الدستوري، بعد اطلاعه على رسالة الإحالة المسجلة بأمانته العامة في 9 أغسطس 2016 التي يطلب بمقتضاها 43 عضوا بمجلس المستشارين من المجلس الدستوري التصريح بعدم مطابقة كل من القانون رقم 71.14 بتغيير وتتميم القانون رقم 011.71 بتاريخ 30 ديسمبر 1971 المحدث بموجبه نظام المعاشات المدنية، والقانون رقم 72.14 المحددة بموجبه السن التي يجب أن يحال فيها على التقاعد الموظفون والمستخدمون المنخرطون في نظام المعاشات المدنية، والقانون رقم 96.15 بتغيير وتتميم الظهير الشريف بمثابة قانون رقم 1.77.216 الصادر في 4 أكتوبر 1977 المتعلق بإحداث نظام جماعي لمنح رواتب التقاعد، لأحكام الدستور؛ وبعد الاطلاع على الوثائق المدرجة في الملف؛ وبناء على فيما يتعلق بالاختصاص حيث إنه"
    expect(numbers(judgedActs(ruling, 3))).toEqual([
        "loi 71.14 → loi/71-14",
        "loi 72.14 → loi/72-14",
        "loi 96.15 → loi/96-15",
    ])
})

test("the chambre era's reversed citation is read the number the corpus knows it by", () => {
    // 1914: مقرر رقم 439 (1994), the referral letter that opens a chamber review.
    const ruling =
        "نظرا للظهير الشريف رقم 176-77-1 بتاريخ 9 مايو1977 بمثابة القانون التنظيمي للغرفة الدستورية بالمجلس الأعلى. نظرا لرسالة السيد الوزير الأول بتاريخ 2 فبراير 1994 الموجهة الى السيد رئيس الغرفة الدستورية بالمجلس الاعلى والتي يحيل بمقتضاها على الغرفة الدستورية نص قانون تنظيمي رقم 93-29 يتعلق بالمجلس الدستوري وافق عليه مجلس النواب خلال جلسته المنعقدة في 28 يناير1994 لتقضي بموافقة أحكامه للدستور، ان اقتضى نظرها ذلك، ونظرا للتقرير الذي أعده المقرر المعين السيد مكسيم أزولاي حيث إن الفصل 79 من الدستور"
    expect(numbers(judgedActs(ruling, 2))).toEqual(["loi organique 93-29 → loi/29-93"])
})

test("a referral that never leads with the law's own number reads nothing", () => {
    // The cour era cites its annual finance laws by year and its internal-rule reviews by name.
    const ruling =
        "المحكمة الدستورية، بعد اطلاعها على مشروع قانون العرض المالية لسنة 2026، المحال إليها بمقتضى رسالة السيد رئيس الحكومة، وذلك من أجل البت في مطابقته للدستور؛ وبعد الاطلاع على الوثائق المدرجة في الملف؛ وبنباء وحيث إن"
    expect(judgedActs(ruling, 4)).toEqual([])
})

test("the mention and its words are kept for review", () => {
    // The mention snapshot starts at the kind word and carries the citation's words with it.
    const ruling = "المحكمة الدستورية، بعد اطلاعها على القانون التنظيمي رقم 026.26، المحال إليها؛ وبناء"
    const [link] = judgedActs(ruling, 4)
    expect(link!.number).toBe("026.26")
    expect(link!.mention).toStartWith("القانون التنظيمي رقم 026.26، المحال إليها")
})
