// The one folding rule of the corpus' text matching, in both scripts: Unicode NFD, combining
// marks dropped (Arabic harakat and Latin accents alike), tatweel dropped, lowercased, inner
// space collapsed. It never rewrites letters that are not marks (ة, ى stay as printed), so a
// match is a match on words, not on a guess. Core and the api both import this file (the
// classifier and the relevance rules), so the rule has one home.
export function fold(text: string): string {
    return text
        .normalize("NFD")
        .replace(/\p{M}+/gu, "")
        .replace(/\u0640+/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim()
}
