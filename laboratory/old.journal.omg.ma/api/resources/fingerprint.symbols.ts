import express from 'express';
import database from '~/database';

const router = express.Router({ mergeParams: true });

router.get("/", async (request, response, next) => {
    try {
        const fingerprintId = parseInt(request.params.id);
        const page = Math.max(1, parseInt(request.query.page as string) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(request.query.limit as string) || 20));
        const skip = (page - 1) * limit;

        const fingerprint = await database.fingerprint.findUnique({
            where: { id: fingerprintId },
            select: { id: true }
        });

        if (!fingerprint) {
            return response.status(404).json({ message: "fingerprint not found" });
        }

        const [symbols, total] = await Promise.all([
            database.symbol.findMany({
                where: { fingerprint: fingerprintId },
                orderBy: { value: 'asc' },
                skip,
                take: limit
            }),
            database.symbol.count({
                where: { fingerprint: fingerprintId }
            })
        ]);

        response.json({
            data: symbols,
            fingerprint: fingerprintId,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit)
            }
        });
    } catch (error) {
        next(error);
    }
});

router.get("/:symbolId", async (request, response, next) => {
    try {
        const fingerprintId = parseInt(request.params.id);
        const symbolId = parseInt(request.params.symbolId);

        const symbol = await database.symbol.findFirst({
            where: {
                id: symbolId,
                fingerprint: fingerprintId
            }
        });

        if (!symbol) {
            return response.status(404).json({ message: "symbol not found" });
        }

        response.json(symbol);
    } catch (error) {
        next(error);
    }
});

export default router;
