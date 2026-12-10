// The document files of one conseil-concurrence.ma post page, as pure string work (no Bun API,
// so it can be exercised against saved HTML without a database).
//
// The site is WordPress with a child theme: a post page holds one `<article>` whose body
// (entry-content) may embed text and images, and whose files sit in `doc_list` blocks as
// anchors the theme classes `doc_link doc_btn` (a file) or `doc_abbrev_link doc_btn` (a later
// short form). `doc_btn` is the class both share; the rest of the page's chrome (menu, sidebar,
// footer) carries none of them, so the article region is the whole listing of the post.
export function files(html: string): string[] {
    const article = html.match(/<article\b[\s\S]*?<\/article>/i)?.[0]
    if (!article) throw new Error("no article in the page")

    const hrefs: string[] = []
    for (const tag of article.matchAll(/<a\b[^>]*>/gi)) {
        if (!/\bdoc_btn\b/.test(tag[0])) continue
        const href = tag[0].match(/\bhref="([^"]+)"/i)?.[1]
        if (href) hrefs.push(href.replace(/&amp;/g, "&"))
    }
    return hrefs
}
