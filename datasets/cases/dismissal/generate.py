#!/usr/bin/env python3
"""Rebuilds the bulky records of the `dismissal` demo case deterministically (fixed seeds), then rewrites
manifest.json from every document in documents/ and exhibits/. Narrative documents (hand-written) are never overwritten.
Usage: python3 generate.py      (Python 3 standard library only)"""
import os, sys, json, re
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "gen"))
import common
from common import *
import opening, emails, bank, ri, turn_bulk, turn_docs


def main():
    clean("exhibits/turn-1/gps-trajets", "exhibits/turn-1/gps-telemetrie", "exhibits/turn-2/whatsapp", "exhibits/turn-3/livre-de-paie", "exhibits/turn-5/livre-de-paie-2019-2022",
          "exhibits/turn-3/messagerie-2026", "exhibits/turn-3/expertise", "exhibits/turn-3/whatsapp-direction", "exhibits/turn-4/videosurveillance", "exhibits/turn-4/wms",
          "exhibits/turn-5/badgeuse-tous-badges", "exhibits/turn-5/wms", "exhibits/turn-5/cnss", "documents/reglement-interieur-gen")
    opening.run(); emails.run(); bank.run(); ri.run()
    turn_bulk.gps("turn-1")
    turn_bulk.whatsapp("turn-2")
    turn_bulk.ledger("turn-3"); turn_bulk.direction_chat("turn-3"); turn_bulk.mail2026("turn-3"); turn_docs.expert("turn-3")
    turn_bulk.cctv("turn-4"); turn_bulk.wms("turn-4"); turn_bulk.bons("turn-4")
    turn_bulk.allbadge("turn-5"); turn_bulk.ledger("turn-5", (2019, 1), (2022, 12), "livre-de-paie-2019-2022"); turn_docs.career("turn-5")
    figs = turn_docs.figures()
    figs["bon_sortie_incident"] = opening.BON.get("incident")
    with open(os.path.join(ROOT, "facts-figures.json"), "w", encoding="utf-8") as f:
        json.dump(figs, f, ensure_ascii=False, indent=2)
    manifest()


def parse_meta(text):
    lines = text.split("\n", 3)
    for ln in lines[1:3]:
        if ln.startswith("[meta]"):
            kv = dict(p.split("=", 1) for p in ln[len("[meta]"):].strip().split("|") if "=" in p)
            return kv
    return None


def manifest():
    reg = {r["path"]: r for r in REG}
    docs = []
    for top in ("documents", "exhibits"):
        for dp, dn, fn in os.walk(os.path.join(ROOT, top)):
            for n in fn:
                p = os.path.join(dp, n)
                rel = os.path.relpath(p, ROOT)
                if not n.endswith((".md", ".txt", ".csv")):
                    continue
                if rel in reg:
                    docs.append(reg[rel]); continue
                text = open(p, encoding="utf-8").read()
                meta = parse_meta(text)
                if not meta:
                    print("NO META:", rel); continue
                phase = "opening" if top == "documents" else re.search(r"turn-\d+", rel).group(0)
                lang = meta["lang"]
                docs.append(dict(path=rel, title=meta["title"], language=lang, date=meta["date"], kind=meta["kind"], phase=phase,
                                 chars=len(text), tokens=int(len(text) / (4.0 if lang == "en" else 4.5))))
    first_line_ok = all(open(os.path.join(ROOT, d["path"]), encoding="utf-8").readline().strip() == HEADER for d in docs)
    docs.sort(key=lambda d: (d["phase"] != "opening", d["phase"], d["path"]))
    totals = {}
    for d in docs:
        totals[d["phase"]] = totals.get(d["phase"], 0) + d["tokens"]
    out = dict(case="dismissal", title="Bennaceur c/ Logiservices Anfa SA — licenciement pour faute grave contesté (dossier fictif)",
               fictional=True, header=HEADER, jurisdiction="Tribunal de première instance de Casablanca, chambre sociale",
               token_estimate="chars/4.5 (fr, ar), chars/4 (en)", totals_by_phase=totals,
               totals=dict(opening=totals.get("opening", 0), later=sum(v for k, v in totals.items() if k != "opening")),
               documents=docs)
    with open(os.path.join(ROOT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("header ok on all docs:", first_line_ok, "| docs:", len(docs))
    for k in sorted(totals):
        print(k, totals[k])
    print("later total:", out["totals"]["later"])


if __name__ == "__main__":
    main()
