"""Shared helpers, cast and calendar for the `dismissal` demo case. Everything here is fictional."""
import os, random, datetime as dt, shutil, json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEADER = "FICTIONAL DOCUMENT — demo case file, journal.omg.ma"
REG = []  # registry of generated documents
D = dt.date

MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
             "septembre", "octobre", "novembre", "décembre"]
DAYS_FR = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]


def dd(x):
    return x.strftime("%d/%m/%Y")


def mad(x, n=2):
    s = f"{x:,.{n}f}"
    return s.replace(",", " ").replace(".", ",")


def hms(minutes_float):
    s = int(round(minutes_float * 60))
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}:{s % 60:02d}"


def hm(minutes_float):
    s = int(round(minutes_float * 60))
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}"


def est_tokens(text, lang):
    return int(len(text) / (4.0 if lang == "en" else 4.5))


def emit(rel, body, title, lang, date, kind, phase, header=True):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    text = (HEADER + "\n" + body) if header else body
    if not text.endswith("\n"):
        text += "\n"
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    REG.append(dict(path=rel, title=title, language=lang,
                    date=date.isoformat() if hasattr(date, "isoformat") else date,
                    kind=kind, phase=phase, chars=len(text), tokens=est_tokens(text, lang)))


def clean(*rels):
    for r in rels:
        p = os.path.join(ROOT, r)
        if os.path.isdir(p):
            shutil.rmtree(p)


# ---------------------------------------------------------------- cast
COMPANY = dict(name="Logiservices Anfa SA", short="LSA", ice="001234567000089", rc="287451",
               cnss="4521378", if_="40218877", patente="35012244",
               addr="Route de Médiouna, km 9, Casablanca", site2="Site de Nouaceur (Nouaceur)",
               tel="05 22 00 00 00")
E = dict(name="Abdelilah BENNACEUR", first="Abdelilah", last="BENNACEUR", mat="M0312", badge="0457",
         cnss="108745236", cin="BE482915", user="abennaceur", born=D(1977, 2, 14),
         hire=D(2012, 9, 3), iban="MA64 011 780 0000123456789012 34")
DRV = dict(name="Abdelillah BENACER", first="Abdelillah", last="BENACER", mat="M0587", badge="0463",
           user="abenacer", hire=D(2021, 2, 15))
DG = "Hicham LAMRANI"
DRH = "Salma GHANNAM"
DSITE = "Mourad ELKHATTABI"
DTRANS = "Fouad RHAZI"
DEXP = "Youssef BENHADDOU"          # directeur d'exploitation until 2021
DELEGUE = "Naima OUAZZANI"
ASSIST = "Imane TAHIRI"
PALLET = "PAL-2026-051433"
TRUCK = "8745-B-6"
INCIDENT = D(2026, 5, 14)
HR_KNEW = D(2026, 5, 15)
CONVOC = D(2026, 6, 5)
HEARING = D(2026, 6, 18)
LETTER = D(2026, 6, 25)
DISMISSAL_END = D(2026, 6, 25)

CLIENTS = ["Maison Nadia Distribution", "Sahara Électro", "Cap Bleu Alimentaire", "Pharma Dayet",
           "Bricolage Zerktouni", "Textiles Oum Rabii", "Comptoir Chaouia", "Meubles Tamesna",
           "Agrumes du Souss Export", "Papeteries Bouznika", "Cosmétiques Lalla Asmaa", "Boissons Rif Atlantique"]

FIRST = ["Karim", "Youssra", "Anas", "Meryem", "Othmane", "Khadija", "Ayoub", "Sanaa", "Zakaria", "Hajar",
         "Rachid", "Nawal", "Tarik", "Loubna", "Said", "Fatima-Zahra", "Mehdi", "Ghita", "Bilal", "Siham",
         "Younes", "Latifa", "Adil", "Hanane", "Omar", "Soukaina", "Hassan", "Btissam", "Nabil", "Kenza"]
LAST = ["Alaoui", "Benjelloun-Touimi", "Cherkaoui", "Daoudi", "El Idrissi", "Fassi-Fihri", "Guennoun",
        "Haddaoui", "Idrissi", "Jabri", "Kettani", "Lazrak", "Mansouri", "Naciri", "Oudghiri", "Qadiri",
        "Radi", "Sebti", "Tounsi", "Zniber", "Amrani", "Berrada", "Chraibi", "Debbagh", "Ezzahidi"]

