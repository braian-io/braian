# Contributing

Thanks for looking at Braian. Issues and pull requests are welcome.

## Setup

Follow the quick start in [README.md](README.md). Ports, Windows notes, and the replication slot are in [docs/dev.md](docs/dev.md).

```bash
cp .env.example .env
just up
pnpm install
just dev
```

## Before a pull request

```bash
just check
just test
```

For a change in the web app, also run `pnpm --dir apps/web typecheck` and `pnpm --dir apps/web test`. `just --list` shows the phase demos. `just demo-4` needs Postgres and `just demo-5` needs Typesense, both started by `just up`.

Engineering patterns for the API, web client, and tests are in [docs/code-patterns.md](docs/code-patterns.md).

## Project rules

- UI text lives in `apps/web/src/messages/en.ts` and `apps/web/src/messages/sv.ts`. Add every new key to both catalogs. English is the source. Swedish is natural Swedish, with the same placeholders. Object names, attribute values, and type names defined by users stay as stored. Command and tool ids stay stable; only their labels translate. Seeded workspace and view titles stay English: they are stored names and some are lookup keys.
- `apps/web/src/i18n-hardcoded.test.ts` runs with the web unit tests. It fails when a catalog key is missing from the other language (see `i18n.test.ts`) and when a JSX text node or an `aria-label`, `title`, `placeholder`, `label`, or `alt` prop is a hardcoded string. Exceptions are an exact entry in `apps/web/src/i18n-allowlist.ts` (brand names, keyboard keys, units) or the comment `i18n-allow` on that line.
- Do not commit secrets, `.env`, or customer data. Demo and test catalogs are synthetic.
- A performance claim needs a note in [docs/measurements/](docs/measurements/) with the git commit, hardware, data size, the command, and the numbers. Do not invent figures in the README or the product.
- `crates/model` and `crates/rules` stay free of I/O. `crates/rules` must compile to `wasm32-unknown-unknown`.
- An agent acts for a person. Writes from the agent are proposals.
- UI changes follow [`.cursor/skills/deslop-ui/SKILL.md`](.cursor/skills/deslop-ui/SKILL.md). Rules in `AGENTS.md` take precedence over that checklist.

## License

Braian is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and the [License](README.md#license) section of the README.

## Developer Certificate of Origin

Contributions require a [Developer Certificate of Origin](https://developercertificate.org/) sign-off. Sign every commit with `git commit -s`, which adds:

```
Signed-off-by: Your Name <you@example.com>
```

By adding that `Signed-off-by` line you certify the Developer Certificate of Origin 1.1:

```
Developer Certificate of Origin
Version 1.1

Copyright (C) 2004, 2006 The Linux Foundation and its contributors.

Everyone is permitted to copy and distribute verbatim copies of this
license document, but changing it is not allowed.

Developer's Certificate of Origin 1.1

By making a contribution to this project, I certify that:

(a) The contribution was created in whole or in part by me and I
    have the right to submit it under the open source license
    indicated in the file; or

(b) The contribution is based upon previous work that, to the best
    of my knowledge, is covered under an appropriate open source
    license and I have the right under that license to submit that
    work with modifications, whether created in whole or in part
    by me, under the same open source license (unless I am
    permitted to submit under a different license), as indicated
    in the file; or

(c) The contribution was provided directly to me by some other
    person who certified (a), (b) or (c) and I have not modified
    it.

(d) I understand and agree that this project and the contribution
    are public and that a record of the contribution (including all
    personal information I submit with it, including my sign-off) is
    maintained indefinitely and may be redistributed consistent with
    this project or the open source license(s) involved.
```
