// Is this a Safari tab on an iPhone or iPad, where Score Keeper can be added to the Home
// Screen? iOS doesn't let a page offer that itself, so the menu shows a tip with the steps.
// navigator.standalone only exists there: true in the installed app, false in a tab. The
// other browsers on iOS name themselves (CriOS, FxiOS, ...), and a page opened inside
// another app doesn't say Safari.
export const inSafariTab = (nav) =>
  nav.standalone === false && nav.maxTouchPoints > 1 && /\bSafari\//.test(nav.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\//.test(nav.userAgent);
