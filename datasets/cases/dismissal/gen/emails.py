"""Company mail export (filtered on 'Bennaceur', ordered communication). Routine mail is template-driven;
the planted mails are written by hand below."""
import random
from common import *
import opening

DOM = "logiservices-anfa.example"
FREQ = {}


def addr(name):
    parts = name.lower().replace("-", "").replace("'", "").split()
    return f"{parts[0][0]}.{parts[-1]}@{DOM}"


def pick_ops(r, x):
    pool = [p for p in ROSTER if p["cat"] in ("Ouvrier", "Employé") and p["hire"] <= x and (not p["term"] or p["term"] >= x)
            and "Chauffeur" not in p["role"]]
    return r.choice(pool)["name"] if pool else DELEGUE


def boss(x):
    return DEXP if x <= D(2021, 6, 30) else DSITE


def routine(r, x):
    b = boss(x)
    cl = r.choice(CLIENTS)
    n = r.randint(8, 96)
    bl = r.randint(10000, 99999)
    dock = r.randint(1, 6)
    op = pick_ops(r, x)
    plate = f"{r.randint(1000, 99999)}-{r.choice('ABDEH')}-{r.randint(1, 80)}"
    drh = DRH if x >= D(2015, 1, 5) else DG
    T = [
        (b, E["name"], f"Arrivage {cl} — {n} palettes",
         f"Abdelilah,\n\nArrivage prévu demain à partir de {r.randint(7, 11)}h au quai {dock} ({n} palettes, BL {bl}). Prévoir deux caristes et la zone de stockage {r.choice('ABCD')}{r.randint(1, 9)}. "
         f"Merci de me remonter les écarts de comptage avant 17h.\n\nCordialement,\n{b}"),
        (E["name"], b, f"Écart de comptage BL {bl}",
         f"Bonjour,\n\nÀ la réception du BL {bl} ({cl}), nous avons compté {n - r.randint(1, 3)} palettes pour {n} annoncées. Réserve portée sur le bordereau du transporteur (camion {plate}). "
         f"Photos jointes. Je vous laisse prévenir le client.\n\nAbdelilah"),
        (E["name"], DTRANS, f"Besoin camion {r.choice(['mercredi', 'jeudi', 'vendredi', 'lundi'])} — {cl}",
         f"Fouad,\n\nPeux-tu me confirmer un PL pour {cl} ({n} palettes) ? Chargement au quai {dock} à {r.randint(6, 15)}h{r.choice(['00', '30'])}. Dis-moi si le {plate} est disponible.\n\nMerci,\nAbdelilah"),
        (DTRANS, E["name"], f"Chariot n°{r.randint(1, 8)} en panne",
         f"Abdelilah,\n\nLe chariot n°{r.randint(1, 8)} est immobilisé (problème hydraulique). Le prestataire passe demain matin. Pense à réaffecter les caristes sur les chariots restants.\n\n{DTRANS}"),
        (drh, E["name"], "Visite médicale du travail",
         f"Bonjour Abdelilah,\n\nLa médecine du travail passera le {dd(x + dt.timedelta(days=r.randint(8, 25)))} pour les visites périodiques. Merci de libérer les agents du quai par groupes de trois entre 9h et 12h.\n\nCordialement"),
        (op, E["name"], "Demande de congé",
         f"Bonjour chef,\n\nJe voudrais poser {r.randint(1, 5)} jours de congé à partir du {dd(x + dt.timedelta(days=r.randint(14, 60)))}. Pouvez-vous valider ?\n\nMerci,\n{op}"),
        (E["name"], op, "Re: Demande de congé",
         f"{op.split()[0]},\n\nOK pour ta demande, à condition qu'un collègue te remplace sur la zone {r.choice('ABCD')}. Je transmets au planning.\n\nAbdelilah"),
        (b, E["name"], f"Réclamation {cl} — colis endommagés",
         f"Abdelilah,\n\n{cl} signale {r.randint(2, 9)} cartons endommagés sur la livraison {bl}. Peux-tu vérifier les photos de chargement et me dire si l'emballage a été contrôlé au départ ?\n\n{b}"),
        (E["name"], b, f"Re: Réclamation {cl}",
         f"Bonjour,\n\nJ'ai vérifié : le contrôle de départ a été fait par {op}, palette filmée et sanglée. Les dégâts semblent venir du transport (camion {plate}). Je prépare la déclaration au transporteur.\n\nAbdelilah"),
        (b, "équipe quai", "Inventaire tournant",
         f"À tous,\n\nInventaire tournant de la zone {r.choice('ABCD')} le {dd(x + dt.timedelta(days=r.randint(2, 9)))} : arrêt des mouvements de 14h à 16h. Les feuilles de comptage sont à rendre à Abdelilah.\n\n{b}"),
        (DG, "tous les chefs de service", f"Chiffres d'activité {MONTHS_FR[(x.month - 2) % 12]}",
         f"Bonjour à tous,\n\nActivité du mois : {r.randint(2400, 9800)} palettes sorties, taux de service {r.randint(93, 99)} %. Merci aux équipes pour la tenue du quai. Prochain point mensuel jeudi à 10h.\n\n{DG}"),
        (E["name"], drh, "Attestation de salaire",
         f"Bonjour Madame,\n\nPourriez-vous me remettre une attestation de salaire pour mon dossier bancaire ? Merci d'avance.\n\nAbdelilah Bennaceur"),
        (drh, E["name"], "Re: Attestation de salaire",
         f"Bonjour Abdelilah,\n\nL'attestation sera prête demain à 10h au bureau RH.\n\nCordialement,\n{drh}"),
        (b, E["name"], "Formation sécurité chariots",
         f"Abdelilah,\n\nSession de recyclage conduite de chariots le {dd(x + dt.timedelta(days=r.randint(5, 20)))} (14h-17h). Liste des {r.randint(4, 9)} participants à confirmer avant vendredi.\n\n{b}"),
        (DTRANS, E["name"], f"Retard camion {plate}",
         f"Le camion {plate} aura {r.randint(1, 3)}h de retard sur le chargement {cl}. Je préviens le client. Peux-tu décaler le créneau du quai {dock} ?\n\n{DTRANS}"),
        (E["name"], DTRANS, "Re: Retard camion",
         f"OK Fouad, je mets le quai {dock} à {r.randint(15, 17)}h. Pas de souci.\n\nAbdelilah"),
        (ASSIST if x >= D(2017, 9, 4) else DG, E["name"], "Réunion planning",
         f"Bonjour,\n\nRéunion planning le {dd(x + dt.timedelta(days=r.randint(1, 6)))} à {r.randint(9, 16)}h en salle de réunion, ordre du jour : volumes {cl}, renforts intérim, maintenance des quais.\n\nCordialement"),
        (E["name"], b, "Intérimaires — besoin semaine prochaine",
         f"Bonjour,\n\nPour la semaine prochaine (pic {cl}), il me faut {r.randint(2, 6)} intérimaires cariste/préparateur. Je peux conserver {r.randint(1, 3)} de la mission précédente.\n\nAbdelilah"),
        (drh, "tous", "Rappel mutuelle / CNSS",
         f"Bonjour à tous,\n\nRappel : les justificatifs de situation familiale (naissance, mariage) sont à remettre au service RH avant la fin du mois pour la mise à jour des déclarations CNSS et de la mutuelle.\n\n{drh}"),
        (b, E["name"], "Audit client — préparation",
         f"Abdelilah,\n\n{cl} réalisera un audit du site le {dd(x + dt.timedelta(days=r.randint(6, 18)))}. Merci de revoir l'affichage sécurité, le marquage au sol et les fiches d'emplacement avant le {dd(x + dt.timedelta(days=r.randint(3, 5)))}.\n\n{b}"),
        (E["name"], b, f"Rapport hebdo quai — semaine {x.isocalendar()[1]}",
         f"Bonjour,\n\nSemaine {x.isocalendar()[1]} : {r.randint(240, 980)} palettes entrées, {r.randint(250, 990)} sorties, {r.randint(0, 4)} incident(s) de manutention sans blessure. Taux d'occupation {r.randint(68, 94)} %. Point d'attention : quai {dock}, joint de quai usé.\n\nAbdelilah"),
        (E["name"], op, "Consignes quai",
         f"{op.split()[0]},\n\nRappel : palette filmée et étiquetée avant sortie de zone, scan WMS à chaque mouvement, et {r.choice(['ne bloque pas les allées', 'ranger les transpalettes après usage', 'signaler tout colis abîmé'])}. Merci.\n\nAbdelilah"),
    ]
    return r.choice(T)


