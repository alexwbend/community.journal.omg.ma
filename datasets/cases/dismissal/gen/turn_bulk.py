"""Bulky records of the later turns (GPS, WhatsApp, payroll ledger, mail 2026, CCTV, WMS, badge extract, expert annexes)."""
import random
from common import *
import opening

KM = {"Marrakech": 240, "Tanger Med": 340, "Kénitra": 135, "Agadir": 460, "Fès": 290, "Site Nouaceur": 35, "Rabat": 95,
      "Mohammedia": 28, "El Jadida": 100, "Settat": 65, "Meknès": 240, "réception": 0}


def hh(t):
    return hms(t)


# ---------------------------------------------------------------- turn 1: GPS trips + telemetry
def gps(phase):
    r = random.Random(1717)
    by_month = {}
    for x in sorted(opening.VEH):
        rows = opening.VEH[x]
        open_ = {}
        for t, mv, pl, ty, who, bg, n, visa, dest in rows:
            if ty != "camion PL":
                continue
            if mv == "SORTIE":
                open_[pl] = (t, who, bg, dest, n)
            elif pl in open_:
                t0, w, b, d, n0 = open_.pop(pl)
                km = round(KM.get(d, 80) * 2 * r.uniform(.96, 1.08), 1)
                vmax = int(r.uniform(72, 96))
                stop = int(r.uniform(5, 55))
                by_month.setdefault((x.year, x.month), []).append(
                    f"{dd(x)};{pl};{w};{b};{hh(t0 + r.uniform(1, 4))};{hh(t)};{km};{vmax};{stop};{d};{n0}")
    for (y, m), rows in by_month.items():
        L = [f"# Plateforme de géolocalisation de flotte — synthèse des trajets — {m:02d}/{y} — société Logiservices Anfa SA",
             "date;vehicule;conducteur;badge_conducteur;depart_geofence;retour_geofence;km;vitesse_max;arret_max_min;destination;bon_sortie_rattache"] + rows
        emit(f"exhibits/turn-1/gps-trajets/trajets-{y}-{m:02d}.csv", "\n".join(L), f"Géolocalisation — synthèse des trajets {m:02d}/{y}", "fr", D(y, m, 1), "gps-trips", phase)
    # telemetry 12-16 May: every truck, one position per minute while moving
    for x in daterange(D(2026, 5, 12), D(2026, 5, 16)):
        L = ["# Télémétrie flotte — une position par minute en mouvement, par véhicule — plateforme de géolocalisation",
             "horodatage;vehicule;conducteur;lat;lon;vitesse_kmh;etat"]
        byp = {}
        for rr in opening.VEH.get(x, []):
            if rr[3] == "camion PL":
                byp.setdefault(rr[2], []).append(rr)
        for pl, rows in sorted(byp.items()):
            rows.sort()
            i = 0
            while i < len(rows) - 1:
                t0, mv0, _, _, who, bg, _, _, dest = rows[i]
                if mv0 != "SORTIE" or rows[i + 1][1] != "ENTREE":
                    i += 1
                    continue
                t1 = rows[i + 1][0]
                if pl == TRUCK and x == INCIDENT and dest == "Site Nouaceur":
                    arr = t0 + 44
                    dep = arr + 26
                else:
                    arr = t0 + (t1 - t0) * 0.45
                    dep = t0 + (t1 - t0) * 0.55
                tt = t0
                while tt <= t1:
                    if tt < arr:
                        f = (tt - t0) / (arr - t0)
                    elif tt > dep:
                        f = 1 - (tt - dep) / (t1 - dep)
                    else:
                        f = 1.0
                    stop = arr <= tt <= dep
                    lat, lon = 33.5280 + f * 0.0035 * KM.get(dest, 80) ** 0.5 * 4, -7.5100 - f * 0.0022 * KM.get(dest, 80) ** 0.5 * 4
                    sp = 0 if stop else int(r.uniform(35, 92))
                    st = f"arrêt ({dest})" if stop else "en route"
                    L.append(f"{dd(x)} {hh(tt)};{pl};{who};{lat:.5f};{lon:.5f};{sp};{st}")
                    tt += 5 if stop else 1
                i += 2
        emit(f"exhibits/turn-1/gps-telemetrie/telemetrie-flotte-{x.isoformat()}.csv", "\n".join(L), f"Télémétrie de la flotte — {dd(x)}", "fr", x, "gps-telemetry", phase)


# ---------------------------------------------------------------- turn 2: WhatsApp
PEOPLE = [E["first"] + " (Bennaceur)", "Soufiane", "Hamid", "Yassine", "Imane (admin)", "Mourad (chef de site)", "Fouad (transport)", "Abdelillah (chauffeur)", "Naima"]
WEIGHTS = [26, 16, 12, 10, 6, 7, 8, 8, 7]


