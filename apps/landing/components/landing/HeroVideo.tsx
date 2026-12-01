'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MOBILE_MENU_EVENT } from '../Header';

const DIR = '/videos';
const VIDEO = {
  phone: `${DIR}/marquill-demo-720p-h264.mp4`,
  av1: `${DIR}/marquill-demo-1080p-av1.mp4`,
  h264: `${DIR}/marquill-demo-1080p-h264.mp4`,
};
// The video fades in from a blank gradient, so the first play starts at 1 s, the frame the desktop poster shows.
// Later loops run from 0; the last frame matches the first, so the loop has no seam.
const START_AT = 1.0;
const POSTER = {
  start: `${DIR}/marquill-demo-poster-start.webp`,
  cover: `${DIR}/marquill-demo-poster-cover.webp`,
  coverPhone: `${DIR}/marquill-demo-poster-cover-720p.webp`,
};
// Phones: below Tailwind's `sm` breakpoint, or a touch screen in landscape (wider than 640px but short).
// Keep in step with the `max-sm:` and `[@media(max-height:500px)_and_(pointer:coarse)]:` classes below.
const PHONE_QUERY = '(max-width: 639.98px), (max-height: 500px) and (pointer: coarse)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
// The site header is sticky and 64px tall (+1px border); controls under it count as off screen.
const HEADER_OFFSET = 65;

type NetworkInformation = EventTarget & { saveData?: boolean; effectiveType?: string };
const connection = (): NetworkInformation | undefined =>
  (navigator as Navigator & { connection?: NetworkInformation }).connection;

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

/**
 * Data Saver on, or a 2G connection: don't start a multi-megabyte download unasked.
 * Not 3G: Chrome's estimate reports "3g" on plenty of ordinary connections.
 */
function saveDataNow(): boolean {
  const c = connection();
  return Boolean(c?.saveData) || /(^|-)2g$/.test(c?.effectiveType ?? '');
}

function useSaveData(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const c = connection();
      c?.addEventListener('change', onChange);
      return () => c?.removeEventListener('change', onChange);
    },
    saveDataNow,
    () => false,
  );
}

/** Read live, not from render state: right after hydration the hooks still hold the server values. */
function autoplayAllowedNow(): boolean {
  return !matchMedia(REDUCED_MOTION_QUERY).matches && !matchMedia(PHONE_QUERY).matches && !saveDataNow();
}

/** Phones get 720p H.264. Larger screens get AV1 only where it decodes in hardware, otherwise H.264. */
async function pickSource(): Promise<string> {
  if (matchMedia(PHONE_QUERY).matches) return VIDEO.phone;
  try {
    const info = await navigator.mediaCapabilities?.decodingInfo({
      type: 'file',
      video: { contentType: 'video/mp4; codecs="av01.0.09M.08"', width: 1920, height: 1080, bitrate: 1_300_000, framerate: 60 },
    });
    if (info?.supported && info.powerEfficient) return VIDEO.av1;
  } catch {
    // No Media Capabilities API: H.264 plays everywhere.
  }
  return VIDEO.h264;
}

/**
 * The product demo: Mark makes a five-slide carousel, then revises its cover headline.
 *
 * Larger screens: plays muted and loops while at least 20% is on screen, from a poster of its
 * opening frame. Phones, reduced motion, and Data Saver: shows the finished cover (readable at
 * phone width) and waits for a tap. The poster and play button are chosen by CSS media queries,
 * so the right ones show before hydration. Encoding notes: docs/demo-video.md.
 */
