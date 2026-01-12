import express from "express";
import cors from "cors";

const api = express();

api.use(cors());
api.use(express.json());

// api.use("/resource", undefined);

api.listen(import.meta.env.PORT, () => {
  console.log(`api server running on port ${import.meta.env.PORT}`);
});