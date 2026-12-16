## Résumé

Le droit marocain est public, mais il n'est pas exploitable comme donnée. Il arrive en PDF, dans le Bulletin officiel, en arabe et en français, imprimé sur plus d'un siècle, et en flux séparés pour chaque institution qui publie. Un citoyen peut lire une page ; un ordinateur ne peut ni citer un article, ni suivre un renvoi, ni dire quel était le droit à une date donnée.

journal.omg.ma est un corpus ouvert des documents juridiques marocains, en données structurées, identifiées et liées. Chaque texte est lu depuis sa source officielle, conservé avec sa provenance, converti en Akoma Ntoso 3.0, et reçoit un identifiant et une place dans un graphe. Il est servi par une API et se lit dans un explorateur trilingue, en arabe, en français et en anglais.

L'ambition n'est pas un meilleur moteur de recherche sur des scans. C'est de rendre l'ordre juridique calculable : typé, adressable, indexé dans le temps et connecté, sur des standards ouverts, en public.

## Le problème

- Un PDF est l'image d'une page, pas un document. Ses articles n'ont pas d'ancres, ses renvois sont de la prose, et sa structure vit dans la typographie.
- Les éditions arabe et française publient la même loi en deux langues, mais rien ne les relie : pas d'identifiant commun, pas d'alignement article par article.
- Chaque institution ajoute un format : les projets de loi du SGG, les décisions des régulateurs, les avis de marchés publics, les jugements des tribunaux.
- Les éditeurs juridiques détiennent le corpus et un index éditorial, fermés. L'État publie un catalogue, pas un corpus.
- Chaque outil qui veut travailler sur le droit marocain refait la même extraction de zéro, et aucun résultat ne peut être comparé à un autre.

Le coût retombe sur tous ceux qui doivent répondre à une question juridique : l'administration qui doit appliquer sa propre loi, l'entreprise qui doit se conformer, le citoyen qui doit faire valoir un droit, le chercheur qui doit mesurer.

## Ce que nous construisons : quatre primitives

**Le corpus et ses identifiants.** Le Bulletin officiel depuis ses premières éditions (1912 en français, 1913 en arabe), ses éditions des conventions internationales, et les documents des institutions qui publient du droit : suivi des projets de loi du SGG, parlement, marchés publics, adala du ministère de la Justice, Cour constitutionnelle, régulateurs, douanes, tribunaux, bulletins locaux, statut des traités. Chaque document est un acte Akoma Ntoso structuré au niveau de l'article, relié entre sources par un carrefour d'œuvres : une œuvre, ses expressions, ses manifestations.

**Le graphe.** Quel texte cite, modifie, met en œuvre ou délègue à quel autre. Une arête est un fait ancré dans les deux textes, pas une supposition.

**Les règles et l'évaluateur.** Pour chaque article, qui doit, peut ou ne doit pas faire quoi, sous quelles conditions, sous quelle sanction. Les règles sont extraites en companions dans un vocabulaire partagé, de sorte que les obligations s'enchaînent d'un acte à l'autre. Un évaluateur répond ensuite avec une preuve, un « pourquoi pas » et les faits qui manquent.

**Le temps.** Le droit en vigueur à toute date, et les projets de loi qui le changeraient. Un corpus à point dans le temps, c'est ce qui fait d'une bibliothèque un registre de référence.

