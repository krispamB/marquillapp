import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { isSeriesEnabled } from "../lib/flags";

export default function SeriesLayout({ children }: { children: ReactNode }) {
  if (!isSeriesEnabled()) notFound();
  return children;
}
