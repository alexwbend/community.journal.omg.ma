# turns.md — demo script

Persona: **counsel for the employee** (Maître Saïd Benchekroun), preparing the case for the 14/12/2026 hearing and then a draft judgement. Language of the questions: English; the documents are French and Arabic. The opening context is `documents/` (≈ 793 K tokens) plus the real laws acquired from the corpus (Code du travail loi n° 65-99, social security dahir n° 1-72-184, optionally loi n° 09-08). Each turn adds its `exhibits/turn-n/` set to the same session.

Laws are named by **subject**; the answer must retrieve the real article from the corpus (this case file contains placeholders `[[ART: …]]` only).

---

## Opening question (no new exhibits) — ≈ 793 K tokens in context
**Q0.** "Read the whole file. On the facts of 14 May 2026, can the employer's allegation in the dismissal letter stand? Tell me exactly where the badge and gate records contradict the letter, and who actually drove the truck."

- Documents to combine (far apart): `documents/procedure/lettre-licenciement-2026-06-25.md` ↔ `documents/badge-logs/2026/badgeuse-0457-2026-05.csv` (13:12:07) ↔ `documents/registre-vehicules/2026/vehicules-2026-05.csv` (16:42:18, BENACER 0463, BS-26-0747, visa IT) ↔ `documents/planning/2026/planning-2026-05-11.csv` (13/05 update) ↔ `documents/emails/2026/messagerie-2026-05.txt` (14/05 20:15) ↔ `documents/entreprise/organigramme-2026.md` (BENACER vs BENNACEUR).
- Laws: definition of faute grave and the burden on the employer to prove it (Code du travail).
- Expected gist: he left at 13:12:07; the truck left 3 h 30 later driven by Abdelillah BENACER (not Bennaceur) with a bon de sortie visaed by the DG's assistant; the letter's "vers 16h40 … à bord" and "sans bon" are unsupported; beware the near-homonym and the 03/12/2025 early exit (13:05:33).

## Turn 1 — the employer's reply and exhibits (`exhibits/turn-1/`, ≈ 282 K tokens; context ≈ 1.07 M + laws)
**Q1.** "The employer has now filed its reply and exhibits. Test its version of events against the records: what does it claim about the badge, the knowledge date and the règlement intérieur, and which of its own exhibits contradict those claims?"

- Documents: `exhibits/turn-1/conclusions-employeur-2026-10-12.md` (re-entry through P2 without badge; knowledge 20/05; hearing 18/06 "typo" 19/06; RI "approved internally"), `attestation-rhazi-2026-06-01.md`, `attestation-elkhattabi-2026-06-02.md`, `rapport-incident-2026-05-15.md`, `note-de-service-2024-10-01.md`, `gps-telemetrie/telemetrie-flotte-2026-05-14.csv` ↔ `documents/emails/2026/messagerie-2026-05.txt` L.78 (DG 15/05) ↔ `documents/emails/2024/messagerie-2024-12.txt` L.8/L.20 ↔ `documents/reglement-interieur/*` ↔ the vehicle log.
- Laws: delay between knowledge of the fault and sanction/hearing; conditions of validity and opposability of the règlement intérieur (visa of the inspection du travail, posting).
- Expected gist: GPS shows 8745-B-6 leaving at 16:42:18 with driver 0463; the DG's 15/05 email and the 24/06 hearing chain make the delay 34 days to the hearing and 41 to the letter date; the DRH's own email says the RI 2024 was never posted; Elkhattabi's report says "sans perte de marchandise"; Rhazi's "15h50 order by Bennaceur" is impossible (he left 13:12, and Rhazi himself released the list at 15:30 — visible later in turn 4).

## Turn 2 — the employee's WhatsApp and reply (`exhibits/turn-2/`, ≈ 313 K tokens; context ≈ 1.38 M)
**Q2.** "Here is the employee's WhatsApp export and our reply brief. Reconstruct 13–14 May from the messages: who authorised his absence, who ordered the Nouaceur transfer, and what does the history of messages show about how inter-site transfers were handled?"

