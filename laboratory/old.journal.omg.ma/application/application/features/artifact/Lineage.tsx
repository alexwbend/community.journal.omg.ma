import { useRef, useState, useCallback, useEffect } from "react";
import { ArtifactData } from "./Artifact";

interface DocumentNode {
  id: string;
  title: string;
  type: string;
  date: string;
  content: string;
  links: { id: string; anchor: string; context: string }[];
  backlinks: string[];
}

const mockDocuments: Record<string, DocumentNode> = {
  "doc-1": {
    id: "doc-1",
    title: "مرسوم رقم 2.24.123",
    type: "مرسوم",
    date: "15 يناير 2024",
    content: `# مرسوم رقم 2.24.123

صادر في 15 من جمادى الأولى 1445 (15 يناير 2024)

بتحديد شروط وكيفيات تطبيق [[doc-2|القانون رقم 12.34]] المتعلق بالتنظيم الإداري.

---

## الفصل الأول: أحكام عامة

**المادة 1:** يهدف هذا المرسوم إلى تحديد شروط وكيفيات تطبيق أحكام [[doc-2|القانون رقم 12.34]] المتعلق بالتنظيم الإداري للجماعات الترابية، وذلك تطبيقا لمقتضيات [[doc-3|الظهير الشريف رقم 1.15.85]].

**المادة 2:** تسري أحكام هذا المرسوم على جميع الإدارات العمومية والجماعات الترابية والمؤسسات العمومية الخاضعة لوصاية الدولة.

**المادة 3:** لأغراض هذا المرسوم، يقصد بالمصطلحات التالية:
- الإدارة المعنية: كل إدارة عمومية أو جماعة ترابية
- الملف الإداري: مجموع الوثائق المطلوبة طبقا [[doc-4|للقرار الوزاري رقم 456.24]]
- التقرير السنوي: الوثيقة المنصوص عليها في المادة 15 أدناه

---

## الفصل الثاني: الإجراءات والمساطر

**المادة 4:** يتعين على كل إدارة معنية أن تقدم تقريرا سنويا يتضمن البيانات والمعطيات المحددة في [[doc-5|المنشور رقم 2024/15]].

**المادة 5:** يجب أن يتضمن التقرير السنوي المشار إليه في المادة السابقة العناصر التالية:
- الإنجازات المحققة خلال السنة المنصرمة
- الصعوبات والإكراهات المواجهة
- التوصيات والمقترحات للسنة المقبلة
- الجدولة الزمنية للإصلاحات المزمع تنفيذها

**المادة 6:** تخضع عمليات المراقبة للإجراءات المحددة في [[doc-6|الدورية رقم 78/2024]] الصادرة عن الوزارة المعنية.

---

## الفصل الثالث: التقييم والمتابعة

**المادة 7:** تُحدث لجنة للتقييم والمتابعة تتولى:
- دراسة التقارير السنوية المقدمة
- إعداد تقرير تركيبي سنوي
- اقتراح التعديلات الضرورية

**المادة 8:** تُرفع نتائج التقييم ضمن [[doc-7|التقرير السنوي 2024]] المقدم إلى الجهات المختصة.`,
    links: [
      { id: "doc-2", anchor: "القانون رقم 12.34", context: "القانون المتعلق بالتنظيم الإداري" },
      { id: "doc-3", anchor: "الظهير الشريف رقم 1.15.85", context: "ظهير تنفيذ القانون التنظيمي" },
      { id: "doc-4", anchor: "القرار الوزاري رقم 456.24", context: "تحديد الوثائق المطلوبة" },
      { id: "doc-5", anchor: "المنشور رقم 2024/15", context: "توجيهات التطبيق" },
      { id: "doc-6", anchor: "الدورية رقم 78/2024", context: "إجراءات المراقبة" },
      { id: "doc-7", anchor: "التقرير السنوي 2024", context: "تقرير الإصلاحات" },
    ],
    backlinks: [],
  },
  "doc-2": {
    id: "doc-2",
    title: "القانون رقم 12.34",
    type: "قانون",
    date: "20 مارس 2023",
    content: `# القانون رقم 12.34

المتعلق بالتنظيم الإداري للجماعات الترابية

صادر بتاريخ 20 مارس 2023

---

## الباب الأول: أحكام عامة

**المادة 1:** يحدد هذا القانون القواعد المتعلقة بالتنظيم الإداري للجماعات الترابية، طبقا لأحكام الدستور والقوانين التنظيمية الجاري بها العمل.

**المادة 2:** تُطبق أحكام هذا القانون على:
- الجهات
- العمالات والأقاليم
- الجماعات

**المادة 3:** تتمتع الجماعات الترابية بالشخصية الاعتبارية والاستقلال الإداري والمالي.

---

## الباب الثاني: اختصاصات الجماعات الترابية

**المادة 4:** تمارس الجماعات الترابية اختصاصات ذاتية واختصاصات مشتركة مع الدولة واختصاصات منقولة إليها من هذه الأخيرة.

**المادة 5:** تحدد الاختصاصات الذاتية في الميادين التالية:
- التنمية الاقتصادية والاجتماعية
- البيئة والتعمير
- الخدمات العمومية المحلية

راجع كذلك [[doc-4|القرار الوزاري رقم 456.24]] لمزيد من التفاصيل حول الإجراءات.

---

## الباب الثالث: الموارد المالية

**المادة 6:** تتكون موارد الجماعات الترابية من:
- حصيلة الضرائب والرسوم المحلية
- الإعانات والمساهمات
- الموارد الاستثنائية

للاطلاع على آخر المستجدات، راجع [[doc-5|المنشور رقم 2024/15]].`,
    links: [
      { id: "doc-4", anchor: "القرار الوزاري رقم 456.24", context: "تفاصيل الإجراءات" },
      { id: "doc-5", anchor: "المنشور رقم 2024/15", context: "آخر المستجدات" },
    ],
    backlinks: ["doc-1"],
  },
  "doc-3": {
    id: "doc-3",
    title: "ظهير شريف رقم 1.15.85",
    type: "ظهير شريف",
    date: "7 يوليو 2015",
    content: `# ظهير شريف رقم 1.15.85

صادر في 20 من رمضان 1436 (7 يوليو 2015)

بتنفيذ القانون التنظيمي رقم 111.14 المتعلق بالجهات

---

## الحمد لله وحده،

الطابع الشريف - بداخله:
(محمد بن الحسن بن محمد بن يوسف الله وليه)

يعلم من ظهيرنا الشريف هذا، أسماه الله وأعز أمره أننا:

بناء على الدستور ولا سيما الفصول 71 و85 و146 منه؛

**أصدرنا أمرنا الشريف بما يلي:**

---

## المادة الفريدة

ينفذ وينشر بالجريدة الرسمية، عقب ظهيرنا الشريف هذا، القانون التنظيمي رقم 111.14 المتعلق بالجهات، كما وافق عليه مجلس النواب ومجلس المستشارين.

وقد صدر ظهيرنا الشريف هذا بفاس في 20 من رمضان 1436 (7 يوليو 2015).

للمزيد من التفاصيل التطبيقية، راجع [[doc-6|الدورية رقم 78/2024]].`,
    links: [
      { id: "doc-6", anchor: "الدورية رقم 78/2024", context: "التفاصيل التطبيقية" },
    ],
    backlinks: ["doc-1"],
  },
  "doc-4": {
    id: "doc-4",
    title: "قرار وزاري رقم 456.24",
    type: "قرار وزاري",
    date: "1 فبراير 2024",
    content: `# قرار وزاري رقم 456.24

صادر في 1 فبراير 2024

بتحديد الوثائق المطلوبة لتكوين الملف الإداري

---

## الوزير المكلف بالداخلية،

بناء على المرسوم رقم 2.24.123 الصادر في 15 يناير 2024، ولا سيما المادة 3 منه؛

**قرر ما يلي:**

---

## المادة 1

يتكون الملف الإداري المشار إليه في المادة 3 من المرسوم المذكور أعلاه من الوثائق التالية:
- طلب مكتوب موجه إلى السلطة المختصة
- نسخة من بطاقة التعريف الوطنية
- شهادة السكنى
- نسخة مصادق عليها من الشهادات المطلوبة

---

## المادة 2

تودع الطلبات لدى المصالح المختصة مقابل وصل إيداع.

---

## المادة 3

يُنشر هذا القرار في الجريدة الرسمية.

النتائج متاحة في [[doc-7|التقرير السنوي 2024]].`,
    links: [
      { id: "doc-7", anchor: "التقرير السنوي 2024", context: "النتائج والإحصائيات" },
    ],
    backlinks: ["doc-1", "doc-2"],
  },
  "doc-5": {
    id: "doc-5",
    title: "منشور رقم 2024/15",
    type: "منشور",
    date: "10 مارس 2024",
    content: `# منشور رقم 2024/15

صادر في 10 مارس 2024

توجيهات بشأن تطبيق المقتضيات الجديدة للتنظيم الإداري

---

## إلى السادة:
- ولاة الجهات وعمال العمالات والأقاليم
- رؤساء مجالس الجهات والعمالات والأقاليم والجماعات

**الموضوع:** توجيهات بشأن تطبيق المقتضيات الجديدة

**المرجع:** المرسوم رقم 2.24.123

---

## سلام تام بوجود مولانا الإمام،

وبعد، فإنه في إطار تنزيل أحكام المرسوم المشار إليه في المرجع أعلاه، يشرفني إطلاعكم على التوجيهات التالية:

### أولا: الإجراءات العملية

1. تعيين منسق جهوي للبرنامج
2. إحداث خلايا محلية للتتبع
3. إعداد برنامج عمل سنوي

### ثانيا: الجدولة الزمنية

- الفصل الأول 2024: مرحلة التحضير
- الفصل الثاني 2024: مرحلة التنفيذ
- الفصل الثالث 2024: مرحلة التقييم

### ثالثا: التقارير

يتعين إعداد تقارير دورية ورفعها وفق النموذج المرفق.

تجدون التقرير التجميعي في [[doc-7|التقرير السنوي 2024]].`,
    links: [
      { id: "doc-7", anchor: "التقرير السنوي 2024", context: "التقرير التجميعي" },
    ],
    backlinks: ["doc-1", "doc-2"],
  },
  "doc-6": {
    id: "doc-6",
    title: "دورية رقم 78/2024",
    type: "دورية",
    date: "15 أبريل 2024",
    content: `# دورية رقم 78/2024

صادرة في 15 أبريل 2024

الإجراءات المتعلقة بالمراقبة الإدارية

---

## من: الوزارة المكلفة بالداخلية
## إلى: السادة ولاة الجهات وعمال العمالات والأقاليم

---

## الموضوع: إجراءات المراقبة الإدارية

في إطار تعزيز الحكامة الجيدة وترسيخ مبادئ الشفافية والمساءلة، يشرفني إحاطتكم علما بالإجراءات التالية:

### 1. المراقبة القبلية

تشمل المراقبة القبلية:
- التأشير على الميزانيات
- دراسة مشاريع المقررات
- فحص الصفقات العمومية

### 2. المراقبة البعدية

تتضمن المراقبة البعدية:
- تدقيق الحسابات
- تقييم الأداء
- مراجعة الإجراءات

### 3. آليات التتبع

- اجتماعات دورية للجان المراقبة
- تقارير فصلية
- منصة إلكترونية للتتبع

تجدون نتائج أعمال المراقبة في [[doc-7|التقرير السنوي 2024]].`,
    links: [
      { id: "doc-7", anchor: "التقرير السنوي 2024", context: "نتائج المراقبة" },
    ],
    backlinks: ["doc-1", "doc-3"],
  },
  "doc-7": {
    id: "doc-7",
    title: "التقرير السنوي 2024",
    type: "تقرير",
    date: "31 ديسمبر 2024",
    content: `# التقرير السنوي 2024

تقرير حول تنفيذ الإصلاحات الإدارية

صادر في 31 ديسمبر 2024

---

## ملخص تنفيذي

يقدم هذا التقرير حصيلة شاملة لتنفيذ الإصلاحات الإدارية خلال سنة 2024، استنادا إلى المقتضيات القانونية والتنظيمية المعمول بها.

---

## القسم الأول: الإطار القانوني

### 1.1 النصوص المرجعية

تم إنجاز هذا التقرير في إطار:
- المرسوم رقم 2.24.123
- القانون رقم 12.34
- الظهير الشريف رقم 1.15.85

### 1.2 الأهداف المسطرة

- تحسين جودة الخدمات العمومية
- تبسيط المساطر الإدارية
- تعزيز الشفافية والحكامة

---

## القسم الثاني: الإنجازات

### 2.1 الإحصائيات العامة

| المؤشر | الهدف | المنجز | نسبة الإنجاز |
|--------|-------|--------|--------------|
| عدد الملفات المعالجة | 10,000 | 12,500 | 125% |
| متوسط مدة المعالجة | 15 يوم | 10 أيام | 150% |
| نسبة الرضا | 80% | 87% | 109% |

### 2.2 الإنجازات النوعية

1. **رقمنة الخدمات:** تم رقمنة 45 خدمة إدارية
2. **تبسيط المساطر:** تم تقليص عدد الوثائق المطلوبة بنسبة 30%
3. **التكوين:** استفاد 2,500 موظف من دورات تكوينية

---

## القسم الثالث: التحديات والتوصيات

### 3.1 التحديات

- ضعف البنية التحتية الرقمية في بعض المناطق
- الحاجة إلى موارد بشرية مؤهلة
- مقاومة التغيير

### 3.2 التوصيات

1. تعزيز الاستثمار في البنية التحتية الرقمية
2. وضع برنامج مكثف للتكوين
3. تطوير آليات التواصل الداخلي

---

## الخلاصة

حققت الإصلاحات الإدارية نتائج إيجابية خلال سنة 2024، مع وجود هامش للتحسين يتطلب مواصلة الجهود.`,
    links: [],
    backlinks: ["doc-1", "doc-4", "doc-5", "doc-6"],
  },
};

