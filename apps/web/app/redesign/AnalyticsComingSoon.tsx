import MarquillMark from "../../components/brand/MarquillMark";

/**
 * Stands in for LinkedIn analytics on a connected account's Dashboard until
 * the analytics work (krispamB/marquillapp#278) ships. It fetches nothing.
 */
export default function AnalyticsComingSoon() {
  return (
    <section className="mq-card mq-analytics-soon" aria-labelledby="mq-analytics-soon-title">
      <div className="mq-analytics-soon-copy">
        <div className="mq-analytics-soon-meta">
          <MarquillMark size={20} theme="auto" title="" />
          <span className="mq-label">Analytics</span>
          <span className="mq-tag">Coming soon</span>
        </div>
        <h2 id="mq-analytics-soon-title">LinkedIn analytics are on the way</h2>
        <p>
          Impressions, engagement, and who&apos;s reading, for every post this account publishes.
          It stays switched off until the numbers are right.
        </p>
      </div>
      <svg className="mq-analytics-soon-chart" viewBox="0 0 240 88" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path className="mq-analytics-soon-grid" d="M0 22H240M0 44H240M0 66H240" />
        <path
          className="mq-analytics-soon-area"
          d="M0 70 C24 66 36 58 60 60 S100 44 120 46 S160 30 180 32 S220 16 240 14 V88 H0 Z"
        />
        <path
          className="mq-analytics-soon-line"
          d="M0 70 C24 66 36 58 60 60 S100 44 120 46 S160 30 180 32 S220 16 240 14"
        />
      </svg>
    </section>
  );
}
