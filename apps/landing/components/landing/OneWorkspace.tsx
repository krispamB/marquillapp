import { Eyebrow, H2, Icon, SECTION } from './data';

const OUTCOMES = [
  {
    title: 'Schedule in plain words',
    body: 'Type “next Tuesday 9am” and Mark sets the time. Fill next week in one sitting, and move posts around on the calendar.',
    paths: ['M3 4h18v18H3z', 'M16 2v4', 'M8 2v4', 'M3 10h18', 'm9 16 2 2 4-4'],
  },
  {
    title: 'Post as you, or as the company',
    body: 'Publish to your own profile or a company page you admin. Pro Writer connects five accounts, for ghostwriters with clients.',
    paths: ['M3 21h18', 'M5 21V7l8-4v18', 'M19 21V11l-6-4', 'M9 9v.01', 'M9 13v.01', 'M9 17v.01'],
  },
  {
    title: 'Drafts you decide on',
    body: 'Nothing goes out until you schedule it. Read the draft, ask Mark for changes, or throw it away.',
    paths: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'],
  },
];

const WEEK = [
  { day: 'Mon', date: '19', post: null },
  { day: 'Tue', date: '20', post: { kind: 'Document', time: '9:00', tone: 'accent' } },
  { day: 'Wed', date: '21', post: null },
  { day: 'Thu', date: '22', post: { kind: 'Poll', time: '12:30', tone: 'muted' } },
  { day: 'Fri', date: '23', post: { kind: 'Post', time: '8:15', tone: 'muted' } },
] as const;

function ScheduleMock() {
  return (
    <div
      role="img"
      aria-label="Scheduling example: the phrase next Tuesday 9am becomes Tuesday at 9:00 AM, posting to a company page, shown on a week calendar with a document, a poll, and a post."
      className="overflow-hidden rounded-[18px] border border-line bg-surface shadow-lg"
    >
      <div className="border-b border-line-faint p-4 sm:p-5">
        <div className="ff-mono text-[12px] text-ink-500">When</div>
        <div className="mt-1.5 flex items-center gap-2 rounded-[10px] border border-accent-line bg-accent-tint px-3 py-2.5">
          <span className="text-[14px] text-ink-900">next Tuesday 9am</span>
          <span className="ml-auto inline-flex flex-none items-center gap-1 rounded-full bg-accent px-2.5 py-[3px] text-[12px] font-semibold text-on-accent">
            Tue · 9:00 AM
          </span>
        </div>

        <div className="ff-mono mt-4 text-[12px] text-ink-500">Post as</div>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          <div className="flex items-center gap-2 rounded-[10px] border border-line px-3 py-2">
            <span className="h-6 w-6 flex-none rounded-full bg-gradient-to-br from-accent to-ink-700" />
            <span className="truncate text-[13px] text-ink-700">Your profile</span>
          </div>
          <div className="flex items-center gap-2 rounded-[10px] border-[1.5px] border-accent px-3 py-2">
            <span className="inline-flex h-6 w-6 flex-none items-center justify-center rounded-[6px] bg-ink-900 text-[10px] font-bold text-surface">
              Co
            </span>
            <span className="truncate text-[13px] font-semibold text-ink-900">Company page</span>
          </div>
        </div>
      </div>

      {/* Phones: an agenda of the scheduled days */}
      <ul className="flex flex-col gap-2 bg-canvas-sub p-3 sm:hidden">
        {WEEK.filter((d) => d.post).map((d) => (
          <li
            key={d.day}
            className={`flex items-center gap-3 rounded-[10px] px-3 py-2.5 ${
              d.post!.tone === 'accent' ? 'bg-accent text-on-accent' : 'border border-line bg-surface text-ink-700'
            }`}
          >
            <span className="w-14 text-[13px] font-semibold">{d.day} {d.date}</span>
            <span className="flex-1 text-[14px] font-medium">{d.post!.kind}</span>
            <span className="ff-mono text-[12px] opacity-80">{d.post!.time}</span>
          </li>
        ))}
      </ul>

      <div className="hidden grid-cols-5 gap-2 bg-canvas-sub p-4 sm:grid">
        {WEEK.map((d) => (
          <div key={d.day} className="flex min-h-[120px] flex-col rounded-[10px] border border-line bg-surface p-2">
            <div className="flex items-baseline justify-between">
              <span className="text-[12px] font-medium text-ink-500">{d.day}</span>
              <span className="ff-mono text-[12px] text-ink-500">{d.date}</span>
            </div>
            {d.post && (
              <div
                className={`mt-auto rounded-[7px] px-1.5 py-1.5 ${
                  d.post.tone === 'accent' ? 'bg-accent text-on-accent' : 'border border-line bg-surface-2 text-ink-700'
                }`}
              >
                <div className="truncate text-[12px] font-semibold">{d.post.kind}</div>
                <div className="ff-mono text-[11px] opacity-80">{d.post.time}</div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OneWorkspace() {
  return (
    <section id="one-workspace" className={SECTION}>
      <div className="mx-auto max-w-[1100px]">
        <Eyebrow>_ one workspace</Eyebrow>
        <h2 className={`mt-4 max-w-[760px] ${H2}`}>From prompt to published in one place.</h2>
      </div>
      <div className="mx-auto mt-8 grid max-w-[1100px] items-center gap-10 lg:mt-14 lg:grid-cols-2 lg:gap-16">
        <div className="order-last lg:order-none">
          <ul className="flex flex-col gap-5 lg:gap-7">
            {OUTCOMES.map((o) => (
              <li key={o.title} className="flex items-start gap-4">
                <span className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-[10px] border border-accent-line bg-accent-soft text-accent" aria-hidden="true">
                  <Icon paths={o.paths} size={18} />
                </span>
                <div>
                  <h3 className="text-[16.5px] font-semibold tracking-[-0.01em] text-ink-900">{o.title}</h3>
                  <p className="mt-1 text-[15px] leading-[1.5] text-ink-500">{o.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <ScheduleMock />
      </div>
    </section>
  );
}
