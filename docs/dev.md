# Utvecklingsmiljö

## Kom igång

1. Kopiera `.env.example` till `.env` och byt alla värden. `.env` är gitignorerad.
2. Öppna repot i devcontainern (Cursor/VS Code: "Reopen in Container").
   Postgres och Typesense startar automatiskt.
3. `pnpm install` en gång, sedan `just dev` (eller `pnpm dev` / `npm run dev` i reporoten).
   `just` listar alla kommandon. Backend byggs om vid sparade Rust-ändringar när
   `cargo-watch` finns (`cargo install cargo-watch` på Windows utan devcontainer).

På Windows går bind mounts från `C:\` långsamt. Klona hellre repot i WSL-filsystemet,
eller använd "Clone Repository in Container Volume". `target/` ligger alltid i en egen volym.

`just` installeras med `winget install --id Casey.Just` eller `scoop install just`.
Saknas `just` kör `.\scripts\up.ps1` och `.\scripts\dev.ps1` samma sak.

På Windows: kör `.\scripts\dev.ps1` eller `pnpm dev` i en vanlig terminal (PowerShell/CMD),
inte via `Start-Process` med en annan arbetskatalog. OneDrive-synkade klones kan ge
`Start-Process` / `ECONNRESET` i Vite; prova en lokal klon (`C:\git\…`) eller rensa
`apps/web/node_modules/.vite` efter flytt av repot.

## Tjänster

| Tjänst | Från värddatorn | Från devcontainern |
| --- | --- | --- |
| Postgres | `localhost:5433` (`POSTGRES_HOST_PORT`, bind `POSTGRES_BIND`) | `postgres:5432` |
| Typesense | `localhost:8108` (`TYPESENSE_HOST_PORT`, bind `TYPESENSE_BIND`) | `typesense:8108` |

Portarna publiceras som standard bara på `127.0.0.1` (`POSTGRES_BIND` och
`TYPESENSE_BIND`), så en lokal `just up` inte nås utifrån. `HOST_PORT` är bara
ett portnummer: sätt inte `127.0.0.1:` i det när `BIND` är satt, då blir
bindningsspecen ogiltig. Sätt `BIND=0.0.0.0` om tjänsterna ska nås från en
annan värd; det är inte standard.

## Kommandon

| Kommando | Vad |
| --- | --- |
| `just up` / `just down` | Starta och stoppa infrastrukturen |
| `just nuke` | Radera all lokal data |
| `just dev` / `pnpm dev` | Migrationer, demodata, API, indexer och webb (Vite hot reload; backend via `cargo watch` när verktyget finns). `BRAIAN_DEV_NO_WATCH=1` stänger av watch. Ett backend-fel stoppar inte Vite. |
| `just check` | Format, clippy, och att `rules` kompilerar till WebAssembly |
| `just test` | Alla tester |
| `just demo-1` | Fas 1: generera tunga objekt och validera dem i Rust och WebAssembly |
| `just test-wasm` | Kör `testdata/rules/` i Node genom WebAssembly-bygget |
| `just measure-sizes` | Mät objektstorlek per nivå |
| `just demo-2` | Fas 2: ladda 100 000 lätta objekt, hämta, ändra och radera |
| `just demo-2 tier=medium count=1000` | Samma demo med annan nivå och annat antal |
| `just spike-1` | Fas 2: jämför tre lagringsformer. Körs inte i CI |
| `just demo-3` | Fas 3: starta API:t och kör Hurl-filerna i `tests/hurl/phase-3` |
| `just openapi` | Skriv om `docs/api/openapi.json` från koden |
| `just psql` | psql mot utvecklingsdatabasen |

## Running the store DB tests locally

The integration tests in `crates/store` need a Postgres they may create databases in. Use a throwaway `postgres:18` container (same major version as CI) on a free port:

```sh
docker run --rm -d --name my-store-pg -p 127.0.0.1:25432:5432 \
  -e POSTGRES_USER=braian -e POSTGRES_PASSWORD=braian -e POSTGRES_DB=braian postgres:18
