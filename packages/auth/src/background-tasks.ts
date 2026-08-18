export function handleBackgroundTask(promise: Promise<unknown>) {
  void promise.catch(() => {
    console.error("Better Auth background task failed");
  });
}
