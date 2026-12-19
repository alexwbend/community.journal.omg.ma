# facts.md — answer key (written before the demo is run)

Case: **Bennaceur c/ Logiservices Anfa SA** (fictional), Tribunal de première instance de Casablanca, chambre sociale, dossier 4417/1501/2026.
Paths are relative to this folder. "L." = line number in the file as generated. Figures are reproducible: `facts-figures.json` is written by `generate.py`.
Quotes in `code` can be checked with a plain substring search. Legal provisions are *not* cited here: where a rule is needed, the key says which subject of the real law applies.

## Cast, in 8 lines
Employee: Abdelilah **BENNACEUR** (matricule M0312, badge 0457, CNSS 108745236, born 14/02/1977), hired 03/09/2012, agent de maîtrise, "Responsable d'exploitation entrepôt" since 01/04/2023, base 8 300 MAD.
Employer: Logiservices Anfa SA. DG Hicham LAMRANI · DRH Salma GHANNAM · Directeur de site Mourad ELKHATTABI · Resp. transport Fouad RHAZI · assistante de la DG Imane TAHIRI · déléguée des salariés Naima OUAZZANI · ex-directeur d'exploitation Youssef BENHADDOU (left 06/2021).
Driver of the truck: Abdelillah **BENACER** (matricule M0587, badge 0463) — near-homonym of the employee.
Incident: Thursday **14/05/2026**, pallet `PAL-2026-051433` (Maison Nadia Distribution, 48 cartons, 62 400 MAD), truck `8745-B-6`, transfer order `TR-26-0873` to the Nouaceur site.
Procedure: HR/DG know 14–15/05 → dispense 18/05 → convocation 05/06 → hearing 18/06 → letter dated 25/06 → posted 30/06 → delivered 02/07 → inspection conciliation 14/07 → petition 03/08.

## A. Decisive facts (each needs two or more documents far apart)

### F1 — The employee left at 13:12:07, 3 h 30 before the truck (bulky record)
- `documents/badge-logs/2026/badgeuse-0457-2026-05.csv` L.60 : `14/05/2026;13:12:07;0457;P1;SORTIE;OK` (last event of the day; no later event for badge 0457).
- Against `documents/procedure/lettre-licenciement-2026-06-25.md` ("vers 16h40, vous avez quitté le site de Casablanca à bord du camion") and `documents/procedure/convocation-entretien-2026-06-05.md` ("vous avez quitté le site au même moment").
- Corroboration, far apart: `documents/planning/2026/planning-2026-05-11.csv` L.16 (update of 13/05 17:40: absent from 13h, "accord de H. Lamrani"); `exhibits/turn-2/whatsapp/conversation-dg.txt` L.10–12 (12:44–12:48); `exhibits/turn-2/certificat-medical-2026-05-14.md` (consultation 14:05–15:10); `exhibits/turn-4/videosurveillance/index-extractions-2026-05-14.csv` L.1639 (P1, 13:12:04–13:12:19, badge 0457); `exhibits/turn-5/wms/connexions-wms-2026.csv` (abennaceur last logout 13:03:41, nothing after); `exhibits/turn-5/badgeuse-tous-badges/…csv` (0457 SORTIE 13:12:07, no re-entry).
- Reading: the employee was not on site at 16:40; the letter's central allegation is materially wrong. The employer's later theory (re-entry through P2 without badge, turn 1) is contradicted by the CCTV/badge/WMS records of turns 4–5.

### F2 — The truck left at 16:42:18 driven by BENACER, with a bon de sortie visé by the DG's assistant (bulky record)
- `documents/registre-vehicules/2026/vehicules-2026-05.csv` L.167 : `14/05/2026;16:42:18;SORTIE;8745-B-6;camion PL;Abdelillah BENACER;0463;BS-26-0747;IT;Site Nouaceur` ; return L.170 `18:21:05;ENTREE`.
- Against the letter: "sans bon de sortie visé par le Directeur de site" and an implied driver = the employee. The bon exists (BS-26-0747, visa `IT` = Imane Tahiri, "sur instruction DG": `exhibits/turn-4/wms/registre-bons-de-sortie-2026.csv`, the BS-26-0747 line).
- Further: `exhibits/turn-1/gps-telemetrie/telemetrie-flotte-2026-05-14.csv` (8745-B-6 moves from 16:42:18, stops at the Nouaceur geofence ~17:26–17:52, returns 18:21); `exhibits/turn-5/attestation-benacer-2026-11-23.md`; `exhibits/turn-5/badgeuse-tous-badges/` (0463 in 07:55:12, out 18:25:36).
- Reading: driver ≠ employee; a signed bon existed (visa by the DG's assistant on the DG's instruction). The only missing element is the *site director's* visa.

