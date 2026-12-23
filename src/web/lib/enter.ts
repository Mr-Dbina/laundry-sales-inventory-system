// Sign-in animation: the login logo flies to its place in the sidebar / top bar while the app
// moves in. Styles: `.entering` in styles/index.css.
const READY_TIMEOUT_MS = 800;
const ENTER_MS = 2000; // longer than the last card's delay + duration

/** Resolves when the first page is on screen with its data (no loading skeleton), or on timeout. */
async function pageReady() {
  const end = performance.now() + READY_TIMEOUT_MS;
  // Timers, not requestAnimationFrame: frames are paused while a view transition is prepared.
  while (performance.now() < end) {
    const main = document.getElementById('main');
    if (main?.querySelector('h1') && !main.querySelector('[role=status]')) return;
    await new Promise((r) => setTimeout(r, 16));
  }
}

/** Runs `commit` (which swaps Login for the app) inside the animation, or plainly if unsupported. */
export function enterApp(commit: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return commit();
  const root = document.documentElement;
  root.classList.add('entering');
  const transition = document.startViewTransition(() => {
    commit();
    return pageReady();
  });
  const done = () => setTimeout(() => root.classList.remove('entering'), ENTER_MS);
  // Rejects when the browser skips the animation (e.g. hidden tab); `commit` still ran.
  transition.ready.then(done, done);
}
