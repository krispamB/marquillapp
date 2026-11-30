import { designSystems, Eyebrow, H2, Icon, LEDE, SECTION } from './data';
import DesignSystemPreview, { Swatch } from './DesignSystemPreview';

/** A sketch of the in-app swatch menu with one Design System hovered. */
function SwatchMenuMock() {
  return (
    <div
      role="img"
      aria-label="The swatch menu: six Design System swatches in a row, with Overprint hovered and a preview of it open above."
      className="relative ml-auto hidden w-full max-w-[420px] pt-[236px] lg:block"
    >
      <div className="absolute left-1/2 top-0 w-[164px] -translate-x-[14%] overflow-hidden rounded-[12px] border border-line bg-surface p-2 shadow-pop" aria-hidden="true">
        <DesignSystemPreview id="overprint" className="rounded-[6px]" />
        <div className="mt-2 px-0.5 text-[12.5px] font-semibold text-ink-900">Overprint</div>
      </div>
      <div className="flex items-center justify-between gap-2 rounded-full border border-line-strong bg-surface px-3.5 py-3 shadow-md" aria-hidden="true">
        <span className="ff-mono pl-1 text-[12px] text-ink-500">Design</span>
        <div className="flex items-center gap-2">
          {designSystems.map((ds) => (
            <span
              key={ds.id}
              className={`rounded-full p-[2px] ${ds.id === 'overprint' ? 'ring-2 ring-accent' : ds.id === 'broadside' ? 'ring-1 ring-ink-300' : ''}`}
            >
              <Swatch id={ds.id} size={26} />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function DesignSystems() {
  return (
    <section id="design-systems" className={SECTION}>
      <div className="mx-auto grid max-w-[1100px] items-end gap-10 lg:grid-cols-[1.25fr_1fr]">
        <div>
          <Eyebrow>_ design systems</Eyebrow>
          <h2 className={`mt-4 ${H2}`}>Six Design Systems. Carousels that stand out in the feed.</h2>
          <p className={`mt-4 max-w-[540px] ${LEDE}`}>
            A Design System sets the type, colour, and layout of a document. Pick one for each
            document, and switch to another when you ask Mark to refine.
          </p>
        </div>
        <SwatchMenuMock />
      </div>

      <ul className="mx-auto mt-10 grid max-w-[1100px] grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-4 md:grid-cols-3 lg:mt-14 lg:gap-x-5 lg:gap-y-10">
        {designSystems.map((ds) => (
          <li key={ds.id}>
            <div className="overflow-hidden rounded-[14px] border border-line bg-surface p-1.5 shadow-sm sm:p-2">
              <DesignSystemPreview id={ds.id} className="rounded-[9px] ring-1 ring-line" />
            </div>
            <div className="mt-3 flex items-center gap-2 px-0.5">
              <Swatch id={ds.id} size={14} />
              <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900 sm:text-[16px]">{ds.name}</h3>
              <span className="ff-mono ml-auto hidden text-[12px] text-ink-500 sm:inline">{ds.mood}</span>
            </div>
            <p className="mt-1 px-0.5 text-[13px] leading-[1.45] text-ink-500 sm:text-[14px]">{ds.body}</p>
          </li>
        ))}
      </ul>

      <div className="mx-auto mt-12 grid max-w-[1100px] gap-7 border-t border-line pt-8 sm:grid-cols-2 sm:gap-10 lg:mt-16">
        <div className="flex gap-4">
          <span className="mt-0.5 text-accent"><Icon paths={['M12 8v4l3 3', 'M3.05 11a9 9 0 1 1 .5 4', 'M3 4v7h7']} size={18} /></span>
          <div>
          <h3 className="text-[16px] font-semibold text-ink-900">Every refinement is a new version</h3>
          <p className="mt-1 text-[15px] leading-[1.5] text-ink-500">
            Ask for a change and Mark saves it as a new version. The old ones stay, and you can pin any
            finished version to your post.
          </p>
          </div>
        </div>
        <div className="flex gap-4">
          <span className="mt-0.5 text-accent"><Icon paths={['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z', 'm9 12 2 2 4-4']} size={18} /></span>
          <div>
          <h3 className="text-[16px] font-semibold text-ink-900">Checked before you see it</h3>
          <p className="mt-1 text-[15px] leading-[1.5] text-ink-500">
            Marquill checks each document for rendering problems and has Mark repair them before the
            document reaches you.
          </p>
          </div>
        </div>
      </div>
    </section>
  );
}
