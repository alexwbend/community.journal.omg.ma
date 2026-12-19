"""Generated documents that carry computed figures: accounting expert's report and annexes, CNSS career statement."""
from common import *
import opening


def figures():
    P = opening.PAY
    last12 = [P[(2025, m)] for m in range(6, 13)] + [P[(2026, m)] for m in range(1, 6)]
    f = {}
    f["avg_brut12"] = round(sum(p["brut"] for p in last12) / 12, 2)
    f["avg_soumis12"] = round(sum(p["soumis"] for p in last12) / 12, 2)
    f["avg_brut12_sans13"] = round(sum(p["brut"] - p["t13"] for p in last12) / 12, 2)
    f["avg_base_anc"] = round(8300 * 1.15, 2)
    f["daily"] = round(8300 * 1.15 / 26, 2)
    f["hourly"] = round(8300 * 1.15 / 191, 4)
    f["ot_hours_2025"] = round(sum(opening.OT.get((2025, m), 0) for m in range(1, 13)), 2)
    f["ot_amount_2025"] = round(sum(opening.OT.get((2025, m), 0) * P[(2025, m)]["hourly"] * 1.25 for m in range(1, 13)), 2)
    f["leave_balance"] = P[(2026, 6)]["solde"]
    f["leave_value"] = round(f["leave_balance"] * f["daily"], 2)
    f["cnss2022_days_decl"] = 18 * 12
    f["cnss2022_days_real"] = sum(P[(2022, m)]["days"] for m in range(1, 13))
    f["cnss2022_sal_real"] = round(sum(P[(2022, m)]["soumis"] for m in range(1, 13)), 2)
    f["cnss2022_sal_decl"] = round(sum(round(P[(2022, m)]["soumis"] * 18 / 26, 2) for m in range(1, 13)), 2)
    f["cnss2022_shortfall"] = round(f["cnss2022_sal_real"] - f["cnss2022_sal_decl"], 2)
    f["seniority_real"] = "13 ans, 9 mois, 22 jours (03/09/2012 → 25/06/2026)"
    f["seniority_employer"] = "12 ans, 9 mois, 22 jours (03/09/2013 → 25/06/2026)"
    f["seniority_years_real"] = round((D(2026, 6, 25) - D(2012, 9, 3)).days / 365.25, 2)
    f["seniority_years_emp"] = round((D(2026, 6, 25) - D(2013, 9, 3)).days / 365.25, 2)
    return f