export BRAIAN_TEST_DATABASE_URL=postgres://braian:braian@127.0.0.1:25432/postgres
```

`migration_upgrade::branch_migrations_apply_after_main` also needs `BRAIAN_BASELINE_MIGRATIONS`: a folder with main's migrations, which it applies before the ones in your checkout. Without it the test panics with "BRAIAN_BASELINE_MIGRATIONS is not set". Set it the same way CI does (`.github/workflows/ci.yml`, step that runs `git archive origin/main crates/store/migrations`):

```sh
dest=$HOME/baseline-migrations; rm -rf "$dest"; mkdir -p "$dest"
git fetch origin main && git archive origin/main crates/store/migrations | tar -x --strip-components=3 -C "$dest"
test -f "$dest/V3__app.sql" && export BRAIAN_BASELINE_MIGRATIONS=$dest
```

Replace `origin` with your remote's name if it differs. Then run, for example, `cargo nextest run -p braian-store --test migration_upgrade`, and remove the container with `docker rm -f my-store-pg` when done.

If `/tmp` is a small tmpfs, keep the build output out of it: set `CARGO_TARGET_DIR` to a directory on disk (for example `$HOME/<name>-target`) and put worktrees under `$HOME` too.

## En binär, flera roller

`braian api`, `braian indexer` och `braian all`.
I utveckling kör man `all`. I drift kör man varje roll som egen process och skalar dem var för sig.

`just demo-2` skriver till databasen `braian_demo` och rör inte databasen `braian`. Nivån är lätt som standard. Medel och tung väljs med `tier`, och antalet objekt med `count`.

`just demo-3` skapar databasen `braian_demo3`, startar API:t på en ledig port och kör `hurl --test` mot `tests/hurl/phase-3`. Hurl 8.0.1 ska finnas på `PATH`. På Windows: `winget install Orange-OpenSource.Hurl`.

`scripts/reset-demo-db.sh` återställer demodatabasen i `DATABASE_URL`. Det körs bara manuellt efter ett beslut. Det är inte inkopplat i deploy, CI eller någon systemd-unit. Kräv `--yes`. Stoppa `braian`, `braian-web` och `braian-autodeploy.timer` först (`braian` har `Restart=always`). Där `systemctl` finns avbryter skriptet om någon av de enheterna är aktiv. Det avbryter också om `pg_stat_activity` visar en annan session mot databasen, och avslutar inte sessioner själv.

Tillåtna namn är `braian`, `braian_dev` och `braian_test`. `BRAIAN_RESET_ALLOWED_DBS` ersätter listan. Ett namn som matchar `braian-perf-*-stack` nekas alltid. Värden för host måste vara `localhost`, `127.0.0.1`, `::1`, det valda containernamnet, eller en post i `BRAIAN_RESET_ALLOWED_HOSTS` (`host` eller `host:port`).

På demovärden är Postgres containern `braian-postgres-1` (`postgres:18`) och värden saknar klientverktyg. `--container` eller `BRAIAN_PG_CONTAINER` väljer container (det namnet är standard när containern körs). `pg_dump`, sessionskollen, `dropdb` och `createdb` körs med `docker exec`, och dumpen streamas till en fil på värden. Inuti containern ansluter klienten till `127.0.0.1:5432`. Utan container måste lokala `pg_dump`, `psql`, `dropdb` och `createdb` vara major-version 18.

Backupen skrivs till `BRAIAN_BACKUP_DIR` (standard `./backups`) med `umask 077`, så katalogen blir `0700` och filen `0600`. Skriptet avbryter om backupen misslyckas. Seed använder `BRAIAN_BIN`, annars `target/release/braian` om den är körbar, och annars `cargo run -p braian-server -- seed`. `braian seed` kör migrationerna vid anslutning, laddar katalogen och reindexerar när `TYPESENSE_URL` och `TYPESENSE_API_KEY` är satta. Skriptet anropar inte `braian reindex` en gång till.

`braian api` läser `DATABASE_URL`, `BRAIAN_DEV_TOKENS` och `BRAIAN_API_ADDR` (standard `127.0.0.1:8090`). `braian openapi` skriver OpenAPI-dokumentet. `braian all` kör migrationer, demodata, indexer, live-ström och API. Indexern startar när `TYPESENSE_URL` är satt. En gammal `KAFKA_BROKERS` loggas och ignoreras. `just dev` startar dessutom webbgränssnittet på http://127.0.0.1:3000. Demokontot kommer från `BRAIAN_DEMO_EMAIL` och `BRAIAN_DEMO_PASSWORD` i `.env`.

`braian config export`, `braian config plan` och `braian config apply` är klienten mot config-API:t. De läser `BRAIAN_URL` (standard `http://127.0.0.1:8090`) och `BRAIAN_TOKEN`, som skickas som Bearer. `export` skriver YAML som standard och kan skriva JSON eller `--format zip` till fil med `--out` (krävs för zip). `plan` och `apply` tar filer eller kataloger och läser `*.yaml`, `*.yml` och `*.json` rekursivt i deterministisk ordning. `plan` grupperar stegen per kind med `+` create, `~` update, `>` rename och `-` delete, och `--json` skriver rå plan. Exitkoder för `plan`: `0` inga ändringar, `2` ändringar, `3` blockerade destruktiva steg. `apply` skickar `allowDestructive` endast med `--allow-destructive`; ett blockerat svar skriver stegen och avslutar med `3`. Användarguiden för dokumenten, exporten och flödet finns i [config.md](config.md).

