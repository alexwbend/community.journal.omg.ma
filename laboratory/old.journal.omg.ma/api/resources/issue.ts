import express from 'express';
import database from '~/database';
import parser from '~/parser';
import Markleft from '~/parser/markleft2';

const router = express.Router();

router.get("/distribution", async (request, response, next) => {
    try {
        const granularity = (request.query.granularity as string) || "year";

        const issues = await database.issue.findMany({
            select: { date: true },
            orderBy: { date: 'asc' }
        });

        const distribution = new Map<string, number>();
        
        for (const issue of issues) {
            const date = new Date(issue.date);
            let key: string;
            
            switch (granularity) {
                case "month":
                    key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
                    break;
                case "decade":
                    key = `${Math.floor(date.getFullYear() / 10) * 10}s`;
                    break;
                case "year":
                default:
                    key = `${date.getFullYear()}`;
                    break;
            }
            
            distribution.set(key, (distribution.get(key) || 0) + 1);
        }

        const data = Array.from(distribution.entries())
            .map(([period, count]) => ({ period, count }))
            .sort((a, b) => a.period.localeCompare(b.period));

        response.json({
            granularity,
            total: issues.length,
            data
        });
    } catch (error) {
        next(error);
    }
})

router.get("/", async (request, response, next) => {
    try {
        const page = Math.max(1, parseInt(request.query.page as string) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(request.query.limit as string) || 20));
        const skip = (page - 1) * limit;
        const search = request.query.q as string | undefined;

        const where = search ? {
            number: { contains: search }
        } : {};

        const [issues, total] = await Promise.all([
            database.issue.findMany({
                where,
                orderBy: { date: 'desc' },
                skip,
                take: limit,
                select: {
                    id: true,
                    number: true,
                    date: true,
                    url: true,
                    createdAt: true,
                    updatedAt: true,
                }
            }),
            database.issue.count({ where })
        ]);

        response.json({
            data: issues,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
            }
        });
    } catch (error) {
        next(error);
    }
})

router.get("/:number", async (request, response, next) => {
    try {
        const issue = await database.issue.findUnique({
            where: {
                number: request.params.number
            },
            include: {
                Fingerprint: true,
                fragments: {
                    include: { Symbol: true },
                    orderBy: [{ page: 'asc' }, { y: 'desc' }, { x: 'asc' }],
                },
                Analysis: {
                    include: { Symbol: true }
                }
            }
        });

        if (!issue) {
            return response.status(404).json({ message: "issue not found" });
        }

        const { fragments, ...rest } = issue;

        response.json({
            ...rest,
            fragments: fragments.map(({ font, fontRef, fontSize, x, y, charSpacing, wordSpacing, Symbol, id: _id, issue: _issue, createdAt: _ca, updatedAt: _ua, symbol: _sym, ...f }) => ({
                ...f,
                symbol: Symbol.value,
                symbolSemantic: Symbol.semantic,
                state: { font, fontRef, fontSize, x, y, charSpacing, wordSpacing },
            })),
        });
    } catch (error) {
        next(error);
    }
})

router.post("/:number/parse", async (request, response, next) => {
    try {
        await parser(request.params.number);
        response.send()
    } catch (error) {
        next(error);
    }
})

router.use("/:number", async (request, response, next) => {
    try {
        const issue = await database.issue.findUnique({
            where: { number: request.params.number }
        });

        if (!issue) {
            return response.status(404).json({ message: "issue not found" });
        }

        response.locals.issue = issue;
        next();
    } catch (error) {
        next(error);
    }
});

import artifacts from './issue.artifacts';
import fingerprint from './issue.fingerprint';

router.use("/:number/artifacts", artifacts);
router.use("/:number/fingerprint", fingerprint);

export default router;