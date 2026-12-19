"""Internal rules (règlement intérieur): 2019 version (visé, affiché) and 2024 version (déposé, sans visa)."""
from common import *

COMMON = [
 ("Champ d'application", "Le présent règlement s'applique à tout le personnel de Logiservices Anfa SA, sur les sites de Casablanca et de Nouaceur, quels que soient son poste et son contrat, ainsi qu'aux intérimaires et aux prestataires intervenant dans les locaux."),
 ("Horaires de travail", "L'horaire collectif est de 8h00 à 17h00 du lundi au vendredi, avec une heure de pause entre 12h et 14h, et de 8h00 à 12h00 le samedi. Des équipes décalées (7h-15h, 9h-18h) peuvent être organisées par le planning hebdomadaire affiché le vendredi précédent."),
 ("Pointage et badge", "Chaque salarié utilise son badge personnel à l'entrée et à la sortie du site (portail piéton P1). Le badge est strictement personnel : le prêter à un tiers est interdit. Les relevés de badgeuse servent au contrôle des horaires et au calcul des heures supplémentaires."),
 ("Retards et absences", "Tout retard ou absence doit être signalé au supérieur hiérarchique avant la prise de poste. L'absence pour maladie est justifiée par un certificat médical remis dans les quarante-huit heures."),
 ("Heures supplémentaires", "Les heures supplémentaires sont effectuées à la demande de la hiérarchie, inscrites au registre mensuel et validées par le directeur d'exploitation ou le directeur de site. Elles sont rémunérées avec les majorations légales sur la paie du mois suivant."),
 ("Congés", "Le congé annuel est pris selon un calendrier arrêté en début d'année. Les demandes sont adressées au supérieur hiérarchique deux semaines à l'avance. Le solde de congé figure sur le bulletin de paie."),
 ("Hygiène et sécurité", "Le port des chaussures de sécurité et du gilet est obligatoire dans les zones de quai et d'entrepôt. La conduite des chariots exige l'habilitation interne délivrée après formation. Il est interdit de fumer dans l'enceinte du site hors de l'espace fumeurs."),
 ("Accident du travail", "Tout accident, même bénin, est déclaré immédiatement au supérieur hiérarchique et à la DRH, qui accomplit les formalités auprès de l'assureur et de la CNSS."),
 ("Visites médicales", "Les salariés se soumettent aux visites médicales périodiques organisées par le service de médecine du travail, sur le temps de travail."),
 ("Usage du matériel", "Le matériel de la société (chariots, transpalettes, ordinateurs, lecteurs de codes-barres) est utilisé exclusivement pour les besoins du service. Toute dégradation volontaire est sanctionnée."),
 ("Sécurité des stocks", "Les marchandises des clients sont placées sous la responsabilité du responsable d'exploitation. Tout mouvement fait l'objet d'un scan WMS. Les écarts d'inventaire sont signalés le jour même."),
 ("Confidentialité", "Les informations commerciales des clients, les tarifs et les données du système d'information sont confidentiels."),
 ("Respect et comportement", "Les salariés se doivent respect mutuel. Toute violence, injure, harcèlement ou discrimination est interdite."),
 ("Alcool et substances", "L'introduction et la consommation d'alcool ou de stupéfiants dans les locaux sont interdites."),
 ("Téléphones et réseaux sociaux", "L'usage du téléphone personnel est toléré pendant les pauses ; il est interdit de photographier ou de filmer les clients, les marchandises ou le site sans autorisation."),
 ("Tenue et propreté", "Les vestiaires et les postes de travail sont maintenus propres. Le tri des déchets est obligatoire."),
 ("Représentation du personnel", "Les délégués des salariés sont élus selon les modalités légales. Ils disposent des heures de délégation prévues par la loi. Les réclamations individuelles ou collectives leur sont présentées. [[ART: Code du travail, élection et missions des délégués des salariés]]"),
 ("Échelle des sanctions", "Les sanctions disciplinaires sont, selon la gravité : l'avertissement, le blâme, la mise à pied de un à huit jours, le licenciement. Aucune sanction n'est prononcée sans que le salarié ait été entendu."),
 ("Procédure disciplinaire", "Le salarié est convoqué par écrit à un entretien ; il peut se faire assister par un délégué des salariés ou un représentant syndical. Un procès-verbal est établi. La sanction est notifiée par écrit. [[ART: Code du travail, procédure disciplinaire et droit d'être entendu]]"),
 ("Fautes graves", "Constituent notamment des fautes graves : le vol, l'abus de confiance, la violence, l'ivresse sur le lieu de travail, la divulgation de secrets de l'entreprise, la falsification des écritures, le refus délibéré d'exécuter un travail dans le cadre du contrat. [[ART: Code du travail, liste des fautes graves commises par le salarié]]"),
 ("Hygiène des locaux", "Un exemplaire du présent règlement est affiché dans le hall d'accueil et au vestiaire du personnel ; chaque salarié reçoit une copie contre signature."),
 ("Inventaires", "Les inventaires tournants sont réalisés selon le calendrier du directeur de site. Les feuilles de comptage sont signées par le responsable de zone et contresignées par le responsable d'exploitation."),
 ("Véhicules et clés", "Les clés des véhicules de la société sont conservées au bureau du transport. Les chauffeurs inscrivent chaque sortie sur le registre du portail P2 et présentent leur badge."),
 ("Visiteurs", "Les visiteurs et transporteurs s'annoncent au poste de garde, portent un badge visiteur et sont accompagnés dans les zones d'exploitation."),
 ("Prêt de matériel entre sites", "Le prêt de chariots ou d'engins entre Casablanca et Nouaceur est décidé par le responsable d'exploitation ou le directeur de site et consigné sur le cahier de prêt du quai."),
 ("Frais de mission", "Les frais de déplacement d'un site à l'autre, engagés à la demande de la direction, sont remboursés sur justificatifs dans le mois suivant."),
 ("Objets trouvés et effets personnels", "Les objets trouvés sont déposés au poste de garde. Les effets personnels sont rangés dans les casiers prévus ; la société n'est pas responsable des objets de valeur laissés sans surveillance."),
 ("Accès au WMS et aux données", "Chaque utilisateur du WMS dispose d'un identifiant personnel et ne le partage pas. Les transactions sont tracées. Les accès sont retirés dès la fin de la relation de travail ou en cas de dispense d'activité."),
 ("Entrée en vigueur", "Le présent règlement entre en vigueur après accomplissement des formalités de communication à l'inspection du travail, de visa et d'affichage prévues par la loi. [[ART: Code du travail, dépôt du règlement intérieur, visa de l'inspection du travail, affichage]]"),
]

