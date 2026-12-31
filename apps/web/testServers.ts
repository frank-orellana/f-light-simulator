// The servers of the test builds, and what those builds have over the players': the Android and Windows test apps
// (scripts/appBuild.ts) and the hosted test site's game (vite.config.ts, mode "test").
export const TEST_STORE = 'https://maps-test.frank-orellana.com', TEST_API = 'https://api-test.frank-orellana.com';
/** The hosted test site (pnpm web-test:deploy). The test API lets it in by itself (pnpm api-test:deploy). */
export const TEST_SITE = 'https://f-light-test.frank-orellana.com';
/** Developer features (devFeatures.ts): what the Test store has is all shown, released to players or not; and flights are recorded, for bug reports. */
export const TEST_FEATURES = 'drafts,flight-log';
