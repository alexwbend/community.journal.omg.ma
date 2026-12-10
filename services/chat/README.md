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
| `case` | the case as it was read: its facts and open relations as lines, and the evaluator's request | `answerRules`, from the reading |
| `evaluation` | act, title, date, asOf, backend, verdict groups, notes | `answerRules` from `core/services/evaluate` |
| `references` | the cited entries, numbered as the answer cites them (`[n]`), each with the article it was (`eId`, `label`) when the passage was one; none when the answer cites nothing | retrieval path |
| `scope` | where the answer could look (`references` / `first` / `corpus`), the sources referenced, the hints in force | the route, from the question's references and hints |
| `steer` | why the answer is blocked (`act` / `facts`) and options: `fill` the composer or `send` a question | `readCase` ambiguity, evaluation's missing facts |
| `suggestions` | up to three follow-up questions, model-proposed, validated | `suggest.ts` |
| `error` | a failure, in words for the professional - never a provider's, a query's or a solver's own | the route, kept in history |

The UI localizes its own labels (section headings, modality badges, why-line prefixes) from
machine values; the server sends data, not presentation. Legal statements and relation names keep
the act's original terms and are never translated.

A rules answer opens with its `case` block: the reading is a model's, so the facts a verdict was
decided on are always shown, for the professional to check and correct. The block also keeps the
request itself; the next turn amends that case (`lastCase`, `readCase`'s `prior`) instead of
re-reading the thread, so a fact stated five turns ago is still in the case. The window shows the
lines, never the request.

Suggestions never hold an answer: the message is kept and `done` is sent first, then the
suggestions are proposed and arrive as one more block, added to the stored message.

For a rules answer, the deterministic next step is the `steer` block (the facts that would decide
the rest); model suggestions are follow-up questions on top of it. Suggestion failure is silent:
no suggestions, no error.

## The workbench: scope, references, hints, dossiers

`scope.ts` is the machine-readable form of this section.

The professional steers what a question is asked against (contract rule 5), and the answer says
it back (rule 3 - an answer never looks wider than it was):

- **References.** A question may carry sources: a text of the corpus by its address, or one
  element of its act by its eId. Only the address is read; the corpus names it. With references,
  the answer is drawn from them **alone** - `widen` is the one visible switch that also searches
  the corpus after them. A referenced act is read by its articles (`articles.ts`): all of them
  when they fit the prompt, the ones holding the question's words when they do not - so a
  passage is an article, and its citation lands on the article. A reference that is not in the
  corpus is refused by name, never answered around.
- **Hints.** The edition, the kind of text, the period, the date the question stands at
  (`asOf`: nothing published later is read, and a case without a date of its own is decided at
  it) and a free note. The note goes to the model as the professional's guidance and is never a
  source: the confinement forbids citing it or taking a fact from it. An unknown or malformed
  hint is refused, not ignored - a hint that silently did nothing would be a lie about the scope.
- **The scope binds the solver too.** With references and no widening, a case is read only
  against the referenced acts' companions.
- **Dossiers.** A dossier is one matter and the unit of isolation: several conversations, the
  sources pinned to it, its standing hints. A question in a dossier's conversation that names no
  references inherits the pins, and one that names no hints the standing hints; nothing of one
  dossier is read while answering in another. Deleting a dossier deletes what is in it.
- **Said back.** The question's message and the answer's both carry a `scope` block; it flattens
  to words like everything else, and it is kept out of the turns a later reading is shown (it
  frames a message, it is not what was said).

Hints are the professional's. The system offering hints of its own (a proposed period, a likely
act) is a later step, and would arrive as offers (`steer`, `suggestions`), never applied unasked.

The window (`features/chat`): dossiers and conversations on the rail, the thread, and a reader
pane beside it where every citation opens at its article and drills on - the act, the text, what
it cites and what cites it, its rules, its printed page; an article or a text goes back to the
composer as a reference, or to the dossier as a pin.

## The files

- `blocks.ts` - the wire vocabulary, guards and flattening. Pure, shared by api and web.
- `rules.ts` - reads a professional's words into a case against a companion act's vocabulary.
- `steer.ts` - the way forward when the reading cannot answer as asked: the act to pick, the facts to add.
- `suggest.ts` - proposes follow-up questions.
- `scope.ts` - what a question is asked under: sources, hints, the scope's mode and its words. Pure, shared by api and web.
- `articles.ts` - an act cut by its articles, and the articles a question is shown. Pure.
- `retrieval.ts` - reads the referenced sources, finds passages under the hints, and states the confinement the answer is written under.
- `model.ts` - the one interface to the model providers.