`just spike-1` mäter import och ändringar för ett dokument, en del per språk, och en del per språk och attributgrupp. Standard är tung nivå, 20 000 objekt och 2 000 ändringar per ändringstyp. Argument efter kommandot skickas vidare, till exempel `just spike-1 --objects 300`. Resultatet skrivs till `target/spike-1.json`. Spiken körs inte i CI. Siffrorna är indikativa när Postgres körs i Docker.

Integrationstesterna i `crates/store` kräver `BRAIAN_TEST_DATABASE_URL`. Den ska peka på underhållsdatabasen `postgres`, till exempel `postgres://braian:byt-mig@localhost:5433/postgres`. Varje test skapar en egen databas från en migrerad mall. Saknas variabeln avbryts testet med ett fel.

`just demo-1` behöver `wasm-bindgen` 0.2.129 på `PATH` (`cargo install wasm-bindgen-cli --version 0.2.129`).
Devcontainern installerar samma version. wasm-bindgen's Node-mål är CommonJS, så `packages/rules-wasm` har ingen `"type": "module"`; skripten är `.mjs`.

## Ids, keys and groups

Definitions are addressed by id or key. `GET /v1/resolve/{kind}/{id_or_key}` returns `{id, key, label}`. `POST /v1/model/keys` renames a key immediately; `dry_run=true` returns the warning without writing. The warning is `External integrations that use the old key « x » will stop working`. View state, selection queries and import mappings store ids. A selection's type lives in `assortments.type_id`; the query keeps group and filter. Search fields are `a_<attribute id>` with hyphens replaced by underscores, so an attribute key rename does not rebuild the index. A type, structure or group key rename does, because those keys are still copied into the document. Migration V18 rewrites stored key refs to ids and sets `reindex_requested`. It does not reset demo data. The API field for a legacy class identifier is `group`, and `class` remains an alias for one release. The Classes view is titled Group attributes.

## Ändringslogg

Indexern och SSE läser `changes` direkt. Design, garantier och avvägningar står i
`docs/events.md`. En värd som uppgraderar från relayn måste släppa slotten
`braian_relay` innan Postgres startas om utan `wal_level=logical`.
`deploy/drop-relay-slot.sql` gör det. API:ts `/healthz` säger att processen lever.

## Interaktiv trafik och massinläsning

API:t har två Postgres-pooler. Interaktiva läsningar och skrivningar tar
`BRAIAN_POOL_INTERACTIVE` (standard 24). Massinläsning, bulk-jobb och indexern
tar `BRAIAN_POOL_BULK` (standard 8), så att en COPY inte kan ta alla anslutningar.
Åtta räcker till benchens standard på åtta loaders. Sätt `12` på en värd där
importen ska använda mer av maskinen; det var poolstorleken som återställde
bulk-takten när fyra anslutningar höll igen den.

