Debug the current issue in this project.

Steps:
1. Read the error message carefully
2. Search codebase: grep -r "error_string" . --include="*.ts" --include="*.tsx" --include="*.py" -l
3. Check recent file modifications: git diff HEAD --stat
4. Check if servers are running: curl -s http://localhost:8001/health
5. Read the specific file with the error + 20 lines of context
6. Identify root cause (not symptom)
7. Fix it with minimal changes
8. Validate fix: re-run the failing command
9. Update .claude/memory/debugging.md if this was a non-obvious fix