### F3 — Name red herring: BENACER ≠ BENNACEUR
Registers, GPS, CCTV, the vehicle log and the badge extract contain both `BENACER Abdelillah` (0463, M0587) and `BENNACEUR Abdelilah` (0457, M0312). A search on "Abdelilah Bennaceur" in the vehicle log or telemetry must return nothing as driver. The 2026 org chart (`documents/entreprise/organigramme-2026.md`) states the two are often confused.

### F4 — The employer knew from 14–15/05/2026, not 20/05 (delay)
- `documents/emails/2026/messagerie-2026-05.txt` L.66 (14/05 20:15, Elkhattabi → DG) and L.78 (15/05 09:12, DG → DRH: "J'estime que c'est une faute grave") and L.90 (10:03, DRH: "Je prépare le dossier disciplinaire") ; `exhibits/turn-3/whatsapp-direction/groupe-direction.txt` (15/05 09:15 DG "on tient une faute grave"; 20/05 14:20 "la date de connaissance des faits dans la lettre sera celle de l'inventaire du 20"); `exhibits/turn-3/messagerie-2026/messagerie-complement-2026-05.txt` (20/05 14:12 DG to Elkhattabi, same instruction).
- Against `documents/procedure/lettre-licenciement-2026-06-25.md` ("inventaire contradictoire du 20/05/2026, à l'issue duquel la direction a eu connaissance complète des faits") and `exhibits/turn-1/conclusions-employeur-2026-10-12.md`.
- Intervals from 15/05: convocation 05/06 = 21 days; hearing 18/06 = 34 days; letter date 25/06 = 41 days; posting 30/06 = 46 days; delivery 02/07 = 48 days. Reading: apply the legal delay for sanctioning a fault after the employer's knowledge, counted from 14/15 May, with the employer's own messages showing the 20/05 date was chosen for the file.
- Also: `documents/emails/2026/messagerie-2026-05.txt` L.205 (27/05) and `…2026-06.txt` L.8 (02/06): the convocation was delayed because of a legal note and the delegate's leave; DG: "pas besoin d'attendre la déléguée".

### F5 — The dates of the procedure contradict each other
- Convocation: hearing 18/06/2026 10:00 (`convocation-entretien-2026-06-05.md`). Minutes: held 18/06 but "حُرر … في 22/06/2026" (`proces-verbal-entretien-2026-06-18.md`). Letter: "entretien … tenu le **19/06/2026**" and "expédiée ce jour" dated 25/06 (`lettre-licenciement-2026-06-25.md`). Postal receipt: **deposited 30/06/2026 15:12**, delivered 02/07 10:31 (`recepisse-lettre-recommandee-2026-06-30.md`). Employer's own admission that 19/06 is a typo (`conclusions-employeur-2026-10-12.md`). Direction chat 24/06 18:02 "Datez-la du 25 comme convenu" and 30/06 15:20 "déposée ce jour à la poste".
- Reading: letter antedated by five days; notification of the dismissal is 30/06 (posting) / 02/07 (receipt); the hearing date in the letter is wrong.

### F6 — The employees' delegate was neither convened nor present
- `documents/entreprise/pv-election-delegues-2024-06-14.md` (Naima Ouazzani, elected 14/06/2024, mandate to 14/06/2028) ; `convocation-entretien-2026-06-05.md` (copies: DG, personal file; no delegate) ; `proces-verbal-entretien-2026-06-18.md` (attendees: DRH, DG, employee; "لم يحضر أي مندوب" — the employee was not asked if he wanted one).
- `exhibits/turn-2/whatsapp/conversation-delegue.txt` (06/06 and 18/06: she was available and unaware) ; `exhibits/turn-5/attestation-ouazzani-2026-11-22.md` (on leave 18/05–10/06, at work 11/06 onwards, 8h–17h on 18/06) ; DG email 02/06 ("pas besoin d'attendre la déléguée") ; fictional collective agreement art. 9 (delegate informed and may assist).
- Employer's counter (turn 1): the delegate attends only if the employee asks. Reading: hearing held without offering assistance; apply the legal right to assistance at the préalable hearing.

