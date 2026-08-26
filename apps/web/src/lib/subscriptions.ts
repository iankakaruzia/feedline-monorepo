export function optimisticallyAssignCategory<
  T extends { id: string; categoryId: string | null },
>(subscriptions: T[], subscriptionId: string, categoryId: string | null) {
  return subscriptions.map((subscription) =>
    subscription.id === subscriptionId
      ? { ...subscription, categoryId }
      : subscription,
  );
}