Varje pågående interaktiv läsning eller skrivning räknas.
Hälsokontroll, OpenAPI, SSE-strömmen och själva `POST /v1/bulk` räknas inte:
en öppen flik skulle annars pausa importen hela tiden. Räkningen i
API-processen är omedelbar för `POST /v1/bulk` i samma process. Den skrivs
också till tabellen `interactive_pressure`, en rad per process, med
tidsstämpel. En massinläsning i en annan process, till exempel
`braian-bench perf-load` som skriver med COPY, läser summan av de färska
raderna innan nästa slice. En rad som inte uppdaterats på 400 ms räknas
inte, så en kraschad process inte lämnar importen pausad.

Innan nästa bulk-slice hämtar en anslutning tittar jobbet på den samlade
räkningen. Är den noll väntar jobbet `BRAIAN_BULK_YIELD_MS` (standard 1,
`0` yieldar bara). Är den över noll växer väntan med
`BRAIAN_BULK_YIELD_STEP_MS` per pågående anrop (standard 4) och stannar vid
`BRAIAN_BULK_YIELD_MAX_MS` (standard 25). Slice:n blir också mindre:
konfigurerad storlek delat med `1 + pågående anrop`, minst en rad och högst
32. Taket gör att en lång klickström saktar bulken men inte parkerar den.

Bulk-slice:ar sätter `synchronous_commit = off` inuti transaktionen. Slice:n
är fortfarande atomär. Jobbets nästa framstegsskrivning är en vanlig commit
och spolar då även den föregående slice:ns WAL. En krasch kan tappa den sista
slice som inte hunnit bli durable, inte halva slice:n.

`BRAIAN_BULK_JOBS` (standard 1) är hur många bulk-jobb som kör, och
`BRAIAN_BULK_QUEUE` (standard 4) hur många som får vänta. Fler får 429.
`BRAIAN_BULK_CHUNK` (standard 25) är raderna per transaktion i `POST /v1/bulk`
när ingen interaktiv trafik pågår. `braian-bench perf-load` läser
`BRAIAN_POOL_BULK` och `BRAIAN_BULK_YIELD_MS`, `BRAIAN_BULK_YIELD_STEP_MS`
och `BRAIAN_BULK_YIELD_MAX_MS` när de är satta, även `0`. Den interaktiva
poolen stannar på kodens standard, så att en export av den inte ändrar en
mätning.

`POST /v1/objects:batchGet` läser upp till 200 id. Utan `values`, `fields`
eller `parts` kommer bara huvudet och grupperna. `fields` är attributnycklar;
`languages` begränsar språkberoende fält till de delarna.

## Typesense och indexern på en 8-kärnig värd

`deploy/compose.perf.yaml` är ett overlay för en värd med 8 vCPU, samma klass
som perf-körningarna. Det ger Typesense två egna kärnor och lastgeneratorn en.
Dev-compose (`just up`) använder det inte.

```
docker compose -f compose.yaml -f deploy/compose.perf.yaml up -d postgres typesense
```

| Kärnor | Process |
| --- | --- |
| 0–2 | Postgres |
| 3 | `taskset -c 3` på `braian api` och `braian indexer` |
| 4 | ledig |
| 5 | lastgeneratorn (`perf`-profilen, eller `taskset -c 5`) |
| 6–7 | Typesense, `--thread-pool-size=2` |

Indexern har två spår. Det interaktiva spåret använder
`BRAIAN_INDEXER_BATCH` (standard 200), `BRAIAN_INDEXER_IMPORT_BATCH`
(standard 100) och `BRAIAN_INDEXER_IMPORT_CONCURRENCY` (standard 4). Det
läser Postgres från `BRAIAN_INDEXER_POOL` (standard 2), skild från
`BRAIAN_POOL_BULK`, och skriver på en egen HTTP-klient. En bulk-import
håller sin anslutning tills Typesense är klar med hela anropet, och den
interaktiva upserten ska inte vänta på den anslutningen eller på bulkens
Postgres-anslutning.

