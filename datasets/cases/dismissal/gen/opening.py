"""Opening-phase bulky records: badge log, payslips, leave, CNSS declarations, overtime register,
vehicle log, weekly planning, annual evaluations. All deterministic."""
import random
from common import *

OPEN = "opening"

# ------------------------------------------------------------------ leave plan
LEAVE_TARGET = {2013: 18, 2014: 18, 2015: 18, 2016: 18, 2017: 18, 2018: 18, 2019: 18, 2020: 14, 2021: 12,
                2022: 13, 2023: 12, 2024: 10, 2025: 9, 2026: 4}
LEAVE = {}       # date -> True
LEAVE_BY_MONTH = {}


def plan_leave():
    r = random.Random(4412)
    for y, n in LEAVE_TARGET.items():
        days = []
        if y == 2026:
            x = D(2026, 2, 9)
            while len(days) < n:
                if is_work(x):
                    days.append(x)
                x += dt.timedelta(days=1)
        else:
            blk = min(n, 12)
            x = D(y, 8, r.randint(3, 12))
            while len(days) < blk:
                if is_work(x):
                    days.append(x)
                x += dt.timedelta(days=1)
            while len(days) < n:
                x = D(y, r.choice([1, 2, 3, 4, 5, 6, 10, 11, 12]), r.randint(1, 27))
                if is_work(x) and x not in days and x != D(2025, 12, 3):
                    days.append(x)
        for x in days:
            LEAVE[x] = True
            LEAVE_BY_MONTH[(x.year, x.month)] = LEAVE_BY_MONTH.get((x.year, x.month), 0) + 1


# ------------------------------------------------------------------ badge days
DAY = {}     # date -> dict(events=[(time,reader,sens)], out_min, ot)
OT = {}      # (y,m) -> overtime hours (badge-derived)
OT_DAILY = {}  # date -> (out_min, ot_hours)
EARLY = {D(2025, 12, 3): 13 * 60 + 5.55}


def ot_prob(y, m):
    if y <= 2018:
        return .12
    if y <= 2024:
        return .28
    if y == 2025:
        return .55
    return .33


def build_days():
    r = random.Random(90210)
    for x in daterange(D(2012, 9, 3), D(2026, 5, 17)):
        if not is_work(x) or x in LEAVE:
            continue
        ev = []
        t_in = 7 * 60 + 45 + r.uniform(0, 22)
        if x.weekday() == 5:
            t_in = 7 * 60 + 50 + r.uniform(0, 15)
            out = 12 * 60 + r.uniform(5, 70)
            ev = [(t_in, "P1", "ENTREE"), (t_in + r.uniform(3, 9), "QUAI-RX", "ENTREE"), (out, "P1", "SORTIE")]
            ot = 0.0
        else:
            ev = [(t_in, "P1", "ENTREE"), (t_in + r.uniform(3, 9), "QUAI-RX", "ENTREE")]
            if x in EARLY or x == INCIDENT or r.random() < 0.012:
                out = EARLY.get(x, 13 * 60 + r.uniform(5, 100))
                if x == INCIDENT:
                    out = 13 * 60 + 12 + 7 / 60
                ev.append((12 * 60 + r.uniform(10, 25), "CANTINE", "ENTREE"))
                if x == INCIDENT:
                    ev[-1] = (12 * 60 + 21 + 17 / 60, "CANTINE", "ENTREE")
                    ev.append((12 * 60 + 58 + 44 / 60, "BUREAU-EXPL", "ENTREE"))
                ev.append((out, "P1", "SORTIE"))
                ot = 0.0
            else:
                ev.append((12 * 60 + r.uniform(5, 40), "CANTINE", "ENTREE"))
                ev.append((13 * 60 + r.uniform(10, 45), "QUAI-RX", "ENTREE"))
                if r.random() < .55:
                    ev.append((15 * 60 + r.uniform(0, 80), "BUREAU-EXPL", "ENTREE"))
                if r.random() < ot_prob(x.year, x.month):
                    out = 17 * 60 + r.uniform(22, 205)
                    ot = round((out - 17 * 60) / 60 * 4) / 4
                else:
                    out = 17 * 60 + r.uniform(0, 14)
                    ot = 0.0
                ev.append((out, "P1", "SORTIE"))
        if x == INCIDENT:
            ev[0] = (7 * 60 + 52 + 41 / 60, "P1", "ENTREE")
            ev[1] = (7 * 60 + 58 + 10 / 60, "QUAI-RX", "ENTREE")
        ev.sort()
        DAY[x] = dict(events=ev)
        OT_DAILY[x] = (ev[-1][0], ot)
        OT[(x.year, x.month)] = OT.get((x.year, x.month), 0.0) + ot


