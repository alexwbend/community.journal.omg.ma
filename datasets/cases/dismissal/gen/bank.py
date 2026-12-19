"""Employee's bank statements: salary credits equal the payslip net pay; balances reconcile."""
import random
from common import *
import opening


def run():
    clean("documents/releves-bancaires")
    r = random.Random(9090)
    bal = 4350.00
    for (y, m) in months((2012, 9), (2026, 6)):
        p = opening.PAY[(y, m)]
        tx = []
        pay_day = last_day(y, m) if (y, m) != (2026, 6) else D(2026, 6, 30)
        while pay_day.weekday() == 6:
            pay_day -= dt.timedelta(days=1)
        tx.append((pay_day, f"VIR SALAIRE {COMPANY['name'].upper()} PAIE {m:02d}/{y}", 0.0, p["net"]))
        rent = round(2200 + 120 * (y - 2012), -1)
        tx.append((D(y, m, 3), "PRELEVEMENT LOYER / CREDIT HABITAT", rent, 0.0))
        for lab, lo, hi in [("PAIEMENT TPE SUPERMARCHE", 180, 640), ("PAIEMENT TPE STATION CARBURANT", 250, 420),
                            ("PAIEMENT TPE PHARMACIE", 60, 350), ("RETRAIT DAB", 300, 1500), ("PAIEMENT TPE RESTAURANT", 90, 380),
                            ("RETRAIT DAB", 300, 1500), ("PAIEMENT TPE MARCHE", 120, 450), ("PAIEMENT TPE SUPERMARCHE", 180, 640)]:
            tx.append((D(y, m, r.randint(2, 27)), lab, round(r.uniform(lo, hi), 2), 0.0))
        tx.append((D(y, m, r.randint(5, 12)), "PRELEVEMENT EAU ET ELECTRICITE", round(r.uniform(280, 720), 2), 0.0))
        tx.append((D(y, m, r.randint(5, 12)), "PRELEVEMENT OPERATEUR TELECOM", round(r.uniform(190, 430), 2), 0.0))
        if m in (9, 10):
            tx.append((D(y, m, r.randint(3, 20)), "FRAIS DE SCOLARITE ENFANTS", round(r.uniform(1800, 3500), 2), 0.0))
        if m == 8 or m == 12:
            tx.append((D(y, m, r.randint(3, 20)), "PAIEMENT TPE AGENCE DE VOYAGE", round(r.uniform(1500, 4200), 2), 0.0))
        tx.append((D(y, m, 1), "FRAIS DE TENUE DE COMPTE ET CARTE", 35.0, 0.0))
        tot = sum(t[2] for t in tx)
        f = r.uniform(.9, 1.0) * p["net"] / tot
        tx = [(a, b, round(c * f, 2), e) for a, b, c, e in tx]
        if m in (3, 6, 9, 12):
            tx.append((D(y, m, 14), "VIREMENT COMPTE EPARGNE", round(p["net"] * .08, 0), 0.0))
        tx.sort(key=lambda t: t[0])
        L = [f"RELEVÉ DE COMPTE COURANT — Banque Nord-Atlantique, agence Casablanca Ghandi — titulaire : {E['name']} — compte {E['iban']} — période {m:02d}/{y}",
             f"SOLDE AU DÉBUT DE PÉRIODE : {mad(bal)} MAD", "date;libelle;debit;credit;solde"]
        for x, lab, deb, cre in tx:
            if x > pay_day and cre == 0.0 and bal - deb < 0:
                deb = 0.0
            bal = round(bal - deb + cre, 2)
            if bal < 150:
                bal += 0  # overdraft tolerated and shown as is
            L.append(f"{dd(x)};{lab};{deb:.2f};{cre:.2f};{bal:.2f}")
        L.append(f"SOLDE EN FIN DE PÉRIODE : {mad(bal)} MAD")
        emit(f"documents/releves-bancaires/{y}/releve-{y}-{m:02d}.csv", "\n".join(L), f"Relevé bancaire Bennaceur — {m:02d}/{y}", "fr", D(y, m, 28), "bank-statement", "opening")