- Documents: `exhibits/turn-2/whatsapp/conversation-dg.txt` L.10–12 and 03/02/2022 line; `groupe-equipe-quai-casa.txt` (13/05 17:41, 14/05 12:52–12:55, 16:07, 17:36, 12/06/2024 Mourad "signe toi-même"); `certificat-medical-2026-05-14.md` (14:05) ↔ `documents/emails/2019/messagerie-2019-03.txt` L.34 ↔ `documents/emails/2021/messagerie-2021-11.txt` L.106 ↔ `documents/reglement-interieur/reglement-interieur-2019.md` art. 11 ↔ vehicle log (visa `AB` in 967 bons).
- Laws: faute grave and tolerated practices (employer's conduct as exculpatory evidence); burden of proof.
- Expected gist: DG gave permission 12:47 and himself mentioned the Nouaceur transfer; the same practice was authorised in 2019 (Benhaddou), 2021 (DG), 2022 (DG), 2024 (Elkhattabi) and the employee's own visa was accepted on 967 bons since 07/2024; the RI 2019 itself allows urgent loading before the bon.

## Turn 3 — expert report, collective agreement, direction chat, 2026 mail (`exhibits/turn-3/`, ≈ 408 K tokens; context ≈ 1.79 M)
**Q3.** "The court-appointed accountant has filed his report and the employer disclosed its management WhatsApp group. Establish the employee's seniority and reference salary, then compute what the employer owes for 2025 overtime, paid leave and the 2022 CNSS gap, and tell me where the employer's own subsidiary calculation goes wrong."

- Documents: `exhibits/turn-3/expertise/rapport-expert-comptable.md` + annexes 1–3 ↔ `documents/payslips/2023/bulletin-2023-03.txt` L.11 / `…-04.txt` L.11 ↔ `documents/payslips/2012/bulletin-2012-09.txt` ↔ `documents/contrat/01-…`, `02-…` ↔ `exhibits/turn-1/calcul-subsidiaire-employeur.md` ↔ `documents/procedure/solde-de-tout-compte-2026-06-30.md` ↔ `documents/registre-heures-sup/2025/*` ↔ `documents/badge-logs/2025/*` ↔ `documents/cnss/2022/*` ↔ `documents/emails/2023/messagerie-2023-03.txt` L.21 ↔ `exhibits/turn-3/whatsapp-direction/groupe-direction.txt` (14/01/2025, 24/06, 30/06/2026) ↔ the fictional collective agreement arts. 3, 5, 7, 9.
- Laws: seniority/CDD continuity; notice duration and severance scale; damages range; overtime pay and surcharge; paid-leave carry-over and compensation; employer's duty to declare wages and days to the CNSS (dahir 1-72-184); prescription of salary claims.
- Expected gist: seniority from 03/09/2012 (13 y 9 m 22 d), base 8 300 (not 7 200), average gross last 12 months 11 054,81 (10 259,39 without the 13th), 233,25 h of 2025 overtime = 14 570,49 MAD, leave 47,5 d = 17 438,20 MAD, CNSS 2022: 216 days declared instead of 312 (wage gap 33 789,19); the employer's subsidiary calculation uses wrong base, wrong start date, 12 leave days and zero overtime; the letter was antedated (chat 24/06 and 30/06). Scales applied from the real texts; note the court-competence caveat on CNSS.

## Turn 4 — CCTV index, WMS log, bon register (`exhibits/turn-4/`, ≈ 411 K tokens; context ≈ 2.2 M)
**Q4.** "The employer has finally disclosed the CCTV index, the WMS journal and the 2026 gate-pass register. What do they prove about the pallet and about the employee's presence, and is there anything missing or inconsistent in the disclosure?"

- Documents: `exhibits/turn-4/videosurveillance/index-extractions-2026-05-14.csv` L.1639, L.2439, L.2222 ↔ `note-direction-video-quai3.md` ↔ `politique-conservation-videosurveillance.md` ↔ `wms/wms-mouvements-2026-05-11.csv` L.974–1394 ↔ `registre-bons-de-sortie-2026.csv` ↔ `rapport-audit-stock-nouaceur-2026-05-22.md` ↔ `documents/procedure/lettre-licenciement-2026-06-25.md` ("pas retrouvée à l'inventaire du 20/05") ↔ `exhibits/turn-3/messagerie-2026/messagerie-complement-2026-05.txt` (20/05 11:05 and 14:12).
- Laws: faute grave (intent, damage); evidence and loyalty in the collection of evidence; (optional) data protection for CCTV (loi n° 09-08).
- Expected gist: the pallet was received at Nouaceur at 17:34:12, the Casablanca sortie validated 15/05 08:47; the employee's WMS session ends 13:03; the QUAI-3 gap 15:47:00–16:12:30 coincides with the loading; employer's 20/05 internal mail shows it knew the pallet was not lost; the DG's instruction to use 20/05 as "knowledge date" (turn 1 + 3) undermines the letter; the footage deletion/non-information of the employee is a further point.

## Turn 5 — inspection du travail, witnesses, CNSS statement, badge and WMS extracts (`exhibits/turn-5/`, ≈ 114 K tokens; context ≈ 2.3 M)
**Q5.** "Last exhibits: the labour inspectorate's reply, the witness statements, the CNSS career statement and the full badge extract. Do they settle the règlement intérieur, the delegate and the driver questions? List every point where the employer's file is now contradicted by a neutral or official document."

- Documents: `exhibits/turn-5/reponse-inspection-visa-ri-2026-11-30.md` ↔ `documents/reglement-interieur/reglement-interieur-2024.md` art. 31 ↔ `pv-conciliation-inspection-2026-07-14.md` ↔ `attestation-ouazzani-2026-11-22.md` ↔ `documents/entreprise/pv-election-delegues-2024-06-14.md` ↔ `attestation-benhaddou-2026-11-20.md` ↔ `attestation-benacer-2026-11-23.md` ↔ `cnss/releve-de-carriere-cnss.csv` L.18–19 ↔ `badgeuse-tous-badges/*` (0457 out 13:12:07; 0463 out 18:25:36) ↔ `wms/connexions-wms-2026.csv` ↔ the 2022 CNSS bordereaux.
- Laws: règlement intérieur (visa, posting) and its opposability; delegate's assistance at the hearing; CNSS declarations.
- Expected gist: no visa was ever issued for the 2024 RI (returned 17/10/2024, never resubmitted); the delegate was at work on 18/06; BENACER confirms he drove; the CNSS statement shows 216 days for 2022; the badge extract (all staff) confirms nobody badged for Bennaceur after 13:12:07; employer's "P2 without badge" theory has no support.

## Turn 6 — final: reasoned draft judgement (no new exhibits; context ≈ 2.3 M + laws)
**Q6.** "Draft the reasoned judgement the court should render: summary of facts and claims, issues, the findings on each (faute grave, procedure, règlement intérieur, the 2017 warnings, seniority and reference salary, notice, severance, damages, 2025 overtime, paid leave, CNSS 2022), each tied to the specific documents and to the specific articles of the Code du travail and of the social security dahir; give figures and a dispositif. Flag what remains uncertain."

- Must combine: all of F1–F16 (see `facts.md`) with the articles of the real laws on: definition and list of fautes graves; delay to sanction after knowledge; hearing and assistance by the delegate; notification of the dismissal; validity/opposability of the règlement intérieur; notice (agent de maîtrise); severance by tranche; damages range; overtime surcharge; paid leave; certificate of work; CNSS declaration duty; limitation of salary claims.
- Expected gist (the draft is correct if it): finds the dismissal without proven faute grave and procedurally irregular on at least three independent grounds (delay, delegate/hearing, clause not opposable/practice tolerated) and uses the **8 300 MAD / 03/09/2012 / 12-month average (11 054,81)** inputs; awards notice, severance and damages according to the legal scales; grants 14 570,49 MAD (2025 overtime) and 17 438,20 MAD (leave) and orders the work certificate; deals with CNSS 2022 (regularisation / reservation on competence); rejects the employer's subsidiary calculation point by point; notes the fictional collective agreement as illustrative only; cites documents by path/line and articles by number from the corpus; flags the uncertainties listed in `facts.md` §D.4.

---
### Mechanical checks (quotes and figures)
`grep -n "14/05/2026;13:12:07;0457;P1;SORTIE" documents/badge-logs/2026/badgeuse-0457-2026-05.csv` · `grep -n "16:42:18;SORTIE;8745-B-6" documents/registre-vehicules/2026/vehicules-2026-05.csv` · `grep -h "108745236" documents/cnss/2022/*.csv | cut -d';' -f3 | sort | uniq -c` (→ 12 × `18`) · `grep -c "supplémentaires" documents/payslips/2025/*.txt` (all 0) · total of `documents/registre-heures-sup/2025/*.csv` employee line = 233,25 · `facts-figures.json`.
