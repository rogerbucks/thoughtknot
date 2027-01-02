// Which workspace this page is on, and where its requests go (#3553). The code is in the page's own address, /s/CODE/app,
// and in every request for notes, so two open windows never mix. Without a code nothing here changes anything.
(function () {
  // The same rule as SPACE_ROUTE in src/server-spaces.mjs. A test compares them.
  const OWN =
    /^\/api\/(?:events$|core\/|zones\/|thoughtknot\/|sqlcipher\/|host\/(?:confirms|vault|import|setup)(?:\/|$))/;
  const found = /^\/s\/([a-z0-9]{12})(?:\/|$)/.exec(globalThis.location?.pathname ?? '');
  const code = found ? found[1] : '';
  const base = code ? `/s/${code}` : '';
  const isOwn = (url) => OWN.test(String(url).split('?')[0]);
  let isFirst = !code;
  let isPrivateOnly = false;
  let isOpen = false;
  // One token for this workspace, and one for what belongs to the whole app.
  const tokens = { app: '', own: '' };

  const tell = (what) => globalThis.dispatchEvent?.(new globalThis.Event(what));
  /** The screen asks for the workspaces only when somebody is signed in, so it never opens the sign-in by itself. */
  const tellSignedIn = () => tell('tk-signed-in');

  /** Takes the token out of an answer of /api/status. A new sign-in, also in another window, gives new ones. */
  function saw(status) {
    const kind = base ? 'own' : 'app';
    if (tokens[kind] !== status.csrf) tokens.app = '';
    tokens[kind] = status.csrf || '';
    if (base) isFirst = status.space?.isFirst === true;
    isPrivateOnly = status.space?.isPrivateOnly === true;
    // The shared app shows research only, and there is none here.
    if (isPrivateOnly && /\/app\/?$/.test(globalThis.location.pathname)) globalThis.location.replace(`${base}/`);
    if (status.csrf) tellSignedIn();
    // The name of this workspace may be in its private notes.
    if (isPrivateOnly && status.privateVault?.unlocked && !isOpen) tell('tk-private-opened');
    isOpen = status.privateVault?.unlocked === true;
  }

  async function askToken(kind) {
    const res = await fetch(`${kind === 'own' ? base : ''}/api/status`, { credentials: 'same-origin' });
    if (!res.ok) return '';
    const status = await res.json();
    if (kind === 'own') saw(status);
    else tokens.app = status.csrf || '';
    if (kind === 'app' && status.csrf) tellSignedIn();
    return tokens[kind];
  }

  // A page that opens sends many requests at once. They all wait for one answer, instead of each asking for its own.
  const asking = { app: null, own: null };

  async function token(url) {
    const kind = base && isOwn(url) ? 'own' : 'app';
    if (tokens[kind]) return tokens[kind];
    if (!asking[kind]) {
      const asked = askToken(kind).finally(() => {
        if (asking[kind] === asked) asking[kind] = null;
      });
      asking[kind] = asked;
    }
    return asking[kind];
  }

  globalThis.__TK_SPACE__ = Object.freeze({
    code,
    /** Known after the first answer of /api/status. */
    isFirst: () => isFirst,
    isPrivateOnly: () => isPrivateOnly,
    /** Where a request goes. What belongs to the whole app keeps its address. */
    at: (url) => (isOwn(url) || url === '/api/status' ? base : '') + url,
    token,
    saw,
    /** After signing in there is a new token for the app. After signing out there is none. */
    signedIn(csrf) {
      tokens.app = csrf || '';
      tokens.own = '';
      // An answer that is still on its way belongs to the sign-in before this one.
      asking.app = null;
      asking.own = null;
    },
    /** The address of a page. In the first workspace links stay as they always were. */
    page: (path) => (isFirst ? '' : base) + path,
    /** The name under which the browser keeps something that belongs to this workspace. */
    key: (name) => (code ? `${name}@${code}` : name),
  });
})();
