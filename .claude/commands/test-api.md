Validate all API endpoints in this project.

Steps:
1. Find all routes: grep -r "app\.\(get\|post\|put\|delete\)" dashboard/backend/src/routes/ --include="*.ts"
2. Check if backend is running: curl -s http://localhost:8001/health
3. If not running, start it: cd dashboard && npm run dev:backend &
4. Test each discovered endpoint with curl
5. Report results as markdown table: Endpoint | HTTP Status | Item Count | Error
6. Highlight any endpoints returning errors or empty results
7. Update .claude/memory/MEMORY.md with API validation status
