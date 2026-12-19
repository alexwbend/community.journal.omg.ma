# Case `dismissal` — Bennaceur c/ Logiservices Anfa SA (fictional demo dossier)

All people, companies, numbers and documents are invented. Every document starts with `FICTIONAL DOCUMENT — demo case file, journal.omg.ma`. The fictional collective agreement is marked as such.

**The case in five lines.** A warehouse operations manager (hired 03/09/2012, Casablanca, agent de maîtrise, base 8 300 MAD) is dismissed on 25/06/2026 for faute grave: the employer says he left the site at 16:40 on 14/05/2026 with a company truck and a pallet, without a bon de sortie. His badge says he left at 13:12:07; the truck was driven by a near-homonym with a bon visaed on the DG's instruction; the pallet reached Nouaceur. He sues in the labour chamber of the Tribunal de première instance de Casablanca (notice, severance, damages, 2025 overtime, paid leave). The case turns on the Code du travail (loi n° 65-99), the social security dahir (n° 1-72-184) and the company's internal rules (2019 version visaed/posted, 2024 version not).

**Layout.** `documents/` opening phase · `exhibits/turn-1…5/` documents added during the demo · `manifest.json` (path, title, language, date, kind, phase, chars, tokens) · `facts.md` answer key · `turns.md` demo script · `facts-figures.json` computed figures · `generate.py` + `gen/` generator.

**Rebuild.** `python3 generate.py` (Python 3 standard library only, fixed seeds, ~10 s). It regenerates the bulky records (badge logs, payslips, CNSS declarations, overtime registers, bank statements, vehicle log, planning, evaluations, mail archive, règlements intérieurs, GPS, WhatsApp, payroll ledger, CCTV index, WMS, expert report…) and rewrites `manifest.json`. Hand-written narrative documents (contracts, letters, minutes, pleadings, witness statements, Arabic filings) are plain files and are never overwritten; their `[meta]` line (second line) feeds the manifest.

**Sizes** (tokens estimated as chars/4.5 for French and Arabic; see `manifest.json` → `totals_by_phase`):

| Phase | Content | Tokens |
|---|---|---|
| opening | contracts, payslips 2012–2026, badge logs, CNSS, registers, vehicle log, mail export, bank statements, planning, evaluations, RI 2019/2024, procedure and petition | ≈ 793 K |
| turn-1 | employer's reply, witness statements, GPS trips and telemetry | ≈ 282 K |
| turn-2 | employee's WhatsApp exports, reply brief, medical certificate | ≈ 313 K |
| turn-3 | expert report + annexes, fictional collective agreement, direction WhatsApp, payroll ledger, 2026 mail | ≈ 408 K |
| turn-4 | CCTV index, WMS journal, gate-pass register, audit and notes | ≈ 411 K |
| turn-5 | inspectorate reply, witness statements, CNSS statement, badge and WMS extracts, 2019–2022 payroll ledger | ≈ 114 K |
| **later total** | | **≈ 1 529 K** |

Languages: French (business, HR, bulky records, informal messages with Darija in Latin script), Arabic (hearing minutes, petition, court orders and pleadings, delegate election, conciliation minutes). Legal citations in documents are placeholders `[[ART: <law>, <subject>]]`, to be filled from the real texts in the corpus. The demo assumes the real laws are present in the same session.
