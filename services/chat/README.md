# The chat

The professional's reading and decision surface over the corpus: what the law says (retrieval
over the Bulletin officiel) and what it decides for a case (the rule companions, evaluated by
`s(CASP)` with the TypeScript oracle as the reference). The model is a translator and a writer
inside that surface - it reads a question into a case and it composes prose from passages - and
it is never the authority.

## The contract

Every change to the chat keeps these. A change that breaks one is not a feature.

1. **One authority per claim.** The solver decides rule verdicts; the model only composes from
   retrieved passages. No model restates a solver's answer, and no solver decides what retrieval
   means.
2. **Text is canonical.** Every rich message flattens to the text that is shown and stored
   (`blocksText` in `blocks.ts`). No richness exists only in the client: blocks are persisted with
   the message, and a message without blocks renders as its text.
3. **Nothing is invented.** Facts come only from the professional's words, an act is never
   guessed (an unclear one becomes a question, `steer` with reason `act`), and a reference points
   only at something that exists.
4. **Uncertainty is a first-class outcome.** *Undecided* is said with what would decide it
   (`needs` lines, and a `steer` block naming the facts to add) - never hidden behind a hedge.
5. **The professional steers; the system proposes.** Suggestions and options are offers. The only
   input to a new evaluation is the professional's own message, sent by them.
6. **Internals never surface.** No predicate names, no raw JSON, no stacktraces. A why is a
   derivation in the act's own terms (`because`, `not met`, `overridden by`, `needs`).
7. **The engine is replaceable; the message contract is not.** `s(CASP)`/oracle, model providers
   and renderers change under the block vocabulary without the window noticing.

Scope: the chat adds no solving power, no sources and no open-ended assistant behaviour. The
solver's semantics, the oracle and the fenced JSON scenario block are not the chat's to change.

## Messages are blocks

`blocks.ts` is the machine-readable form of this section. A message is a list of blocks; `text` is
their English flattening, always written.

| block | carries | who builds it |
| --- | --- | --- |
| `text` | prose; `markdown: true` only for model prose | retrieval path, rules path |
| `evaluation` | act, title, date, asOf, backend, verdict groups, notes | `answerRules` from `core/services/evaluate` |
| `references` | the cited entries, numbered as the answer cites them (`[n]`) | retrieval path |
| `steer` | why the answer is blocked (`act` / `facts` / `conflict`) and options: `fill` the composer or `send` a question | `readCase` ambiguity, evaluation's missing facts |
| `suggestions` | up to three follow-up questions, model-proposed, validated | `suggest.ts` |
| `error` | a failure, in words | the route |

The UI localizes its own labels (section headings, modality badges, why-line prefixes) from
machine values; the server sends data, not presentation. Legal statements and relation names keep
the act's original terms and are never translated.

For a rules answer, the deterministic next step is the `steer` block (the facts that would decide
the rest); model suggestions are follow-up questions on top of it. Suggestion failure is silent:
no suggestions, no error.

## The files

- `blocks.ts` - the wire vocabulary, guards and flattening. Pure, shared by api and web.
- `rules.ts` - reads a professional's words into a case against a companion act's vocabulary.
- `steer.ts` - the way forward when the reading cannot answer as asked: the act to pick, the facts to add.
- `suggest.ts` - proposes follow-up questions.
- `retrieval.ts` - finds passages and states the confinement the answer is written under.
- `model.ts` - the one interface to the model providers.
