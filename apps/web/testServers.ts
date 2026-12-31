// The servers of the test builds, and what those builds have over the players': the Android and Windows test apps
// (scripts/appBuild.ts) and the hosted test site's game (vite.config.ts, mode "test").
export const TEST_STORE = 'https://maps-test.frank-orellana.com', TEST_API = 'https://api-test.frank-orellana.com';
/** The hosted test site (pnpm test-site deploy-web). The test API lets it in by itself (pnpm test-site deploy-api). */
export const TEST_SITE = 'https://f-light-test.frank-orellana.com';
/** Developer features (devFeatures.ts): what the Test store has is all shown, released to players or not; and flights are recorded, for bug reports. */
export const TEST_FEATURES = 'drafts,flight-log';
/** Accounts are off in the test builds for now (Frank, 2026-12-31): no Account settings, and nothing about them is asked of the server. */
export const TEST_ACCOUNTS = false;
