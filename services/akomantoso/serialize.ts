// Stage 3, serialize: structure → Akoma Ntoso 3.0 (OASIS LegalDocML) XML.
//
// The issue is an officialGazette. Its index becomes the toc of the coverPage, and each text it publishes a
// component of the collectionBody: a doc, with its own FRBR identification, its title from the index as
// longTitle, and its paragraphs as mainBody. Texts are docs rather than acts until a later stage resolves
// their articles into hierarchy.
//
// Naming follows the AKN naming convention with the country code `ma`:
//   gazette  /akn/ma/officialGazette/<date>/<issue>         e.g. /akn/ma/officialGazette/2026-11-09/7559
//   text     /akn/ma/doc/<subtype>/<date>/<number>          e.g. /akn/ma/doc/arrete/2026-11-09/2193-26
// expressions add /ara@ (Arabic), manifestations .akn. Text dates are the gazette's until the text's own date
// is parsed. Each paragraph carries the gazette page it starts on as journal:page.
import type { Structure, Text } from "./structure";

export const NAMESPACE = "http://docs.oasis-open.org/legaldocml/ns/akn/3.0";
export const MEDIA_TYPE = "application/akn+xml";
// Our own additions (source PDF, gazette page of each paragraph), outside the AKN vocabulary as the schema requires.
export const JOURNAL_NAMESPACE = "https://journal.omg.ma/ns/akn";

export interface Issue {
    number: string;
    date: Date;
    source: string; // the PDF the issue was read from
}

// Kinds of text, recognised by the start of their title.
const SUBTYPES: [RegExp, string][] = [
    [/^ظهير\s+شريف/, "dahir"],
    [/^قانون\s+تنظيمي/, "loi-organique"],
    [/^قانون/, "loi"],
    [/^مرسوم/, "decret"],
    [/^قرار\s+مشترك/, "arrete-conjoint"],
    [/^قرار/, "arrete"],
    [/^مقرر/, "decision"],
    [/^منشور/, "circulaire"],
    [/^(إعلان|بلاغ)/, "avis"],
];

export function subtype(title: string): string {
    return SUBTYPES.find(([pattern]) => pattern.test(title))?.[1] ?? "texte";
}

function escape(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        // Characters XML 1.0 does not allow.
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");
}

function day(date: Date): string {
    return date.toISOString().slice(0, 10);
}

function slug(value: string): string {
    return value.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
}

interface Identity {
    work: string;
    country?: boolean;
    subtype?: string;
    number?: string;
    date: string;
    dateName: string;
    author: string;
}

function identification(identity: Identity, generated: string, indent: string): string {
    const expression = `${identity.work}/ara@`;
    const lines = [
        `<identification source="#journal">`,
        `  <FRBRWork>`,
        `    <FRBRthis value="${escape(identity.work)}/!main"/>`,
        `    <FRBRuri value="${escape(identity.work)}"/>`,
        `    <FRBRdate date="${identity.date}" name="${identity.dateName}"/>`,
        `    <FRBRauthor href="${identity.author}"/>`,
        `    <FRBRcountry value="ma"/>`,
        ...(identity.subtype ? [`    <FRBRsubtype value="${escape(identity.subtype)}"/>`] : []),
        ...(identity.number ? [`    <FRBRnumber value="${escape(identity.number)}"/>`] : []),
        `  </FRBRWork>`,
        `  <FRBRExpression>`,
        `    <FRBRthis value="${escape(expression)}/!main"/>`,
        `    <FRBRuri value="${escape(expression)}"/>`,
        `    <FRBRdate date="${identity.date}" name="${identity.dateName}"/>`,
        `    <FRBRauthor href="${identity.author}"/>`,
        `    <FRBRlanguage language="ara"/>`,
        `  </FRBRExpression>`,
        `  <FRBRManifestation>`,
        `    <FRBRthis value="${escape(expression)}/!main.xml"/>`,
        `    <FRBRuri value="${escape(expression)}.akn"/>`,
        `    <FRBRdate date="${generated}" name="transform"/>`,
        `    <FRBRauthor href="#journal"/>`,
        `  </FRBRManifestation>`,
        `</identification>`,
    ];
    return lines.map((line) => indent + line).join("\n");
}

const REFERENCES = [
    `<references source="#journal">`,
    `  <TLCOrganization eId="sgg" href="/ontology/organization/ma/sgg" showAs="الأمانة العامة للحكومة"/>`,
    `  <TLCOrganization eId="journal" href="/ontology/organization/ma/journal.omg.ma" showAs="journal.omg.ma"/>`,
    `</references>`,
];

function component(text: Text, index: number, issue: Issue, generated: string): string {
    const eId = `cmp_${index + 1}`;
    const kind = subtype(text.entry.title);
    const number = text.entry.number ?? `${issue.number}-${index + 1}`;
    const date = day(issue.date);
    const indent = "        ";
    const body = text.paragraphs.length > 0 ? text.paragraphs : [{ text: "", page: text.entry.page, heading: false }];
    return [
        `    <component eId="${eId}">`,
        `      <doc name="${kind}">`,
        `        <meta>`,
        identification(
            { work: `/akn/ma/doc/${kind}/${date}/${slug(number)}`, subtype: kind, number, date, dateName: "publication", author: "#sgg" },
            generated,
            `${indent}  `,
        ),
        `        </meta>`,
        `        <preface>`,
        `          <longTitle><p>${escape(text.entry.title || `الجريدة الرسمية عدد ${issue.number}`)}</p></longTitle>`,
        `        </preface>`,
        `        <mainBody>`,
        ...body.map(
            (paragraph) =>
                `          <p${paragraph.heading ? ` class="heading"` : ""} journal:page="${paragraph.page}">${escape(paragraph.text)}</p>`,
        ),
        `        </mainBody>`,
        `      </doc>`,
        `    </component>`,
    ].join("\n");
}

export default function serialize(issue: Issue, structure: Structure, generated = new Date()): string {
    const date = day(issue.date);
    const work = `/akn/ma/officialGazette/${date}/${issue.number}`;
    const when = day(generated);

    return [
        `<?xml version="1.0" encoding="UTF-8"?>`,
        `<akomaNtoso xmlns="${NAMESPACE}" xmlns:journal="${JOURNAL_NAMESPACE}">`,
        `  <officialGazette name="bulletinOfficiel">`,
        `    <meta>`,
        identification({ work, number: issue.number, date, dateName: "publication", author: "#sgg" }, when, "      "),
        `      <publication date="${date}" name="bulletinOfficiel" showAs="الجريدة الرسمية" number="${escape(issue.number)}"/>`,
        ...REFERENCES.map((line) => `      ${line}`),
        `      <proprietary source="#journal">`,
        `        <journal:source href="${escape(issue.source)}"/>`,
        `      </proprietary>`,
        `    </meta>`,
        // The issue's index, when it has one.
        ...(structure.index.length > 0
            ? [
                  `    <coverPage>`,
                  `      <toc>`,
                  ...structure.texts.map(
                      (text, index) => `        <tocItem href="#cmp_${index + 1}" level="1">${escape(text.entry.title)}</tocItem>`,
                  ),
                  `      </toc>`,
                  `    </coverPage>`,
              ]
            : []),
        `    <collectionBody>`,
        ...structure.texts.map((text, index) => component(text, index, issue, when)),
        `    </collectionBody>`,
        `  </officialGazette>`,
        `</akomaNtoso>`,
        ``,
    ].join("\n");
}
