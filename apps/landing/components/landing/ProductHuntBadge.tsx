/** Product Hunt "Featured" badge. The embed image is served by Product Hunt; keep the URL as issued. */
export default function ProductHuntBadge({ className = '', imgClassName = '' }: { className?: string; imgClassName?: string }) {
  return (
    <a
      href="https://www.producthunt.com/products/marquill?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-marquill"
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex rounded-[10px] transition-opacity hover:opacity-90 ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- static export, remote SVG badge */}
      <img
        alt="Marquill - AI agent that makes your LinkedIn posts, polls, carousels | Product Hunt"
        width={250}
        height={54}
        className={imgClassName}
        src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1336064&theme=dark&t=1796029930254"
      />
    </a>
  );
}
