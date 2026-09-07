const CHANNEL_NAME = "feedline-bookmarks";

/**
 * Cross-tab notification that the saved list changed, so a second tab showing Saved
 * or the sidebar count does not sit on a stale answer. Guarded because
 * BroadcastChannel is absent in the test environment and in older browsers, where
 * the app simply loses the sync rather than failing.
 */
export function broadcastBookmarkChange() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.postMessage({ changedAt: Date.now() });
  channel.close();
}

export function subscribeToBookmarkChanges(onChange: () => void) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = () => onChange();
  return () => channel.close();
}
