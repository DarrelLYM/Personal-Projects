export async function isSupported() { return true; }
export function getMessaging() { return {}; }
export function onMessage(m, cb) { window.__onMessage = cb; return () => {}; }
export async function getToken(m, opts) { window.__tokenOpts = { vapid: opts.vapidKey, sw: !!opts.serviceWorkerRegistration }; return "tok-device-1"; }
