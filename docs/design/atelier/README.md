# Atelier SDK — VPNShop

This branch connects the approved private Atelier SDK 1.0.0. It does not migrate
the existing UI, change the color system, or modify the protected MZT artwork.

- Origin: https://github.com/skrskr7799-design/atelier-icons/releases/tag/sdk-v1.0.0
- Package: `vendor/atelier/atelier-icons-1.0.0.tgz` (121844 bytes).
- SHA-256: `be966be45e051d21899ff2c6e5ed8b2fa0259f7901717320ec56fb9f5458de5f`.
- License: proprietary / all rights reserved. Both repositories must stay private.

## Usage

Use named components through the dedicated public workspace subpath in both apps:

```tsx
import { DashboardIcon, FingerprintIcon } from "@vpn/ui/atelier";

<DashboardIcon size={20} weight="regular" />
<FingerprintIcon size={20} />
```

Inside `packages/ui`, direct imports from `@atelier/icons/react` are also supported.
The dependency belongs to `@vpn/ui`; do not rely on pnpm hoisting to import
`@atelier/icons/react` directly from apps without declaring a dependency.
The separate re-export is not part of the existing UI root entry point.
Do not import the full dynamic registry for ordinary icon migration.
Use CSS color/currentColor; regular is the default weight. Keep text labels
and existing semantic states. Use FingerprintIcon for explicitly named passkeys,
not for every credential. Preserve original TV, unlink and login glyphs where no
approved exact replacement exists, and preserve MZT labyrinth, chronograph,
brand assets, platform compositions, actual QR codes and functional graphics.
The approved MZT Icon Master 1.0 is the separate migration specification;
its snapshot must be reconciled against the current branch before migration.

## Build and upgrade

Verify `(cd vendor/atelier && sha256sum -c SHA256SUMS)`.
Run `pnpm install --frozen-lockfile` from the workspace root. The package is
a normal local file dependency: no Atelier token or registry login is needed.
The frontend Docker dependency stage copies the archive and verifies its hash.
Server and frontend install separate sets of workspace manifests with the same
lockfile. The API and migrator stages do not copy the archive.
Only compiled frontend assets enter the nginx runtime images.

For a new SDK version, download the approved release archive privately, verify
its SHA-256, replace the file and checksum, update the pinned file reference,
Dockerfile and .dockerignore, regenerate pnpm-lock.yaml with the pinned pnpm
version, and run source and deployment acceptance. Do not publish the vendor
archive as a public release asset or public image layer.

## Approved design documentation

The original, approved MZT Icon Master 1.0 documents are preserved verbatim:

- [Machine-readable mapping (204 decisions)](MZT-Icon-Master-1.0.json)
- [Full mapping and migration rules](MZT-Icon-Master-1.0.md)
- [HTML review catalog](MZT-Icon-Master-1.0.html)

These are historical design-approval artifacts for VPNShop snapshot `8099350`.
Their status fields describe the state at the time of approval, not the
subsequent SDK installation. Atelier SDK 1.0.0 has now been connected on
`work/atelier-integration`; icon migration itself has not been performed.
Before replacing any icon, reconcile its approved context with the current
source. Use actual SDK geometry, retain protected artwork, and do not interpret
a reserved decision as a requirement to introduce a new icon.

## VPNShop production Regular-only build (candidate)

The current design uses Regular exclusively. Production Vite builds specialize the pinned SDK 1.0.0 generated family modules with an application-local pre-transform in `packages/ui/src/atelier-build.mjs`. The original tarball, exports, engine and Regular property text are unchanged. Non-Regular variant data is omitted before tree shaking. This is a deliberate application build policy, not a change to Atelier Core or a general SDK feature. The build checks the known generated module shape, rejects explicit non-Regular JSX weights, optical variants and dynamic registry imports, and fails if no SDK modules match. The lexical/AST source check does not prove all possible spread/dynamic props are Regular; do not introduce them for variant selection. Review this transform when changing SDK version or design weight policy. Dev and unit tests retain the original full SDK. Production-browser/size and Docker evidence are required before release.
