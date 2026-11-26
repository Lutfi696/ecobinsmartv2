# ECOBINSMART public site

This is the sanitized, static bundle for the public dashboard and authenticated
E-Piket UI. Vercel builds it from the project root using `vercel.json`; set
`SUPABASE_URL` and `SUPABASE_ANON_KEY` in Vercel project settings. Firebase
legacy files are not included in the public bundle.

- The home page opens `data/index.html?mode=live`.
- Sensor values come from the public, read-only `sensor_readings` telemetry table
  in Supabase; the page goes offline when the last server timestamp is stale.
- E-Piket requires an authenticated role. Student data and photo storage are
  filtered by Supabase RLS; juri accounts have read-only access.
- The configuration file may contain only the Supabase URL and anon/public key.
- Never add `secrets.h`, passwords, device tokens, or service-role keys to this folder.

Build this folder from the source project using `node tools/build-public-site.mjs`.
Use `--allow-unconfigured` only to sync the source files before project
credentials are ready; that mode deliberately omits the Supabase config and its
script tag. After adding the public anon-key config to the source project,
rebuild without that option before deployment. For Vercel, provide the two
Supabase environment variables instead of committing a local configuration file.
Deploy its contents to a separate public repository, then enable GitHub Pages
from the `main` branch and `/(root)`.