def wa_templates(r, cl, plate, bl, n):
    d = r.randint(1, 6)
    z = r.choice("ABCD") + str(r.randint(1, 9))
    return [
        f"Quai {d} libre, vous pouvez envoyer {cl}", f"Camion {plate} arrive dans 10 min, quai {d}", f"BL {bl} : {n} palettes, tout est ok",
        f"wach kayn chi cariste libre f zone {z} ?", f"ana f l'ghda, nrj3 f 13h30", f"inchallah lyoum nsaliw 3la 17h", f"{cl} ghadi y3ytou 3la {n} palettes dyal zyada, 3awnouni",
        f"Le {plate} a 1h de retard, ils sont bloqués sur l'autoroute", f"Qui a pris le transpalette électrique ? Il n'est plus au quai {d}", f"Chariot 3 en panne encore, prenez le 5",
        f"{n} palettes à filmer avant 16h svp", f"scan WMS fait pour le BL {bl}", f"Mourad demande le point stock {cl} avant 11h", f"zwin, safi merci",
        f"ok bien reçu", f"labas ? tout va bien sur la zone {z} ?", f"rani jay f 8h ghda, 3tawni les clés dyal le bureau", f"Attention au sol mouillé près du quai {d}",
        f"Réunion planning demain 9h, soyez à l'heure", f"3endi rdv f l'banque, nkhrej f 15h mnin n3ti wa9t", f"Ce soir qui peut rester jusqu'à 19h pour {cl} ?",
        f"moi je peux rester, mais pensez aux heures sup dans le registre", f"{cl} demande une photo de la palette avant chargement", f"Photo envoyée dans le groupe, palette sanglée",
        f"Le gardien dit que le bon de sortie manque pour {plate}, qui peut venir signer ?", f"c'est bon j'arrive au portail P2", f"bon signé, vous pouvez sortir",
        f"merci pour hier, bon travail l'équipe", f"Pause café à 10h30 ?", f"Le client dit qu'il manque {r.randint(1, 3)} cartons sur le BL {bl}", f"On recompte, je vous dis",
        f"c'est bien {n} palettes, erreur dans le BL du transporteur", f"Les cartons de {cl} sont arrivés abîmés, je prends des photos", f"Inventaire tournant zone {z} demain après-midi",
        f"Rappel : gilet et chaussures de sécurité dans le quai SVP", f"qui a le scanner n°{r.randint(1, 9)} ?", f"il est chez Yassine au quai {d}", f"la livraison pour Nouaceur part à {r.randint(14, 17)}h",
    ]