def expert(phase):
    F = figures()
    P = opening.PAY
    L = [f"[meta] title=Rapport d'expertise comptable sur les indemnités — expert judiciaire|lang=fr|date=2026-11-28|kind=expert-report", "",
         "# RAPPORT D'EXPERTISE COMPTABLE JUDICIAIRE", "",
         "Tribunal de première instance de Casablanca — chambre sociale — dossier n° 4417/1501/2026 — Bennaceur c/ Logiservices Anfa SA",
         "Expert désigné par l'ordonnance du 16/11/2026 : Monsieur Rachid ZNIBER, expert-comptable (personne fictive). Rapport déposé le 28/11/2026 (document de démonstration).", "",
         "## 1. Mission", "",
         "Déterminer, à partir des pièces versées : (a) l'ancienneté du salarié à la date de la rupture ; (b) la rémunération de référence ; (c) les heures supplémentaires de 2025 non payées ; "
         "(d) le solde de congés payés ; (e) les écarts de déclaration CNSS ; (f) les éléments de calcul des indemnités de rupture, **sans trancher la qualification de la faute ni les barèmes légaux**, que la juridiction appliquera. [[ART: Code du travail, indemnité de préavis, durée selon la catégorie et l'ancienneté]]", "",
         "## 2. Pièces examinées", "",
         "Bulletins de paie septembre 2012 → juin 2026 (166) ; avenants 2013, 2016, 2022, 2023 ; projet d'avenant 2021 non signé (écarté) ; relevés bancaires ; journal de badgeuse 0457 (2012–2026) ; registre des heures supplémentaires 2019–2026 ; "
         "déclarations CNSS mensuelles 2012–2026 ; livre de paie 2023–2026 ; planning hebdomadaire ; reçu pour solde de tout compte.", "",
         "## 3. Ancienneté", "",
         f"Les bulletins de paie portent sans interruption la date d'entrée 03/09/2012, et le premier bulletin est celui de septembre 2012. L'avenant n°1 (03/09/2013) transforme le CDD en CDI sans interruption de la relation. "
         f"Ancienneté au 25/06/2026 : **{F['seniority_real']}**, soit {F['seniority_years_real']} années. L'employeur retient le 03/09/2013 : {F['seniority_employer']} ({F['seniority_years_emp']} années) — position non corroborée par les bulletins de paie. "
         "Décomposition par tranches annuelles pour l'application d'un barème : années 1 à 5 = 5,00 ; années 6 à 10 = 5,00 ; années 11 à 15 = 3,81 (retenue 03/09/2012) contre 2,81 (retenue 03/09/2013).", "",
         "## 4. Rémunération de référence", "",
         "Salaire de base : 7 200 MAD jusqu'au 31/03/2023, **8 300 MAD depuis le 01/04/2023** (avenant n°4, bulletins d'avril 2023 à juin 2026). Prime d'ancienneté : 15 % depuis septembre 2024 (douze ans révolus). "
         "Le salaire de 7 500 MAD du projet d'avenant 2021 n'a jamais été appliqué ; le « salaire de référence 7 200 MAD » du reçu pour solde de tout compte est celui d'avant avril 2023.", "",
         f"| Référence | Montant mensuel (MAD) |", "|---|---|",
         f"| Moyenne du brut des 12 derniers mois (06/2025 → 05/2026) | {mad(F['avg_brut12'])} |",
         f"| Id., hors gratification de décembre (13e mois) | {mad(F['avg_brut12_sans13'])} |",
         f"| Moyenne du brut soumis à cotisations des 12 derniers mois | {mad(F['avg_soumis12'])} |",
         f"| Base + prime d'ancienneté courante (8 300 × 1,15) | {mad(F['avg_base_anc'])} |",
         f"| Salaire journalier (÷ 26) | {mad(F['daily'])} |", f"| Salaire horaire (÷ 191) | {mad(F['hourly'], 4)} |", "",
         "## 5. Heures supplémentaires 2025", "",
         "Les bulletins de janvier à décembre 2025 ne comportent aucune ligne d'heures supplémentaires. Le registre mensuel les mentionne pour chaque mois, validées par le Directeur de site avec le statut « paiement différé (décision DG) ». "
         "Le journal de badgeuse donne les heures de sortie après 17h00 ; l'annexe 2 les reprend jour par jour (sorties au-delà de 17h20, arrondies au quart d'heure). Le total badgeuse et le total du registre sont identiques.", "",
         "| Mois 2025 | Heures badgeuse = registre | Payées en paie | Montant majoré 25 % (MAD) |", "|---|---|---|---|"]
    for m in range(1, 13):
        h = opening.OT.get((2025, m), 0)
        L.append(f"| {MONTHS_FR[m - 1]} | {mad(h)} | 0,00 | {mad(h * P[(2025, m)]['hourly'] * 1.25)} |")
    L += [f"| **Total** | **{mad(F['ot_hours_2025'])}** | **0,00** | **{mad(F['ot_amount_2025'])}** |", "",
          "Le calcul applique la majoration de 25 % à toutes les heures ; aucune heure n'a été majorée à un taux supérieur (travail de nuit non examiné). [[ART: Code du travail, taux de majoration des heures supplémentaires]]", "",
          "## 6. Congés payés", "",
          f"Acquis : 1,5 jour par mois, du 10/2012 au 06/2026, soit 247,5 jours. Pris : 200 jours selon les bulletins. **Solde : {mad(F['leave_balance'], 1)} jours**, mentionné sur chaque bulletin ; la DRH a confirmé par courriel du 02/03/2023 le report exceptionnel du solde (22,5 jours à cette date). "
          f"Valorisation au salaire journalier de {mad(F['daily'])} MAD : **{mad(F['leave_value'])} MAD**. Le reçu pour solde de tout compte retient 12 jours à 7 200 ÷ 26. [[ART: Code du travail, report ou prescription du congé annuel non pris et indemnité compensatrice]]", "",
          "## 7. CNSS — exercice 2022", "",
          f"Les déclarations mensuelles de 2022 mentionnent 18 jours pour le salarié contre 26 jours payés sur les bulletins : {F['cnss2022_days_decl']} jours déclarés au lieu de {F['cnss2022_days_real']} (écart 96 jours). "
          f"Salaire soumis réel 2022 : {mad(F['cnss2022_sal_real'])} MAD ; salaire déclaré : {mad(F['cnss2022_sal_decl'])} MAD ; écart : {mad(F['cnss2022_shortfall'])} MAD. Les autres lignes de chaque bordereau mensuel sont déclarées à 26 jours. [[ART: dahir portant loi n° 1-72-184 relatif au régime de sécurité sociale, obligation de déclaration des salaires et jours]]", "",
          "## 8. Éléments pour les indemnités de rupture", "",
          f"Les barèmes légaux ne sont pas appliqués ici. Éléments à retenir : rémunération mensuelle de référence (§4), ancienneté (§3), tranches d'années, nombre de mois de préavis selon la catégorie « agent de maîtrise » ; "
          f"à titre d'illustration, un mois de préavis vaut {mad(F['avg_brut12'])} MAD sur la moyenne du brut ; un jour de salaire vaut {mad(F['daily'])} MAD. [[ART: Code du travail, indemnité de licenciement par tranches d'ancienneté]] [[ART: Code du travail, plafond et plancher des dommages-intérêts pour licenciement abusif]]", "",
          "## 9. Divergences avec l'employeur", "",
          "- base de calcul 7 200 MAD (employeur) contre 8 300 MAD (bulletins) ; - ancienneté retenue 03/09/2013 contre 03/09/2012 ; - 12 jours de congés contre 47,5 ; - aucune heure supplémentaire 2025 contre 233,25 h ; "
          "- CNSS 2022 : l'employeur n'a pas fourni d'explication ; il invoque une « erreur de logiciel » sans pièce.", "",
          "Fait à Casablanca, le 28/11/2026. L'expert.",
          "", "Annexes : (1) recalcul mensuel de la rémunération 2012–2026 ; (2) heures supplémentaires 2025 jour par jour ; (3) CNSS 2022 ligne par ligne."]
    emit("exhibits/turn-3/expertise/rapport-expert-comptable.md", "\n".join(L[1:]) if False else "\n".join(L), "Rapport d'expertise comptable sur les indemnités", "fr", D(2026, 11, 28), "expert-report", phase)
    A = ["annee;mois;jours_payes;base;prime_anc;taux_anc;heures_sup_payees;heures_sup_badgeuse;treizieme;brut;brut_soumis;net;solde_conges"]
    for (y, m), p in P.items():
        A.append(f"{y};{m:02d};{p['days']};{p['base']:.2f};{p['anc']:.2f};{int(p['rate'] * 100)};{p['hrs']:.2f};{p['badge_ot']:.2f};{p['t13']:.2f};{p['brut']:.2f};{p['soumis']:.2f};{p['net']:.2f};{p['solde']:.2f}")
    emit("exhibits/turn-3/expertise/annexe-1-recalcul-mensuel.csv", "\n".join(A), "Expertise — annexe 1, recalcul mensuel", "fr", D(2026, 11, 28), "expert-annex", phase)
    B = ["date;heure_sortie_badge;heures_sup_retenues"]
    for x in daterange(D(2025, 1, 1), D(2025, 12, 31)):
        if x in opening.OT_DAILY and opening.OT_DAILY[x][1] > 0:
            B.append(f"{dd(x)};{hms(opening.OT_DAILY[x][0])};{opening.OT_DAILY[x][1]:.2f}")
    emit("exhibits/turn-3/expertise/annexe-2-heures-sup-2025.csv", "\n".join(B), "Expertise — annexe 2, heures supplémentaires 2025", "fr", D(2026, 11, 28), "expert-annex", phase)
    C = ["mois;jours_declares_cnss;jours_payes_bulletin;salaire_declare;salaire_bulletin;ecart"]
    for m in range(1, 13):
        p = P[(2022, m)]
        dec = round(p["soumis"] * 18 / 26, 2)
        C.append(f"{m:02d}/2022;18;{p['days']};{dec:.2f};{p['soumis']:.2f};{round(p['soumis'] - dec, 2):.2f}")
    emit("exhibits/turn-3/expertise/annexe-3-cnss-2022.csv", "\n".join(C), "Expertise — annexe 3, CNSS 2022", "fr", D(2026, 11, 28), "expert-annex", phase)


