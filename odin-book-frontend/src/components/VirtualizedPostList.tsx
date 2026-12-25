import { type ReactNode } from "react";
import { Virtuoso } from "react-virtuoso";
import Spinner from "./Spinner";

interface VirtualizedPostListProps<T> {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  fetchNextPage: () => void;
  endText?: string;
  emptyText?: ReactNode;
}

const Footer = ({
  hasNextPage,
  isFetchingNextPage,
  endText,
}: {
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  endText?: string;
}) => {
  if (isFetchingNextPage) {
    return (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    );
  }
  if (!hasNextPage && endText) {
    return <div className="py-6 text-center text-gray-secondary">{endText}</div>;
  }
  return null;
};

export default function VirtualizedPostList<T>({
  items,
  renderItem,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  endText,
  emptyText,
}: VirtualizedPostListProps<T>) {
  if (!items.length && !isFetchingNextPage) {
    return (
      <div className="py-10 text-center text-gray-secondary">{emptyText}</div>
    );
  }

  return (
    <Virtuoso
      useWindowScroll
      data={items}
      overscan={400}
      endReached={() => {
        if (hasNextPage && !isFetchingNextPage) {
          fetchNextPage();
        }
      }}
      itemContent={(index, item) => renderItem(item, index)}
      components={{
        Footer: () => (
          <Footer
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            endText={endText}
          />
        ),
      }}
    />
  );
}
