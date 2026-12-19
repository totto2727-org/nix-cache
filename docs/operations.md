# Operations and deployment

This guide covers deploying `nix-cache` with Alchemy, managing credentials, publishing signed artifacts to R2, and operational limits.

## Credential separation

| Purpose                   | Credential                                               | Audience                               |
| ------------------------- | -------------------------------------------------------- | -------------------------------------- |
| Infrastructure management | Alchemy Cloudflare auth profile / `CLOUDFLARE_API_TOKEN` | Deploy operators / deploy workflow     |
| R2 writes                 | Bucket-scoped R2 S3 access keys                          | Trusted publish CI only                |
| Artifact signing          | Nix signing private key                                  | Trusted publish CI only                |
| Worker reads              | `NIX_CACHE_USERNAME` and `NIX_CACHE_PASSWORD`            | Worker, consumer machines, consumer CI |
| Artifact verification     | Nix signing public key                                   | All consumers                          |

Never commit private keys, R2 credentials, or `netrc` files to Git. Holding the HTTP reader credentials does not grant R2 write or Nix signing capabilities.

## Reader secrets and Alchemy state

Supply `NIX_CACHE_USERNAME` and `NIX_CACHE_PASSWORD` via process environment variables or a Git-ignored `.env` file (`chmod 600`; see `.env.example`). Use strong unique values; the username must not contain `:`, and values passed to the shared `setup-nix` action must not contain whitespace, double quotes, or backslashes.

`src/entry.workers.ts` reads both values through `Config.Redacted`, which Alchemy binds as Worker `secret_text` bindings.

> [!WARNING]
> `Redacted` masks log output, not state serialization. The `production` stage uses `Cloudflare.state()` and non-production stages use local `.alchemy/` state. Treat Alchemy state, `.env`, auth profiles, backups, and CI artifacts as secrets. Serialize updates to the same stack and stage.

## Deploying with Alchemy

### GitHub Actions (`production`)

`.github/workflows/deploy.yml` runs on pushes to `main` after `CI` succeeds, deploying the `nix-cache` stack to the `production` stage. Configure the GitHub `production` environment with:

| Kind     | Name                    | Purpose                                          |
| -------- | ----------------------- | ------------------------------------------------ |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | Target Cloudflare account                        |
| Secret   | `CLOUDFLARE_API_TOKEN`  | Worker, R2, and Alchemy state backend management |
| Secret   | `NIX_CACHE_USERNAME`    | Worker HTTP Basic reader username                |
| Secret   | `NIX_CACHE_PASSWORD`    | Worker HTTP Basic reader password                |

Do not pass R2 S3 access keys or Nix signing private keys to the deploy workflow. Before enabling automated deploys on an existing deployment, migrate any local state to the Cloudflare state backend rather than switching to an empty state.

### Manual deployment

An operator with an authenticated Alchemy Cloudflare profile can apply the stack directly:

```bash
vp exec alchemy deploy --stage production
```

Alchemy creates and manages both the Worker and the private R2 bucket (`domains: []`, `publicAccess: false`, `forceDestroy: false`). Do not create the R2 bucket manually.

## Signing and uploading artifacts

Generate a Nix signing key pair outside the repository:

```bash
umask 077
set -C
nix key generate-secret --key-name cache.example.com-1 > cache-signing-key.sec
nix key convert-secret-to-public < cache-signing-key.sec > cache-signing-key.pub
```

In a trusted publish job (never on untrusted pull requests), supply `NIX_SIGNING_KEY_FILE`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` from secret storage and upload directly to the Alchemy-managed R2 bucket:

```bash
out=$(nix build .#YOUR_PACKAGE --no-link --print-out-paths)
nix store sign --recursive --key-file "$NIX_SIGNING_KEY_FILE" "$out"
nix copy --to \
  "s3://YOUR_ALCHEMY_BUCKET_NAME?scheme=https&endpoint=ACCOUNT_ID.r2.cloudflarestorage.com&region=auto&compression=zstd" \
  "$out"
```

The Worker does not verify Nix signatures; consumers must keep Nix signature verification enabled.

## Operational limits

- **No hard cost cap**: Unauthenticated Worker invocations may still incur Cloudflare billing. Rate limiting, WAF, and usage alerts are not configured by this repository.
- **Single shared reader credential pair**: Per-device revocation and multi-user management are not implemented.
- **Explicit Cache API only**: Alchemy Workers Cache is intentionally disabled so authentication always runs before cache lookup. Cache API entries are per-POP (not Tiered Cache) and cache keys are namespaced by `<accountId>/<bucketName>` without `Host` or credentials.
- **Cache write policy**: Only complete `200 OK` `GET` responses without conditional or `Range` headers are stored in Cache API (`nix-cache-info`: 60 s, `.narinfo`: 300 s, `nar/*`: 1 year). `404`, `HEAD`, and `206` responses are not cached. Cache API failures fall back to R2; R2 read errors return `502`.
- **Path normalization**: Percent-encoded segments under `nar/` are not decoded and are looked up verbatim as R2 keys. Query strings and arbitrary namespaces are rejected with `404`.
