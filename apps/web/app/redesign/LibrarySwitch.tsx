import Link from "next/link";
import { isSeriesEnabled } from "../lib/flags";

/** The phone's way to Series: the tab bar has no room for it, so it shares the Artifacts tab. Hidden on desktop. */
export default function LibrarySwitch({ active }: { active: "artifacts" | "series" }) {
  if (!isSeriesEnabled()) return null;
  const link = (key: typeof active, label: string) => (
    <Link
      href={`/${key}`}
      className={key === active ? "is-active" : ""}
      aria-current={key === active ? "page" : undefined}
    >
      {label}
    </Link>
  );
  return (
    <nav className="mq-segmented mq-library-switch" aria-label="Library">
      {link("artifacts", "Artifacts")}
      {link("series", "Series")}
    </nav>
  );
}
