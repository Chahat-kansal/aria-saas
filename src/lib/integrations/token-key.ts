// Words only, so a page can use them. The lock itself is in token-store.ts, which runs on the server.

/** In the address of the connection page after a refused sign-in. */
export const TOKEN_KEY_MISSING = 'token_key_missing'
export const TOKEN_KEY_MISSING_TEXT =
  'Not connected. Aria has no encryption key set up, so it would have to keep this sign-in unlocked, and it will not. Nothing was saved. Ask Aria support to set the key, then connect again. Connections you already have keep working.'
/** The same fact, before anybody has tried. */
export const TOKEN_KEY_WARNING_TEXT =
  'A new service can not be connected yet. Aria has no encryption key set up, and it will not keep a sign-in unlocked. Ask Aria support to set the key. Connections you already have keep working.'
