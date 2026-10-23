import express from 'express';
import database from '~/database';

const router = express.Router();

router.get("/:id", async (request, response, next) => {
    try {
        response.json({
            title: "Artifact document",
            markdown: "here goes markdown content"
        })
    } catch (error) {
        next(error);
    }
})

export default router;