// Parse wiki-style links [[id|text]] in content
function parseContent(
  content: string,
  onLinkClick: (id: string) => void,
  hoveredLink: string | null,
  setHoveredLink: (id: string | null) => void
) {
  const parts: React.ReactNode[] = [];
  const linkRegex = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;
  let lastIndex = 0;
  let match;

  while ((match = linkRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      parts.push(content.slice(lastIndex, match.index));
    }

    const [, docId, linkText] = match;
    const isHovered = hoveredLink === docId;

    parts.push(
      <button
        key={match.index}
        onClick={(e) => {
          e.preventDefault();
          onLinkClick(docId!);
        }}
        onMouseEnter={() => setHoveredLink(docId!)}
        onMouseLeave={() => setHoveredLink(null)}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-all duration-200 font-medium
          ${isHovered 
            ? "bg-blue-500 text-white scale-105 shadow-lg" 
            : "bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 hover:bg-blue-200 dark:hover:bg-blue-800"
          }`}
      >
        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
        </svg>
        {linkText}
      </button>
    );

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < content.length) {
    parts.push(content.slice(lastIndex));
  }

  return parts;
}

function MiniDocCard({
  doc,
  isLinked,
  onClick,
}: {
  doc: DocumentNode;
  isActive: boolean;
  isLinked: "outgoing" | "incoming" | null;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`group relative p-3 rounded-lg border-2 text-right transition-all duration-300 w-full
        ${isLinked === "outgoing"
            ? "border-green-400 bg-green-50 dark:bg-green-950/30 hover:shadow-md"
            : isLinked === "incoming"
              ? "border-amber-400 bg-amber-50 dark:bg-amber-950/30 hover:shadow-md"
              : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 hover:shadow-sm"
        }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className={`text-[10px] px-1.5 py-0.5 rounded shrink-0
          ${isLinked === "outgoing" 
            ? "bg-green-200 dark:bg-green-800 text-green-800 dark:text-green-200" 
            : isLinked === "incoming"
              ? "bg-amber-200 dark:bg-amber-800 text-amber-800 dark:text-amber-200"
              : "bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
          }`}>
          {doc.type}
        </span>
        <h4 className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate" dir="rtl">
          {doc.title}
        </h4>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1" dir="rtl">
        {doc.date}
      </p>
    </button>
  );
}

function NavigationBreadcrumb({
  history,
  currentIndex,
  onNavigate,
}: {
  history: string[];
  currentIndex: number;
  onNavigate: (index: number) => void;
}) {
  if (history.length <= 1) return null;

  return (
    <div className="flex items-center gap-1 text-sm overflow-x-auto pb-2">
      {history.map((docId, index) => {
        const doc = mockDocuments[docId];
        const isCurrent = index === currentIndex;
        return (
          <div key={`${docId}-${index}`} className="flex items-center gap-1 shrink-0">
            {index > 0 && (
              <svg className="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            )}
            <button
              onClick={() => onNavigate(index)}
              className={`px-2 py-1 rounded transition-colors ${
                isCurrent
                  ? "bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 font-medium"
                  : "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
              }`}
              dir="rtl"
            >
              {doc?.title || docId}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function LinkPreview({ docId, position }: { docId: string; position: { x: number; y: number } }) {
  const doc = mockDocuments[docId];
  if (!doc) return null;

  return (
    <div
      className="fixed z-50 w-72 p-4 bg-white dark:bg-gray-800 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700 pointer-events-none"
      style={{
        left: Math.min(position.x, window.innerWidth - 300),
        top: position.y + 20,
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs px-2 py-0.5 bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 rounded">
          {doc.type}
        </span>
        <span className="text-xs text-gray-500">{doc.date}</span>
      </div>
      <h4 className="font-semibold text-gray-800 dark:text-gray-200 mb-2" dir="rtl">
        {doc.title}
      </h4>
      <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-3" dir="rtl">
        {doc.content.split("\n").slice(0, 3).join(" ").substring(0, 150)}...
      </p>
      <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-700 flex items-center gap-2 text-xs text-gray-400">
        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5M7.188 2.239l.777 2.897M5.136 7.965l-2.898-.777M13.95 4.05l-2.122 2.122m-5.657 5.656l-2.12 2.122" />
        </svg>
        Click to navigate
      </div>
    </div>
  );
}

function DocumentReader({
  doc,
  onLinkClick,
  hoveredLink,
  setHoveredLink,
  isTransitioning,
  transitionDirection,
}: {
  doc: DocumentNode;
  onLinkClick: (id: string) => void;
  hoveredLink: string | null;
  setHoveredLink: (id: string | null) => void;
  isTransitioning: boolean;
  transitionDirection: "in" | "out";
}) {
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  }, [doc.id]);

  const lines = doc.content.split("\n");

  return (
    <div
      className={`flex-1 flex flex-col bg-white dark:bg-gray-900 rounded-xl shadow-xl border border-gray-200 dark:border-gray-700 overflow-hidden transition-all duration-500
        ${isTransitioning 
          ? transitionDirection === "out" 
            ? "opacity-0 scale-95 -translate-x-10" 
            : "opacity-0 scale-95 translate-x-10"
          : "opacity-100 scale-100 translate-x-0"
        }`}
    >
      <div className="p-6 border-b border-gray-200 dark:border-gray-700 bg-linear-to-l from-blue-50 to-white dark:from-blue-950/30 dark:to-gray-900">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="text-sm px-3 py-1 bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 rounded-full font-medium">
              {doc.type}
            </span>
            <span className="text-sm text-gray-500 dark:text-gray-400">{doc.date}</span>
          </div>
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <span className="flex items-center gap-1">
              <svg className="w-4 h-4 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
              </svg>
              {doc.links.length} outgoing
            </span>
            <span className="flex items-center gap-1">
              <svg className="w-4 h-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
              {doc.backlinks.length} incoming
            </span>
          </div>
        </div>
        <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100" dir="rtl">
          {doc.title}
        </h1>
      </div>

      <div
        ref={contentRef}
        className="flex-1 overflow-y-auto p-8"
        dir="rtl"
      >
        <article className="prose prose-lg dark:prose-invert max-w-none prose-headings:text-right prose-p:text-right prose-li:text-right">
          {lines.map((line, index) => {
            const trimmed = line.trim();
            
            if (!trimmed) {
              return <div key={index} className="h-4" />;
            }

            if (trimmed.startsWith("# ")) {
              return (
                <h1 key={index} className="text-3xl font-bold mt-8 mb-4 pb-2 border-b border-gray-200 dark:border-gray-700">
                  {parseContent(trimmed.slice(2), onLinkClick, hoveredLink, setHoveredLink)}
                </h1>
              );
            }
            if (trimmed.startsWith("## ")) {
              return (
                <h2 key={index} className="text-2xl font-bold mt-6 mb-3 text-blue-800 dark:text-blue-300">
                  {parseContent(trimmed.slice(3), onLinkClick, hoveredLink, setHoveredLink)}
                </h2>
              );
            }
            if (trimmed.startsWith("### ")) {
              return (
                <h3 key={index} className="text-xl font-semibold mt-4 mb-2">
                  {parseContent(trimmed.slice(4), onLinkClick, hoveredLink, setHoveredLink)}
                </h3>
              );
            }

            if (trimmed === "---") {
              return <hr key={index} className="my-6 border-gray-300 dark:border-gray-600" />;
            }

            if (trimmed.startsWith("- ")) {
              return (
                <li key={index} className="mr-4 mb-1">
                  {parseContent(trimmed.slice(2), onLinkClick, hoveredLink, setHoveredLink)}
                </li>
              );
            }

            if (/^\d+\.\s/.test(trimmed)) {
              return (
                <li key={index} className="mr-4 mb-1 list-decimal">
                  {parseContent(trimmed.replace(/^\d+\.\s/, ""), onLinkClick, hoveredLink, setHoveredLink)}
                </li>
              );
            }

            if (trimmed.startsWith("**") && trimmed.includes(":**")) {
              const [label, ...rest] = trimmed.split(":**");
              return (
                <p key={index} className="mb-3">
                  <strong className="text-gray-800 dark:text-gray-200">{label.replace(/\*\*/g, "")}:</strong>{" "}
                  {parseContent(rest.join(":**"), onLinkClick, hoveredLink, setHoveredLink)}
                </p>
              );
            }

            if (trimmed.startsWith("|")) {
              return (
                <div key={index} className="font-mono text-sm bg-gray-50 dark:bg-gray-800 p-1 rounded">
                  {trimmed}
                </div>
              );
            }

            return (
              <p key={index} className="mb-3 leading-relaxed">
                {parseContent(line, onLinkClick, hoveredLink, setHoveredLink)}
              </p>
            );
          })}
        </article>
      </div>
    </div>
  );
}

export default function Lineage({ artifact }: { artifact: ArtifactData }) {
  const [currentDocId, setCurrentDocId] = useState("doc-1");
  const [history, setHistory] = useState<string[]>(["doc-1"]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [hoveredLink, setHoveredLink] = useState<string | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [transitionDirection, setTransitionDirection] = useState<"in" | "out">("in");
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });

  const currentDoc = mockDocuments[currentDocId];

  const navigateToDoc = useCallback((docId: string) => {
    if (docId === currentDocId || !mockDocuments[docId]) return;

    setTransitionDirection("out");
    setIsTransitioning(true);

    setTimeout(() => {
      setCurrentDocId(docId);
      setTransitionDirection("in");
      
      const newHistory = [...history.slice(0, historyIndex + 1), docId];
      setHistory(newHistory);
      setHistoryIndex(newHistory.length - 1);

      setTimeout(() => {
        setIsTransitioning(false);
      }, 50);
    }, 250);
  }, [currentDocId, history, historyIndex]);

  const navigateToHistoryIndex = useCallback((index: number) => {
    if (index === historyIndex || index < 0 || index >= history.length) return;

    setTransitionDirection(index < historyIndex ? "in" : "out");
    setIsTransitioning(true);

    setTimeout(() => {
      setCurrentDocId(history[index]);
      setHistoryIndex(index);
      setTransitionDirection(index < historyIndex ? "out" : "in");

      setTimeout(() => {
        setIsTransitioning(false);
      }, 50);
    }, 250);
  }, [history, historyIndex]);

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex < history.length - 1;

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      setMousePosition({ x: e.clientX, y: e.clientY });
    };
    window.addEventListener("mousemove", handleMouseMove);
    return () => window.removeEventListener("mousemove", handleMouseMove);
  }, []);

  const outgoingDocs = currentDoc?.links.map(l => mockDocuments[l.id]).filter(Boolean) || [];
  const incomingDocs = currentDoc?.backlinks.map(id => mockDocuments[id]).filter(Boolean) || [];

  return (
    <div className="flex flex-col h-[calc(100vh-200px)] min-h-[600px]">
      <div className="flex items-center justify-between mb-4 px-2">
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigateToHistoryIndex(historyIndex - 1)}
            disabled={!canGoBack}
            className={`p-2 rounded-lg transition-colors ${
              canGoBack
                ? "hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-400"
                : "text-gray-300 dark:text-gray-600 cursor-not-allowed"
            }`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <button
            onClick={() => navigateToHistoryIndex(historyIndex + 1)}
            disabled={!canGoForward}
            className={`p-2 rounded-lg transition-colors ${
              canGoForward
                ? "hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-400"
                : "text-gray-300 dark:text-gray-600 cursor-not-allowed"
            }`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        <NavigationBreadcrumb
          history={history}
          currentIndex={historyIndex}
          onNavigate={navigateToHistoryIndex}
        />

        <div className="text-sm text-gray-500 dark:text-gray-400">
          Artifact #{artifact.id} • {Object.keys(mockDocuments).length} documents
        </div>
      </div>

      <div className="flex gap-4 flex-1 min-h-0">
        <div className="w-56 shrink-0 flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wide mb-1 flex items-center gap-1">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
            </svg>
            Citing This ({incomingDocs.length})
          </h3>
          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {incomingDocs.length === 0 ? (
              <p className="text-xs text-gray-400 italic">No incoming links</p>
            ) : (
              incomingDocs.map(doc => (
                <MiniDocCard
                  key={doc.id}
                  doc={doc}
                  isActive={false}
                  isLinked="incoming"
                  onClick={() => navigateToDoc(doc.id)}
                />
              ))
            )}
          </div>
        </div>

        {currentDoc && (
          <DocumentReader
            doc={currentDoc}
            onLinkClick={navigateToDoc}
            hoveredLink={hoveredLink}
            setHoveredLink={setHoveredLink}
            isTransitioning={isTransitioning}
            transitionDirection={transitionDirection}
          />
        )}

        <div className="w-56 shrink-0 flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-green-600 dark:text-green-400 uppercase tracking-wide mb-1 flex items-center gap-1">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
            References ({outgoingDocs.length})
          </h3>
          <div className="flex-1 overflow-y-auto space-y-2 pl-1">
            {outgoingDocs.length === 0 ? (
              <p className="text-xs text-gray-400 italic">No outgoing links</p>
            ) : (
              outgoingDocs.map(doc => (
                <MiniDocCard
                  key={doc.id}
                  doc={doc}
                  isActive={false}
                  isLinked="outgoing"
                  onClick={() => navigateToDoc(doc.id)}
                />
              ))
            )}
          </div>
        </div>
      </div>

      {hoveredLink && mockDocuments[hoveredLink] && (
        <LinkPreview docId={hoveredLink} position={mousePosition} />
      )}

      <div className="mt-4 pt-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-center gap-6 text-xs text-gray-500">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-blue-100 dark:bg-blue-900 border border-blue-400"></span>
          Current document
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-green-100 dark:bg-green-900 border border-green-400"></span>
          Referenced by this
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-amber-100 dark:bg-amber-900 border border-amber-400"></span>
          Cites this
        </span>
        <span className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 rounded text-[10px]">Link</span>
          Click to navigate
        </span>
      </div>
    </div>
  );
}
