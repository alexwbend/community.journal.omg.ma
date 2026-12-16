# Pipeline

How a project built on this starter runs: **one image, one container**. Inside it,
[Dagu](https://github.com/dagu-org/dagu) supervises the sources, runs the enrichers
on a schedule as a dependency graph, keeps run history and logs, and serves a UI. Every
stage runs as a local process; there are no task containers and no Docker socket.

## Primer

This section is for engineers who know backend systems but haven't worked on data
pipelines. The tooling is new; the ideas behind it mostly aren't.

### A pipeline is a set of stages connected through storage

A data pipeline takes data from somewhere, turns it into something more useful, and
makes it available to consumers. The work is split into **stages**, and the defining
rule is that **stages never call each other.** Each one reads from storage and writes to
storage. In this starter:

- the example source writes `Item` rows;
- the example enricher reads `Item` rows whose `exampleState` is `pending` and writes
  `exampleValue` back.

Treat it like services sharing a database through a well-defined schema, not like
services calling each other's APIs. A stage can then crash, be redeployed, or be
rewritten without the others noticing. The schema is the contract between stages.

### Stages track their own progress in the database

Stages are interrupted all the time (deploys, crashes, rate limits), and some jobs take
weeks. So every stage keeps **its own progress in durable storage**, never in memory:

- **A cursor.** A source stores how far it has got (the `Cursor` table) in the same
  transaction as what it stores. After a restart it continues from there, like a Kafka
  consumer offset.
- **A status column.** Each enricher owns a column such as `exampleState`, which moves
  `pending → ok` or `pending → error` (with an attempt counter). An enricher's work
  queue is simply "rows where my column is `pending`".

This makes every stage **idempotent and resumable**: running it twice does no harm, and
killing it mid-run loses nothing but the batch in hand. That one property is what makes
everything else safe: retries, restarts, catch-up runs, a run overlapping a deploy.

### Long-running sources and drainable batch jobs

Stages come in two shapes:

- **Long-running source.** It follows an input that never ends. Dagu runs it as a
  supervised process, the way `systemd` with `Restart=always` would. The example source
  stores one batch per pass and exits; Dagu starts the next pass a minute later.
- **Batch job.** An enricher has a finite backlog. In **drain mode**
  (`<NAME>_ONCE=drain`, implemented once in `services/stage`) it processes batches until
  nothing is pending, then exits, like a queue worker that stops when the queue is
  empty. Because each run is bounded, it gets its own start time, duration, exit code
  and log, which a forever-running daemon doesn't give you.

### A DAG is the dependency graph between jobs

Some enrichers need the output of others: a "fetch the homepage" enricher only makes
sense for domains a "resolve DNS" enricher has resolved. The orchestrator therefore
needs to know which jobs depend on which. That dependency graph is a **DAG, a directed
acyclic graph**: *directed* because "B depends on A" points one way, *acyclic* because
nothing may depend on itself, even through a chain, or nothing could ever start.

You already know DAGs. A Makefile is one, and so is a CI workflow where jobs list
`needs:`. In Dagu each DAG is a YAML file listing steps, each with the command it runs
and the steps it `depends` on. Steps whose dependencies have finished run in parallel.
A step that fails stops everything downstream of it. By convention the whole file is
called a "DAG", even when it has a single step.

### The orchestrator schedules, supervises and records

**Dagu** is the orchestrator: the program that starts jobs. For each DAG it:

- **schedules** it: `schedule: "*/15 * * * *"` is ordinary cron syntax;
- **supervises** it: `restart_policy: always` starts a DAG again whenever it ends,
  which is how sources stay up;
- **prevents overlap**: if a run is still going when the next tick fires, the tick is
  skipped instead of starting a second copy;
- **records** every run: status, duration and each step's logs, browsable in the UI.

What cron plus shell scripts don't give you is that last part, along with the
dependency graph. "Did enrichment run last night, which step failed, and what did it
print?" becomes a page in a UI instead of an SSH session.

**Catch-up** is what an orchestrator does with ticks it missed while it was down. Here
only the latest missed tick runs (`overlap_policy: latest`): enrichers drain whatever
is pending, so replaying every missed tick would only repeat work.

### Bronze, silver, gold: how processed the data is

The **medallion** naming describes how processed the data in each layer is:

- **bronze**: raw input, stored as received, so it can be re-processed without
  fetching it again;
- **silver**: cleaned and enriched records (here, `Item`);
- **gold**: shaped for a specific consumer, such as a view or an API another project reads.

The names don't change how anything runs. They tell you how far from the source a given
piece of data is, and therefore what it's safe to change.

## Files

| Path | Purpose |
| --- | --- |
| [../Dockerfile](../Dockerfile) | The single image: `sources/`, `enrichers/`, `services/` + the Dagu binary (checksum-verified). `secrets/` is never copied in. |
| [config.yaml](config.yaml) | Dagu settings: port, base_path (the UI under /backoffice/pipeline, so the enclosing application's api can proxy it), login, queues, and the allowlist of variables that reach the stages. |
| [dags/source.yaml](dags/source.yaml) | The example source, supervised (`restart_policy: always`). |
| [dags/enrichment.yaml](dags/enrichment.yaml) | The fast enrichers as a graph, every 15 minutes, in drain mode. |
| [dags/index.yaml](dags/index.yaml) | The index drain on its own schedule: its long run cannot hold the other stages' ticks. |

DAGs and config ship inside the image (`DAGU_HOME=/app/pipeline`), so deploying over a
remote docker context needs no bind mounts. Run history and logs are in the
`pipeline-data` volume. Inside the container, `dagu start <dag>` and `dagu status <dag>`
work without extra flags.

## Adding a stage

1. **Schema**: add the columns the stage owns in `services/database/schema.prisma`.
   For an enricher, that's a `<name>State` column defaulting to `pending`, plus
   `<name>Attempts`, `<name>Error` and its output.
2. **Code**: a source goes in `sources/<name>/`. An enricher goes in
   `enrichers/<name>.ts`, with a `batch()` function passed to
   `runStage("<NAME>", batch)`.
3. **DAG**: a supervised source gets its own DAG like `source.yaml`. An enricher
   becomes a step in `enrichment.yaml`, with `<NAME>_ONCE: drain` and `depends` on the
   steps whose output it reads.
4. **Environment**: add the stage's variable prefix to `env_passthrough_prefixes` in
   `config.yaml` and document its variables in `secrets/pipeline.env.sample`.

**One pipeline per database.** Sources keep their cursors in the database, so two
pipelines on one database would ingest the same input twice.

In development, keep sources bounded. A source that downloads an unbounded feed into
local storage will fill a laptop's disk if the stack is left running.
