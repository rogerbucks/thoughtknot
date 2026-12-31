// Which workspace a request of the web app is for (#3553, docs/design/workspaces.md, "The wall"). The code in the address
// picks the bundle of that workspace (space-bundles.mjs). Off unless createStudioServer is given `spaces`.
import crypto from 'node:crypto';
import { Refusal } from './schema.mjs';
import { assertNoResearch, isPrivateOnly } from './space-private-only.mjs';

/** What belongs to a workspace, so it needs a code in its address. web/space-address.js has the same rule. */
export const SPACE_ROUTE =
  /^\/api\/(?:events$|core\/|zones\/|thoughtknot\/|sqlcipher\/|host\/(?:confirms|vault|import|setup)(?:\/|$))/;

/** What belongs to the whole app, so it has no code. Anything else is refused, also what is added later and not named here. */
const APP_ROUTE =
  /^\/api\/(?:status$|ai\/|host\/(?:check|language|settings|problems|passkeys|external-tokens|spaces|assistants)(?:\/|$))/;

/** What works in a new workspace so far. Files and lists follow in later steps. */
const NEW_SPACE_ROUTE =
  /^\/api\/(?:status$|events$|core\/research\/(?!(?:files|loads)(?:\/|$))|zones\/research\/(?:watchers(?:\/.+)?|search|rebuild-index|references\/(?:capture|cite)|collections\/.+)$|thoughtknot\/rpc$|host\/confirms(?:\/|$))/;

/** And in one that also holds private notes. No tool reaches them, as in the first workspace. */
const NEW_SPACE_PRIVATE_ROUTE =
  /^\/api\/(?:core\/private\/(?!(?:files|loads)(?:\/|$))|zones\/private\/(?:watchers(?:\/.+)?|search|rebuild-index|references\/(?:capture|cite)|collections\/.+)$|host\/vault\/(?:init|unlock|recover|lock|saved)$)/;

/** The two pages, and the other ways to write their addresses. */
const PAGES = Object.freeze({ '/': '/', '/index.html': '/', '/app': '/app', '/app/': '/app' });

/**
 * Takes /s/CODE off the address and returns the code, or null when there is none. A page without a code is the first
 * workspace's, because every link from before was made there, so the browser is sent on.
 */
export function readSpaceAddress(spaces, { method, url, res }) {
  const found = /^\/s\/([^/]*)(\/.*)?$/.exec(url.pathname);
  if (found) url.pathname = found[2] ?? '/';
  const isPage = Object.hasOwn(PAGES, url.pathname);
  if (isPage) url.pathname = PAGES[url.pathname];
  if (found) {
    if (!isPage && !url.pathname.startsWith('/api/')) throw new Refusal('not_found', 'Not found.');
    return { code: found[1] };
  }
  if (isPage && method === 'GET' && spaces.firstCode) {
    const location = `/s/${spaces.firstCode}${url.pathname}${url.search}`;
    res.writeHead(302, { location, 'cache-control': 'no-store' });
    res.end();
  }
  return null;
}

/** The page's token for one workspace. It is refused in every other one, so a mistake can't cross the wall. */
export function csrfFor(sess, code) {
  return code ? crypto.createHmac('sha256', sess.csrf).update(`space:${code}`).digest('hex') : sess.csrf;
}

/**
 * Finds the workspace of a signed-in request and runs `route` with its parts. `space` is the answer of readSpaceAddress.
 * A request for notes that names no workspace is refused, so that an old page can't save in the wrong one.
 */
export async function routeInSpace(ctx, space, route) {
  const { spaces, pathname } = ctx;
  if (!space) {
    if (spaces.fault && SPACE_ROUTE.test(pathname)) throw spaces.fault;
    if (SPACE_ROUTE.test(pathname)) throw new Refusal('reload', 'Load this page again to go on.');
    if (!APP_ROUTE.test(pathname)) throw new Refusal('not_found', 'Unknown API route.');
    return route(ctx);
  }
  const { code } = space;
  if (pathname !== '/api/status' && !SPACE_ROUTE.test(pathname)) throw new Refusal('not_found', 'Unknown API route.');
  const answer = async (parts, entry) => {
    const isFirst = code === spaces.firstCode;
    const isBuilt =
      NEW_SPACE_ROUTE.test(pathname) || (entry.holds.includes('private') && NEW_SPACE_PRIVATE_ROUTE.test(pathname));
    if (!isFirst && !isBuilt) {
      throw new Refusal('unavailable', 'This does not work in a new workspace yet.');
    }
    assertNoResearch(entry, ctx);
    if (await spaces.saveFirst.hears(ctx, parts)) return undefined;
    await spaces.saveFirst.before(ctx, parts);
    return route({
      ...ctx,
      ...parts,
      spaces: null,
      space: { isFirst, isPrivateOnly: isPrivateOnly(entry) },
      signIn: ctx.sess,
      sess: { ...ctx.sess, csrf: csrfFor(ctx.sess, code) },
    });
  };
  return spaces.run(code, answer, { mayUpdate: true });
}
