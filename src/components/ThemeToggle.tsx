import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import gsap from 'gsap';
import { Moon, Sun } from 'lucide-react';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'counseliq_theme_v1';

type ViewTransitionDoc = Document & {
  startViewTransition?: (callback: () => void) => {
    ready: Promise<void>;
    finished: Promise<void>;
    skipTransition?: () => void;
  };
};

let cleanupActiveReveal: (() => void) | null = null;

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage errors
  }
  return 'light';
}

function applyThemeToDom(theme: ThemeMode) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

function runGsapOverlayReveal(
  x: number,
  y: number,
  endRadius: number,
  nextTheme: ThemeMode,
  commitTheme: () => void
) {
  const overlay = document.createElement('div');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.position = 'fixed';
  overlay.style.inset = '0';
  overlay.style.zIndex = '9999';
  overlay.style.pointerEvents = 'none';
  overlay.style.backgroundColor = nextTheme === 'dark' ? '#171717' : '#EAE9E3';
  overlay.style.clipPath = `circle(0px at ${x}px ${y}px)`;
  document.body.appendChild(overlay);

  const tl = gsap.timeline({
    onComplete: () => {
      overlay.remove();
      if (cleanupActiveReveal === finishCleanup) {
        cleanupActiveReveal = null;
      }
    },
  });

  const finishCleanup = () => {
    tl.kill();
    overlay.remove();
  };
  cleanupActiveReveal = finishCleanup;

  tl.to(overlay, {
    clipPath: `circle(${endRadius}px at ${x}px ${y}px)`,
    duration: 0.42,
    ease: 'power3.inOut',
  })
    .call(() => {
      commitTheme();
    })
    .to(overlay, {
      opacity: 0,
      duration: 0.28,
      ease: 'power2.out',
    });
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  const toggleTheme = async (event?: MouseEvent<HTMLButtonElement>) => {
    const nextTheme: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    const doc = document as ViewTransitionDoc;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      cleanupActiveReveal?.();
      cleanupActiveReveal = null;
      setTheme(nextTheme);
      return;
    }

    const rect = event?.currentTarget.getBoundingClientRect();
    const x =
      event && event.clientX > 0
        ? event.clientX
        : rect
          ? rect.left + rect.width / 2
          : window.innerWidth / 2;
    const y =
      event && event.clientY > 0
        ? event.clientY
        : rect
          ? rect.top + rect.height / 2
          : 32;

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    cleanupActiveReveal?.();
    cleanupActiveReveal = null;

    const commitTheme = () => {
      applyThemeToDom(nextTheme);
      flushSync(() => {
        setTheme(nextTheme);
      });
    };

    if (!doc.startViewTransition) {
      runGsapOverlayReveal(x, y, endRadius, nextTheme, commitTheme);
      return;
    }

    const transition = doc.startViewTransition(() => {
      commitTheme();
    });

    try {
      await transition.ready;

      const virtualDuration = 1000;
      const anim = document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: virtualDuration,
          easing: 'linear',
          fill: 'both',
          pseudoElement: '::view-transition-new(root)',
        }
      );
      anim.pause();
      anim.currentTime = 0;

      const proxy = { progress: 0 };
      let tween: gsap.core.Tween | null = null;

      const finishCleanup = () => {
        tween?.kill();
        try {
          anim.cancel();
        } catch {
          // Ignore animation cancel errors
        }
        try {
          transition.skipTransition?.();
        } catch {
          // Ignore skip errors
        }
      };

      cleanupActiveReveal = finishCleanup;

      tween = gsap.to(proxy, {
        progress: 1,
        duration: 0.56,
        ease: 'power3.inOut',
        onUpdate: () => {
          anim.currentTime = proxy.progress * virtualDuration;
        },
        onComplete: () => {
          try {
            anim.finish();
          } catch {
            // Ignore finish errors
          }
          if (cleanupActiveReveal === finishCleanup) {
            cleanupActiveReveal = null;
          }
        },
      });
    } catch {
      // If View Transition setup fails or is aborted, state is already committed safely
    }
  };

  return { theme, toggleTheme };
}

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const iconWrapRef = useRef<HTMLSpanElement | null>(null);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }

    const el = iconWrapRef.current;
    if (!el) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    gsap.fromTo(
      el,
      {
        rotate: isDark ? -90 : 90,
        scale: 0.6,
        opacity: 0.25,
      },
      {
        rotate: 0,
        scale: 1,
        opacity: 1,
        duration: 0.45,
        ease: 'back.out(1.7)',
        overwrite: 'auto',
      }
    );
  }, [isDark]);

  return (
    <button
      type="button"
      onClick={(e) => void toggleTheme(e)}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      className="ciq-btn-secondary !w-[38px] !min-h-[38px] !p-0 group"
    >
      <span ref={iconWrapRef} className="inline-flex items-center justify-center">
        {isDark ? (
          <Sun className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:rotate-12" />
        ) : (
          <Moon className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:-rotate-12" />
        )}
      </span>
    </button>
  );
}