def whatsapp(phase):
    r = random.Random(4242)
    L = ["# Export WhatsApp — groupe « Équipe Quai Casa » — conversation exportée du téléphone de M. Bennaceur (sans médias) — 02/01/2024 → 17/05/2026"]
    # intro
    msgs = []
    x = D(2024, 1, 2)
    end = D(2026, 5, 17)
    while x <= end:
        if is_work(x):
            n_msg = r.randint(13, 34)
            ts = sorted(r.uniform(7 * 60 + 20, 19 * 60) for _ in range(n_msg))
            for t in ts:
                who = r.choices(PEOPLE, WEIGHTS)[0]
                cl, plate, bl, n = r.choice(CLIENTS), f"{r.randint(1000, 99999)}-{r.choice('ABDEH')}-{r.randint(1, 80)}", r.randint(10000, 99999), r.randint(8, 96)
                txt = r.choice(wa_templates(r, cl, plate, bl, n))
                if x == INCIDENT and who == PEOPLE[0] and t > 12 * 60 + 40:
                    continue
                msgs.append((x, t, who, txt))
        x += dt.timedelta(days=1)
    planted = [
        (D(2024, 6, 12), 16 * 60 + 40, PEOPLE[5], "Abdelilah, pour le transfert Nouaceur de ce soir le gardien demande le visa. Je suis en réunion, signe toi-même et je régularise demain."),
        (D(2024, 6, 12), 16 * 60 + 44, PEOPLE[0], "OK Mourad, j'ai signé le bon et le camion part."),
        (D(2025, 3, 20), 17 * 60 + 5, PEOPLE[6], "Mourad a dit que pour les urgences Nouaceur on charge d'abord et on signe après, comme d'hab."),
        (D(2026, 5, 13), 17 * 60 + 41, PEOPLE[5], "Demain jeudi Abdelilah part à 13h (rdv médical, accord DG). Fouad et moi on supervise le quai l'après-midi. Camion 8745-B-6 réservé à 16h pour Nouaceur."),
        (D(2026, 5, 14), 12 * 60 + 52, PEOPLE[0], "Fouad : palette Maison Nadia pour Nouaceur à 16h, le transfert est saisi par Imane sur ordre de la DG, bon signé par elle. Moi je pars à 13h, rdv cardio à 14h."),
        (D(2026, 5, 14), 12 * 60 + 55, PEOPLE[6], "OK chef, je charge avec Abdelillah à 16h, je m'en occupe."),
        (D(2026, 5, 14), 16 * 60 + 7, PEOPLE[6], "Palette chargée sur le 8745-B-6, Abdelillah démarre à 16h40 avec le bon d'Imane."),
        (D(2026, 5, 14), 17 * 60 + 36, PEOPLE[7], "Arrivé à Nouaceur, palette réceptionnée, je rentre."),
        (D(2026, 5, 15), 8 * 60 + 12, PEOPLE[5], "Abdelilah, passe me voir à ton arrivée pour le bon de la palette d'hier, il manque ma validation WMS."),
        (D(2026, 5, 17), 18 * 60 + 25, PEOPLE[0], "J'ai reçu le mail de la DRH : dispensé d'activité dès lundi. Je ne comprends pas."),
    ]
    msgs += planted
    msgs.sort(key=lambda m: (m[0], m[1]))
    for x, t, who, txt in msgs:
        L.append(f"[{dd(x)}, {hms(t)}] {who}: {txt}")
    emit("exhibits/turn-2/whatsapp/groupe-equipe-quai-casa.txt", "\n".join(L), "WhatsApp — groupe Équipe Quai Casa (2024-2026)", "fr", D(2026, 5, 17), "whatsapp-export", phase)
    # one-to-one chats
    DGN = "Hicham Lamrani (DG)"
    c = ["# Export WhatsApp — conversation individuelle Abdelilah Bennaceur / Hicham Lamrani (DG) — 02/02/2022 → 14/05/2026"]
    ev = [
        (D(2022, 2, 3), 18 * 60 + 12, DGN, "Abdelilah pour Nouaceur ce soir envoie le camion, je régularise le bon demain."),
        (D(2022, 2, 3), 18 * 60 + 15, E["first"], "Reçu M. Lamrani, je fais partir."),
        (D(2023, 4, 3), 9 * 60 + 2, DGN, "Bienvenue dans la fonction, je compte sur toi pour Nouaceur aussi."),
        (D(2024, 5, 21), 19 * 60 + 30, DGN, "Merci d'être resté tard hier, les heures seront payées normalement."),
        (D(2025, 1, 15), 9 * 60 + 1, DGN, "On décale les HS cette année, ne t'inquiète pas, tu seras réglé en fin d'exercice."),
        (D(2025, 11, 27), 20 * 60 + 5, E["first"], "M. Lamrani, toujours aucune HS payée depuis janvier. Pouvez-vous me donner une date ?"),
        (D(2025, 11, 28), 8 * 60 + 40, DGN, "Je regarde ça avec Salma en décembre."),
        (D(2026, 5, 14), 12 * 60 + 44, E["first"], "Bonjour M. Lamrani, je dois m'absenter à partir de 13h aujourd'hui, rdv cardio à 14h. Mourad est au courant."),
        (D(2026, 5, 14), 12 * 60 + 47, DGN, "OK pas de souci. Pensez juste à dire à Fouad que la palette Maison Nadia pour Nouaceur part ce soir, Imane a fait le transfert."),
        (D(2026, 5, 14), 12 * 60 + 48, E["first"], "Bien reçu, je préviens Fouad."),
    ]
    for x, t, who, txt in ev:
        c.append(f"[{dd(x)}, {hms(t)}] {who}: {txt}")
    emit("exhibits/turn-2/whatsapp/conversation-dg.txt", "\n".join(c), "WhatsApp — conversation Bennaceur / DG", "fr", D(2026, 5, 14), "whatsapp-export", phase)
    d2 = ["# Export WhatsApp — conversation Abdelilah Bennaceur / Naima Ouazzani (déléguée des salariés) — 01/06/2026 → 30/06/2026"]
    ev2 = [
        (D(2026, 6, 1), 10 * 60 + 5, "Naima", "Abdelilah, j'ai appris pour ta dispense. Je suis en congé jusqu'au 10 juin, appelle-moi quand tu as une convocation."),
        (D(2026, 6, 6), 9 * 60 + 30, E["first"], "Naima, j'ai reçu la convocation pour le 18 à 10h. Faut-il qu'un délégué vienne avec moi ?"),
        (D(2026, 6, 6), 9 * 60 + 45, "Naima", "Oui tu peux demander un délégué. Personne de la DRH ne m'a rien dit ni demandé. Je suis là le 18."),
        (D(2026, 6, 18), 11 * 60 + 20, "Naima", "Personne ne m'a prévenue pour ton entretien, j'étais au bureau toute la matinée !"),
        (D(2026, 6, 18), 11 * 60 + 25, E["first"], "Ils étaient seuls, Salma et le DG. Ils ont écrit le PV sans que je le relise, j'ai signé sous réserves."),
        (D(2026, 6, 30), 17 * 60 + 40, E["first"], "Toujours pas de lettre à ce jour."),
        (D(2026, 7, 2), 10 * 60 + 40, E["first"], "Lettre reçue ce matin. Elle est datée du 25 mais le cachet de la poste est du 30."),
    ]
    for x, t, who, txt in ev2:
        d2.append(f"[{dd(x)}, {hms(t)}] {who}: {txt}")
    emit("exhibits/turn-2/whatsapp/conversation-delegue.txt", "\n".join(d2), "WhatsApp — conversation Bennaceur / déléguée des salariés", "fr", D(2026, 7, 2), "whatsapp-export", phase)