A2019 = [
 ("Mouvements de stock entre sites", "Les mouvements de marchandises entre Casablanca et Nouaceur s'effectuent sur bon de transfert visé par le directeur d'exploitation ou par le responsable d'exploitation. En cas d'urgence reconnue par l'un d'eux, le chargement peut partir avant l'établissement du bon, lequel est régularisé dans les quarante-huit heures."),
 ("Prise en compte des sanctions antérieures", "Un avertissement ou un blâme n'est plus pris en compte pour déterminer la sanction d'une faute nouvelle lorsqu'il s'est écoulé douze mois sans nouvelle sanction."),
]
A2024 = [
 ("Sortie de marchandises et usage des véhicules de la société", "Toute sortie de marchandises ou de véhicule hors du site sans bon de sortie visé par le Directeur de site est interdite. Elle constitue une faute grave. Le Directeur de site peut déléguer son visa par écrit. Les mouvements entre Casablanca et Nouaceur sont soumis à la même règle. Le gardien refuse la sortie de tout véhicule dont le bon n'est pas visé."),
 ("Vidéosurveillance et contrôle des accès", "Des caméras surveillent les accès, les quais et les zones de stockage. Les enregistrements sont conservés trente jours puis effacés, sauf extraction décidée par la direction. Les relevés de badgeuse sont conservés pendant la durée de la relation de travail."),
 ("Prise en compte des sanctions antérieures", "Un avertissement ou un blâme n'est plus pris en compte pour déterminer la sanction d'une faute nouvelle lorsqu'il s'est écoulé vingt-quatre mois sans nouvelle sanction."),
]


def build(version):
    base = [x for x in COMMON if x[0] != "Entrée en vigueur"]
    fin = [x for x in COMMON if x[0] == "Entrée en vigueur"]
    idx = [i for i, a in enumerate(base) if a[0] == "Échelle des sanctions"][0]
    if version == 2019:
        arts = base[:10] + [A2019[0]] + base[10:]
        arts.insert(idx + 2, A2019[1])
        arts += fin
    else:
        arts = list(base)
        arts.insert(idx + 1, A2024[2])
        arts.append(A2024[1])
        arts.append(A2024[0])
        arts += fin
    out = [f"**Article {n} — {t}.** {b}\n" for n, (t, b) in enumerate(arts, 1)]
    return out, arts