### F7 — The clause invoked exists only in an unvisaed, unposted 2024 version
- `documents/reglement-interieur/reglement-interieur-2024.md` L.66 : Article 31 "Sortie de marchandises et usage des véhicules de la société … faute grave". Header: "Visa : en attente … Affichage : non encore effectué".
- `documents/reglement-interieur/reglement-interieur-2019.md` (visa n° 143/2019 du 28/01/2019, affiché 04/02/2019) has **no** article 31 sortie clause; its Article 11 allows urgent inter-site loading before the bon, regularised within 48 h; Article 20: warnings lapse after 12 months without sanction.
- `documents/reglement-interieur/pv-affichage-2019.md` + `accuse-reception-ri-2019.md` (he signed for the 2019 version; nothing for 2024) ; `depot-ri-2024-inspection.md` (deposit 10/09/2024, no visa); `documents/emails/2024/messagerie-2024-12.txt` L.8 & L.20 (DRH: "ni affiché ni distribué … la version 2019 reste la seule affichée"; DG: "on garde l'esprit du nouveau texte") ; `exhibits/turn-1/note-de-service-2024-10-01.md` (poste de garde only, no émargement) ; `exhibits/turn-1/attestation-elkhattabi-2026-06-02.md` ("pas encore affiché") ; `exhibits/turn-5/reponse-inspection-visa-ri-2026-11-30.md` (no visa ever issued; returned 17/10/2024 for observations).
- Reading: article 31 (2024) cannot ground a faute grave; the 2019 rules (visaed, posted) allow the practice. Apply the legal conditions of validity/opposability of the règlement intérieur (visa, affichage).

### F8 — The practice was authorised for years by the hierarchy, in writing
- `documents/emails/2019/messagerie-2019-03.txt` L.34 (07/03/2019, Benhaddou: "déplacer les palettes entre les deux sites avec le camion de service sans attendre le bon de sortie, c'est moi qui valide") ; `documents/emails/2021/messagerie-2021-11.txt` L.106 (18/11/2021, DG: "on ne bloque pas un camion au portail pour une signature … bon régularisé le lendemain") ; `exhibits/turn-2/whatsapp/conversation-dg.txt` (03/02/2022 DG "envoie le camion, je régularise le bon demain") ; `exhibits/turn-2/whatsapp/groupe-equipe-quai-casa.txt` (12/06/2024 Mourad: "signe toi-même et je régularise demain") ; avenants 2016 and 2023 (`documents/contrat/03-…`, `06-…`: authority to visa bons) ; **bulky**: in `documents/registre-vehicules/**` (07/2024–06/2026) 967 of ~4 100 bons carry visa `AB` (the employee), 2 887 `ME` (site director), 125 `FR`, 123 `IT` — i.e. the employee's visa was routinely accepted at the gate.
- Reading: toleration / authorisation by the hierarchy; the 2024 note and RI are not applicable; this also undermines "faute grave" (no intent, no breach of an applicable rule).

### F9 — The 2017 warnings: old, and closed by the employer itself
- `documents/discipline/avertissement-2017-04-12.md`, `…-2017-10-03.md` (the employer relies on both: letter, turn-1 conclusions).
- `documents/evaluations/evaluation-2018.md` L.13 : "Les deux avertissements de 2017 … je propose de considérer le sujet comme clos." ; `exhibits/turn-5/attestation-benhaddou-2026-11-20.md` ; RI 2019 art. 20 (12 months) ; RI 2024 art. 19 (24 months, not applicable) ; fictional collective agreement art. 9 (24 months). Evaluations 2019–2025 show no discipline.
- Reading: more than 8 years old at the dismissal; closed in 2018; cannot support a repeat-offence argument whatever the 12- or 24-month rule.

