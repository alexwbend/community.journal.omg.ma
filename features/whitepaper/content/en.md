## Summary

Morocco's law is public, but it is not usable as data. It arrives as PDFs of the Bulletin officiel, in Arabic and French, printed across more than a century, and as a separate stream for every institution that publishes anything. A citizen can read a page; a computer cannot quote an article, follow a reference, or say what the law was on a given date.

journal.omg.ma is an open corpus of Moroccan legal documents as structured, identified, linked data. Every text is read from its official source, kept with its provenance, converted to Akoma Ntoso 3.0, and given an identifier and a place in a graph. It is served as an API and read in a trilingual explorer, in Arabic, French and English.

The ambition is not a better search box over scans. It is to make the legal order computable: typed, addressable, time-indexed and connected, on open standards, in public.

## The problem

- A PDF is a picture of a page, not a document. Its articles have no anchors, its references are prose, and its structure lives in typography.
- Arabic and French editions publish the same law in two languages, but nothing joins them: no shared identifier, no article alignment.
- Each institution adds another format: bills from the SGG, decisions from regulators, notices from procurement, judgments from the courts.
- Legal publishers hold the corpus and an editorial index, closed. The state publishes a catalogue, not a corpus.
- Every tool that wants to work on Moroccan law rebuilds the same extraction from scratch, and no two results can be compared.

The cost falls on everyone who must answer a legal question: the administration that must implement its own law, the company that must comply, the citizen who must claim a right, the researcher who must measure.

## What we build: four primitives

**The corpus and its identifiers.** The Bulletin officiel from its earliest editions (1912 in French, 1913 in Arabic), its international-conventions editions, and the documents of the institutions that publish law: SGG bill tracking, parliament, procurement, the Justice Ministry's adala, the constitutional court, regulators, customs, courts, local bulletins, treaty status. Each document is an Akoma Ntoso act with article-level structure, joined across sources by a work hub: one work, its expressions, its manifestations.

**The graph.** Which text cites, amends, implements or delegates to which. An edge is a fact with an anchor in both texts, not a guess.

**Rules and the evaluator.** For each article, who must, may or must not do what, under which conditions, with which penalty. Rules are extracted as companions in a shared vocabulary, so obligations chain across acts. An evaluator then answers with a proof, a "why not", and the facts that are missing.

**Time.** The law in force at any date, and the bills that would change it. A point-in-time corpus is what turns a library into a system of record.

