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

        const [issues, total] = await Promise.all([
            database.issue.findMany({
                where: { fingerprint: fingerprintId },
                orderBy: { date: 'desc' },
                skip,
                take: limit,
                select: {
                    id: true,
                    number: true,
                    date: true,
                    url: true
                }
            }),
            database.issue.count({
                where: { fingerprint: fingerprintId }
            })
        ]);

        response.json({
            data: issues,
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

router.get("/:issueId", async (request, response, next) => {
    try {
        const fingerprintId = parseInt(request.params.id);
        const issueId = parseInt(request.params.issueId);

        const issue = await database.issue.findFirst({
            where: {
                id: issueId,
                fingerprint: fingerprintId
            }
        });

        if (!issue) {
            return response.status(404).json({ message: "issue not found" });
        }

        response.json(issue);
    } catch (error) {
        next(error);
    }
});

export default router;
