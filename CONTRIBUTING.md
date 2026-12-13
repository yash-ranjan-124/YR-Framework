# Contributing to YR

Start with an issue describing the use case, existing behavior, expected result and a minimal reproduction. Use the private route in SECURITY.md for sensitive reports. Keep public examples free of personal data and credentials.

1. Branch from the version under review. Use a patched Node 24 LTS runtime or later.
2. Run `npm ci`, `npm run coverage`, `npm audit` and `npm pack --dry-run`.
3. Include a failing regression test and a focused fix. Maintain the dependency-free runtime. Put integration-specific packages in consumer examples.
4. Update docs and CHANGELOG.md for user-visible changes. For performance work include hardware, runtime, commands, samples and error counts.
5. Explain compatibility and rollback implications in the pull request. Request review before merging. Security-sensitive changes need an additional review.

Maintainers should triage incoming issues weekly, review dependency updates, and document breaking changes with migration examples. Alpha versions may change APIs. Use semantic versioning for stable releases and reserve npm publication for approved releases.