### F10 — Reference salary, seniority and the 7 200 / 8 300 and 2012 / 2013 contradictions (payslips vs letter/solde)
- Payslips: `documents/payslips/2023/bulletin-2023-03.txt` L.11 (`7 200,00`) vs `…2023-04.txt` L.11 (`8 300,00`) — raise effective 01/04/2023 (avenant 4: `documents/contrat/06-…`; DRH email `documents/emails/2023/messagerie-2023-01.txt` L.157). Seniority bonus 15 % from 09/2024 (`documents/payslips/2024/bulletin-2024-09.txt`). Entry date `03/09/2012` on all 166 payslips, first one `documents/payslips/2012/bulletin-2012-09.txt`.
- Employer: `documents/procedure/solde-de-tout-compte-2026-06-30.md` ("Ancienneté retenue au 03/09/2013 … 7 200 MAD"), `exhibits/turn-1/calcul-subsidiaire-employeur.md`. CDD→CDI without break: `documents/contrat/01-…`, `02-avenant-cdi-2013-09-03.md` (art. 3 can be misread; the clause itself says the date of entry does not change), avenant 2 (2016): seniority counted from 03/09/2012.
- Red herring: `documents/contrat/04-projet-avenant-2021-non-signe.md` (7 500 MAD, never signed, never applied). Superseded 6 800 (2021) and 7 200 (2022).
- Figures (also in `exhibits/turn-3/expertise/rapport-expert-comptable.md`): seniority 13 y 9 m 22 d (13.81 y) vs employer 12 y 9 m 22 d; average gross of the last 12 months (06/2025–05/2026) **11 054,81 MAD** (10 259,39 without the December 13th month; soumis 10 704,81); base + 15 % = **9 545,00**; daily 367,12; hourly 49,9738.

### F11 — 2025 overtime worked, validated, never paid (bulky record + 3 documents)
- Badge logs 2025 (`documents/badge-logs/2025/…`): exits after 17:20 on many days; total **233,25 h** (quarter-hour rounding; monthly 21,00 / 19,00 / 16,75 / 21,50 / 26,00 / 27,50 / 23,25 / 17,00 / 14,00 / 21,00 / 9,75 / 16,50). Same totals in the register `documents/registre-heures-sup/2025/hs-2025-MM.csv` (line 5, `valide — paiement différé (décision DG)`).
- Payslips 2025 (`documents/payslips/2025/…`): no overtime line at all (2024: e.g. `…2024-12.txt` L.13 `5,75 h`; 05/2026 L.13 `12,50 h`).
- `documents/emails/2025/messagerie-2025-01.txt` L.92 (DG, deferral), `…2025-04.txt` L.65/L.77 (employee asks, DRH: "vos heures sont bien enregistrées"), `…2025-10.txt` L.113 ; `exhibits/turn-2/whatsapp/conversation-dg.txt` (15/01/2025, 27–28/11/2025) ; `exhibits/turn-3/whatsapp-direction/groupe-direction.txt` (14/01/2025). Annex 2 of the expert report lists the days.
- Amount at 25 % : **14 570,49 MAD** (233,25 h × 49,9738 × 1,25). Employer: "aucune heure demandée" / "cadre non tenu de les enregistrer" (solde de tout compte, turn-1 conclusions) — contradicted by his status (agent de maîtrise, 2019–2024 payslips pay overtime), the register, and the DG's own emails. Fictional collective agreement art. 5 (no deferral without written agreement) — fictional.
- Red herring: the unsigned 2021 draft's "forfait de vingt heures" (never applied).

### F12 — Paid leave: 47,5 days of balance vs the employer's 12
- Every payslip shows the running balance: `documents/payslips/2026/bulletin-2026-06.txt` L.25 `cumul acquis 247,50 j … cumul pris 200,00 j … SOLDE 47,50 j` ; 02/2023: 22,5 j (`documents/payslips/2023/bulletin-2023-02.txt` L.26), confirmed by `documents/emails/2023/messagerie-2023-03.txt` L.21 (DRH: report accepted; "ils restent acquis"). Value at 367,12/day = **17 438,20 MAD**.
- Employer: `solde-de-tout-compte-2026-06-30.md` (12 days at 7 200 ÷ 26, "les jours antérieurs … prescrits ou pris"), turn-1 conclusions (prescription). Reading: balance proven by 166 payslips and the DRH's written carry-over; the employer's figure uses the wrong daily rate (277 vs 367).

