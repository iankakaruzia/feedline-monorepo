export function retryStatusMessage(input: { inProgress: boolean }) {
  return input.inProgress
    ? "A feed refresh is already in progress."
    : "Feed retry queued. The feed will be checked in the background.";
}
