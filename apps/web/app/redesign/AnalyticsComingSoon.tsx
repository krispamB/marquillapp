import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import MarquillMark from "../../components/brand/MarquillMark";

/**
 * Fills a connected account's Dashboard until LinkedIn analytics
 * (krispamB/marquillapp#278) ship. It fetches nothing.
 */
export default function AnalyticsComingSoon() {
  return (
    <section className="mq-analytics-soon" aria-labelledby="mq-analytics-soon-title">
      <MarquillMark size={48} theme="auto" title="" />
      <span className="mq-tag">Coming soon</span>
      <h1 id="mq-analytics-soon-title">LinkedIn analytics are on the way</h1>
      <p>Soon you&apos;ll see how this account&apos;s posts perform on LinkedIn, right here in Marquill.</p>
      <Link href="/artifacts/new?type=POST" className="mq-primary-button">
        Write a post <ArrowUpRight size={15} />
      </Link>
    </section>
  );
}
