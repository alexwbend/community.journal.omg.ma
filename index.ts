import express from "express";
import cors from "cors";

const api = express();

api.use(cors());
api.use(express.json());

// api.use("/resource", undefined);

api.listen(process.env.PORT, () => {
  console.log(`api server running on port ${process.env.PORT}`);
});