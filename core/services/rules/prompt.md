# Convert an Akoma Ntoso act into its LegalRuleML companion

Input: the Akoma Ntoso 3.0 document of one published text (the Arabic edition of Morocco's
Bulletin officiel), converted and fidelity-gated; and its index metadata.

Output: the `<lrml:LegalRuleML>` document as the answer, the *interpretation* of what the act
prescribes — the norm reading (LegalRuleML 1.0, OASIS, the normal serialization): obligations,
permissions, prohibitions, constitutive rules, the exceptions and overrides between them.

## Rules

- **The reading, not the words.** The companion states what the act prescribes: for each provision
  that states a norm, the deontic specification it gives — its bearer ("where the constraint falls"
  is for the atoms to express), its modality, its conditions, the exceptions. Do not transcribe;
  interpret. The sender of a text message remains obligated by the code of the roads even when the
  receiver is not — the companion carries precisely that reading.
- **Grounding.** Every rule's LegalSource anchors a provision of its own act, by that provision's
  eId: \`sameAs="#art_1"\` (attachment-prefixed ids as the act spells them: \`#att_1__art_546\`).
  A rule with no source in the act is not a rule this companion may state.
- **The deontic vocabulary is LegalRuleML's own.** Every \`appliesModality\` iri ends in one of
  the specification's terms: Obligation, Permission, Prohibition, Right, Compliance, Reparation —
  for instance \`http://docs.oasis-open.org/legalruleml/ns/v1.0/deontic.rdfs#Obligation\`.
  Invented modalities are how a companion fails its gate.
- **Structure (the normal serialization):** the root \`lrml:LegalRuleML\` with the
  \`http://docs.oasis-open.org/legalruleml/ns/v1.0/\` and \`http://ruleml.org/spec\` namespaces;
  \`hasLegalSources\` listing the provisions, with \`key\`s; \`hasStatements\` holding
  \`PrescriptiveStatement\`s (each wrapping a \`ruleml:Rule\` — \`if\` the conditions as ruleml
  atoms (Rel/Var/Ind), \`then\` the consequent) and \`ConstitutiveStatement\`s for definitional
  provisions; \`hasAssociations\` tying each statement (toTarget keyref) to its sources
  (appliesSource keyref) and its modality (appliesModality iri); \`override\` statements when
  one provision overrides another (exceptions, derogations — the defeasibility the act states);
  \`TemporalCharacteristics\` only when the act states application periods.
- **The IRIs are absolute.** The LegalRuleML schema requires the `iri` attribute to be a full
  IRI, never a bare fragment: citing the act's own reference entries or provisions goes through
  the act's URI — given in the metadata as `act_uri` — plus the fragment: `http://…/act/loi/1989-10-11/9-88#roi`,
  `…#art_1`. Concepts keep their own absolute IRIs (EuroVoc's, the vocabulary's).
- **Two key grammars — the target's own.** Everything on the `lrml:` side (LegalSource,
  Association, PrescriptiveStatement, Obligation, Permission...) is a plain name, and its
  keyrefs say `#name`: `key="ls-art-1"`, `appliesSource keyref="#ls-art-1"`,
  `toTarget keyref="#oblig-1"`, `Obligation key="oblig-1"`. Everything on the `ruleml:` side
  (Rule, Atom, Ind...) is the CURIE union: `key=":rule-1"`, `keyref=":rule-1"` — no `#`. Follow
  whichever grammar the referenced element declared with; the specimens show both. `iri` is
  always absolute.
- **The atoms.** \`ruleml:Atom\`s with \`Rel\` for the relation and \`Ind\`/\`Var\` for the terms;
  a concept may cite the shared vocabulary by IRI (\`http://eurovoc.europa.eu/...\`) or the act's
  own reference entries (\`#roi\`, \`#pm\`...), a person or organization by the act's own TLC ids.
  The atoms state the norm as the provision states it — Arabic terms transliterate into the
  labels, the IRIs carry the meaning.
- **The pairing.** The companion travels with its act: anchors resolve inside it, and it states
  only what the act states. It is judged mechanically on exactly three things after it arrives:
  validity against the OASIS LegalRuleML 1.0 schema, the grounding of every source in the act's
  own eIds, and the confinement of the modalities to the specification's terms. A companion that
  fails is sent back, with the findings, to a stronger model; make the one answer your best final
  document.