export default function HeroVideo() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const loading = useRef<Promise<void> | null>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const src = useRef<string | null>(null);
  // Plays only while at least 20% of the video is visible AND the pause button is on screen (WCAG 2.2.2).
  const videoVisible = useRef(false);
  const controlsVisible = useRef(false);
  // The open mobile menu covers the video and its controls, so playback waits until it closes.
  const menuOpen = useRef(false);
  const inView = () => videoVisible.current && controlsVisible.current && !menuOpen.current;
  const userPaused = useRef(false);
  const userStarted = useRef(false);
  const focusToggle = useRef(false);
  // Bumped by every play/pause request and autoplay-setting change, so a play that is still waiting
  // for source selection can't start the video after something newer has happened.
  const generation = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const phone = useMediaQuery(PHONE_QUERY);
  const saveData = useSaveData();
  const autoplay = !reducedMotion && !phone && !saveData;

  function setSource(video: HTMLVideoElement, url: string) {
    video.muted = true; // React doesn't reflect `muted` on hydration; autoplay needs it.
    src.current = url;
    video.src = url;
    video.addEventListener(
      'loadedmetadata',
      () => {
        if (video.currentTime < START_AT) video.currentTime = START_AT;
      },
      { once: true },
    );
  }

  function load(video: HTMLVideoElement): Promise<void> {
    loading.current ??= pickSource().then((url) => setSource(video, url));
    return loading.current;
  }

  const wantsPlay = () => !userPaused.current && (userStarted.current || autoplayAllowedNow());

  /** Load if needed, then play, unless a newer request or setting change came in meanwhile. */
  function requestPlay(video: HTMLVideoElement) {
    const gen = ++generation.current;
    load(video).then(() => {
      if (gen === generation.current && inView() && wantsPlay()) video.play().catch(() => {});
    });
  }

  function play() {
    const video = videoRef.current;
    if (!video) return;
    userPaused.current = false;
    userStarted.current = true;
    // It only plays while the pause button is on screen. If the player's top is under the sticky
    // header, bring it into view; the observers then start playback once the button clears it.
    if (!controlsVisible.current) {
      video.closest('figure')?.scrollIntoView({
        block: 'start',
        behavior: matchMedia(REDUCED_MOTION_QUERY).matches ? 'auto' : 'smooth',
      });
    }
    requestPlay(video);
  }

  function pause() {
    userPaused.current = true;
    generation.current++;
    videoRef.current?.pause();
  }

  /** AV1 failed to decode: fall back to H.264. Anything else: offer a retry. */
  function onError() {
    const video = videoRef.current;
    if (!video) return;
    if (src.current === VIDEO.av1) {
      setSource(video, VIDEO.h264);
      if (wantsPlay()) requestPlay(video);
      return;
    }
    loading.current = null;
    video.pause();
    setStarted(false);
    setFailed(true);
    setRetrying(false);
  }

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // Turning reduced motion (or Data Saver) on mid-visit stops the video and forgets any earlier
    // play, so it stays still until the visitor presses play again. Turning it off resumes the
    // loop (the observer fires on observe), unless the visitor paused it.
    generation.current++;
    if (!autoplay) {
      video.pause();
      userStarted.current = false;
    }

    const update = () => {
      if (!inView()) video.pause();
      else if (wantsPlay()) requestPlay(video);
    };
    const videoObserver = new IntersectionObserver(
      ([entry]) => {
        videoVisible.current = entry.intersectionRatio >= 0.2;
        update();
      },
      { threshold: [0, 0.2] },
    );
    const controlsObserver = new IntersectionObserver(
      ([entry]) => {
        // All of the pause button's hit area, not just a sliver, must be below the header.
        controlsVisible.current = entry.intersectionRatio >= 0.99;
        update();
      },
      { rootMargin: `-${HEADER_OFFSET}px 0px 0px 0px`, threshold: [0, 1] },
    );
    const onMenu = (e: Event) => {
      menuOpen.current = (e as CustomEvent<boolean>).detail;
      update();
    };
    window.addEventListener(MOBILE_MENU_EVENT, onMenu);
    videoObserver.observe(video);
    if (controlsRef.current) controlsObserver.observe(controlsRef.current);
    return () => {
      window.removeEventListener(MOBILE_MENU_EVENT, onMenu);
      videoObserver.disconnect();
      controlsObserver.disconnect();
    };
    // The helpers only read refs and live media queries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay]);

  // The big play button disappears once the video starts; keep keyboard focus on the controls.
  useEffect(() => {
    if (started && focusToggle.current) {
      focusToggle.current = false;
      toggleRef.current?.focus();
    }
  }, [started]);

  function fullScreen() {
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!video) return;
    play();
    if (video.requestFullscreen) video.requestFullscreen().catch(() => video.webkitEnterFullscreen?.());
    else video.webkitEnterFullscreen?.(); // iOS Safari
  }

  // Before the first play: phones and reduced motion (CSS) or Data Saver (JS) get the big play button.
  const waitForTap = saveData ? 'flex' : 'hidden max-sm:flex motion-reduce:flex [@media(max-height:500px)_and_(pointer:coarse)]:flex';
  const cornerBeforeStart = saveData
    ? 'hidden'
    : 'max-sm:hidden motion-reduce:hidden [@media(max-height:500px)_and_(pointer:coarse)]:hidden';
  // 44px tap target around a smaller visible chip, so the controls don't cover the video on phones.
  const control =
    'group inline-flex h-11 w-11 items-center justify-center rounded-full text-white focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white';
  const chip =
    'inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/55 backdrop-blur-sm transition-colors group-hover:bg-black/75 sm:h-10 sm:w-10';

  return (
    <figure className="mx-auto w-full max-w-[1040px] scroll-mt-20">
      <div className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#07060c] shadow-pop sm:rounded-[16px]">
        <video
          ref={videoRef}
          className="block aspect-video h-auto w-full"
          muted
          loop
          playsInline
          preload="none"
          width={1920}
          height={1080}
          aria-label="Demo of Mark making a LinkedIn carousel"
          aria-describedby="hero-video-description"
          onPlaying={() => {
            setStarted(true);
            setFailed(false);
            setRetrying(false);
          }}
          onError={onError}
          onPlay={() => setPlaying(true)}
          onPause={() => {
            setPlaying(false);
            // Autoplay switched off (reduced motion turned on, or resized to phone width) before the
            // visitor pressed play: bring back the poster and the play button.
            if (!userStarted.current && !autoplayAllowedNow()) setStarted(false);
          }}
        />

        {/* Poster. A <picture> rather than the poster attribute, so media queries pick it before hydration. */}
        <picture
          className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${started ? 'opacity-0' : 'opacity-100'}`}
        >
          <source media={PHONE_QUERY} srcSet={POSTER.coverPhone} />
          <source media={REDUCED_MOTION_QUERY} srcSet={POSTER.cover} />
          <img src={saveData ? POSTER.cover : POSTER.start} alt="" width={1920} height={1080} className="h-full w-full object-cover" />
        </picture>

        {failed && (
          <button
            type="button"
            // Stays mounted (and focused) until the video plays or fails again.
            onClick={() => {
              if (retrying) return;
              focusToggle.current = true;
              setRetrying(true);
              play();
            }}
            // Not `disabled`: that would drop keyboard focus.
            aria-disabled={retrying}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-[14px] text-white focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-white"
          >
            <span aria-live="polite">{retrying ? 'Loading the demo…' : 'The demo didn’t load.'}</span>
            {!retrying && (
              <span className="rounded-full bg-white/95 px-3.5 py-1.5 font-semibold text-[#07060c]">Try again</span>
            )}
          </button>
        )}

        {!started && !failed && (
          <button
            type="button"
            onClick={() => {
              focusToggle.current = true;
              play();
            }}
            className={`${waitForTap} group absolute inset-0 items-end justify-start p-2 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-white sm:p-4`}
            aria-label="Play the demo, 46 seconds, no sound"
          >
            {/* Bottom-left pill rather than a centred button, so it doesn't cover the cover headline. */}
            <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/95 pl-2.5 pr-3 text-[12px] font-semibold text-[#07060c] shadow-lg transition-transform group-hover:scale-[1.03] sm:h-10 sm:gap-2 sm:pl-3 sm:pr-3.5 sm:text-[14px]">
              <PlayIcon size={12} />
              Watch the demo
              <span className="font-medium text-[#07060c]/60">0:46</span>
            </span>
          </button>
        )}

        {/* Marks where the pause button sits. Watched instead of the controls themselves, which are display:none before a phone's first tap. */}
        <div ref={controlsRef} aria-hidden="true" className="pointer-events-none absolute right-0 top-0.5 h-11 w-px sm:top-2" />

        {/* Top-right, so pause is visible as soon as the video is; it only plays while this is on screen (WCAG 2.2.2). */}
        <div className={`absolute right-0.5 top-0.5 flex sm:right-2 sm:top-2 ${started ? '' : cornerBeforeStart}`}>
          <button type="button" onClick={fullScreen} className={`${control} sm:hidden`} aria-label="Watch the demo full screen">
            <span className={chip}>
              <ExpandIcon />
            </span>
          </button>
          <button
            ref={toggleRef}
            type="button"
            onClick={playing ? pause : play}
            className={control}
            aria-label={playing ? 'Pause the demo' : 'Play the demo'}
          >
            <span className={chip}>{playing ? <PauseIcon /> : <PlayIcon size={14} />}</span>
          </button>
        </div>
      </div>
      <figcaption className="mt-3 text-[13px] leading-[1.45] text-ink-500 sm:mt-4 sm:text-[14px]">
        Watch Mark create a five-slide LinkedIn carousel and revise its cover headline.
      </figcaption>
      <p id="hero-video-description" className="sr-only">
        A silent screen recording. From the dashboard, the user asks Mark for a five-slide LinkedIn carousel on three
        things to fix before a Product Hunt launch and picks the Afterglow Design System. Mark writes and designs the
        slides, ending with a launch-day checklist. The user then asks for a new cover headline, and Mark saves it as
        version 2.
      </p>
    </figure>
  );
}

function PlayIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="4" width="4" height="16" rx="1" />
      <rect x="14" y="4" width="4" height="16" rx="1" />
    </svg>
  );
}

function ExpandIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </svg>
  );
}
