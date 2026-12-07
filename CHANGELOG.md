## Version 0.1.8

Upgraded runtime to Node.js 22 and updated dependencies across `functions` (`firebase-admin` v14, `@google-cloud/firestore` v9, `@google-cloud/storage` v8, `firebase-functions` 7.4, ESLint, Vitest) and `admin-dashboard` (migrated from Remix v1 to React Router v7 + Vite + `firebase-admin` v14) to remediate all known dependency vulnerabilities. Fixed 404 responses setting `Content-Encoding: gzip` when `Accept-Encoding: gzip` is present.

## Version 0.1.7

Hardened parameterized Firestore path validation to reject non-scalar query parameters (such as arrays and objects), empty segments, and reserved `.`/`..` path segments. Invalid path parameters now return HTTP 400 instead of 500.

## Version 0.1.6

Upgraded runtime to Node.js 20, modernized dependencies, and added input validation for parameterized paths.

## Version 0.1.5

Added input validation for parameterized paths to enforce segment integrity.

## Version 0.1.4

Republish to stabilize extension.

## Version 0.1.3

Use HTTPS links in PREINSTALL.

## Version 0.1.2

Updated POSTINSTALl links to point to correct repo.

## Version 0.1.1

Updated dependencies.

## Version 0.1.0

Stable release with documentation.
