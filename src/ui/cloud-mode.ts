// Resolved at build time. A compact layout can run in either web edition.
export const cloud = typeof __WIDIXO_CLOUD__ !== 'undefined' && __WIDIXO_CLOUD__
export const localDesktop = typeof __WIDIXO_LOCAL__ !== 'undefined' && __WIDIXO_LOCAL__