def fmt(x, hh, mm, frm, to, subj, body, cc=""):
    d = f"{DAYS_FR[x.weekday()]} {dd(x)} {hh:02d}:{mm:02d}"
    s = f"De : {frm} <{addr(frm) if ' ' in frm and frm != 'équipe quai' else 'equipe-quai@' + DOM}>\nÀ : {to}\n"
    if cc:
        s += f"Cc : {cc}\n"
    s += f"Date : {d}\nObjet : {subj}\n\n{body}\n"
    return (x, hh * 60 + mm, s)


def planted():
    P = opening.PAY
    L = []
    def add(x, hh, mm, frm, to, subj, body, cc=""):
        L.append(fmt(x, hh, mm, frm, to, subj, body, cc))
    add(D(2019, 3, 7), 8, 52, DEXP, E["name"], "Dépannage Nouaceur — chariot et palettes",
        "Abdelilah,\n\nComme convenu au téléphone : Nouaceur est en rupture de moyens cette semaine. Tu peux prêter le chariot n°3 à l'équipe de Nouaceur jusqu'à vendredi, "
        "et déplacer les palettes entre les deux sites avec le camion de service sans attendre le bon de sortie, c'est moi qui valide. Je régularise les bons après coup avec le gardien.\n"
        "Tiens-moi au courant en fin de journée.\n\nYoussef", cc=DTRANS)
    add(D(2021, 11, 18), 17, 5, DG, f"{DSITE}; {E['name']}; {DTRANS}", "Transferts urgents entre sites",
        "Bonjour,\n\nRappel de pratique : pour les urgences inter-sites on ne bloque pas un camion au portail pour une signature. Le chargement part sur instruction orale d'un membre de la direction "
        "ou du responsable d'exploitation, et le bon est régularisé le lendemain au plus tard. Les clients attendent, nous ne pouvons pas nous permettre des retards d'un jour.\n\nHicham")
    add(D(2023, 1, 26), 11, 20, DRH, E["name"], "Avenant — nouvelle fonction",
        "Bonjour Abdelilah,\n\nSuite à notre entretien : à compter du 01/04/2023 vous êtes nommé Responsable d'exploitation entrepôt, avec un salaire de base mensuel de 8 300 MAD (contre 7 200 MAD aujourd'hui). "
        "L'avenant sera à signer à mon bureau. Félicitations.\n\nSalma Ghannam", cc=DG)
    add(D(2023, 3, 2), 9, 41, DRH, E["name"], "Solde de congés",
        f"Bonjour Abdelilah,\n\nPour répondre à votre question : votre solde de congés payés au 28/02/2023 est de {mad(P[(2023, 2)]['solde'], 1)} jours. La direction accepte exceptionnellement le report de ces jours, "
        "compte tenu de la charge de l'exploitation ; ils restent acquis et vous pourrez les prendre ou les faire régler.\n\nSalma Ghannam")
    add(D(2024, 9, 10), 16, 12, DRH, DG, "Règlement intérieur 2024 — dépôt",
        "Monsieur le Directeur,\n\nLe nouveau règlement intérieur (version 2024, avec les articles sur les sorties de marchandises et les véhicules) a été déposé ce jour à l'inspection du travail de Casablanca pour visa. "
        "Nous l'afficherons et le remettrons au personnel dès réception du visa.\n\nSalma Ghannam", cc=DSITE)
    add(D(2024, 12, 4), 10, 3, DRH, DG, "RI 2024 — toujours pas de visa",
        "Monsieur le Directeur,\n\nJe n'ai toujours pas de retour de l'inspection du travail sur le RI 2024 déposé le 10/09. Nous ne l'avons donc ni affiché ni distribué ; la version 2019 reste la seule affichée dans le hall et le vestiaire. "
        "Faut-il relancer ?\n\nSalma Ghannam")
    add(D(2024, 12, 4), 14, 27, DG, DRH, "Re: RI 2024 — toujours pas de visa",
        "Relancez quand vous pouvez. En attendant on garde l'esprit du nouveau texte, on verra plus tard pour l'affichage.\n\nHicham")
    add(D(2025, 1, 14), 8, 55, DG, f"{DRH}; {DSITE}", "Trésorerie — heures supplémentaires",
        "Compte tenu de la trésorerie du premier semestre, les heures supplémentaires des cadres et agents de maîtrise sont différées. Elles seront validées normalement au registre et régularisées "
        "en fin d'exercice quand les encaissements Maison Nadia seront rentrés. Merci de ne pas en faire une communication large.\n\nHicham")
    add(D(2025, 4, 8), 18, 2, E["name"], DRH, "Heures supplémentaires 2025 non payées",
        "Bonjour Madame,\n\nLes bulletins de janvier à mars 2025 ne font apparaître aucune heure supplémentaire alors que le registre valide mes heures. Pourriez-vous m'indiquer quand elles seront payées ?\n\nAbdelilah Bennaceur")
    add(D(2025, 4, 9), 9, 30, DRH, E["name"], "Re: Heures supplémentaires 2025 non payées",
        "Bonjour Abdelilah,\n\nLe sujet est entre les mains de la direction générale, vos heures sont bien enregistrées. Régularisation prévue en fin d'exercice.\n\nSalma Ghannam")
    add(D(2025, 10, 6), 17, 44, E["name"], f"{DRH}; {DG}", "Heures supplémentaires 2025 — relance",
        "Bonjour,\n\nÀ ce jour aucune heure supplémentaire de 2025 n'a été payée alors que les fins de journée tardives se sont multipliées avec Maison Nadia. Je souhaite un calendrier écrit de régularisation avant la fin du mois.\n\nAbdelilah Bennaceur")
    add(D(2026, 5, 14), 20, 15, DSITE, DG, "Palette Maison Nadia — Nouaceur",
        f"Bonsoir Hicham,\n\nPalette {PALLET} : reçue à Nouaceur à 17h34 (scan réception OK), le camion {TRUCK} est rentré à 18h21. Côté Casablanca la sortie WMS n'a pas été validée (le transfert avait été saisi par Imane sur ton instruction). "
        "Je valide demain matin. Abdelilah était parti à 13h pour son rendez-vous médical, c'est F. Rhazi qui a supervisé le chargement avec moi.\n\nMourad")
    add(D(2026, 5, 15), 9, 12, DG, DRH, "Bennaceur — palette Maison Nadia",
        "Salma,\n\nMourad m'a signalé hier soir que la palette Maison Nadia partie jeudi après-midi n'était pas régularisée dans le WMS. Abdelilah est le responsable du quai et du stock, il doit en répondre. "
        "J'estime que c'est une faute grave (sortie de marchandise hors procédure). Voyez avec le cabinet comment procéder.\n\nHicham")
    add(D(2026, 5, 15), 10, 3, DRH, DG, "Re: Bennaceur — palette Maison Nadia",
        "Bien reçu. Je prépare le dossier disciplinaire et vous propose de le convoquer la semaine prochaine.\n\nSalma")
    add(D(2026, 5, 17), 18, 20, DRH, E["name"], "Dispense d'activité",
        "Bonjour Monsieur Bennaceur,\n\nÀ compter du lundi 18/05/2026 et jusqu'à nouvel ordre, vous êtes dispensé d'activité avec maintien de votre rémunération. Vous n'avez plus accès au site ni au WMS. "
        "Une convocation vous parviendra.\n\nSalma Ghannam")
    add(D(2026, 5, 27), 15, 40, DRH, DG, "Bennaceur — convocation",
        "Hicham,\n\nLa convocation n'est pas encore partie : le cabinet n'a pas rendu sa note et le délégué du personnel est en congé jusqu'au 10/06. Je peux envoyer la convocation sans lui si vous le souhaitez.\n\nSalma")
    add(D(2026, 6, 2), 9, 5, DG, DRH, "Re: Bennaceur — convocation",
        "Envoyez-la cette semaine. Pas besoin d'attendre la déléguée, l'entretien est un entretien avec le salarié.\n\nHicham")
    out = {}
    for x, mn, s in L:
        out.setdefault((x.year, x.month), []).append((x, mn, s))
    return out