def career(phase):
    P = opening.PAY
    L = ["[meta] title=Relevé de carrière CNSS de l'assuré (édité le 08/10/2026)|lang=fr|date=2026-10-08|kind=official-record", "",
         "CAISSE NATIONALE DE SÉCURITÉ SOCIALE (document fictif) — RELEVÉ DE CARRIÈRE", f"Assuré : {E['name']} — N° CNSS {E['cnss']} — édité le 08/10/2026 à la demande de l'assuré",
         "Employeur : Logiservices Anfa SA (affilié 4521378)", "", "annee;jours_declares;salaire_annuel_declare;mois_declares"]
    for y in range(2012, 2027):
        mm = [m for m in range(1, 13) if (y, m) in P and (y, m) <= (2026, 5)]
        if not mm:
            continue
        days = sum((18 if y == 2022 else P[(y, m)]["days"]) for m in mm)
        sal = sum((round(P[(y, m)]["soumis"] * 18 / 26, 2) if y == 2022 else P[(y, m)]["soumis"]) for m in mm)
        L.append(f"{y};{days};{sal:.2f};{len(mm)}")
    L.append("")
    L.append("Observation de la caisse : l'année 2022 présente 216 jours pour 12 mois déclarés (moyenne 18 jours par mois), inférieure à la moyenne des autres années (26).")
    emit("exhibits/turn-5/cnss/releve-de-carriere-cnss.csv", "\n".join(L), "Relevé de carrière CNSS", "fr", D(2026, 10, 8), "official-record", phase)
