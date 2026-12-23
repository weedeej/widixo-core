# Widixo Core

Edit the shared TypeScript engine, React editor, platform contracts and original brand assets here. This is the MIT-licensed package. Keep private configuration, credentials, project media and application-specific services out of the package.

The timeline is the source of truth for non-destructive edits. Use validated commands and structured analysis tools for precise timing, sampling and verification. The assistant makes creative decisions from reviewed source context. Reusable templates may include source names, links, identifiers and timecodes. Keep project notes and observations separate.

The applications install a copy of this package. After a core change, refresh the affected consumer before checking its behavior. Work in source files and keep build output out of Git.

Always follow the current design scheme for UI primitives and components. Reuse the shared components, theme tokens and interaction styles in both light and dark modes.

## Build and release

For a completed product change, deliver a verified build unless the user narrows the scope. Skip version bumps, builds and restarts for documentation, instructions or tests alone unless requested.

After every consuming app build, follow that app’s cleanup instructions. Keep only the latest verified local artifacts for each target, edition and format. The Core type check emits no artifacts.

1. Bump the core patch version by default, update its lockfile and run `npm run build` for the core type check.
2. Identify which apps use the changed code. Check their local dependency versions, lockfiles and companion peer range. Refresh installed copies with `npm ci` in the affected consumers, handling companion before desktop.
3. Verify the behavior in the consuming apps. Follow their AGENTS.md instructions to produce the desktop and companion kit or rebuild and restart the standalone web preview, as applicable. A change used by both editions requires both workflows.

Review and commit task changes separately in each affected repo. Push to the configured branches, verify the remote commits and check working trees for leftover changes. Preserve unrelated edits and repository visibility. Link verified deliverables and report any unfinished checks.

## Testing

For each change, add, retain, modify or run only targeted tests of the affected features’ observable behavior. Leave unrelated tests untouched. Do not test implementation details such as private methods, internal call order or source structure.

Change an existing test’s expectations only when the feature’s intended behavior changes. If unchanged behavior regresses, fix the implementation. Never weaken, skip, remove or rewrite a test just to make it pass.

Do not run or save a full test suite or its output. Select individual test cases or a focused test file. Keep successful output to a short summary and inspect only the relevant failure details. Reuse passing results while the behavior and its dependencies are unchanged.