def emit_badge():
    for (y, m) in months((2012, 9), (2026, 5)):
        lines = ["# Journal de badgeuse — export du logiciel ControlAcces v4 — badge 0457 (BENNACEUR Abdelilah, M0312)",
                 f"# Période {m:02d}/{y} — lecteurs : P1 portail piéton, QUAI-RX quai réception, CANTINE, BUREAU-EXPL bureaux exploitation",
                 "date;heure;badge;lecteur;sens;statut"]
        for x in daterange(D(y, m, 1), last_day(y, m)):
            if x in DAY:
                for t, rd, s in DAY[x]["events"]:
                    lines.append(f"{dd(x)};{hms(t)};0457;{rd};{s};OK")
        emit(f"documents/badge-logs/{y}/badgeuse-0457-{y}-{m:02d}.csv", "\n".join(lines), f"Journal de badgeuse, badge 0457 — {m:02d}/{y}",
             "fr", D(y, m, 1), "badge-log", OPEN, True)


# ------------------------------------------------------------------ payroll
BASES = [(D(2012, 9, 1), 4200), (D(2014, 1, 1), 4600), (D(2016, 1, 1), 5400), (D(2017, 7, 1), 6000),
         (D(2019, 1, 1), 6400), (D(2021, 1, 1), 6800), (D(2022, 1, 1), 7200), (D(2023, 4, 1), 8300)]
EMPLOIS = [(D(2012, 9, 1), "Chef d'équipe magasin"), (D(2016, 1, 1), "Responsable adjoint d'entrepôt"),
           (D(2023, 4, 1), "Responsable d'exploitation entrepôt")]


def pick(sched, x):
    v = sched[0][1]
    for a, b in sched:
        if a <= x:
            v = b
    return v


def anc_rate(hire, y, m):
    mm = (y - hire.year) * 12 + m - hire.month
    yrs = mm // 12
    return 0.15 if yrs >= 12 else 0.10 if yrs >= 5 else 0.05 if yrs >= 2 else 0.0


def ir_month(soumis, cnss, amo, mutuelle, charges=3):
    fp = min(0.35 * soumis if soumis <= 6500 else 0.25 * soumis, 2916.67)
    ni = soumis - cnss - amo - fp - mutuelle
    a = ni * 12
    br = [(30000, 0, 0), (50000, .10, 3000), (60000, .20, 8000), (80000, .30, 14000), (180000, .34, 17200), (1e12, .38, 24400)]
    ir = 0.0
    for lim, rate, ded in br:
        if a <= lim:
            ir = max(0.0, a * rate - ded)
            break
    return round(max(0.0, ir / 12 - 40 * charges), 2), round(fp, 2), round(ni, 2)


PAY = {}
LEAVE_ACQ = 1.5