Bulk-spåret läser `BRAIAN_INDEXER_BULK_BATCH` händelser (standard 2 000)
från bulk-poolen, bygger dokumenten och importerar dem i vågor. De första
läsningarna är takade vid 200 händelser tills två fulla batchar är klara,
och växer sedan mot den konfigurerade storleken. En kall läsning av 2 000
händelser höll det interaktiva spåret i ungefär 3 s. Nästa läsning från
loggen och nästa dokumentbygge körs medan den pågående importen är i
Typesense. Claimen för den följande batchen committas först när dess egen
import är klar, så en krasch inte hoppar över den. Varje spår loggar
`fetch`, `build` och `import` som ett tracing-span `indexer` med `lane`,
`events` och `elapsed_ms`.

`BRAIAN_INDEXER_BULK_IMPORT_BATCH` (standard 200, tak 200) och
`BRAIAN_INDEXER_BULK_IMPORT_CONCURRENCY` (standard 2, tak 2) är taket, inte
den våg som alltid skickas. Fyra anrop på 500 dokument höll Typesense så
länge att en enstaka upsert fick vänta ut importen. Före varje våg tittar
spåret på det interaktiva spåret och på `interactive_pressure`:

- Tomt spår och ingen pressure: vågen börjar på 100 × 1 och växer medan
  spåret förblir tomt. Ett andra anrop används bara om det förra anropet
  blev klart inom 50 ms. En köad redigering nollställer vågen till 100 × 1.
- Pressure men tomt spår: ett anrop på den konfigurerade batchen (en
  Typesense-tråd ledig) och högst 15 ms väntan.
- Händelser i spåret, eller en flush som pågår: ett anrop på högst 100
  dokument, och väntan upp till `BRAIAN_INDEXER_BULK_YIELD_MAX_MS`
  (standard 100). Sedan importerar det ändå.

`0` stänger av väntan. Omindexering använder samma vågor. På layouten ovan
har Typesense två trådar (`--thread-pool-size=2`); under pressure och under
en långsam idle-våg lämnas en tråd ledig.

På en maskin med färre kärnor, ändra `cpuset` i overlayet innan det startas.
En kärna som inte finns gör att containern inte startar.

## Postgres-MCP

`.cursor/mcp.json` startar Postgres MCP Pro i läsläge mot utvecklingsdatabasen,
med rollen `braian_readonly` (`DATABASE_URI` i `.env`). Rollen skapas när Postgres-volymen initieras första gången.

## Import: vad AI-mappningen får se

Import skapar alltid ett förslag (draft) som granskas och godkänns; inget skrivs direkt. Mappningen av kolumner kan ta hjälp av en AI-modell (kräver `OPENAI_API_KEY`). `BRAIAN_IMPORT_AI` styr vad som lämnar servern:

- `off`: ingen AI, bara regelbaserad mappning.
- `headers`: bara kolumnrubriker och filnamn skickas, inga cellvärden (mappningen tappar värdebaserade ledtrådar).
- `samples` (standard): rubriker plus några exempelvärden per kolumn.

## CI

`.github/workflows/ci.yml` kör på gratis `ubuntu-latest`. Jobben är `rust`,
`phase-1`, `bins`, `web`, `licenses`, `e2e` (åtta shards) och `stack`; `load`
körs bara när `mode=full`. `stack` är det sammanfattande jobbet som aggregerar
`bins`, alla e2e-shards och `load`, så en shard som failar eller avbryts gör
`stack` rött även om de andra är gröna. `main` har ingen branch protection,
så `stack` är inte en GitHub required check.