# ---------------------------------------------------------------- turn 3: payroll ledger + company mail 2026
def ledger(phase, start=(2023, 1), end=(2026, 5), sub="livre-de-paie"):
    for (y, m) in months(start, end):
        L = [f"LIVRE DE PAIE — {MONTHS_FR[m - 1]} {y} — Logiservices Anfa SA — journal général (tous salariés)",
             "matricule;nom;base;prime_anciennete;heures_sup;treizieme;brut_soumis;cnss;amo;ir;net_a_payer"]
        for x in ROSTER:
            if x["hire"] > last_day(y, m) or (x["term"] and x["term"] < D(y, m, 1)):
                continue
            if x.get("real"):
                p = opening.PAY[(y, m)]
                L.append(f"{x['mat']};{x['name']};{p['base']:.2f};{p['anc']:.2f};{p['hs']:.2f};{p['t13']:.2f};{p['soumis']:.2f};{p['cnss']:.2f};{p['amo']:.2f};{p['ir']:.2f};{p['net']:.2f}")
            else:
                base = round(x["base0"] * (1.035 ** max(0, y - x["hire"].year)), -1)
                anc = round(base * opening.anc_rate(x["hire"], y, m), 2)
                t13 = base + anc if m == 12 else 0.0
                s = base + anc + t13
                cn = round(0.0448 * min(s, 6000), 2)
                am = round(0.0226 * s, 2)
                ir, fp, ni = opening.ir_month(s, cn, am, 120.0)
                L.append(f"{x['mat']};{x['name']};{base:.2f};{anc:.2f};0.00;{t13:.2f};{s:.2f};{cn:.2f};{am:.2f};{ir:.2f};{round(s - cn - am - 120 - ir + 350, 2):.2f}")
        emit(f"exhibits/{phase}/{sub}/livre-de-paie-{y}-{m:02d}.csv", "\n".join(L), f"Livre de paie — {m:02d}/{y}", "fr", D(y, m, 28), "payroll-ledger", phase)


EXTRA = ["Le volume prévisionnel du mois est en hausse de quelques points par rapport à l'an dernier, ce qui impose de revoir les créneaux de quai.",
         "Je vous rappelle que le comité de pilotage trimestriel se tient en fin de mois et que les indicateurs doivent être consolidés avant.",
         "Merci de mettre en copie la comptabilité pour toute pièce qui impacte la facturation du client.",
         "Si possible, regroupons les enlèvements sur deux jours afin de limiter les kilomètres à vide entre Casablanca et Nouaceur.",
         "Le dossier est suivi par l'assistante de direction ; les documents signés sont à déposer dans le classeur partagé.",
         "Pour mémoire, la clôture des heures du mois intervient le 26 ; les validations tardives sont reportées sur la paie suivante.",
         "Le prestataire de maintenance a confirmé son passage sur les quais ; prévoir l'arrêt partiel de l'activité pendant l'intervention.",
         "La mutuelle a confirmé la prise en charge des dossiers déposés avant la fin du trimestre, merci de relayer l'information.",
         "Un point sur les écarts d'inventaire sera fait lors de la prochaine réunion d'exploitation, avec les chiffres du WMS.",
         "Les transporteurs externes devront être briefés sur les consignes de sécurité avant leur première entrée sur le site."]


def mail2026(phase):
    r = random.Random(6001)
    subj = ["Facture {cl} — relance", "Devis transport {d}", "Planning congés été", "Point trésorerie", "Contrat {cl} — avenant tarifaire",
            "Demande de prix assurance flotte", "Litige {cl} — avoir", "Recrutement cariste", "Visite client {cl}", "Maintenance quais Nouaceur",
            "Budget investissement chariots", "Statistiques mensuelles", "Congé exceptionnel", "Mutuelle — renouvellement", "Formation sécurité incendie"]
    bodies = ["Bonjour, merci de me confirmer le montant avant la fin de semaine. {x}", "Pouvez-vous valider le document joint ? {x}",
              "Je vous propose un point demain à {h}h. {x}", "Le client souhaite une réponse rapide, voir détails ci-dessous. {x}",
              "Comme convenu, voici la version mise à jour. {x}", "Merci de prévoir le règlement avant le {dt}. {x}", "Attention : l'échéance est le {dt}. {x}"]
    cast = [DG, DRH, DSITE, ASSIST, DTRANS]
    for (y, m) in months((2026, 1), (2026, 7)):
        L = [f"EXPORT MESSAGERIE COMPLÉMENTAIRE — direction générale, RH, site, transport — {MONTHS_FR[m - 1]} {y} (communication ordonnée, non filtrée)", ""]
        n = 250 if m < 7 else 90
        days = [x for x in daterange(D(y, m, 1), last_day(y, m)) if is_work(x)]
        rows = []
        for i in range(n):
            x = r.choice(days)
            t = 7 * 60 + 30 + r.randint(0, 600)
            a, b = r.sample(cast, 2)
            cl = r.choice(CLIENTS)
            s = r.choice(subj).format(cl=cl, d=r.choice(["Tanger", "Agadir", "Fès", "Oujda"]))
            bd = r.choice(bodies).format(x=r.choice(["Cordialement.", "Merci.", "Bien à vous.", ""]), h=r.randint(9, 17), dt=dd(x + dt.timedelta(days=r.randint(3, 25))))
            ex = " ".join(r.sample(EXTRA, 3))
            rows.append((x, t, f"De : {a}\nÀ : {b}\nDate : {DAYS_FR[x.weekday()]} {dd(x)} {hm(t)}\nObjet : {s}\n\n{bd}\n{ex}\n"))
        if (y, m) == (2026, 5):
            rows += [(D(2026, 5, 20), 11 * 60 + 5, f"De : {DSITE}\nÀ : {DG}; {DRH}\nDate : mercredi 20/05/2026 11:05\nObjet : Inventaire du 20/05 — palette Maison Nadia\n\n"
                      f"Inventaire contradictoire fait ce matin à Casablanca, hors présence de M. Bennaceur (dispensé). La palette {PALLET} n'est pas physiquement en stock chez nous ; "
                      "dans le WMS elle apparaît en transfert, reçue à Nouaceur le 14/05 à 17h34. Je ne suis pas sûr que l'on puisse parler de disparition.\n\n" + DSITE + "\n"),
                     (D(2026, 5, 20), 14 * 60 + 12, f"De : {DG}\nÀ : {DSITE}\nDate : mercredi 20/05/2026 14:12\nObjet : Re: Inventaire du 20/05\n\n"
                      "Mourad, la lettre dira que l'inventaire contradictoire du 20/05 a révélé la disparition. C'est la date à laquelle nous avons eu connaissance des faits, "
                      "pour la procédure. Ne compliquez pas le dossier.\n\n" + DG + "\n")]
        rows.sort(key=lambda t: (t[0], t[1]))
        for i, (x, t, s) in enumerate(rows, 1):
            L.append(f"=== {x.isoformat()}-{i:04d} ===\n{s}")
        emit(f"exhibits/turn-3/messagerie-2026/messagerie-complement-{y}-{m:02d}.txt", "\n".join(L), f"Messagerie complémentaire — {m:02d}/{y}", "fr", D(y, m, 1), "email-archive", phase)


