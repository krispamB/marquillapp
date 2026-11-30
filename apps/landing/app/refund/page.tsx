import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Refund Policy',
  description:
    'Refund Policy for Marquill: the 14-day money-back guarantee, billing mistakes, and how to request a refund.',
  alternates: {
    canonical: 'https://marquill.com/refund',
  },
};

export default function RefundPolicyPage() {
  return (
    <article className="min-h-screen bg-canvas">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-16">
        <h1 className="text-4xl font-bold text-text-primary mb-4">Refund Policy</h1>
        <p className="text-sm text-text-secondary mb-12">Last Updated: 30 November 2026</p>

        <div className="prose prose-lg max-w-none">

          <section className="mb-12" aria-labelledby="overview-heading">
            <h2 id="overview-heading" className="text-2xl font-semibold text-text-primary mb-4">1. Overview</h2>
            <p className="text-text-secondary leading-relaxed">
              If Marquill isn&apos;t right for you, you can get your money back. Your first paid subscription comes with a <strong>14-day money-back guarantee</strong>, and we always refund charges we made by mistake.
            </p>
          </section>

          <section className="mb-12" aria-labelledby="eligibility-heading">
            <h2 id="eligibility-heading" className="text-2xl font-semibold text-text-primary mb-4">2. The 14-day money-back guarantee</h2>
            <p className="text-text-secondary leading-relaxed mb-4">
              You get a full refund when all of the following are true:
            </p>
            <ul className="list-disc pl-6 mb-4 text-text-secondary space-y-2">
              <li>You ask within 14 days of the first charge for your first paid subscription.</li>
              <li>You have used less than 20% of your current plan&apos;s monthly AI credits.</li>
              <li>You haven&apos;t had a money-back refund before. The guarantee applies once per customer, whether on the same account, email address, or payment card.</li>
              <li>Your account has not been suspended or terminated for violating our Terms of Service.</li>
            </ul>
            <p className="text-text-secondary leading-relaxed">
              The refund covers every charge in those 14 days, including what you paid to upgrade. If you upgraded, the 20% is measured against the plan you are on when you ask.
            </p>
          </section>

          <section className="mb-12" aria-labelledby="mistakes-heading">
            <h2 id="mistakes-heading" className="text-2xl font-semibold text-text-primary mb-4">3. Billing mistakes</h2>
            <p className="text-text-secondary leading-relaxed">
              If we charged you twice, charged you after you canceled, or charged you for a plan you didn&apos;t choose, we refund that charge in full. The 14-day window and the credit limit don&apos;t apply, and it doesn&apos;t count as your money-back refund.
            </p>
          </section>

          <section className="mb-12" aria-labelledby="how-to-heading">
            <h2 id="how-to-heading" className="text-2xl font-semibold text-text-primary mb-4">4. How to request a refund</h2>
            <p className="text-text-secondary leading-relaxed mb-4">
              Send an email to <strong>hello@marquill.com</strong> with the subject line <strong>&quot;Refund Request&quot;</strong>. Please include:
            </p>
            <ul className="list-disc pl-6 mb-4 text-text-secondary space-y-2">
              <li>The email address associated with your Marquill account.</li>
              <li>The date of the charge you are requesting a refund for.</li>
              <li>A brief reason for your request (optional, but it helps us improve Marquill).</li>
            </ul>
          </section>

          <section className="mb-12" aria-labelledby="processing-heading">
            <h2 id="processing-heading" className="text-2xl font-semibold text-text-primary mb-4">5. What happens next</h2>
            <p className="text-text-secondary leading-relaxed mb-4">
              Our payment provider, Paddle, issues the refund to your original payment method. It usually arrives within <strong>5–10 business days</strong> of approval, and you will get a confirmation email.
            </p>
            <p className="text-text-secondary leading-relaxed">
              A money-back refund ends your subscription right away, and your account moves to the Free plan. Nothing you made is deleted. If you are over the Free plan&apos;s storage, you can still open, download, publish, and delete your documents.
            </p>
          </section>

          <section className="mb-12" aria-labelledby="non-refundable-heading">
            <h2 id="non-refundable-heading" className="text-2xl font-semibold text-text-primary mb-4">6. What we don&apos;t refund</h2>
            <ul className="list-disc pl-6 mb-4 text-text-secondary space-y-2">
              <li>Renewal charges, and any charge after the first 14 days of your first subscription.</li>
              <li>A subscription that has used 20% or more of its plan&apos;s monthly AI credits.</li>
              <li>The rest of a month after you cancel or downgrade. You keep your plan until the end of the month you paid for.</li>
              <li>Accounts suspended or terminated for Terms of Service violations.</li>
            </ul>
            <p className="text-text-secondary leading-relaxed">
              Outside these rules, we may still issue a refund at our discretion.
            </p>
          </section>

          <section className="mb-12" aria-labelledby="refund-contact-heading">
            <h2 id="refund-contact-heading" className="text-2xl font-semibold text-text-primary mb-4">7. Contact</h2>
            <p className="text-text-secondary leading-relaxed mb-4">
              Questions about our refund policy? We&apos;re happy to help.
            </p>
            <div className="bg-canvas-sub border border-line p-6 rounded-xl mt-4">
              <p className="text-text-secondary">
                <strong className="text-text-primary">Email:</strong> hello@marquill.com
              </p>
            </div>
          </section>

        </div>
      </div>
    </article>
  );
}
