import express from "express";
import cors from "cors";
import path from "node:path";

const api = express();

// filter[language]=ar is parsed into { filter: { language: "ar" } } (JSON:API query parameters); Express 5 defaults to "simple".
api.set("query parser", "extended");

api.use(cors());
api.use(express.json());

import document from "./resources/document";

api.use("/document", document);

import issues from "./resources/issues";

api.use("/issues", issues);

import entries from "./resources/entries";

api.use("/entries", entries);

import texts from "./resources/texts";

api.use("/texts", texts);

import flags from "./resources/flags";

api.use("/flags", flags);

// The OpenAPI description of the api, copied next to index.ts in the image.
api.get("/openapi.yaml", (_request, response) => {
  response.type("application/yaml").sendFile(path.join(import.meta.dirname, "openapi.yaml"));
});

api.listen(process.env.PORT, () => {
  console.log(`api server running on port ${process.env.PORT}`);
});
