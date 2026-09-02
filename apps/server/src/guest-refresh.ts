export function createGuestRefreshScheduler(
  refresh: (feedIds: string[]) => Promise<void>,
) {
  let active: Promise<void> | null = null;

  return (feedIds: string[]) => {
    if (active) return;
    active = refresh(feedIds).finally(() => {
      active = null;
    });
  };
}
