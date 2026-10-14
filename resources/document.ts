import express from "express";
import multer from "multer";
import { uploadFile, mimeToExtension } from "../services/storage";
import database from "../services/database";

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

router.get("/", async (request, response, next) => {
    try {
        const documents = await database.document.findMany();
        response.json(documents);
    } catch (error) {
        next(error);
    }
});

router.get("/:identifier", async (request, response, next) => {
    try {
        const { identifier } = request.params;
        const document = await database.document.findUnique({
            where: { identifier }, include: {
                Historical: true
            }
        });
        if (!document) {
            response.status(404).json({ error: "Document not found" });
            return;
        }
        response.json(document);
    } catch (error) {
        next(error);
    }
});

router.post(
    "/",
    upload.single("file"),
    async (request, response, next) => {
        try {
            if (!request.file) {
                response.status(400).json({ error: "No file provided" });
                return;
            }

            const { mimetype, buffer } = request.file;
            const extension = mimeToExtension(mimetype);
            const url = await uploadFile(buffer, "documents", mimetype, extension);

            const document = await database.document.create({ data: { url } });

            response.status(201).json(document);
        } catch (error) {
            next(error);
        }
    },
);

export default router;