def run():
    for v in (2019, 2024):
        body, arts = build(v)
        n31 = [i + 1 for i, a in enumerate(arts) if a[0].startswith("Sortie de marchandises")]
        hdr = [f"# RÈGLEMENT INTÉRIEUR — Logiservices Anfa SA — version {v}",
               f"Établi le {'02/01/2019' if v == 2019 else '02/09/2024'} par la direction générale.",
               (f"Visa de l'inspection du travail de Casablanca : n° 143/2019 du 28/01/2019. Affiché le 04/02/2019 (hall d'accueil et vestiaire)."
                if v == 2019 else
                "Déposé à l'inspection du travail de Casablanca le 10/09/2024 pour visa. Visa : *en attente à la date d'établissement du présent exemplaire*. Affichage : *non encore effectué*."),
               ""]
        emit(f"documents/reglement-interieur/reglement-interieur-{v}.md", "\n".join(hdr + body) + f"\nFait à Casablanca. Le Directeur général : {DG}.\n",
             f"Règlement intérieur — version {v}", "fr", D(v, 1, 2) if v == 2019 else D(2024, 9, 2), "internal-rules", "opening")
    L = ["[meta] placeholder"]
    emit("documents/reglement-interieur/pv-affichage-2019.md",
         "[meta] title=Procès-verbal d'affichage du règlement intérieur 2019 (04/02/2019)|lang=fr|date=2019-02-04|kind=posting-record\n\n"
         "# PROCÈS-VERBAL D'AFFICHAGE\n\nL'an deux mille dix-neuf, le 04/02/2019, le règlement intérieur de Logiservices Anfa SA (version 2019), revêtu du visa n° 143/2019 de l'inspection du travail de Casablanca en date du 28/01/2019, "
         "a été affiché au hall d'accueil du siège et au vestiaire du personnel, à hauteur d'homme. Un exemplaire a été remis à chaque salarié contre signature (liste annexée).\n\n"
         f"Constaté par : {DRH} (DRH) et {DEXP} (Directeur d'exploitation). Témoin : {DELEGUE}, déléguée des salariés.\n",
         "PV d'affichage du règlement intérieur 2019", "fr", D(2019, 2, 4), "posting-record", "opening", header=True)
    sig = [x for x in ROSTER if x["hire"] <= D(2019, 2, 4) and (not x["term"] or x["term"] >= D(2019, 2, 4))]
    rows = [f"{i}. {x['name']} — matricule {x['mat']} — signé le {dd(D(2019, 2, 4) + dt.timedelta(days=(i % 3)))}" for i, x in enumerate(sig, 1)]
    emit("documents/reglement-interieur/accuse-reception-ri-2019.md",
         "[meta] title=Liste d'émargement — remise du règlement intérieur 2019|lang=fr|date=2019-02-06|kind=posting-record\n\n# LISTE D'ÉMARGEMENT — remise du règlement intérieur (version 2019)\n\n" + "\n".join(rows) +
         "\n\nNota : aucune liste d'émargement n'existe pour la version 2024 dans le dossier du personnel.\n", "Émargement RI 2019", "fr", D(2019, 2, 6), "posting-record", "opening")
    emit("documents/reglement-interieur/depot-ri-2024-inspection.md",
         "[meta] title=Lettre de dépôt du règlement intérieur 2024 à l'inspection du travail (10/09/2024)|lang=fr|date=2024-09-10|kind=correspondence\n\n"
         "Logiservices Anfa SA — Casablanca, le 10/09/2024\n\n**À Monsieur l'Inspecteur du travail, Inspection du travail de Casablanca**\n\n**Objet : dépôt du règlement intérieur (version 2024) pour visa**\n\n"
         "Monsieur l'Inspecteur,\n\nNous avons l'honneur de déposer, en deux exemplaires, le règlement intérieur révisé de notre société (version 2024) afin qu'il soit visé. [[ART: Code du travail, dépôt du règlement intérieur et délai de visa]]\n\n"
         f"Veuillez agréer nos salutations distinguées.\n\n{DRH}, Directrice des ressources humaines\n\n*Cachet « Reçu — Inspection du travail Casablanca — 10/09/2024 ». Aucun visa ni courrier en retour ne figure au dossier.*\n",
         "Dépôt du RI 2024 à l'inspection du travail", "fr", D(2024, 9, 10), "correspondence", "opening")
    return n31
