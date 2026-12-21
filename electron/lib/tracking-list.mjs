// A small local list used by the tracker blocker. It is intentionally compact,
// auditable and does not fetch updates from a Dusk server.
export const TRACKER_DOMAINS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'googletagmanager.com',
  'google-analytics.com',
  'analytics.google.com',
  'adservice.google.com',
  'facebook.net',
  'connect.facebook.net',
  'pixel.facebook.com',
  'scorecardresearch.com',
  'quantserve.com',
  'criteo.com',
  'criteo.net',
  'outbrain.com',
  'taboola.com',
  'hotjar.com',
  'fullstory.com',
  'mixpanel.com',
  'segment.io',
  'segment.com',
  'amplitude.com',
  'branch.io',
  'appsflyer.com',
  'adjust.com',
  'adnxs.com',
  'adsrvr.org',
  'rubiconproject.com',
  'pubmatic.com',
  'openx.net',
  'casalemedia.com',
  'moatads.com',
  'serving-sys.com',
  'zedo.com',
  '3lift.com',
  'smartadserver.com',
  'yieldmo.com',
  'sharethrough.com',
  'tapad.com',
  'krxd.net',
  'demdex.net',
  'omtrdc.net',
  'everesttech.net',
  'bluekai.com',
  'exelator.com',
  'agkn.com',
  'mathtag.com',
  'lijit.com',
  'sovrn.com',
  'yieldlab.net',
  'indexww.com',
  'bidswitch.net',
  'tremorhub.com',
  'teads.tv',
  'spotxchange.com',
  'innovid.com',
  'undertone.com',
  'adform.net',
  'adsafeprotected.com',
];

export function isTrackerHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return TRACKER_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function isThirdParty(requestUrl, referrer) {
  try {
    const target = new URL(requestUrl);
    if (!referrer) return false;
    const ref = new URL(referrer);
    return target.hostname !== ref.hostname;
  } catch {
    return false;
  }
}