# ---------------------------------------------------------------- turn 4: CCTV index, WMS log, bons register
CAMS = ["P1-PORTAIL-PIETON", "P2-PORTAIL-LOGISTIQUE", "QUAI-1", "QUAI-2", "QUAI-3", "QUAI-4", "ZONE-A", "ZONE-B", "ZONE-C", "ZONE-D", "BUREAUX-EXPL", "PARKING"]
DET = ["mouvement", "personne", "véhicule", "chariot", "personne + chariot", "porte ouverte", "lumière"]


def cctv(phase):
    r = random.Random(1212)
    for x in daterange(D(2026, 5, 12), D(2026, 5, 16)):
        L = [f"# Index des extractions vidéo — système de vidéosurveillance — journée du {dd(x)} — extraction demandée par la direction le 20/05/2026 — format : caméra;début;fin;fichier;détection;remarque",
             "camera;debut;fin;fichier;detection;remarque"]
        rows = []
        for cam in CAMS:
            nclip = r.randint(230, 330)
            if cam == "PARKING":
                nclip = 70
            for k in range(nclip):
                t = 6 * 60 + 30 + r.uniform(0, 780)
                dur = r.uniform(5, 70)
                det = r.choice(DET) if cam not in ("P1-PORTAIL-PIETON", "P2-PORTAIL-LOGISTIQUE") else r.choice(["personne", "véhicule", "personne", "porte ouverte"])
                rem = ""
                rows.append((cam, t, t + dur, det, rem))
        if x == INCIDENT:
            rows = [q for q in rows if not (q[0] == "QUAI-3" and 15 * 60 + 47 <= q[1] <= 16 * 60 + 12.5)]
            rows += [("P1-PORTAIL-PIETON", 13 * 60 + 12 + 4 / 60, 13 * 60 + 12 + 19 / 60, "personne", "sortie piéton, badge 0457 lu (BENNACEUR A.) — sac, veste bleue"),
                     ("P1-PORTAIL-PIETON", 7 * 60 + 52 + 40 / 60, 7 * 60 + 52 + 52 / 60, "personne", "entrée piéton, badge 0457 lu"),
                     ("P2-PORTAIL-LOGISTIQUE", 16 * 60 + 42 + 11 / 60, 16 * 60 + 43 + 2 / 60, "véhicule", f"sortie PL {TRUCK}, badge conducteur 0463 (BENACER A.), bon présenté au gardien"),
                     ("P2-PORTAIL-LOGISTIQUE", 18 * 60 + 21, 18 * 60 + 21 + 50 / 60, "véhicule", f"entrée PL {TRUCK}, badge conducteur 0463"),
                     ("QUAI-3", 15 * 60 + 30, 15 * 60 + 46 + 50 / 60, "personne + chariot", "chargement palette sur camion — deux personnes, gilets"),
                     ("QUAI-3", 15 * 60 + 47, 16 * 60 + 12.5, "", "SEGMENT NON EXPORTÉ — incident disque d'enregistrement (note de la direction)"),
                     ("QUAI-3", 16 * 60 + 13, 16 * 60 + 14, "véhicule", "camion quitte le quai")]
        rows.sort(key=lambda q: (q[1], q[0]))
        for cam, t0, t1, det, rem in rows:
            L.append(f"{cam};{hh(t0)};{hh(t1)};{cam}_{x.strftime('%Y%m%d')}_{hh(t0).replace(':', '')}.mp4;{det};{rem}")
        emit(f"exhibits/turn-4/videosurveillance/index-extractions-{x.isoformat()}.csv", "\n".join(L), f"Index des extractions CCTV — {dd(x)}", "fr", x, "cctv-index", phase)


