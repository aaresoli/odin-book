import { Fragment, memo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { MAX_HASHTAG_LENGTH } from "@shared/schemas/common";
import { cn } from "../../../shared/lib/cn";

/**
 * Post text with linked #hashtags, @mentions and URLs (UX-19, UX-20).
 *
 * The hashtag and mention rules mirror `HASHTAG_PATTERN` / `MENTION_PATTERN` in
 * `shared/schemas/common.ts` (and the DB trigger), so a link exists exactly when the server indexes
 * the tag or notifies the mention. Trailing punctuation never becomes part of a link. URLs open in
 * a new tab with `rel="noopener noreferrer nofollow ugc"` and are shortened for display.
 */

// 1: url · 2+3: hashtag prefix + tag · 4+5: mention prefix + handle
const TOKEN =
  /(https?:\/\/[^\s<>"]+[^\s<>".,:;'!?)\]])|(^|[^A-Za-z0-9_&/])#([A-Za-z0-9_]+)|(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{2,15})(?![A-Za-z0-9_])/g;

const displayUrl = (href: string): string => {
  try {
    const url = new URL(href);
    const text = `${url.hostname.replace(/^www\./, "")}${url.pathname === "/" ? "" : url.pathname}${url.search}`;
    return text.length > 30 ? `${text.slice(0, 29)}…` : text;
  } catch {
    return href;
  }
};

const isSafeUrl = (href: string): boolean => {
  try {
    const url = new URL(href);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

export const tokenize = (text: string): ReactNode[] => {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  const pushText = (value: string) => {
    if (value) nodes.push(<Fragment key={key++}>{value}</Fragment>);
  };

  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    const [whole, url, tagPrefix, tag, mentionPrefix, handle] = match;

    if (url) {
      if (!isSafeUrl(url)) continue;
      pushText(text.slice(last, index));
      nodes.push(
        <a
          key={key++}
          href={url}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          className="link-inline break-all"
          title={url}
        >
          {displayUrl(url)}
        </a>,
      );
      last = index + whole.length;
      continue;
    }

    if (tag !== undefined) {
      if (tag.length > MAX_HASHTAG_LENGTH || !/[A-Za-z]/.test(tag)) continue;
      pushText(text.slice(last, index) + tagPrefix);
      nodes.push(
        <Link key={key++} to={`/tag/${encodeURIComponent(tag.toLowerCase())}`} className="link-inline">
          #{tag}
        </Link>,
      );
      last = index + whole.length;
      continue;
    }

    if (handle !== undefined) {
      pushText(text.slice(last, index) + mentionPrefix);
      nodes.push(
        <Link key={key++} to={`/${handle}`} className="link-inline">
          @{handle}
        </Link>,
      );
      last = index + whole.length;
    }
  }
  pushText(text.slice(last));
  return nodes;
};

interface RichTextProps {
  text: string;
  className?: string;
  /** Plain text without links (e.g. inside a quote card that is itself a link target). */
  plain?: boolean;
}

const RichText = ({ text, className, plain = false }: RichTextProps) => (
  <p className={cn("whitespace-pre-wrap break-words", className)}>{plain ? text : tokenize(text)}</p>
);

export default memo(RichText);
