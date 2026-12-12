# Subvators Insights (work in progress)

Survey data collection (Collect) and analysis (Insights) for Subvators, built from open-source parts.

Status: early build, not deployed. Hosting is still being decided.

- `server/` - a pinned build of PocketBase (MIT) v0.40.6 with the collections (`pb_migrations/`) and a privacy rule (`pb_hooks/`). Build with Go: `cd server && CGO_ENABLED=0 go build -o pocketbase .`
- `web/vendor/leaflet/` - Leaflet 1.9.4 (BSD-2-Clause) for the map.
- `web/shared/fonts/` - Figtree and Besley (SIL Open Font License 1.1), self-hosted so the apps work offline.

The built binary and any survey data are ignored by git and must never be committed.
