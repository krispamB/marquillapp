"use client";

import Link from "next/link";
import type { ReactNode, RefObject } from "react";
import ActionMenu, { type ActionMenuItem } from "./ActionMenu";

/** One post in the story, published or not: its facts, its menu and its title, then whatever follows. */
export default function SeriesPassage({
  id,
  title,
  artifactId,
  facts,
  actions,
  className = "",
  passageRef,
  isTitleHidden = false,
  children,
}: {
  id?: string;
  title: string;
  /** What the title opens. Without it, the title is only text. */
  artifactId?: string;
  facts: ReactNode;
  actions: ActionMenuItem[];
  className?: string;
  passageRef?: RefObject<HTMLLIElement | null>;
  /** For a title that says nothing the facts don't: it stays for screen readers only. */
  isTitleHidden?: boolean;
  children?: ReactNode;
}) {
  return (
    <li id={id} ref={passageRef} tabIndex={passageRef ? -1 : undefined} className={`mq-series-passage ${className}`}>
      <div className="mq-series-passage-head">
        <p className="mq-series-meta">{facts}</p>
        {actions.length ? <ActionMenu label={`Actions for ${title}`} items={actions} /> : null}
      </div>
      <h2 className={isTitleHidden ? "mq-sr-only" : undefined}>{artifactId ? <Link href={`/artifacts/${encodeURIComponent(artifactId)}`}>{title}</Link> : title}</h2>
      {children}
    </li>
  );
}