WMS_USERS = ["abennaceur", "mskalli", "frhazi", "itahiri", "hlamrani", "ymansouri", "scariste1", "scariste2", "prepa1", "prepa2", "prepa3", "recept1", "nouaceur-rx1"]
WMS_USERS[1] = "melkhattabi"


def wms(phase):
    r = random.Random(3030)
    ops = ["PICK", "PUTAWAY", "RECEPTION", "CHARGEMENT", "MOVE", "COMPTAGE", "EXPEDITION"]
    for (a, b) in [(D(2026, 5, 1), D(2026, 5, 10)), (D(2026, 5, 11), D(2026, 5, 20)), (D(2026, 5, 21), D(2026, 5, 31))]:
        L = [f"# Journal des mouvements WMS — site Casablanca — du {dd(a)} au {dd(b)} — extraction base WMS",
             "horodatage;utilisateur;operation;palette;emplacement_origine;emplacement_destination;quantite;statut;reference"]
        rows = []
        for x in daterange(a, b):
            if not is_work(x):
                continue
            for _ in range(r.randint(250, 380)):
                t = 7 * 60 + 10 + r.uniform(0, 600)
                u = r.choice(WMS_USERS)
                if u == "abennaceur" and (x > INCIDENT or (x == INCIDENT and t > 13 * 60)):
                    u = "frhazi"
                if u == "abennaceur" and not r.random() < .35:
                    u = r.choice(WMS_USERS[5:])
                pal = f"PAL-2026-{r.randint(48000, 52999):06d}"
                rows.append((x, t, f"{dd(x)} {hh(t)};{u};{r.choice(ops)};{pal};{r.choice('ABCD')}{r.randint(1, 9)}-{r.randint(1, 40):02d};{r.choice('ABCD')}{r.randint(1, 9)}-{r.randint(1, 40):02d};{r.randint(12, 96)};OK;CMD-{r.randint(100000, 999999)}"))
        # planted
        if a <= INCIDENT <= b:
            def add(x, t, line): rows.append((x, t, f"{dd(x)} {hh(t)};{line}"))
            add(D(2026, 5, 13), 17 * 60 + 52, f"itahiri;TRANSFERT_CREATION;{PALLET};ZONE-D-12;SITE-NOUACEUR;48;CREE;TR-26-0873 (instruction DG, client Maison Nadia, 48 cartons)")
            add(D(2026, 5, 13), 17 * 60 + 58, f"hlamrani;TRANSFERT_APPROBATION;{PALLET};ZONE-D-12;SITE-NOUACEUR;48;APPROUVE;TR-26-0873")
            add(INCIDENT, 12 * 60 + 31, "abennaceur;CONNEXION;;;;;OK;session ouverte terminal bureau")
            add(INCIDENT, 12 * 60 + 58, f"abennaceur;COMPTAGE;PAL-2026-049877;C4-11;C4-11;24;OK;CMD-558102")
            add(INCIDENT, 13 * 60 + 3, "abennaceur;DECONNEXION;;;;;OK;dernière session ouverte du jour")
            add(INCIDENT, 15 * 60 + 30, f"frhazi;LISTE_PREPARATION;{PALLET};ZONE-D-12;QUAI-3;48;LIBERE;TR-26-0873")
            add(INCIDENT, 15 * 60 + 52, f"ymansouri;PICK;{PALLET};ZONE-D-12;QUAI-3;48;OK;TR-26-0873")
            add(INCIDENT, 16 * 60 + 5, f"frhazi;CHARGEMENT;{PALLET};QUAI-3;{TRUCK};48;OK;TR-26-0873")
            add(INCIDENT, 16 * 60 + 41 + 50 / 60, f"P2-GARDE;EXPEDITION;{PALLET};{TRUCK};SITE-NOUACEUR;48;EXPEDIE;TR-26-0873 / {opening.BON.get('incident', 'BS-26-?')}")
            add(INCIDENT, 17 * 60 + 34 + 12 / 60, f"nouaceur-rx1;RECEPTION;{PALLET};{TRUCK};NOUACEUR-A-04;48;RECU;TR-26-0873 (reçu conforme, 48 cartons)")
            add(INCIDENT, 10 * 60 + 20, "prepa2;EXPEDITION;PAL-2026-051343;D4-02;QUAI-2;36;EXPEDIE;client Bricolage Zerktouni, bon BS-26-0740")
            add(D(2026, 5, 15), 8 * 60 + 47, f"melkhattabi;VALIDATION_SORTIE;{PALLET};{TRUCK};SITE-NOUACEUR;48;SOLDE;TR-26-0873 validation tardive, transfert soldé")
            add(D(2026, 5, 18), 9 * 60 + 0, "dsi-admin;DESACTIVATION_COMPTE;abennaceur;;;;OK;dispense d'activité (demande DRH)")
        rows.sort(key=lambda q: (q[0], q[1]))
        for _, _, s in rows:
            L.append(s)
        emit(f"exhibits/turn-4/wms/wms-mouvements-{a.isoformat()}.csv", "\n".join(L), f"Journal WMS {dd(a)} → {dd(b)}", "fr", a, "wms-log", phase)