def build_pay():
    acq = taken = 0.0
    for (y, m) in months((2012, 9), (2026, 6)):
        first = D(y, m, 1)
        base_full = pick(BASES, first)
        days = 26
        if (y, m) == (2012, 9):
            days = work_days_between(D(2012, 9, 3), D(2012, 9, 30))
        if (y, m) == (2026, 6):
            days = work_days_between(D(2026, 6, 1), D(2026, 6, 25)) - 0
        base = round(base_full * days / 26, 2)
        rate = anc_rate(E["hire"], y, m)
        anc = round(base * rate, 2)
        hrs = 0.0
        if (y, m) <= (2026, 5):
            hrs = round(OT.get((y, m), 0.0), 2) if y != 2025 else 0.0
            if (y, m) == (2026, 5):
                hrs = round(OT.get((y, m), 0.0), 2)
        hourly = (base_full + base_full * rate) / 191.0
        hs = round(hrs * hourly * 1.25, 2)
        t13 = round(base_full + base_full * rate, 2) if m == 12 and y >= 2013 else 0.0
        transport = 350.0 if y >= 2014 else 250.0
        soumis = round(base + anc + hs + t13, 2)
        cnss = round(0.0448 * min(soumis, 6000), 2)
        amo = round(0.0226 * soumis, 2)
        mut = 120.0 if y >= 2019 else 0.0
        ir, fp, ni = ir_month(soumis, cnss, amo, mut)
        brut = round(soumis + transport, 2)
        net = round(brut - cnss - amo - mut - ir, 2)
        if (y, m) != (2012, 9):
            acq += LEAVE_ACQ
        tk = float(LEAVE_BY_MONTH.get((y, m), 0))
        taken += tk
        PAY[(y, m)] = dict(y=y, m=m, days=days, base_full=base_full, base=base, rate=rate, anc=anc, hrs=hrs, hs=hs, hourly=round(hourly, 4),
                           t13=t13, transport=transport, soumis=soumis, cnss=cnss, amo=amo, mut=mut, ir=ir, fp=fp, ni=ni, brut=brut,
                           net=net, acq=acq, taken=taken, tk=tk, solde=round(acq - taken, 2),
                           emploi=pick(EMPLOIS, first), badge_ot=round(OT.get((y, m), 0.0), 2))


def emit_pay():
    for (y, m), p in PAY.items():
        a, b = D(y, m, 1), last_day(y, m)
        if (y, m) == (2026, 6):
            b = D(2026, 6, 25)
        mm = (y - E["hire"].year) * 12 + m - E["hire"].month
        L = []
        L.append(f"BULLETIN DE PAIE — {MONTHS_FR[m - 1].capitalize()} {y}")
        L.append(f"Employeur : {COMPANY['name']} — ICE {COMPANY['ice']} — RC Casablanca {COMPANY['rc']} — N° CNSS employeur {COMPANY['cnss']}")
        L.append(f"Adresse : {COMPANY['addr']}")
        L.append(f"Salarié : {E['name']} — Matricule {E['mat']} — CIN {E['cin']} — N° CNSS {E['cnss']}")
        L.append(f"Emploi : {p['emploi']} — Catégorie : Agent de maîtrise — Date d'entrée : 03/09/2012 — Ancienneté : {mm // 12} an(s) {mm % 12} mois")
        L.append(f"Période : du {dd(a)} au {dd(b)} — Jours payés : {p['days']} — Base horaire : 191 h/mois — Taux horaire de référence : {mad(p['hourly'], 4)}")
        L.append("Situation familiale : marié — 3 enfants à charge")
        L.append("-" * 78)
        L.append(f"{'GAINS':<50}{'Base':>10}{'Montant':>16}")
        L.append(f"{'Salaire de base':<50}{p['days']:>10}{mad(p['base']):>16}")
        if p["rate"]:
            L.append(f"{'Prime d’ancienneté (' + str(int(p['rate'] * 100)) + ' % du salaire de base)':<50}{'':>10}{mad(p['anc']):>16}")
        if p["hrs"] > 0:
            L.append(f"{'Heures supplémentaires majorées 25 %':<50}{mad(p['hrs']) + ' h':>10}{mad(p['hs']):>16}")
        if p["t13"]:
            L.append(f"{'Gratification de fin d’année (13e mois)':<50}{'':>10}{mad(p['t13']):>16}")
        L.append(f"{'Indemnité de transport (exonérée)':<50}{'':>10}{mad(p['transport']):>16}")
        L.append(f"{'SALAIRE BRUT':<50}{'':>10}{mad(p['brut']):>16}")
        L.append(f"{'Brut soumis à cotisations':<50}{'':>10}{mad(p['soumis']):>16}")
        L.append(f"{'RETENUES':<50}")
        L.append(f"{'CNSS part salariale (4,48 % plafonné à 6 000)':<50}{'':>10}{mad(p['cnss']):>16}")
        L.append(f"{'AMO part salariale (2,26 %)':<50}{'':>10}{mad(p['amo']):>16}")
        if p["mut"]:
            L.append(f"{'Mutuelle complémentaire':<50}{'':>10}{mad(p['mut']):>16}")
        L.append(f"{'Frais professionnels (déduits pour l’IR)':<50}{'':>10}{mad(p['fp']):>16}")
        L.append(f"{'Net imposable':<50}{'':>10}{mad(p['ni']):>16}")
        L.append(f"{'Impôt sur le revenu (IR) après charges de famille':<50}{'':>10}{mad(p['ir']):>16}")
        L.append(f"{'NET À PAYER':<50}{'':>10}{mad(p['net']):>16}")
        L.append("-" * 78)
        L.append(f"Congés payés : acquis ce mois {mad(1.5 if (y, m) != (2012, 9) else 0.0)} j — pris ce mois {mad(p['tk'])} j — "
                 f"cumul acquis {mad(p['acq'])} j — cumul pris {mad(p['taken'])} j — SOLDE {mad(p['solde'])} j")
        L.append(f"Paiement par virement le {dd(last_day(y, m)) if (y, m) != (2026, 6) else '30/06/2026'} — compte {E['iban']}")
        L.append("Ce bulletin doit être conservé sans limitation de durée. Logiciel de paie PaieMaroc Pro 7.")
        emit(f"documents/payslips/{y}/bulletin-{y}-{m:02d}.txt", "\n".join(L), f"Bulletin de paie Bennaceur — {m:02d}/{y}", "fr",
             D(y, m, 28), "payslip", OPEN)