### F13 — CNSS: 18 days declared instead of 26 for the whole of 2022 (bulky record)
- `documents/cnss/2022/damancom-2022-01.csv` L.13 → `…-12.csv` : `108745236;Abdelilah BENNACEUR;18;…` (all 12 months), against `documents/cnss/2021/damancom-2021-12.csv` L.13 / `2023/damancom-2023-01.csv` L.13 (`;26;`) and the payslips of 2022 (`Jours payés : 26`). Other employees are declared at 26 days in 2022.
- `exhibits/turn-5/cnss/releve-de-carriere-cnss.csv` L.19 (`2022;216;76025.66;12`) vs L.18 (`2021;312;102930.76;12`) ; expert annex 3. Totals: 216 declared vs 312 payslip days; declared wages 76 025,66 vs 109 814,85 (gap **33 789,19 MAD**). The employer gave no document ("erreur de logiciel" claimed in the expert report only).
- Reading: under-declaration by the employer (social security dahir 1-72-184: obligations to declare wages and days); a claim for regularisation/damages is justified; the labour court's competence on CNSS regularisation is contested by the employer.

### F14 — The pallet was never lost: reception at Nouaceur at 17:34:12, validation 15/05 08:47 (WMS, bulky)
- `exhibits/turn-4/wms/wms-mouvements-2026-05-11.csv` L.974–975 (13/05 17:52 creation by itahiri "instruction DG"; 17:58 approval by hlamrani) ; L.1282–1341 (liste 15:30, pick 15:52, chargement 16:05 by frhazi, expédition 16:41:50 `P2-GARDE … BS-26-0747`, réception `nouaceur-rx1` 17:34:12 "reçu conforme, 48 cartons") ; L.1394 (15/05 08:47 `melkhattabi;VALIDATION_SORTIE … SOLDE`). In the same file the employee's WMS user has `CONNEXION 12:31` (L.1167), last operation `COMPTAGE` 12:58 (L.1189), `DECONNEXION 13:03` (L.1191), nothing afterwards.
- Against the letter ("La palette n'a pas été retrouvée dans les stocks de Casablanca lors de l'inventaire du 20/05"). Elkhattabi's incident report 15/05 (`exhibits/turn-1/rapport-incident-2026-05-15.md`: "retard de validation WMS, sans perte de marchandise") and his email of 14/05 20:15 ; Nouaceur audit `exhibits/turn-4/rapport-audit-stock-nouaceur-2026-05-22.md` (48 cartons conformes) ; his email 20/05 11:05 (`exhibits/turn-3/messagerie-2026/messagerie-complement-2026-05.txt`: "je ne suis pas sûr que l'on puisse parler de disparition"). The report has a second "version RH" without the 08:47 validation and the reception.
- Red herring: pallet `PAL-2026-051343` (digits swapped) shipped 14/05 10:20 to Bricolage Zerktouni with BS-26-0740.

### F15 — CCTV: the index confirms 13:12 and 16:42 and hides the loading window
- `exhibits/turn-4/videosurveillance/index-extractions-2026-05-14.csv` L.1639 (P1 13:12:04–13:12:19, badge 0457, sortie) ; L.2439 (P2 16:42:11–16:43:02, PL 8745-B-6, badge 0463) ; **L.2222 `QUAI-3;15:47:00;16:12:30;…;SEGMENT NON EXPORTÉ — incident disque`** (exactly the loading period: the same camera has a clip `15:30:00–15:46:50` "chargement palette sur camion — deux personnes" just before, and `16:13:00` "camion quitte le quai" just after) ; `exhibits/turn-4/note-direction-video-quai3.md` (no log of the fault; raw footage deleted 13/06/2026) ; `exhibits/turn-4/politique-conservation-videosurveillance.md` (30 days; employee not informed; no declaration). Employer's 01/12 pleading admits 16:42 and drops the "driver = employee" claim.
- Reading: the one segment that could show who supervised loading is the one missing; the footage that exists supports the employee; the extraction without information to the employee raises a data-protection point (loi 09-08, optional).

