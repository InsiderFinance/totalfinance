# Changesets

This folder holds [changesets](https://github.com/changesets/changesets). Each changeset is a
markdown file describing a change and the semver bump it implies for the two public artifacts:
`@insiderfinance/totalfinance` and `@insiderfinance/totalfinance-mcp`. They are one fixed group;
private `packages/*` workspaces are never release targets.

Create one with `pnpm exec changeset`. They are consumed at release time to version packages and generate
changelogs.

`.release-0.1.0.md` holds the first release's notes for the release tools. Changesets ignores it.

For user-visible changes, add a changeset naming both public packages. With explicit
release-version authorization, run `pnpm exec changeset version`, then `pnpm publication:update`
to synchronize private build/runtime versions and regenerate distribution metadata, and update the
lockfile before the complete landing standard. Never run versioning as part of publication.
The [release runbook](../docs/runbooks/release.md) owns approvals and candidate/latest mechanics.
