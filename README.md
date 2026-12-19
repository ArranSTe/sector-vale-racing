# Sector Vale Racing

Sector Vale Racing GT3 / GT4 iRacing league website. Recovered from the existing Vercel deployment and rebranded in October 2026.

## Development

Install the locked dependencies with `npm ci`, then run `npm run dev`. Build with `npm run build`.

The existing Vercel project supplies `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_SUPABASE_EDGE_ANON_KEY`. Keep environment files out of version control. Never add a Supabase service-role key to this frontend.

## Registration

Registration creates an active driver profile immediately and records category preference. It does not reserve a grid place or confirm race entry. Championship membership and session attendance remain separate workflows. Staff can restrict or restore driver access for moderation; there is no approval queue.

The automatic driver activation migration changes the profile default and converts legacy pending profiles to active, preserving existing restricted accounts and staff permissions. The signed-in navigation includes one dashboard per joined championship. The driver dashboard summarises the highest overall championship position, total published points across championships and the next joined session. Championship dashboards show personal best classified race finish, points and position; pending or disqualified results are not treated as a valid best finish. The results migration exposes an authenticated, limited summary of active penalty types for completed races and prevents new results being assigned to non-entrants, while preserving historical classifications. Dashboard metrics combine the authenticated summary and published classifications, with explicit zero-point and unranked states. The result table displays one penalty badge alongside each driver: DQ takes precedence over the aggregate time penalty; warnings, notes and investigations remain in race-control records. The public brand name is Sector Vale Racing.

Original racing-image attribution is retained on the Image credits page. SVR brand assets are in public/branding. Run dashboard selector, rendering and database migration tests with `npm test`.

