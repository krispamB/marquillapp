import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import type { FeatureLimitExceededError } from "../lib/types";

export default function FeatureLimitNotice({
  error,
  title,
}: {
  error: FeatureLimitExceededError;
  title?: string;
}) {
  return (
    <div className="mq-storage-gate" role="alert">
      <span className="mq-storage-gate-icon" aria-hidden="true"><LockKeyhole size={18} /></span>
      <span className="mq-storage-gate-copy">
        <strong>{title ?? (error.feature === "storage_bytes" ? "Storage full" : "Plan limit reached")}</strong>
        <span>{error.upgradeHint}</span>
      </span>
      <Link href="/billing#change-plan" className="mq-secondary-button mq-button-small">
        View upgrade options
      </Link>
    </div>
  );
}