# Open source license

Decided 2026-11-29.

## Decision

Marquill is licensed under the **GNU Affero General Public License v3.0** (`AGPL-3.0-only`). The full text is in [`LICENSE`](../LICENSE). Contributions require agreement to the Contributor License Agreement in [`CONTRIBUTING.md`](../CONTRIBUTING.md). The Marquill name, the Mark character, and the logos are not licensed.

## Why AGPL

- The repository was already public, but with no license it was "all rights reserved": people could read it but not legally use, change, or redistribute it, and external pull requests arrived under no clear terms.
- AGPL lets anyone self-host or fork Marquill, but anyone who runs a modified version as a network service must publish their changes. A closed-source hosted clone is not allowed; an open one is.
- It qualifies as OSI open source, so the Product Hunt listing can mark Marquill as open source.

## What it commits us to

- **Section 13.** Users of the hosted product must be able to get its source. The landing footer and the app's settings menu link to the repository. Production must not run code that is kept out of the public repository.
- **Past releases stay AGPL.** A license change later applies only to new versions; anyone can keep using versions released under AGPL.

## Why the CLA

The CLA grants the maintainer the right to relicense contributions, including under proprietary terms. Without it, every merged external contribution locks part of the codebase into AGPL and rules out later relicensing, dual licensing, or a commercial edition without each contributor's consent. Contributors keep their copyright.

External contributions merged before 2026-11-29 came in with no license. Ask those contributors to confirm, in a comment on the licensing pull request, that their contributions may be licensed under AGPL-3.0 and the CLA.

## Alternatives considered

- **MIT or Apache-2.0.** The most permissive, but they allow a closed-source competitor built on the code.
- **FSL or BSL.** These block competing commercial use for a period, but they are source-available, not open source.

## Related hygiene

The root `.gitignore` now ignores `*.env` and `.env.*` (except `.env.example`). Before this change, a file named `prod.env` was not ignored. The history scan (gitleaks, all refs) found production credentials only in local T3 checkpoint refs, not in anything on GitHub.
