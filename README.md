# Fleet Management System

The Fleet portal uses the existing Admin Request Management Fleet dashboard and
adds the following shared-workspace operations:

- Verified Supabase sessions restricted to approved R-II email domains
- Shared Fleet workspace state stored in `fleet_management_state`
- Realtime updates with polling-compatible fallback behavior
- Offline local snapshots and pending-change tracking
- Optimistic concurrency and conflict blocking
- JSON backup export and restore/import
- No seeded or copied Property Management records

`index.html` is the Fleet sign-in page. After authentication it opens
`fleet-dashboard.html`, which hosts the Fleet management panel.
The panel uses the existing Fleet views and Supabase tables from the Admin
dashboard; it does not import Property Management records. Sign-in requires an
approved administrator profile because the embedded dashboard enforces that role.

## Supabase setup

Run `supabase/migrations/20261216110000_create_fleet_management_state.sql` in
the Supabase SQL Editor. The migration creates the shared row and RLS policies
only; it does not copy or insert any Fleet or Property Management data.

The existing Fleet dashboard continues to use its current Supabase Fleet tables
and local caches. The portal backup state includes only those Fleet-specific
browser cache keys listed in `src/fleet-cloud.js`.
