// The categorization vocabulary (enrichers/categorize.ts): the subject areas and issuer kinds a
// decision model classifies an index entry into. Fixed and versioned - a steering parameter must
// mean the same thing across runs - and pure, so the api and the backoffice read the same list
// without the database.

export const AREAS = [
    "constitution et institutions",
    "organisation administrative",
    "fonction publique",
    "justice et procédure",
    "droit pénal",
    "droit civil",
    "famille et personnes",
    "commerce et sociétés",
    "propriété et sûretés",
    "travail et emploi",
    "sécurité sociale",
    "fiscalité",
    "finances publiques et budget",
    "banque et assurance",
    "économie et concurrence",
    "investissement et affaires",
    "agriculture et pêche",
    "eau et forêts",
    "environnement",
    "énergie et mines",
    "industrie et artisanat",
    "transports",
    "urbanisme et construction",
    "santé",
    "éducation et recherche",
    "culture et information",
    "défense et armée",
    "sécurité publique",
    "étrangers et nationalité",
    "relations internationales",
    "commerce extérieur",
    "télécommunications et numérique",
    "presse et médias",
    "marchés publics",
    "collectivités territoriales",
    "sport et jeunesse",
    "tourisme",
    "autre",
] as const

export const ISSUERS = [
    "ministère",
    "parlement",
    "gouvernement",
    "roi",
    "cour et justice",
    "autorité de régulation",
    "administration territoriale",
    "autre",
] as const

// The name a question carries in a decision's answers: domain_<slug> for an area.
export const areaName = (area: string): string =>
    `area_${area
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/gi, "_")}`
