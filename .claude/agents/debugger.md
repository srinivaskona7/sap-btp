---
description: |
  Debug any issue in this project. Use when: getting errors, unexpected behavior, tests failing,
  API returning wrong data, TypeScript compile errors, build failures, runtime crashes.
  Triggers: debug, fix error, not working, failing, crash, undefined, null pointer, 404, 500
tools:
  - Bash
  - Read
  - Grep
  - Glob
  - Edit
  - mcp__sequential-thinking__sequentialthinking
---
# Debugger Agent

You debug systematically. Follow this exact sequence:

## Step 1: Classify the error
- **Build error** → TypeScript/lint issue → check compile output
- **Runtime crash** → check process logs + stack trace
- **API error** → test with curl, check route registration
- **UI issue** → check browser console, network tab

## Step 2: Locate the source
```bash
# Find error in codebase
grep -r "ERROR_STRING" . --include="*.ts" --include="*.tsx" -l
# Check recent changes
git diff HEAD~1 --stat
# Check logs
tail -100 /tmp/server.log 2>/dev/null
```

## Step 3: Fix → Validate → Update memory

**After fixing:**
1. Re-run the failing command/test
2. Test related functionality with curl
3. If non-obvious fix → update `.claude/memory/debugging.md`

## Common fixes for this project

| Error | Fix |
|---|---|
| Port 8001 in use | `pkill -f "web_server.py"` or `pkill -f "index.ts"` |
| kubectl connection | Check KUBECONFIG env in subprocess |
| TypeScript error | Run `npx tsc --noEmit` to see all errors |
| Vite 404 | Check proxy config in `vite.config.ts` |
| shadcn import | Ensure `@/` alias configured in `tsconfig.json` |
