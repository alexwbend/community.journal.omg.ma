import database from "~/database"
import Markleft, { groupFragments, groupParagraphs } from "./markleft2"

export default async function parser(number: string) {
    const issue = await database.issue.findUnique({
        where: { number }
    });

    const url = `https://<public-r2-bucket>.r2.dev/${issue.number}.pdf`

    const markleft = new Markleft(url);
    const tokens = await markleft.parse();

    // Group fragments by line
    const lines = groupFragments(tokens, "line", { lineThreshold: 5 })

    // Group consecutive lines with same signature into paragraphs
    const paragraphs = groupParagraphs(lines)

    await database.issue.update({
        where: { number },
        data: {
            fragments: {
                tokens,
                groups: {
                    lines,
                    paragraphs,
                }
            }
        }
    });
}