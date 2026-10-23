import fs from "fs";
import path from "path";
import { Readable } from "stream";

import { exists, save } from "./s3.js";

// Ensure directories exist
fs.mkdirSync("issues", { recursive: true });
fs.mkdirSync(".cache", { recursive: true });

const response = await fetch(
  "https://www.sgg.gov.ma/arabe/DesktopModules/MVC/TableListBO/BO/AjaxMethod?_=1765741933062",
  {
    headers: {
      accept: "application/json, text/javascript, */*; q=0.01",
      "accept-language": "en,fr;q=0.9,en-US;q=0.8,la;q=0.7,ar;q=0.6",
      moduleid: "3111",
      requestverificationtoken:
        "XxpWHkypacNqrm9ZeGAHWhyNTJCSZaYr81VcQ0uuU8ThDDtI5d2QYVT0Jqq0MZfOSKh7Qw2",
      tabid: "847",
      "x-requested-with": "XMLHttpRequest",
    },
    referrer: "http://www.sgg.gov.ma/arabe/BulletinOfficiel.aspx",
    referrerPolicy: "strict-origin-when-cross-origin",
    body: null,
    method: "GET",
    mode: "cors",
    credentials: "include",
  }
);

const value = await response.text();

if (response.ok) {
  fs.writeFileSync(
    path.join(".cache", `value-${new Date().getTime()}.json`),
    value
  );
}

for (const entry of JSON.parse(value)) {
  const key = `${entry.BoNum}.pdf`;

  const skip = await exists(key);

  if (skip) {
    console.log(key, "already exists.");
  } else {
    try {
      const url = new URL(entry.BoUrl, "http://www.sgg.gov.ma");

      const response = await fetch(url);

      if (response.ok) {
        Readable.fromWeb(response.body)
          .pipe(fs.createWriteStream(key))
          .on("close", async () => {
            await save(key);
            fs.unlinkSync(key);
          });
      }
    } catch (error) {
      console.log(entry);
      throw error;
    }
  }
}
