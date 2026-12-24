# The research app inside a native app

`store-bridge.js` is the store the web views see inside the iPhone, iPad and Mac apps. The native app runs it in the
web view before the page's own script. The page is the same built page that runs inside Claude.

The script carries messages and nothing else. The native side keeps the data and checks every write. The messages are
listed in `../spec/64-native-apps.md`, under "The bridge to the web views".

## Testing

The browser scenario `../tests/nativestore.cjs` runs the whole page over the script. `../tests/native-host.js` stands
in for the native side there. It is a test double: it keeps records in memory. Of the checks it has only one: it refuses a stale save, as the
Swift core does.
