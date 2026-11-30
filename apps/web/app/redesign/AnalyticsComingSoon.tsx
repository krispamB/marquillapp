import MarquillMark from "../../components/brand/MarquillMark";

/**
 * Stands in for LinkedIn analytics on a connected account's Dashboard until
 * the analytics work (krispamB/marquillapp#278) ships. It fetches nothing.
 */
export default function AnalyticsComingSoon() {
  return (
    <section className="mq-card mq-analytics-soon" aria-labelledby="mq-analytics-soon-title">
      <div>
        <div className="mq-analytics-soon-meta">
          <MarquillMark size={20} theme="auto" title="" />
          <span className="mq-label">Analytics</span>
          <span className="mq-tag">Coming soon</span>
        </div>
        <h2 id="mq-analytics-soon-title">LinkedIn post analytics are on the way</h2>
        <p>See how this account&apos;s LinkedIn posts perform, right here beside the posts you write with Mark.</p>
      </div>
    </section>
  );
}