One work, many documents: a law is not a file. The Arabic and French editions are two expressions of one work, and every repost (a regulator's copy, a consolidated version) is attached to that work only when exactly one candidate answers; an ambiguity is recorded with its candidates and never guessed.

```
                       Work  (one law, one IRI)
                      /                        \
           Expression (ar)                Expression (fr)
                │                               │
        Manifestation                   Manifestation
        Bulletin officiel ar            Bulletin officiel fr
                ▲                               ▲
         adala's consolidated copy      regulator / procurement copies
```

## How it works

The pipeline acquires each source on its schedule, keeps the official document in object storage, and moves it through stages that never call each other: inspection, reading, index, location, extraction, conversion, companions, citations, categorization, review. Each stage reads from the database and writes back to it, and keeps its own progress there, so a stage can crash, restart or be rewritten without losing work. The queues are the ordering.

```
  sgg.gov.ma · parliament · regulators · courts · ...
                  │
                  ▼
         acquire ──────────► R2 (the official files)
                  │
                  ▼
    inspect ─► read ─► index ─► locate ─► extract
                  │
                  ▼
    convert (Akoma Ntoso 3.0, schema + fidelity) ─► companions ─► citations ─► categorization
                  │
                  ▼
    review (human decisions on flags) ─► api (JSON:API) ─► explorer · chat · partners
```

Beside the enrichment, two collectors run on their own clock over every source table: the registry, which types each row the way Akoma Ntoso types a document and mints its Work and Expression IRIs once, and the work hub, which joins the reposts and the typed edges between works.

Conversion is gated twice: against the Akoma Ntoso schema, and against the source, by measuring fidelity to the original text. What the gate cannot settle goes to human review. The API is JSON:API 1.1 described by OpenAPI; the database client is generated from the pipeline's schema, so the stages and the readers agree on one contract.

Everything is one image, observable, and reproducible.

## The corpus today

The sources acquired or scoped, and where each stands. A workflow that exists but has not yet run against the database is *drafted*; a portal that blocks a pass is *deferred*, never bypassed. The coverage page is the live version of this table.

| Source | What it brings | Status |
|---|---|---|
| Bulletin officiel (sgg.gov.ma) | Arabic, French and international-conventions editions, issues and their indexes | running, daily |
| Bill tracking (sgg.gov.ma) | bills, impact studies, Conseil de gouvernement agendas | running (text layer) |
| Parliament | the two chambers' bills and texts, and parlement.ma | running |
| Constitutional court | decisions | running |
| Procurement (marchespublics.gov.ma) | cahiers des charges and normative procurement documents | running |
| Adala (Ministry of Justice) | published texts and consolidated versions | running |
| Regulators | BAM and AMMC circulars and decisions | running |
| Courts | mahakim.ma, courdecassation.ma, cspj.ma | drafted; F5 gates and unreachable hosts defer the pass |
| Other regulators and authorities | ACAPS, ANRT, CNDP, HACA, Office des Changes, DGI, AUTT, CESE, Conseil de la concurrence, Cour des comptes, Douane | drafted, portal by portal; F5 fronts defer what they block (Douane's listing, DGI's WCM area) |
| Local bulletins | Bulletin officiel des collectivités territoriales, annonces légales, urban-planning documents, communal acts | drafted |
| Treaties | the reviewed status of ratified conventions | status store, checked nightly |
| Historical gazettes | archive.org for pre-1912 and colonial gazettes | drafted, deferred until listed |
| Legislation portal (service-public.ma) | legislation sources | drafted, deferred (403) |

## The product layer

The corpus is one thing; what reads it is another. One API serves the public explorer (issues, entries, texts, search), the JSON:API and OpenAPI surface for machines, the dataset surface for research (immutable snapshots of the corpus tables, with a manifest, checksums and a changelog, so a result can cite the version it pinned), the chat over the corpus for signed-in accounts, the research page, and the backoffice where operators review the corpus, the registry and the pipeline.

The regulatory watch is the first product that is not the corpus itself: an organization watches portals, its people read and triage what arrives, and a digest reports the window. Identity is the account's; the organization's role is the API's, so a caller who is not a member learns nothing.

```
  portal document ──► RegulatorDocument (public api)
                           │
                           ▼
                  watchlists (portal · sections · keywords)
                           │
                           ▼
                  triage (new · reading · action · dismissed · archived)
                           │
                           ▼
                  notes · assignee ──► digest (window, CSV)
```

## What is new

**Open standards, end to end.** Akoma Ntoso 3.0 for the documents, LegalRuleML for the rules, EuroVoc for the vocabulary, JSON:API and OpenAPI for the service. No proprietary format in the chain.

**Article-level addressability.** A stable identifier per document and an anchor per article, so a claim can point at the exact provision it is about.

**Bilingual alignment.** The Arabic and French editions are expressions of the same work, not two unrelated corpora: the corpus is a parallel legal text spanning a century.

**Provenance.** From the served fragment back to the official PDF: source, date, edition, page, conversion. Nothing is asserted without the document that says it.

**Honest coverage.** The registry counts what was acquired and what carries an identity; documents still pending are published as pending, not hidden. The coverage page shows what the pipeline runs and what it does not run yet. A gap is a stated fact.

**A pipeline you can inspect.** The stages, their queues, their failures and their cost are visible to the operators; the model lanes, the pauses and the spend are part of the system, not a secret.

**Trilingual by design.** Arabic (right to left), French and English, one URL per page, logical layout throughout.

**One corpus, public and private readings.** The same API serves the open corpus and an organization's own reading of it (triage, notes, watchlists), separated by membership, not by a fork of the data.

## Who it serves

- **The state.** A ledger of the state's obedience to its own law: every "the modalities are fixed by regulation", every deadline, every delegation, followed from the law that creates it to the text that fulfils it, or does not. Consolidation as a by-product. Constitutional hygiene before the exception d'inconstitutionnalité reaches every litigant. Procedures with a legal basis.
- **The economy.** The most legible jurisdiction for investors: an obligation registry per activity, size and region, bilingual, with change alerts. Compliance as an API. Due diligence at machine speed. Procurement integrity. The pricing of legal risk.
- **Society.** Rights delivered proactively instead of claimed. Accountability by the press and NGOs, with article anchors. A descriptive reading of the corpus by gender, status and nationality. Consultation on drafts people can understand. Legal education.
- **Science.** A computational history of the state since 1912. An article-aligned Arabic–French legal parallel corpus, and benchmarks whose gold answers are proofs.

## Principles

1. **Open by default.** The source code, the standards and the API are public.
2. **The official document is the source of truth.** We do not overwrite a source that changes; we flag the change and keep both.
3. **No silent gaps.** What is missing is counted and shown.
4. **Answers that can be checked.** A rule carries its text; a conclusion carries its proof.
5. **People where machines end.** Human review is a stage, not an exception.

## Where it goes

The corpus is already served: the explorer reads every issue, the API serves issues, entries and texts as JSON:API, the chat answers over the corpus (the evaluator decides a case against an act's rules companion there), and the coverage page reports both the registry and the roadmap.

Acquisition has widened from the gazette to the institutions around it: regulators, courts, customs, local bulletins, treaties. Most of those workflows are drafted and run portal by portal as each one opens; an F5 front or an unreachable host is recorded and deferred, not worked around.

The next layer is the one that makes law computable: rule companions across the corpus, consolidation, and the legislative simulator that runs a bill against the legal order before it is voted. Each is a stage on the same corpus, and each is useful on its own.

The corpus grows in public. Read the coverage, query the API, or open the source.