HOLIDAYS = [(1, 1), (1, 11), (5, 1), (7, 30), (8, 14), (8, 20), (8, 21), (11, 6), (11, 18)]


def is_holiday(x):
    return (x.month, x.day) in HOLIDAYS


def is_work(x):  # Monday-Saturday, not a holiday
    return x.weekday() < 6 and not is_holiday(x)


def daterange(a, b):
    x = a
    while x <= b:
        yield x
        x += dt.timedelta(days=1)


def months(a, b):
    y, m = a
    while (y, m) <= b:
        yield y, m
        m += 1
        if m == 13:
            y, m = y + 1, 1


def last_day(y, m):
    return (D(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1))


def work_days_between(a, b):
    return sum(1 for x in daterange(a, b) if x.weekday() < 6)


# --------------------------------------------------------------- roster (CNSS ledger, registers)
def build_roster():
    r = random.Random(7731)
    roles = ["Cariste", "Préparateur de commandes", "Magasinier", "Chauffeur PL", "Agent de quai",
             "Cariste", "Préparateur de commandes", "Chauffeur PL", "Agent administratif", "Gestionnaire de stock",
             "Agent de sécurité", "Mécanicien", "Cariste", "Préparateur de commandes", "Chef d'équipe"]
    ros = [
        dict(name=DG, role="Directeur général", hire=D(2012, 9, 3), base0=38000, badge="0001", mat="M0001", cat="Cadre"),
        dict(name=DRH, role="Directrice des ressources humaines", hire=D(2015, 1, 5), base0=17500, badge="0004", mat="M0140", cat="Cadre"),
        dict(name=DSITE, role="Directeur de site", hire=D(2016, 3, 1), base0=15500, badge="0006", mat="M0201", cat="Cadre"),
        dict(name=DEXP, role="Directeur d'exploitation", hire=D(2012, 9, 3), base0=14500, badge="0003", mat="M0002", cat="Cadre", term=D(2021, 6, 30)),
        dict(name=DTRANS, role="Responsable transport", hire=D(2013, 5, 2), base0=8800, badge="0011", mat="M0058", cat="Agent de maîtrise"),
        dict(name=DELEGUE, role="Cheffe d'équipe réception", hire=D(2014, 2, 3), base0=4600, badge="0140", mat="M0097", cat="Employé"),
        dict(name=ASSIST, role="Assistante de direction", hire=D(2017, 9, 4), base0=5200, badge="0017", mat="M0231", cat="Employé"),
        dict(name=E["name"], role="Responsable d'exploitation entrepôt", hire=E["hire"], base0=4200, badge=E["badge"], mat=E["mat"], cat="Agent de maîtrise", cnss=E["cnss"], real=True),
        dict(name=DRV["name"], role="Chauffeur PL", hire=DRV["hire"], base0=3900, badge=DRV["badge"], mat=DRV["mat"], cat="Ouvrier"),
    ]
    used = {x["name"] for x in ros}
    i = 0
    while len(ros) < 32:
        nm = f"{r.choice(FIRST)} {r.choice(LAST).upper()}"
        if nm in used:
            continue
        used.add(nm)
        yr = r.randint(2012, 2024)
        hire = D(yr, r.randint(1, 12), r.randint(1, 28))
        ros.append(dict(name=nm, role=roles[i % len(roles)], hire=hire, base0=r.choice([3000, 3100, 3200, 3500, 3800, 4100]),
                        badge=f"{r.randint(20, 400):04d}", mat=f"M{r.randint(300, 900):04d}",
                        cat="Ouvrier" if "Chauffeur" in roles[i % len(roles)] or "Cariste" in roles[i % len(roles)] else "Employé",
                        term=(D(yr + r.randint(2, 6), r.randint(1, 12), 28) if r.random() < 0.25 else None)))
        i += 1
    for x in ros:
        if "cnss" not in x:
            x["cnss"] = str(r.randint(100000000, 199999999))
        x.setdefault("term", None)
    # badge uniqueness
    seen = set()
    for x in ros:
        while x["badge"] in seen:
            x["badge"] = f"{int(x['badge']) + 1:04d}"
        seen.add(x["badge"])
    return ros


ROSTER = build_roster()