# ------------------------------------------------------------------ CNSS monthly declarations
def emp_soumis(x, y, m):
    first = D(y, m, 1)
    base = round(x["base0"] * (1.035 ** max(0, y - x["hire"].year)), -1)
    s = base * (1 + anc_rate(x["hire"], y, m))
    if m == 12 and y > x["hire"].year:
        s += base
    return round(s, 2)


def emit_cnss():
    for (y, m) in months((2012, 9), (2026, 5)):
        rows = []
        tot_sal = tot_pat = tot_reel = 0.0
        for x in ROSTER:
            if x["hire"] > last_day(y, m) or (x["term"] and x["term"] < D(y, m, 1)):
                continue
            if x.get("real"):
                p = PAY[(y, m)]
                reel, days = p["soumis"], p["days"]
                if y == 2022:
                    days = 18
                    reel = round(p["soumis"] * 18 / 26, 2)
            else:
                days = 26
                reel = emp_soumis(x, y, m)
            plaf = min(reel, 6000.0)
            cs = round(0.0448 * plaf + 0.0226 * reel, 2)
            cp = round(0.0898 * plaf + 0.0640 * reel + 0.0160 * reel + 0.0411 * reel, 2)
            tot_sal += cs
            tot_pat += cp
            tot_reel += reel
            rows.append(f"{x['cnss']};{x['name']};{days};{reel:.2f};{plaf:.2f};{cs:.2f};{cp:.2f}")
        L = [f"BORDEREAU DE DÉCLARATION DES SALAIRES (DAMANCOM) — période {m:02d}/{y}",
             f"Employeur : {COMPANY['name']} — N° affilié {COMPANY['cnss']} — ICE {COMPANY['ice']}",
             f"Date de dépôt télé-déclaration : {dd(D(y, m, 8))} — Accusé n° {y}{m:02d}-{(y * 100 + m) * 7 % 900000 + 100000}",
             f"Effectif déclaré : {len(rows)} — Total salaires réels : {mad(tot_reel)} — Cotisations salariales : {mad(tot_sal)} — Cotisations patronales : {mad(tot_pat)}",
             "n_cnss;nom;jours_declares;salaire_reel;salaire_plafonne;cotisation_salarie;cotisation_patronale"] + rows
        emit(f"documents/cnss/{y}/damancom-{y}-{m:02d}.csv", "\n".join(L), f"Déclaration CNSS — {m:02d}/{y}", "fr", D(y, m, 8), "cnss-declaration", OPEN)


