/**
 * Fails the build when a blog post or changelog entry is malformed: `node dist/site/check-content.js [dir]`.
 * Runs as part of `yarn workspace server build`, so CI and the image build stop before a broken post ships.
 */
import { loadContent, CONTENT_DIR } from "./content.js";

const dir = process.argv[2] ?? CONTENT_DIR;
try {
  const c = loadContent(dir);
  console.log(`content ok: ${c.posts.length} blog post(s), ${c.changelog.length} changelog entr${c.changelog.length === 1 ? "y" : "ies"} in ${dir}`);
} catch (e) {
  console.error(`content error: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