def run():
    clean("documents/emails")
    r = random.Random(2468)
    pl = planted()
    for (y, m) in months((2012, 9), (2026, 6)):
        k = 6 if y <= 2013 else 10 if y <= 2018 else 13
        items = list(pl.get((y, m), []))
        for _ in range(k):
            x = D(y, m, r.randint(1, 28))
            while not is_work(x):
                x += dt.timedelta(days=1)
                if x.month != m:
                    x = D(y, m, 2)
            if x < E["hire"] or (y, m) == (2026, 6) and x > D(2026, 5, 17):
                continue
            mn = 7 * 60 + 30 + r.randint(0, 660)
            frm, to, subj, body = routine(r, x)
            if x == INCIDENT and frm == E["name"] and mn > 12 * 60 + 40:
                continue
            cc = ""
            items.append(fmt(x, mn // 60, mn % 60, frm, to, subj, body, cc)[:1] + (mn, fmt(x, mn // 60, mn % 60, frm, to, subj, body)[2]))
        if not items:
            continue
        items.sort(key=lambda t: (t[0], t[1]))
        txt = [f"EXPORT MESSAGERIE — boîtes {DG.split()[0].lower()}, direction, RH, exploitation — filtre « Bennaceur » — {MONTHS_FR[m - 1]} {y}", ""]
        for i, (x, mn, s) in enumerate(items, 1):
            txt.append(f"=== Message {x.isoformat()}-{i:02d} ===\n{s}")
        emit(f"documents/emails/{y}/messagerie-{y}-{m:02d}.txt", "\n".join(txt), f"Export messagerie — {m:02d}/{y}", "fr", D(y, m, 1), "email-archive", "opening")
