# Companion backend

`server/index.mjs`: a single-file Node server with **no dependencies** (Node ≥ 20). The app
works fully offline without it (IndexedDB). The backend adds:

1. **Accounts and cloud projects**: sign in, upload / download projects and their asset files.
2. **Provider proxies** that keep third-party API keys on the server and work around APIs that
   do not allow browser (CORS) requests.
3. Optionally, **serving the built app** from the same origin.

```bash
npm run server                         # http://127.0.0.1:8787, data in server/data
npm run dev                            # Vite proxies /api → :8787
# production, one process:
npm run build && STATIC_DIR=dist HOST=0.0.0.0 npm run server
```

## Configuration (`.env`, see `.env.example`; never commit `.env`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` / `HOST` | `8787` / `127.0.0.1` | Listen address. |
| `DATA_DIR` | `server/data` | Accounts, projects, asset blobs. |
| `AUTH_SECRET` | random, saved to `DATA_DIR/.secret` (mode 600) | HMAC key for login tokens. Set it explicitly when running several instances. |
| `SKETCHFAB_API_TOKEN` | empty | Optional fallback token for Sketchfab downloads when the user has not connected their own account. Server-side only. |
| `ALLOW_REGISTRATION` | `true` | Set `false` to close sign-ups. |
| `MAX_ASSET_MB` / `MAX_PROJECT_MB` | `512` / `32` | Upload limits. |
| `CORS_ORIGIN` | empty | Only when the app is served from another origin. |
| `STATIC_DIR` | empty | Serve the built app (SPA fallback to `index.html`). |

## Security model

* Passwords: `scrypt` (N = 16384, r = 8, p = 1, 16-byte salt); login compares in constant time
  and hashes even for unknown emails.
* Tokens: `base64url(payload).base64url(HMAC-SHA256)`, with `{ sub, exp }`, valid 30 days,
  checked with `timingSafeEqual`. The browser keeps the token in `localStorage`
  (`vcs.cloudToken`). It is a login token, not a third-party key.
* Rate limits on register / login per IP (fixed window).
* All ids in paths are validated against `^[A-Za-z0-9_-]{1,80}$` (no path traversal); every
  project path is scoped under the signed-in user's directory, so other users' projects are
  invisible (404).
* Atomic writes (temp file + rename) for documents; streamed asset uploads with size limits.
* The ambientCG download route only accepts archive names shaped like `Name_1K-JPG.zip` and
  only fetches from `ambientcg.com`, so it cannot be used as an open proxy. The Sketchfab route
  only accepts 32-hex model ids.
* Connected accounts: a user's Sketchfab token is verified with Sketchfab, then stored in
  `DATA_DIR/users/<id>/connections.json` encrypted with AES-256-GCM (random 96-bit IV, auth tag;
  key = HKDF-SHA256 of `AUTH_SECRET`). The API only ever returns the Sketchfab user name. If
  `AUTH_SECRET` changes, stored tokens can no longer be decrypted and count as not connected.
* `X-Content-Type-Options: nosniff`; CORS is closed unless `CORS_ORIGIN` is set.

## REST API (`/api`)

| Method & path | Auth | Description |
| --- | --- | --- |
| `GET /health` | – | `{ ok, version, auth, registration, providers: { ambientcg, sketchfab, polyhaven } }` |
| `POST /auth/register` | – | `{ email, password }` → `201 { token, user }` (password ≥ 8 chars; 409 if taken) |
| `POST /auth/login` | – | `{ email, password }` → `{ token, user }` |
| `GET /auth/me` | ✓ | `{ id, email }` |
| `GET /projects` | ✓ | `[{ id, name, updatedAt, sizeBytes, assetIds }]`, newest first |
| `GET /projects/:id` | ✓ | Project JSON |
| `PUT /projects/:id` | ✓ | Store project JSON (its `id` must match; must have `scenes` and `assets` arrays) → metadata |
| `DELETE /projects/:id` | ✓ | `204`, removes the project and its assets |
| `GET /projects/:id/assets` | ✓ | Asset ids stored on the server |
| `PUT /projects/:id/assets/:assetId` | ✓ | Raw body upload (Content-Type kept) |
| `GET /projects/:id/assets/:assetId` | ✓ | Download |
| `GET /providers/ambientcg/search?q=&offset=` | – | ambientCG materials (24 per page, cached 10 min), trimmed to the fields the app uses |
| `GET /providers/ambientcg/download?file=Name_1K-JPG.zip` | – | Streams the material ZIP |
| `GET /me/connections` | ✓ | `{ sketchfab: { connected, user?: { username, displayName }, savedAt? } }` — never the token |
| `PUT /me/connections/sketchfab` | ✓ | `{ token }` → verified with Sketchfab, stored encrypted → `{ user }` (400 if Sketchfab rejects it) |
| `DELETE /me/connections/sketchfab` | ✓ | `204`, forgets the token |
| `GET /providers/sketchfab/download/:uid` | optional | Uses the signed-in user's connected account, else `SKETCHFAB_API_TOKEN` (503 when neither): streams the model's GLB, or its glTF ZIP (the app packs it to GLB). Only models the author made downloadable. |

Errors are `{ "error": "message" }` with a meaningful status (400, 401, 403, 404, 409, 413,
429, 502, 503).

Cloud sync in the app (File → Projects → Cloud sync) uploads asset blobs the server does not
have yet, then the project document; *Open* downloads missing blobs into IndexedDB and opens
the project.

## Storage layout (file backend)

```
DATA_DIR/
  .secret                      generated AUTH_SECRET (if not provided)
  users.json                   { email: { id, email, salt, hash, createdAt } }
  users/<userId>/projects/<projectId>/
      project.json             the ProjectDoc
      meta.json                { id, name, updatedAt, sizeBytes, assetIds }
      assets/<assetId>         blob
      assets/<assetId>.type    content type
```

## Production: PostgreSQL + object storage

The file backend suits a single machine or a small team. For larger deployments keep the same
REST contract and swap the storage functions (`listProjects`, `putProject`, `getProject`,
`deleteProject`, `listAssets`, `putAsset`, `getAsset`, `withUsers`) for:

```sql
create table users (
  id uuid primary key,
  email text unique not null,
  salt bytea not null,
  hash bytea not null,
  created_at timestamptz not null default now()
);
create table projects (
  id text not null,
  owner_id uuid not null references users(id) on delete cascade,
  name text not null,
  doc jsonb not null,              -- or store the JSON in object storage and keep metadata here
  size_bytes integer not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, id)
);
create table project_assets (
  owner_id uuid not null,
  project_id text not null,
  asset_id text not null,
  object_key text not null,        -- s3://bucket/<owner>/<project>/<asset>
  content_type text not null,
  size_bytes bigint not null,
  primary key (owner_id, project_id, asset_id),
  foreign key (owner_id, project_id) references projects(owner_id, id) on delete cascade
);
create index on projects (owner_id, updated_at desc);
```

Asset bytes go to S3-compatible object storage (AWS S3, Cloudflare R2, MinIO); `getAsset` can
answer with a short-lived pre-signed URL redirect instead of streaming. Put the server behind
HTTPS (reverse proxy) and set `AUTH_SECRET` from a secret manager.

## Adding a provider proxy

1. Add a route in `route()` that validates every parameter (whitelist shapes, never accept
   full URLs) and reads its API key from `process.env`.
2. Report availability in `/api/health` → `providers`.
3. Implement the browser side in `src/assets/providers/` using `backendHealth()` to explain
   clearly when the backend or the key is missing.