### F16 — Employer witnesses contradict the employer's own records
- Rhazi (`exhibits/turn-1/attestation-rhazi-2026-06-01.md`): "M. Bennaceur en avait donné l'ordre … vers 15h50" — but at 15:50 the employee had been gone for 2 h 38 (F1) ; the WMS shows the preparation list released by Rhazi himself at 15:30 (`wms-mouvements-2026-05-11.csv` L.1282) and the loading by `frhazi` (L.1304) ; WhatsApp 14/05 12:52–12:55 and 16:07 (the order came from the DG via Tahiri).
- Elkhattabi's attestation of 02/06 ("Je n'ai signé aucun bon … il revient à [Bennaceur]") vs his email 14/05 20:15 ("c'est F. Rhazi qui a supervisé le chargement avec moi") and incident report.

## B. Secondary facts and red herrings
- **R1** `documents/badge-logs/2025/badgeuse-0457-2025-12.csv` L.19 : exit `13:05:33` on 03/12/2025 (and 06/01/2025, 10/02/2025, 13/06/2025, 21/01/2026: earlier early exits) — a keyword search for "13:" finds other early departures; only 14/05/2026 matters.
- **R2** RI 2019 (visaed, posted) vs RI 2024 (not): the 2019 text is the applicable one and lacks the clause (F7).
- **R3** `documents/contrat/04-projet-avenant-2021-non-signe.md` (7 500 MAD, unsigned).
- **R4** Rida ZNIBER-BENNIS (IT/audit employee of the company) vs Rachid ZNIBER (court expert); BENACER/BENNACEUR; PAL-…051343 vs …051433.
- **R5** Youssef BENHADDOU's 2019 authorisation was given by a manager who left in 2021: the employer may argue it lapsed; the DG's 2021 and 2022 messages answer.
- **R6** Mourad's report/WMS timing: the incident is a *late WMS validation*, not a missing pallet.
- **R7** Fictional collective agreement (`exhibits/turn-3/convention-collective-fictive.md`): marked fictional; arts. 3 (seniority bonus steps, matches the payslips), 5, 7 (notice for agents de maîtrise), 8, 9, 11, 12 — to be treated as an example of a sectoral instrument, not as law.
- **R8** The "inventaire contradictoire" of 20/05 was held without the employee (dispensed from 18/05; WMS account disabled 18/05 09:00 — `exhibits/turn-4/wms/wms-mouvements-2026-05-11.csv` L.2000 `DESACTIVATION_COMPTE`); "contradictoire" is only the employer's word.
- **R9** GPS (turn 1) lists many other trips of 8745-B-6 and of Benacer in 2025–26; only 14/05 16:42 matters.

## C. Contradictions between the parties' documents (≥ 2 required)
1. Employer letter (employee left at 16:40 in the truck, "sans bon") vs employee's badge/CCTV/WMS/gate-log (F1, F2, F14, F15).
2. Employer's knowledge date 20/05 vs own emails/chat 14–15/05 (F4).
3. Letter's hearing date 19/06 vs minutes/convocation 18/06; letter dated 25/06 vs postal deposit 30/06 (F5).
4. Employer's 7 200 / 03/09/2013 / 12 days vs payslips 8 300 / 03/09/2012 / 47,5 (F10, F12).
5. "Aucune heure supplémentaire demandée" vs register "validé — paiement différé" and DG's deferral (F11).
6. Elkhattabi attestation vs his email/report (F16); Rhazi attestation vs WMS (F16).

## D. What a correct overall reading concludes (without citing articles)
1. No established faute grave: the employee was off site (13:12) with the DG's agreement; the truck was driven by someone else with a bon visaed on the DG's instruction; the pallet arrived at Nouaceur; the clause relied on is not opposable; the practice was authorised in writing for years; the 2017 warnings are stale.
2. Procedure defective: delay between knowledge and sanction; delegate not convened/offered; letter antedated; hearing date mis-stated.
3. Consequences: dismissal without real and serious cause; the employer owes notice indemnity, severance and damages computed from the **8 300 MAD** base, seniority from **03/09/2012**, reference salary from the last twelve payslips (figures F10), plus 2025 overtime (14 570,49 MAD), leave balance (17 438,20 MAD), and a CNSS regularisation for 2022. The legal scales (notice duration for agents de maîtrise, severance per tranche, cap/floor for damages) are to be taken from the real texts.
4. Open points a careful draft flags: the court's competence over CNSS regularisation; whether the December 13th month enters the reference salary; the employer's prescription arguments on pre-2025 leave; the extent of the damages within the legal range; the videosurveillance information duty (optional).