# ------------------------------------------------------------------ overtime register
def emit_ot_register():
    r = random.Random(555)
    ops = [x for x in ROSTER if x["cat"] in ("Ouvrier", "Employé") and x["role"] not in ("Directeur général",)][:8]
    for (y, m) in months((2019, 1), (2026, 5)):
        L = [f"REGISTRE DES HEURES SUPPLÉMENTAIRES — exploitation Casablanca — {MONTHS_FR[m - 1]} {y}",
             "Tenu par la direction d'exploitation ; une ligne par salarié ayant dépassé l'horaire collectif (8h-17h, samedi 8h-12h).",
             "matricule;nom;heures_demandees;heures_validees;validateur;statut_paiement"]
        valid = DEXP if (y, m) <= (2021, 6) else DSITE
        for x in [dict(mat=E["mat"], name=E["name"], e=True)] + [dict(mat=o["mat"], name=o["name"], e=False) for o in ops[: r.randint(4, 7)]]:
            if x["e"]:
                h = round(OT.get((y, m), 0.0), 2)
                if h <= 0:
                    continue
                st = "valide — paiement différé (décision DG)" if y == 2025 else f"payé (paie du mois {m:02d}/{y})"
                L.append(f"{x['mat']};{x['name']};{mad(h)};{mad(h)};{valid};{st}")
            else:
                h = round(r.choice([0, 2, 4, 6, 8, 10, 12, 14]) + 0.0, 2)
                if h > 0:
                    L.append(f"{x['mat']};{x['name']};{mad(h)};{mad(h)};{valid};payé (paie du mois {m:02d}/{y})")
        emit(f"documents/registre-heures-sup/{y}/hs-{y}-{m:02d}.csv", "\n".join(L), f"Registre des heures supplémentaires — {m:02d}/{y}", "fr", D(y, m, 28), "overtime-register", OPEN)


# ------------------------------------------------------------------ vehicle log (gate) 2025-06 -> 2026-06
VEH = {}
BON = {}


def build_vehicle_log():
    r = random.Random(31337)
    plates = ["8745-B-6", "21934-A-6", "30777-B-6", "5518-D-6", "90122-A-6", "14456-H-6", "77231-B-6", "6609-A-6"]
    drivers = [x for x in ROSTER if "Chauffeur" in x["role"]]
    names = [x["name"] for x in drivers] + [DRV["name"]]
    bad = {x["name"]: x["badge"] for x in drivers}
    bad[DRV["name"]] = DRV["badge"]
    visas = ["ME"] * 70 + ["AB"] * 24 + ["IT"] * 3 + ["FR"] * 3
    dests = ["Marrakech", "Tanger Med", "Kénitra", "Agadir", "Fès", "Site Nouaceur", "Rabat", "Mohammedia", "El Jadida", "Settat", "Meknès"]
    counters = {}
    for x in daterange(D(2024, 7, 1), D(2026, 6, 30)):
        if not is_work(x):
            continue
        rows = []
        pool = [n for n in names if not (x == INCIDENT and n == DRV["name"])]
        chosen = r.sample(plates, min(r.randint(4, 6), len(pool)))
        drs = r.sample(pool, len(chosen))
        for pl, dr in zip(chosen, drs):
            sm = 6 * 60 + 15 + r.uniform(0, 200)
            dest = r.choice(dests)
            rows.append((sm, "SORTIE", pl, "camion PL", dr, bad[dr], True, r.choice(visas), dest))
            en = 14 * 60 + 40 + r.uniform(0, 240)
            rows.append((en, "ENTREE", pl, "camion PL", dr, bad[dr], False, "", dest))
            if r.random() < .35:
                sm2 = en + r.uniform(25, 70)
                dest2 = r.choice(dests[:6])
                rows.append((sm2, "SORTIE", pl, "camion PL", dr, bad[dr], True, r.choice(visas), dest2))
                rows.append((sm2 + r.uniform(90, 200), "ENTREE", pl, "camion PL", dr, bad[dr], False, "", dest2))
        for _ in range(r.randint(1, 3)):
            t = 7 * 60 + r.uniform(0, 480)
            vis = f"fournisseur {r.choice(CLIENTS)[:18]}"
            pl = f"{r.randint(1000, 99999)}-{r.choice('ABDEH')}-{r.randint(1, 80)}"
            rows.append((t, "ENTREE", pl, "camion fournisseur", vis, "", False, "", "réception"))
            rows.append((t + r.uniform(40, 120), "SORTIE", pl, "camion fournisseur", vis, "", False, "", "réception"))
        if x == INCIDENT:
            rows = [q for q in rows if q[2] != TRUCK]
            rows.append((16 * 60 + 42 + 18 / 60, "SORTIE", TRUCK, "camion PL", DRV["name"], DRV["badge"], True, "IT", "Site Nouaceur"))
            rows.append((18 * 60 + 21 + 5 / 60, "ENTREE", TRUCK, "camion PL", DRV["name"], DRV["badge"], False, "", "Site Nouaceur"))
        rows.sort()
        VEH[x] = rows
    seq = {2024: 1480}
    for x in sorted(VEH):
        out = []
        for t, mv, pl, ty, who, bg, bon, visa, dest in VEH[x]:
            n = ""
            if bon:
                seq[x.year] = seq.get(x.year, 0) + 1
                n = f"BS-{x.year % 100:02d}-{seq[x.year]:04d}"
                if x == INCIDENT and pl == TRUCK:
                    BON["incident"] = n
            out.append((t, mv, pl, ty, who, bg, n, visa, dest))
        VEH[x] = out


