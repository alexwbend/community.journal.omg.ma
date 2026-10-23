# artifacts.journal.omg.ma

A research attempt at acquiring national gazette issues: a service that
sources legislative artifacts from the Secrétariat Général du Gouvernement
and stores them in object storage.

- origin: `github.com/openmoroccangovernment/artifacts.journal.omg.ma`
- period: 2025-01-03 to 2026-10-23, three `wip` commits (`29eae6d`,
  `4ab9d5f`, `5a08bf8`)
- runtime: Node (ESM), with a `bun.lock` alongside `package-lock.json`
- package name at the time: `paper.bulletin.omg.ma`, an earlier name for the
  same idea

## what it does

`index.js` is a single script:

1. Calls the SGG Bulletin Officiel listing endpoint
   (`sgg.gov.ma/arabe/DesktopModules/MVC/TableListBO/BO/AjaxMethod`) with the
   request headers a browser session sends (`moduleid`, `tabid`,
   `requestverificationtoken`), and caches the raw JSON response under
   `.cache/`.
2. For each entry, derives the key `<BoNum>.pdf`, checks whether it already
   exists in the bucket, and if not downloads `BoUrl` from `sgg.gov.ma` and
   uploads it.

`s3.js` wraps the AWS SDK v3 S3 client (`region: auto`, custom endpoint, so an
S3-compatible store) with `save(file)` and `exists(key)`.

## what was learned

- The SGG listing is an unauthenticated-looking AJAX endpoint, but it is
  gated by a per-session verification token copied from a browser. The token
  in the script is a snapshot and will expire; acquisition needs a proper way
  to obtain it.
- Issue numbers (`BoNum`) are a usable natural key for the archive.
- `602.pdf` and `603.pdf` are two sample issues kept for testing parsers.
  `pdf-parse` was added as a dev dependency with that in mind, but no parsing
  code was written here.

## notes for incorporation

- `.env` held live S3 credentials and was committed to the origin repository.
  It is not copied here; `.env.example` lists the keys. Rotate those
  credentials and keep the replacements encrypted with git-crypt, per the
  secrets scope.
- The current `journal.omg.ma` already has `services/sgg.gov.ma` and
  `services/storage`; this attempt is the reference for what those services
  need to do.
