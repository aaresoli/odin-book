import type { ElementType, ReactNode } from "react";

interface VisuallyHiddenProps {
  children: ReactNode;
  as?: ElementType;
}

/** Content for screen readers only (e.g. a page `<h1>` or extra context on an icon). */
export const VisuallyHidden = ({ children, as: Tag = "span" }: VisuallyHiddenProps) => (
  <Tag className="sr-only">{children}</Tag>
);

export default VisuallyHidden;
