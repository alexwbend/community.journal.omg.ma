import express from "express";
import cors from "cors";

const api = express();

api.use(cors());
api.use(express.json());

import document from "./resources/document";

api.use("/document", document);

import issue from "./resources/issue";

api.use("/issue", issue);

api.listen(process.env.PORT, () => {
  console.log(`api server running on port ${process.env.PORT}`);
});

import sgg from "./services/sgg.gov.ma";

sgg()