Une œuvre, plusieurs documents : une loi n'est pas un fichier. Les éditions arabe et française sont deux expressions d'une même œuvre, et chaque reprise (la copie d'un régulateur, une version consolidée) n'est rattachée à cette œuvre que lorsqu'un seul candidat répond ; une ambiguïté est consignée avec ses candidats, jamais tranchée au hasard.

```
                       Œuvre  (une loi, un IRI)
                      /                        \
           Expression (ar)                Expression (fr)
                │                               │
        Manifestation                   Manifestation
        Bulletin officiel ar            Bulletin officiel fr
                ▲                               ▲
         copie consolidée d'adala       copies régulateur / marchés
```

## Comment ça marche

Le pipeline acquiert chaque source selon son calendrier, conserve le document officiel en stockage objet, et le fait passer par des étapes qui ne s'appellent jamais entre elles : inspection, lecture, index, localisation, extraction, conversion, companions, citations, catégorisation, revue. Chaque étape lit la base de données et y écrit, et y tient sa propre progression : une étape peut donc planter, redémarrer ou être réécrite sans perdre de travail. Les files sont l'ordre.

```
  sgg.gov.ma · parlement · régulateurs · tribunaux · ...
                  │
                  ▼
         acquire ──────────► R2 (les fichiers officiels)
                  │
                  ▼
    inspect ─► read ─► index ─► locate ─► extract
                  │
                  ▼
    convert (Akoma Ntoso 3.0, schéma + fidélité) ─► companions ─► citations ─► catégorisation
                  │
                  ▼
    revue (décisions humaines sur les drapeaux) ─► api (JSON:API) ─► explorateur · chat · partenaires
```

À côté de l'enrichissement, deux collecteurs tournent à leur propre horloge sur toutes les tables de sources : le registre, qui type chaque ligne comme Akoma Ntoso type un document et frappe une fois ses IRI d'œuvre et d'expression, et le carrefour d'œuvres, qui relie les reprises et les arêtes typées entre œuvres.

La conversion passe deux portes : le schéma Akoma Ntoso, et la source, en mesurant la fidélité au texte d'origine. Ce que la porte ne peut pas trancher va à la revue humaine. L'API est JSON:API 1.1, décrite par OpenAPI ; le client de la base est généré depuis le schéma du pipeline, pour que les étapes et les lecteurs s'accordent sur un seul contrat.

Tout tient en une image, observable et reproductible.

## Le corpus aujourd'hui

Les sources acquises ou cadrées, et où chacune en est. Un flux qui existe mais n'a pas encore tourné sur la base est *ébauché* ; un portail qui bloque un passage est *différé*, jamais contourné. La page de couverture est la version vivante de ce tableau.

| Source | Ce qu'elle apporte | État |
|---|---|---|
| Bulletin officiel (sgg.gov.ma) | éditions arabe, française et conventions internationales, numéros et leurs index | en marche, quotidien |
| Suivi des projets de loi (sgg.gov.ma) | projets, études d'impact, ordres du jour du Conseil de gouvernement | en marche (couche texte) |
| Parlement | projets et textes des deux chambres, et parlement.ma | en marche |
| Cour constitutionnelle | décisions | en marche |
| Marchés publics (marchespublics.gov.ma) | cahiers des charges et instruments normatifs | en marche |
| Adala (ministère de la Justice) | textes publiés et versions consolidées | en marche |
| Régulateurs | circulaires et décisions de BAM et AMMC | en marche |
| Tribunaux | mahakim.ma, courdecassation.ma, cspj.ma | ébauché ; les fronts F5 et les hôtes injoignables diffèrent le passage |
| Autres régulateurs et autorités | ACAPS, ANRT, CNDP, HACA, Office des Changes, DGI, AUTT, CESE, Conseil de la concurrence, Cour des comptes, Douane | ébauché, portail par portail ; les fronts F5 diffèrent ce qu'ils bloquent (la liste des douanes, la zone WCM de la DGI) |
| Bulletins locaux | Bulletin officiel des collectivités territoriales, annonces légales, documents d'urbanisme, actes communaux | ébauché |
| Traités | le statut revu des conventions ratifiées | magasin de statut, vérifié chaque nuit |
| Journaux historiques | archive.org pour les journaux antérieurs à 1912 et coloniaux | ébauché, différé tant que rien n'est listé |
| Portail de législation (service-public.ma) | sources législatives | ébauché, différé (403) |

## La couche produit

Le corpus est une chose ; ce qui le lit en est une autre. Une seule API sert l'explorateur public (numéros, entrées, textes, recherche), la surface JSON:API et OpenAPI pour les machines, la surface de jeux de données pour la recherche (des instantanés immuables des tables du corpus, avec manifeste, sommes de contrôle et journal des changements, pour qu'un résultat cite la version qu'il a épinglée), le chat sur le corpus pour les comptes connectés, la page de recherche, et le backoffice où les opérateurs revoient le corpus, le registre et le pipeline.

La veille réglementaire est le premier produit qui n'est pas le corpus lui-même : une organisation surveille des portails, ses membres lisent et trient ce qui arrive, et un digest rend compte de la fenêtre. L'identité est celle du compte ; le rôle dans l'organisation est celui de l'API, si bien qu'un appelant qui n'est pas membre n'apprend rien.

```
  document du portail ──► RegulatorDocument (api publique)
                           │
                           ▼
                  listes de veille (portail · sections · mots-clés)
                           │
                           ▼
                  triage (nouveau · lecture · action · écarté · archivé)
                           │
                           ▼
                  notes · assigné ──► digest (fenêtre, CSV)
```

## Ce qui est nouveau

**Des standards ouverts de bout en bout.** Akoma Ntoso 3.0 pour les documents, LegalRuleML pour les règles, EuroVoc pour le vocabulaire, JSON:API et OpenAPI pour le service. Aucun format propriétaire dans la chaîne.

**L'adressabilité au niveau de l'article.** Un identifiant stable par document et une ancre par article : une affirmation peut pointer la disposition exacte dont elle parle.

**L'alignement bilingue.** Les éditions arabe et française sont des expressions de la même œuvre, pas deux corpus étrangers : le corpus est un texte juridique parallèle qui couvre un siècle.

**La provenance.** Du fragment servi jusqu'au PDF officiel : source, date, édition, page, conversion. Rien n'est affirmé sans le document qui le dit.

**Une couverture honnête.** Le registre compte ce qui a été acquis et ce qui porte une identité ; les documents en attente sont publiés comme en attente, pas cachés. La page de couverture montre ce que le pipeline exécute et ce qu'il n'exécute pas encore. Un manque est un fait énoncé.

**Un pipeline inspectable.** Les étapes, leurs files, leurs échecs et leur coût sont visibles aux opérateurs ; les voies des modèles, les pauses et la dépense font partie du système, pas d'un secret.

**Trilingue par conception.** Arabe (de droite à gauche), français et anglais, une URL par page, une mise en page logique de bout en bout.

**Un corpus, des lectures publiques et privées.** La même API sert le corpus ouvert et la lecture qu'une organisation en fait (triage, notes, listes de veille), séparées par l'appartenance, non par un fork des données.

## À qui cela sert

- **L'État.** Un registre de l'obéissance de l'État à sa propre loi : chaque « les modalités sont fixées par voie réglementaire », chaque délai, chaque habilitation, suivi de la loi qui le crée au texte qui le remplit, ou ne le remplit pas. La consolidation comme sous-produit. L'hygiène constitutionnelle avant que l'exception d'inconstitutionnalité n'atteigne chaque justiciable. Des procédures avec une base légale.
- **L'économie.** La juridiction la plus lisible pour les investisseurs : un registre d'obligations par activité, taille et région, bilingue, avec alerte de changement. La conformité comme API. La due diligence à la vitesse de la machine. L'intégrité des marchés publics. La tarification du risque juridique.
- **La société.** Des droits servis d'emblée au lieu d'être réclamés. La redevabilité de la presse et des ONG, avec ancres d'articles. Une lecture descriptive du corpus par sexe, statut et nationalité. La consultation de projets compréhensibles par les gens. L'éducation juridique.
- **La science.** Une histoire computationnelle de l'État depuis 1912. Un corpus parallèle arabe–français aligné article par article, et des bancs d'essai dont les réponses de référence sont des preuves.

## Principes

1. **Ouvert par défaut.** Le code source, les standards et l'API sont publics.
2. **Le document officiel est la source de vérité.** Nous n'écrasons pas une source qui change ; nous signalons le changement et gardons les deux.
3. **Aucun manque silencieux.** Ce qui manque est compté et montré.
4. **Des réponses vérifiables.** Une règle porte son texte ; une conclusion porte sa preuve.
5. **Des personnes là où la machine s'arrête.** La revue humaine est une étape, pas une exception.

## Où cela va

Le corpus est déjà servi : l'explorateur lit chaque numéro, l'API sert les numéros, les entrées et les textes en JSON:API, le chat répond sur le corpus (l'évaluateur y tranche un cas au regard des règles compagnes d'un acte), et la page de couverture rend compte du registre comme de la feuille de route.

L'acquisition s'est élargie de la gazette aux institutions qui l'entourent : régulateurs, tribunaux, douanes, bulletins locaux, traités. La plupart de ces flux sont ébauchés et tournent portail par portail à mesure que chacun s'ouvre ; un front F5 ou un hôte injoignable est consigné et différé, pas contourné.

La couche suivante est celle qui rend le droit calculable : les companions de règles sur tout le corpus, la consolidation, et le simulateur législatif qui confronte un projet de loi à l'ordre juridique avant le vote. Chacune est une étape sur le même corpus, et chacune est utile en soi.

Le corpus grandit en public. Lisez la couverture, interrogez l'API, ou ouvrez le code.
