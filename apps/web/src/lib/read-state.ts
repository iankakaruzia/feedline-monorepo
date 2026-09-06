type ReadStatePage = {
  items: Array<{ id: string; isRead: boolean }>;
  unreadCount: number;
};

export type ReadStateData<
  T extends ReadStatePage = ReadStatePage,
  P = unknown,
> = {
  pages: T[];
  pageParams: P[];
};

export function updateReadStateData<T extends ReadStatePage, P>(
  data: ReadStateData<T, P>,
  itemId: string,
  isRead: boolean,
): ReadStateData<T, P> {
  let previousState: boolean | undefined;
  const pages = data.pages.map((page) => {
    const items = page.items.map((item) => {
      if (item.id !== itemId) return item;
      previousState ??= item.isRead;
      return { ...item, isRead };
    });
    return { ...page, items } as T;
  });

  if (previousState === undefined || previousState === isRead) return data;

  const unreadDelta = isRead ? -1 : 1;
  const [firstPage, ...restPages] = pages;
  return {
    pages: firstPage
      ? [
          { ...firstPage, unreadCount: firstPage.unreadCount + unreadDelta },
          ...restPages,
        ]
      : pages,
    pageParams: data.pageParams,
  };
}

export function recordIndividualReadSuccessIntent(
  isRead: boolean,
  record: () => void,
): void {
  if (isRead) {
    record();
  }
}
