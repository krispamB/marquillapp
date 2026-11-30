import { changelog, Eyebrow, H2, LEDE, SECTION, type Shipment } from './data';

/** Same-day releases share one date row. */
function groupByDay(entries: Shipment[]) {
  const groups: { date: string; isoDate: string; items: Shipment[] }[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last && last.isoDate === entry.isoDate) last.items.push(entry);
    else groups.push({ date: entry.date, isoDate: entry.isoDate, items: [entry] });
  }
  return groups;
}

function ReleaseRow({ group }: { group: ReturnType<typeof groupByDay>[number] }) {
  return (
    <li className="grid gap-3 border-t border-line py-5 sm:grid-cols-[200px_1fr] sm:gap-8 sm:py-7">
      <time dateTime={group.isoDate} className="ff-mono pt-[3px] text-[12.5px] text-ink-500">
        {group.date}
      </time>
      <div className="flex max-w-[680px] flex-col gap-4">
        {group.items.map((entry) => (
          <div key={entry.title}>
            <h3 className="text-[16.5px] font-semibold leading-[1.3] tracking-[-0.01em] text-ink-900">{entry.title}</h3>
            <p className="mt-1 text-[15px] leading-[1.55] text-ink-500">{entry.body}</p>
          </div>
        ))}
      </div>
    </li>
  );
}

export default function Changelog() {
  const [newest, ...earlier] = groupByDay(changelog);
  return (
    <section id="changelog" className={SECTION}>
      <div className="mx-auto max-w-[1100px]">
        <Eyebrow>_ changelog</Eyebrow>
        <h2 className={`mt-4 ${H2}`}>What&apos;s shipped.</h2>
        <p className={`mt-4 max-w-[480px] ${LEDE}`}>The latest features that are live in the app, newest first.</p>
      </div>

      <div className="mx-auto mt-10 max-w-[1100px] border-b border-line lg:mt-14">
        <ol>{newest && <ReleaseRow group={newest} />}</ol>
        {earlier.length > 0 && (
          <details className="group border-t border-line">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-[15px] font-semibold text-ink-900 [&::-webkit-details-marker]:hidden">
              <span>
                Earlier releases <span className="ff-mono ml-1 text-[12.5px] font-normal text-ink-500">{earlier.reduce((n, g) => n + g.items.length, 0)}</span>
              </span>
              <span className="relative h-4 w-4 flex-none text-ink-500" aria-hidden="true">
                <span className="absolute left-0 top-1/2 h-[1.5px] w-4 -translate-y-1/2 bg-current" />
                <span className="absolute left-1/2 top-0 h-4 w-[1.5px] -translate-x-1/2 bg-current transition-transform group-open:scale-y-0" />
              </span>
            </summary>
            <ol>
              {earlier.map((group) => (
                <ReleaseRow key={group.isoDate} group={group} />
              ))}
            </ol>
          </details>
        )}
      </div>
    </section>
  );
}
