# sgg.gov.ma — the Bulletin officiel

The source of the corpus: the Gazette of Morocco, as listed and served by sgg.gov.ma. The daily DAG
acquires it in the four editions of `editions.ts` (`EDITIONS`) — `index.ts` reconciles each
edition's listing with the stored issues, `archive.ts` keeps the PDFs in R2 under
`<edition key>/<number>.pdf`. An edition's key (the value of `Issue.language` and its R2 prefix) and
why the conventions editions carry qualified keys is decided in the comments of `EDITIONS` — the API
and the issue identity follow the same decision.

## The editions acquired

sgg.gov.ma enumerates six éditions on its own `BulletinOfficiel.aspx` pages. The corpus acquires
four of them:

- the **Arabic general edition** (`ar`, نشرة عامة, 1913–) and the **French official translation**
  (`fr`, 1912–): laws, regulations and the other texts whose publication the law requires;
- the **international conventions edition**, in Arabic (`ar-conventions`, نشرة الاتفاقيات الدولية)
  and French (`fr-conventions`, Édition des conventions internationales): the ratified treaties'
  own texts. Since 2018 the general editions publish only a ratified treaty's ratification law; the
  treaty itself — what makes it opposable — is published only in this edition, its own numbered
  series starting at no 1 (December 2018, irregular cadence).

## What is not acquired, on purpose

The source-coverage investigation that led to the conventions editions also settled what stays out
of the corpus. Both decisions below are scope exclusions, not gaps to crawl: no pipeline pass will
ever try to acquire them.

- **The two annonces editions** — the édition des annonces légales, judiciaires et administratives
  and the édition des annonces relatives à l'immatriculation foncière (both Arabic). They are
  print/subscription-only: sgg.gov.ma lists no issue of them and serves no PDF, so there is nothing
  there for the pipeline to acquire.
- **Regulatory acts of individual or regional/local scope.** They are statutorily exempt from
  publication in the Bulletin officiel (décret 2-00-376; art. 121 of the Constitution), so they
  never appear in any edition the corpus acquires — the Gazette does not publish them by design. No
  crawl of sgg.gov.ma can close that; any collection of such acts is another source entirely.
