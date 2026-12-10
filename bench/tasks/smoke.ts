// A tiny built-in fixture: no network, no licence, always runnable, so the harness,
// the backoffice page and the tests have data end to end. The contexts are explicitly
// fictional test rules - nothing here claims to be Moroccan law.
import { parseOptions, type Item, type Task } from "../lib"

const items: Item[] = [
    {
        id: "fixture-1",
        context: "Regle fictive de test, article 1 : le delai de recours est de 30 jours.",
        question: "Regle fictive de test, article 1 : quel est le delai de recours ?",
        options: ["30 jours", "60 jours", "90 jours", "15 jours"],
        answers: ["30 jours"],
        slices: { category: "procedure" },
    },
    {
        id: "fixture-2",
        context: "Regle fictive de test, article 2 : la requete se depose au greffe du tribunal administratif.",
        question: "Regle fictive de test, article 2 : ou se depose la requete ?",
        options: ["Au greffe du tribunal administratif", "A la prefecture", "Chez un notaire"],
        answers: ["Au greffe du tribunal administratif"],
        slices: { category: "procedure" },
    },
    {
        id: "fixture-3",
        context: "Regle fictive de test, article 3 : sont irrecevables la requete tardive et la requete sans interet a agir.",
        question: "Regle fictive de test, article 3 : quelles requetes sont irrecevables ?",
        options: ["La requete tardive", "La requete sans interet a agir", "La requete en francais", "La requete signee"],
        answers: ["La requete tardive", "La requete sans interet a agir"],
        slices: { category: "procedure" },
    },
    {
        id: "fixture-4",
        context: "Regle fictive de test, article 4 : le contrat se forme par l'accord des parties.",
        question: "Regle fictive de test, article 4 : comment le contrat se forme-t-il ?",
        options: ["Par l'accord des parties", "Par la seule volonte du juge", "Par publication au bulletin"],
        answers: ["Par l'accord des parties"],
        slices: { category: "contracts" },
    },
    {
        id: "fixture-5",
        context: "Regle fictive de test, article 5 : la prescription de l'action est de cinq ans.",
        question: "Regle fictive de test, article 5 : quelle est la duree de la prescription ?",
        options: ["Cinq ans", "Deux ans", "Dix ans", "Un an", "Trente ans"],
        answers: ["Cinq ans"],
        slices: { category: "contracts" },
    },
    {
        id: "fixture-6",
        context: "Regle fictive de test, article 6 : la decision est motivee et notifiee aux parties.",
        question: "Regle fictive de test, article 6 : quelles conditions la decision doit-elle remplir ?",
        options: ["Etre motivee", "Etre notifiee aux parties", "Etre publiee au journal officiel", "Etre rendue en audience publique"],
        answers: ["Etre motivee", "Etre notifiee aux parties"],
        slices: { category: "judicial" },
    },
    {
        id: "fixture-7",
        context: "Regle fictive de test, article 7 : l'appel est ouvert contre les jugements rendus en premier ressort.",
        question: "Regle fictive de test, article 7 : contre quels jugements l'appel est-il ouvert ?",
        options: ["Les jugements rendus en premier ressort", "Les jugements rendus en dernier ressort"],
        answers: ["Les jugements rendus en premier ressort"],
        slices: { category: "judicial" },
    },
    {
        id: "fixture-8",
        context: "Regle fictive de test, article 8 : une requete incomplete est regularisee dans un delai de 15 jours.",
        question: "Regle fictive de test, article 8 : quel delai pour regulariser une requete incomplate ?",
        options: ["15 jours", "8 jours", "30 jours"],
        answers: ["15 jours"],
        slices: { category: "procedure" },
    },
]

const task: Task = {
    manifest: {
        id: "fixture",
        title: "Built-in fixture (synthetic rules, not Moroccan law)",
        version: "1",
        licence: "none (synthetic)",
        languages: ["fr"],
        kind: "mcq",
        slices: ["category", "optionCount", "permutation"],
        scorer: "mcq-set",
        source: { kind: "fixture", id: "bench/tasks/smoke.ts" },
        contamination: "checked",
    },
    async load() {
        return items.map((item) => ({ ...item, slices: { ...item.slices, optionCount: String(item.options?.length ?? 0) } }))
    },
    render(item) {
        const options = (item.options ?? []).map((option, index) => `${index}. ${option}`).join("\n")
        // The context is the rule the question is about: without it a real model can only refuse.
        const context = item.context ? `Contexte: ${item.context}\n` : ""
        return `Reponds a la question en choisissant les options correctes.\n${context}Question: ${item.question}\nOptions:\n${options}\nReponds uniquement par un tableau JSON des textes exacts des options correctes, sans autre texte.`
    },
    parse(answer, item) {
        const selected = parseOptions(answer).filter((option) => (item.options ?? []).includes(option))
        return { selected, confidence: Object.fromEntries(selected.map((option) => [option, 0.7])) }
    },
}

export default task