def bons(phase):
    L = ["# Registre des bons de sortie — portail P2 — 2026 (saisie gardien) — colonnes : n° bon;date;heure;client;nb_colis;valeur_declaree;visa;fonction_du_visa;observation",
         "bon;date;heure;client;nb_colis;valeur_declaree;visa;fonction_visa;observation"]
    cl = CLIENTS
    r = random.Random(555)
    fn = {"ME": "Directeur de site", "AB": "Responsable d'exploitation entrepôt", "IT": "Assistante de direction (sur instruction DG)", "FR": "Responsable transport"}
    for x in sorted(opening.VEH):
        if x.year != 2026 or x > D(2026, 6, 30):
            continue
        for t, mv, pl, ty, who, bg, n, visa, dest in opening.VEH[x]:
            if n:
                val = r.randint(8, 140) * 1000
                obs = ""
                if visa == "IT":
                    obs = "transfert inter-sites sur instruction DG"
                if x == INCIDENT and pl == TRUCK:
                    val = 62400
                    obs = f"transfert {PALLET} TR-26-0873 vers Nouaceur — instruction DG"
                    cli = "Maison Nadia Distribution"
                else:
                    cli = r.choice(cl)
                L.append(f"{n};{dd(x)};{hh(t)};{cli};{r.randint(10, 120)};{val};{visa};{fn.get(visa, '')};{obs}")
    emit("exhibits/turn-4/wms/registre-bons-de-sortie-2026.csv", "\n".join(L), "Registre des bons de sortie 2026", "fr", D(2026, 6, 30), "gate-pass-register", phase)


# ---------------------------------------------------------------- turn 5: all-badge extract and WMS login journal
def allbadge(phase):
    r = random.Random(7070)
    active = [x for x in ROSTER if x["hire"] <= D(2026, 1, 2) and not (x["term"] and x["term"] < D(2026, 1, 2))]
    L = ["# Extrait complet de la badgeuse — portail P1 — tous badges — du 02/01/2026 au 15/05/2026 — communication ordonnée (21/09/2026)",
         "date;heure;badge;nom;lecteur;sens"]
    ev = []
    for x in daterange(D(2026, 1, 2), D(2026, 5, 15)):
        if not is_work(x):
            continue
        for p in active:
            if p["badge"] == E["badge"]:
                for t, rd, s in opening.DAY.get(x, {}).get("events", []):
                    if rd == "P1":
                        ev.append((x, t, p["badge"], p["name"], rd, s))
                continue
            if r.random() < .06:
                continue
            tin = 6 * 60 + 50 + r.uniform(0, 80)
            tout = 15 * 60 + 30 + r.uniform(0, 210) if x.weekday() < 5 else 12 * 60 + r.uniform(0, 60)
            if p["name"] == DRV["name"] and x == INCIDENT:
                tin, tout = 7 * 60 + 55 + 12 / 60, 18 * 60 + 25.6
            if p["name"] == DELEGUE and x >= D(2026, 5, 15):
                pass
            ev.append((x, tin, p["badge"], p["name"], "P1", "ENTREE"))
            ev.append((x, tout, p["badge"], p["name"], "P1", "SORTIE"))
    ev.sort(key=lambda q: (q[0], q[1]))
    for x, t, b, n, rd, s in ev:
        L.append(f"{dd(x)};{hms(t)};{b};{n};{rd};{s}")
    emit("exhibits/turn-5/badgeuse-tous-badges/extrait-p1-2026-01-02_2026-05-15.csv", "\n".join(L), "Badgeuse P1 — tous badges, 02/01 → 15/05/2026", "fr", D(2026, 5, 15), "badge-log", phase)
    L = ["# Journal des connexions WMS — site Casablanca — 01/01/2026 → 31/05/2026 — extraction base WMS",
         "horodatage;utilisateur;evenement;poste"]
    rows = []
    for x in daterange(D(2026, 1, 2), D(2026, 5, 31)):
        if not is_work(x):
            continue
        for u in WMS_USERS:
            if u == "abennaceur":
                if x > INCIDENT:
                    continue
                if x == INCIDENT:
                    rows.append((x, 7 * 60 + 58, f"{dd(x)} 07:58:22;{u};CONNEXION;TERM-BUREAU-02"))
                    rows.append((x, 12 * 60 + 31, f"{dd(x)} 12:31:05;{u};CONNEXION;TERM-BUREAU-02"))
                    rows.append((x, 13 * 60 + 3, f"{dd(x)} 13:03:41;{u};DECONNEXION;TERM-BUREAU-02"))
                    continue
            if r.random() < .08:
                continue
            t = 7 * 60 + 15 + r.uniform(0, 90)
            rows.append((x, t, f"{dd(x)} {hh(t)};{u};CONNEXION;TERM-{r.randint(1, 9):02d}"))
            t2 = 15 * 60 + 40 + r.uniform(0, 150)
            rows.append((x, t2, f"{dd(x)} {hh(t2)};{u};DECONNEXION;TERM-{r.randint(1, 9):02d}"))
    rows.sort(key=lambda q: (q[0], q[1]))
    L += [q[2] for q in rows]
    emit("exhibits/turn-5/wms/connexions-wms-2026.csv", "\n".join(L), "Journal des connexions WMS 2026", "fr", D(2026, 5, 31), "wms-log", phase)