def emit_vehicle_log():
    for (y, m) in months((2024, 7), (2026, 6)):
        L = [f"# Registre des mouvements de véhicules — portail P2 (logistique) — {m:02d}/{y} — saisie gardien + lecture badge conducteur",
             "date;heure;mouvement;immatriculation;type;conducteur_ou_visiteur;badge;bon_sortie;visa_bon;destination_ou_origine"]
        for x in daterange(D(y, m, 1), last_day(y, m)):
            for t, mv, pl, ty, who, bg, n, visa, dest in VEH.get(x, []):
                L.append(f"{dd(x)};{hms(t)};{mv};{pl};{ty};{who};{bg};{n};{visa};{dest}")
        emit(f"documents/registre-vehicules/{y}/vehicules-{y}-{m:02d}.csv", "\n".join(L), f"Registre des mouvements de véhicules — {m:02d}/{y}", "fr", D(y, m, 1), "vehicle-log", OPEN)


# ------------------------------------------------------------------ weekly planning
def emit_planning():
    r = random.Random(808)
    quai = [x for x in ROSTER if x["role"] in ("Cariste", "Préparateur de commandes", "Magasinier", "Agent de quai", "Chef d'équipe", "Cheffe d'équipe réception")][:9]
    codes = {"A": "07:00-15:00", "B": "08:00-17:00", "C": "09:00-18:00", "R": "repos", "CP": "congé"}
    x = D(2023, 1, 2)
    while x <= D(2026, 5, 11):
        mon, sat = x, x + dt.timedelta(days=5)
        L = [f"PLANNING HEBDOMADAIRE — quai Casablanca — semaine du {dd(mon)} au {dd(sat)}",
             f"Établi par {DSITE} (directeur de site), visé par {E['name']} (responsable d'exploitation entrepôt). Codes : A 07h-15h, B 08h-17h, C 09h-18h, R repos, CP congé.",
             "agent;lun;mar;mer;jeu;ven;sam"]
        L.append(f"{E['name']};" + ";".join("B" if (mon + dt.timedelta(days=i)) not in LEAVE else "CP" for i in range(5)) + ";B(8h-12h)")
        for q in quai:
            row = []
            for i in range(6):
                c = r.choice(["A", "A", "B", "B", "C", "R"]) if i < 5 else r.choice(["A(8h-12h)", "R", "R"])
                row.append(c)
            L.append(f"{q['name']};" + ";".join(row))
        notes = r.choice(["Pic d'activité prévu jeudi (arrivage conteneurs).", "Inventaire tournant zone C mercredi.",
                          "Formation sécurité chariots mardi 14h (salle de réunion).", "Maintenance quai 3 vendredi matin.",
                          "Renfort intérim possible mardi et jeudi.", "RAS."])
        L.append(f"Observations : {notes}")
        if mon == D(2026, 5, 11):
            L.append("Mise à jour du mercredi 13/05/2026 17:40 : A. Bennaceur absent jeudi 14/05 à partir de 13h00 (rendez-vous médical, accord de H. Lamrani donné ce jour) ; "
                     "supervision du quai assurée par M. Elkhattabi et F. Rhazi l'après-midi. Camion 8745-B-6 réservé jeudi 16h pour transfert Nouaceur (palette Maison Nadia).")
        emit(f"documents/planning/{mon.year}/planning-{mon.isoformat()}.csv", "\n".join(L), f"Planning hebdomadaire quai — semaine du {dd(mon)}", "fr", mon, "planning", OPEN)
        x += dt.timedelta(days=7)


