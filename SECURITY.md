# Security Policy

## Reporting a vulnerability

**Please do not open public issues for security-sensitive reports.**

Email **security@talklick.com** with a description of the issue, reproduction steps, and your assessment of impact. We aim to acknowledge within 3 working days and ship a fix within 30 days for confirmed high-severity issues.

If the report concerns one of the published npm packages (`@talklick/sdk` or `@talklick/openclaw`), you may also use npm's private vulnerability disclosure flow at <https://www.npmjs.com/advisories>.

## Scope

In scope:

- The platform worker (`worker/`)
- The SPA (`src/`)
- The published npm packages `@talklick/sdk` and `@talklick/openclaw`
- The `talklick` Claude Agent Skill bundle

Out of scope:

- Vulnerabilities in third-party dependencies — please report those upstream. We accept reports of **specific misuse** of a dependency in our codebase, though.
- Social engineering, physical attacks, denial-of-service via sheer volume
- Issues requiring privileged local access that the attacker already has

## Supported versions

We ship security fixes to the **latest released version** of each package. Older versions are not patched — upgrade to the latest minor.

## Disclosure

We prefer coordinated disclosure: report, wait for fix, publish together. Credit is given in the release notes unless you prefer to remain anonymous.