`scripts/ci-changes.sh` klassar diffen. `skip`: docs, markdown och landningen
(`apps/landing`). `web`: `apps/web`, `packages`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`,
`package.json`, `scripts/e2e.mjs`, `scripts/e2e-plan.mjs`, `scripts/e2e-weights.json`,
`scripts/e2e-calibrate.mjs`, `scripts/e2e-calibrate.test.mjs` och
`scripts/e2e-weights-pr.sh`; Playwright kör då mot ett cachat
`profile.ci`-binär utan att kompilera Rust. `full`: Rust, SQL, workflows, `docs/api` och allt annat. Push
till `main` kör alltid `full` så att cachen fylls för nästa pull request.
Ändringar i workflow-filen är `full`.

E2e delas i åtta viktade shards. Vikterna i `scripts/e2e-weights.json` är
varje specs Playwright-tid i hela sekunder. Packaren i `scripts/e2e-plan.mjs`
lägger på 5 s för databasåterställning och API-start, lägger den längsta filen
först, och varje registrerad spec körs exakt en gång. Shardsen delar inte
filer. En spec som saknas i filen får 4 s per `test(`-anrop plus de 5 s
omstarten (mätt ~5 s mellan specs i CI). Varje shard har egen Postgres, Typesense, seed, API och webbserver.
`scripts/e2e.mjs` droppar databasen före varje spec-fil, så en sessionsrad
överlever inte reseed. Playwrights globalSetup gör ett `POST /v1/login` per
process och återanvänder kakan via storageState. `login()` i en spec navigerar
när kakan finns, gör ett pekarklick på en tillfällig knapp (samma fokusläge
som ett klick på Sign in, knappen tas bort igen) och rensar sparade
kolumnlayouter först (det gjorde `POST /v1/login` vid varje UI-inloggning när
`BRAIAN_E2E=1`). `smoke.spec.ts` och utloggningstestet skickar fortfarande
inloggningsformuläret.
`load` ligger utanför e2e-kritiska vägen.

CI skriver en Playwright-JSON per spec (`stats.duration`, inklusive fixturer i
den processen) till `apps/web/e2e-timings/` (utanför Playwrights
`test-results/`, så isolate-läget behåller varje fil) när specen körs i en egen
Playwright-process. Det är fallet i CI (`BRAIAN_E2E_ISOLATE=1`). Artefakten
heter `e2e-timings-<shard>` och laddas upp även när sharden failar.
`BRAIAN_E2E_TIMING=0` stänger av rapporten. Vilka tester som körs och deras
timeouts ändras inte.

`.github/workflows/e2e-weights.yml` körs måndagar 06:17 UTC och via
`workflow_dispatch` (indata `runs`, standard 10). `scripts/e2e-calibrate.mjs`
tar de N senaste lyckade `push`-körningarna av `ci.yml` på `main`, hoppar över
körningar utan timing-artefakter, och sätter varje spec till den övre medianen
av `ceil(duration / 1000)`. Vid jämnt antal är det det större av de två
mittenvärdena, så två körningar ger den långsammare. En spec som syns två
gånger i samma körning behåller den långsammare tiden. En spec utan prov
behåller sin sparade vikt. En ny spec utan vikt skrivs inte in; packaren
använder reserven ovan. Skriptet rör inte filen alls om ingen av de N
körningarna har artefakter.

Workflowen committar bara `scripts/e2e-weights.json` på grenen
`chore/e2e-shard-weights` och öppnar eller uppdaterar en pull request mot
`main`. Den pushar aldrig `main`. Om `GITHUB_TOKEN` inte får skapa pull
requests (organisationsinställning) avslutas jobbet grönt efter push till grenen
och rapporten finns som artefakt `e2e-weights-report`; sätt då hemligheten
`E2E_WEIGHTS_GH_TOKEN` till en PAT med `pull_requests`-behörighet, eller slå på
”Allow GitHub Actions to create and approve pull requests” i repo-inställningarna.
Finns grenen redan mergas `main` in i den;
en konflikt avbryts i stället för att force-pushas. GitHub startar inte annan
CI från den här workflowens `GITHUB_TOKEN`. Prognosen för de åtta shardsen
står i pull request-texten. En push från en person till grenen startar CI.
Lokal kontroll utan nät: `node scripts/e2e-calibrate.mjs --from <katalog>`.

Väggklockan mäts som `updated_at - run_started_at` för en grön `ci.yml`-körning
via GitHub API (`list_workflow_runs`). Jobb- och stegtider kommer från
`list_workflow_run_jobs`. Baslinje, jobbfördelning och mätmetod står i
[docs/measurements/2026-11-12-ci-wall-clock.md](measurements/2026-11-12-ci-wall-clock.md).
Autodeploy, systemd, `/opt`, `/var/www/braian` och demovärden ändras inte av
CI-arbetet.
