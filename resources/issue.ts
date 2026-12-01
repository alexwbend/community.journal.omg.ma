import express from "express";
import database from "../services/database";
import { exists, url } from "../services/storage";
import { archive, key, isLanguage, type Language } from "../services/sgg.gov.ma";
import { MEDIA_TYPE, transform } from "../services/akomantoso";
import render from "../services/akomantoso/render";

const router = express.Router();

// The edition read: `?language=fr` for the French official translation, Arabic (`ar`) otherwise.
function edition(query: express.Request["query"]): Language {
    return isLanguage(query.language) ? query.language : "ar";
}

function find(language: Language, number: string) {
    return database.issue.findUnique({ where: { language_number: { language, number } } });
}

// Bulletin officiel issues synced from sgg.gov.ma, newest first.
// Query: language (ar, fr), page (1-based), size (max 100), search (matches the issue number).
router.get("/", async (request, response, next) => {
    try {
        const page = Math.max(1, Number(request.query.page) || 1);
        const size = Math.min(100, Math.max(1, Number(request.query.size) || 20));
        const search = typeof request.query.search === "string" ? request.query.search.trim() : "";

        const where = { language: edition(request.query), ...(search ? { number: { contains: search } } : {}) };

        const [items, total] = await Promise.all([
            database.issue.findMany({
                where,
                orderBy: [{ date: "desc" }, { id: "desc" }],
                skip: (page - 1) * size,
                take: size,
            }),
            database.issue.count({ where }),
        ]);

        response.json({ items, total, page, size });
    } catch (error) {
        next(error);
    }
});

// An issue with its archived copy in R2: `archive.stored` tells whether the PDF is there yet.
async function detail(language: Language, number: string) {
    const issue = await find(language, number);
    if (!issue) return null;
    return {
        ...issue,
        archive: { url: url(key(language, issue.number)), stored: await exists(key(language, issue.number)) },
    };
}

router.get("/:number", async (request, response, next) => {
    try {
        const issue = await detail(edition(request.query), request.params.number);
        if (!issue) {
            response.status(404).json({ error: "Issue not found" });
            return;
        }
        response.json(issue);
    } catch (error) {
        next(error);
    }
});

// Downloads the issue's PDF from sgg.gov.ma again and replaces the copy in R2.
router.post("/:number/archive", async (request, response, next) => {
    try {
        const issue = await find(edition(request.query), request.params.number);
        if (!issue) {
            response.status(404).json({ error: "Issue not found" });
            return;
        }
        await archive(issue, true);
        response.json(await detail(edition(request.query), issue.number));
    } catch (error) {
        next(error);
    }
});

// The issue in Akoma Ntoso, transformed on request from its archived PDF.
// `/:number/akn` returns { report, xml, html } for the UI; `/:number/akn.xml` the document itself
// (application/akn+xml); `/:number/akn.html` its HTML rendering, for <la-akoma-ntoso>.
// The transform reads Arabic: the French edition is served as PDF only.
async function akn(number: string) {
    const issue = await find("ar", number);
    if (!issue) return null;
    if (!(await exists(key("ar", issue.number)))) throw Object.assign(new Error("Issue not archived yet"), { status: 409 });
    return transform({ number: issue.number, date: issue.date, pdf: url(key("ar", issue.number)) });
}

router.get("/:number/akn.xml", async (request, response, next) => {
    try {
        const result = await akn(request.params.number);
        if (!result) {
            response.status(404).json({ error: "Issue not found" });
            return;
        }
        response.type(MEDIA_TYPE).send(result.xml);
    } catch (error) {
        next(error);
    }
});

router.get("/:number/akn.html", async (request, response, next) => {
    try {
        const result = await akn(request.params.number);
        if (!result) {
            response.status(404).json({ error: "Issue not found" });
            return;
        }
        response.type("html").send(await render(result.xml));
    } catch (error) {
        next(error);
    }
});

router.get("/:number/akn", async (request, response, next) => {
    try {
        const result = await akn(request.params.number);
        if (!result) {
            response.status(404).json({ error: "Issue not found" });
            return;
        }
        response.json({ ...result, html: await render(result.xml) });
    } catch (error) {
        const status = (error as { status?: number }).status;
        if (status) {
            response.status(status).json({ error: (error as Error).message });
            return;
        }
        response.status(422).json({ error: (error as Error).message });
    }
});

export default router;
