export function optimisticallyAssignCategory<
  T extends { id: string; categoryId: string | null },
>(subscriptions: T[], subscriptionId: string, categoryId: string | null) {
  return subscriptions.map((subscription) =>
    subscription.id === subscriptionId
      ? { ...subscription, categoryId }
      : subscription,
  );
}

export function optimisticallyUpdateSubscription<
  T extends {
    id: string;
    categoryId: string | null;
    customTitle: string | null;
  },
>(
  subscriptions: T[],
  subscriptionId: string,
  customTitle: string | null,
  categoryId?: string | null,
) {
  return subscriptions.map((subscription) =>
    subscription.id === subscriptionId
      ? {
          ...subscription,
          customTitle,
          ...(categoryId === undefined ? {} : { categoryId }),
        }
      : subscription,
  );
}

export function optimisticallyRemoveSubscription<T extends { id: string }>(
  subscriptions: T[],
  subscriptionId: string,
) {
  return subscriptions.filter(
    (subscription) => subscription.id !== subscriptionId,
  );
}