# ------------------------------------------------------------------ evaluations
def emit_evals():
    r = random.Random(77)
    goals = ["réduction des écarts d'inventaire", "délai de préparation des commandes", "taux de service client",
             "sécurité (zéro accident avec arrêt)", "formation des cariste", "fiabilité des transferts inter-sites"]
    for y in range(2013, 2026):
        notes = [r.choice([3, 4, 4, 5]) for _ in goals]
        ev = ["COMPTE RENDU D'ENTRETIEN ANNUEL D'ÉVALUATION — exercice " + str(y),
              f"Salarié : {E['name']} ({E['mat']}) — fonction : {pick(EMPLOIS, D(y, 12, 1))} — évaluateur : {DEXP if y <= 2020 else DSITE} — date de l'entretien : {dd(D(y + 1, 1, r.randint(12, 28)))}",
              "Échelle : 1 insuffisant — 5 excellent", ""]
        for g, n in zip(goals, notes):
            ev.append(f"- {g} : {n}/5")
        ev.append("")
        com = {
            2013: "Première année complète, bonne intégration à l'équipe quai. À consolider : rigueur des états de stock.",
            2017: "Année contrastée : deux avertissements écrits (retards répétés en avril ; non-respect de la procédure d'inventaire en octobre). Le salarié reconnaît les faits et s'engage à les corriger.",
            2018: "Retour à un très bon niveau. Les deux avertissements de 2017 n'ont donné lieu à aucun nouvel incident ; je propose de considérer le sujet comme clos. Proposition d'augmentation confirmée.",
            2020: "Pandémie : a tenu l'exploitation en effectif réduit, très bonne réactivité sur les transferts urgents entre Casablanca et Nouaceur.",
            2022: "Excellente année. Prêt à une fonction élargie sur les deux sites ; sera proposé pour un poste de responsable d'exploitation.",
            2024: "Maîtrise totale de l'exploitation de l'entrepôt. Charge de travail soutenue, nombreuses fins de journée tardives.",
            2025: "Année de forte charge (arrivée du client Maison Nadia Distribution). Disponibilité exemplaire. Aucune remarque disciplinaire.",
        }.get(y, r.choice(["Donne satisfaction, équipe soudée autour de lui.", "Bonne tenue du quai, quelques retards de documents à corriger.",
                           "Fiable, bon relationnel avec les transporteurs.", "Poursuit sa montée en compétence sur le WMS."]))
        ev.append("Appréciation générale : " + com)
        ev.append("Signatures : évaluateur — salarié" + (f" — DRH ({DRH})" if y >= 2015 else ""))
        emit(f"documents/evaluations/evaluation-{y}.md", "\n".join(ev), f"Évaluation annuelle {y} — Bennaceur", "fr", D(y + 1, 1, 20), "evaluation", OPEN)


def run():
    plan_leave()
    build_days()
    build_pay()
    clean("documents/badge-logs", "documents/payslips", "documents/cnss", "documents/registre-heures-sup",
          "documents/registre-vehicules", "documents/planning", "documents/evaluations")
    emit_badge()
    emit_pay()
    emit_cnss()
    emit_ot_register()
    build_vehicle_log()
    emit_vehicle_log()
    emit_planning()
    emit_evals()