def direction_chat(phase):
    r = random.Random(8181)
    P = {"dg": "Hicham Lamrani", "drh": "Salma Ghannam", "ms": "Mourad Elkhattabi", "fr": "Fouad Rhazi", "it": "Imane Tahiri"}
    pool = ["Le camion de {cl} est bloqué à Tanger Med, retard d'une demi-journée.", "Qui valide le devis transport pour {cl} ?", "Facture {cl} réglée, merci de relancer le suivant.",
            "Je serai en rendez-vous banque jusqu'à 15h.", "Pensez à signer les bons avant 17h, le gardien attend.", "OK noté.", "Je regarde et je reviens vers vous.",
            "Le chariot 3 est réparé, le prestataire a facturé.", "Réunion client {cl} jeudi 10h, merci de préparer les chiffres.", "Imane peut préparer les transferts pour Nouaceur ce soir ?",
            "Oui je les saisis dans le WMS dès que Hicham valide.", "Attention aux heures supplémentaires du mois, la trésorerie est tendue.", "Les chauffeurs demandent leurs primes de déplacement.",
            "Ça sera dans la paie du mois prochain.", "Le client {cl} menace de partir si on continue les retards.", "On organise un renfort intérimaire pour la semaine.",
            "Salma, le planning congés d'été est prêt ?", "Pas encore, je finalise avec les chefs d'équipe.", "Transfert Nouaceur parti, bon signé par Imane.", "Bien reçu à Nouaceur.",
            "Merci pour l'info.", "À demain.", "Le DSI a changé les mots de passe du WMS.", "Pensez à fermer le portail P2 à 19h."]
    L = ["# Export WhatsApp — groupe « Direction Logiservices » (Hicham Lamrani, Salma Ghannam, Mourad Elkhattabi, Fouad Rhazi, Imane Tahiri) — export du téléphone de Mme Tahiri, communication ordonnée — 02/01/2025 → 30/06/2026"]
    msgs = []
    for x in daterange(D(2025, 1, 2), D(2026, 6, 30)):
        if not is_work(x):
            continue
        for _ in range(r.randint(12, 30)):
            t = 7 * 60 + 30 + r.uniform(0, 660)
            who = r.choices(list(P.values()), [30, 20, 18, 16, 16])[0]
            msgs.append((x, t, who, r.choice(pool).format(cl=r.choice(CLIENTS))))
    pl = [
        (D(2025, 1, 14), 8 * 60 + 50, P["dg"], "Salma, les HS des cadres et agents de maîtrise sont différées jusqu'en fin d'année. Ne le dites pas à tout le monde."),
        (D(2025, 1, 14), 8 * 60 + 53, P["drh"], "Bien noté, Abdelilah sera le premier à demander."),
        (D(2026, 5, 13), 17 * 60 + 50, P["dg"], "Imane, saisis le transfert Maison Nadia vers Nouaceur pour demain, je valide dans le WMS. Camion 8745-B-6 à 16h."),
        (D(2026, 5, 13), 17 * 60 + 55, P["it"], "Fait, TR-26-0873 créé, je signerai le bon de sortie demain à 16h pour le gardien."),
        (D(2026, 5, 14), 16 * 60 + 38, P["it"], "Bon signé et remis à Abdelillah, il part."),
        (D(2026, 5, 14), 20 * 60 + 10, P["ms"], "Palette Maison Nadia bien arrivée à Nouaceur (17h34), il manque juste ma validation WMS côté Casa."),
        (D(2026, 5, 14), 20 * 60 + 14, P["dg"], "OK on en parle demain."),
        (D(2026, 5, 15), 9 * 60 + 15, P["dg"], "Salma, je pense qu'on tient une faute grave sur Abdelilah. Voyez avec le cabinet."),
        (D(2026, 5, 15), 10 * 60 + 5, P["drh"], "Je prépare la convocation, on la lance la semaine prochaine."),
        (D(2026, 5, 20), 14 * 60 + 20, P["dg"], "Mourad, la date de connaissance des faits dans la lettre sera celle de l'inventaire du 20."),
        (D(2026, 6, 2), 9 * 60 + 8, P["dg"], "Salma, envoyez la convocation cette semaine, ne retardons plus."),
        (D(2026, 6, 24), 18 * 60 + 2, P["dg"], "La lettre de licenciement est prête ? Datez-la du 25 comme convenu."),
        (D(2026, 6, 24), 18 * 60 + 10, P["drh"], "Oui, je la date du 25. Le courrier recommandé partira quand la poste sera dispo."),
        (D(2026, 6, 30), 15 * 60 + 20, P["drh"], "Lettre recommandée déposée ce jour à la poste (récépissé du 30/06)."),
    ]
    msgs += pl
    msgs.sort(key=lambda m: (m[0], m[1]))
    for x, t, w, tx in msgs:
        L.append(f"[{dd(x)}, {hms(t)}] {w}: {tx}")
    emit("exhibits/turn-3/whatsapp-direction/groupe-direction.txt", "\n".join(L), "WhatsApp — groupe Direction Logiservices (2025-2026)", "fr", D(2026, 6, 30), "whatsapp-export", phase)
