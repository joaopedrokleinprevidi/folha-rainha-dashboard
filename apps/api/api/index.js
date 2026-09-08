// Vercel serverless entrypoint.
//
// It delegates to the compiled Nest application (dist/vercel.js) instead of
// compiling TypeScript here on purpose: Vercel's bundler uses esbuild, which
// does not emit `design:paramtypes` metadata, and Nest's DI depends on it.
// `npm run vercel-build` runs tsc (via `nest build`) first, so the code this
// file requires already carries the decorator metadata.
module.exports = require('../dist/vercel.js').default;
