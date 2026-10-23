import express from 'express';
import database from '~/database';

const router = express.Router();

const VALID_SEMANTICS = ['heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6', 'paragraph', 'list-item', 'code-block'];

router.patch("/", async (request, response, next) => {
    try {
        const { fingerprint, value, semantic } = request.body as {
            fingerprint: number;
            value: string;
            semantic: string | null;
        };

        if (!fingerprint || !value) {
            return response.status(400).json({ message: "fingerprint and value are required" });
        }

        if (semantic !== null && semantic !== undefined && !VALID_SEMANTICS.includes(semantic)) {
            return response.status(400).json({ message: `invalid semantic type; must be one of: ${VALID_SEMANTICS.join(', ')}` });
        }

        const symbol = await database.symbol.update({
            where: { fingerprint_value: { fingerprint, value } },
            data: { semantic: semantic ?? null }
        });

        response.json(symbol);
    } catch (error) {
        next(error);
    }
});

export default router;
