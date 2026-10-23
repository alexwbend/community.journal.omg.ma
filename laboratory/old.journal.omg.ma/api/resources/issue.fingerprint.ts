import express from 'express';
import database from '~/database';
import Markleft, { detectTables } from '~/parser/markleft2';

const router = express.Router();

router.post("/", async (request, response, next) => {
    try {
        const issue = response.locals.issue;
        const markleft = new Markleft(issue.url);
        const fragments = await markleft.parse();

        console.log("found", fragments.length, "fragments");

        const tables = detectTables(markleft.rects, markleft.lines, fragments);
        console.log("found", tables.length, "tables");

        const fingerprintValue = markleft.fingerprint;

        // 1. Upsert fingerprint
        const fingerprint = await database.fingerprint.upsert({
            where: { value: fingerprintValue },
            create: { value: fingerprintValue },
            update: {},
        });

        // 2. Upsert all unique symbols for this fingerprint
        const uniqueSymbolValues = [...new Set(fragments.map(f => f.symbol))];

        await Promise.all(
            uniqueSymbolValues.map(value =>
                database.symbol.upsert({
                    where: { fingerprint_value: { fingerprint: fingerprint.id, value } },
                    create: { fingerprint: fingerprint.id, value },
                    update: {},
                })
            )
        );

        // 3. Fetch all symbols to build value → id map
        const symbols = await database.symbol.findMany({
            where: { fingerprint: fingerprint.id, value: { in: uniqueSymbolValues } },
            select: { id: true, value: true },
        });

        const symbolIdByValue = Object.fromEntries(symbols.map(s => [s.value, s.id]));

        // 4. Replace fragments: delete existing, insert new
        await database.$transaction([
            database.fragment.deleteMany({ where: { issue: issue.id } }),
            database.fragment.createMany({
                data: fragments.map(f => ({
                    issue: issue.id,
                    symbol: symbolIdByValue[f.symbol],
                    text: f.text,
                    baseFont: f.baseFont,
                    font: f.state.font,
                    fontRef: f.state.fontRef,
                    fontSize: f.state.fontSize,
                    x: f.state.x,
                    y: f.state.y,
                    charSpacing: f.state.charSpacing,
                    wordSpacing: f.state.wordSpacing,
                    width: f.width,
                    height: f.height,
                    page: f.page,
                    pageHeight: f.pageHeight,
                    color: f.color,
                })),
            }),
        ]);

        // 5. Link fingerprint to issue and store detected entities
        await database.issue.update({
            where: { id: issue.id },
            data: {
                fingerprint: fingerprint.id,
                entities: tables.length > 0 ? JSON.parse(JSON.stringify(tables)) : undefined,
            },
        });

        response.send();
    } catch (error) {
        next(error);
    }
})

export default router;