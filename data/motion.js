import { gsap } from "gsap";
import { animate, inView } from "motion";
import Lenis from "lenis";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const lenis = reducedMotion ? null : new Lenis({ autoRaf: true, smoothWheel: true });
const inViewCleanups = [];
const animatedSections = new WeakSet();

function enterPage(view) {
  if (reducedMotion || !view || !view.classList.contains("active")) return;

  inViewCleanups.splice(0).forEach(stop => stop());
  const intro = view.querySelector(".page-intro");
  if (intro) {
    gsap.fromTo(
      intro,
      { autoAlpha: 0, y: 12 },
      { autoAlpha: 1, y: 0, duration: 0.42, ease: "power2.out", clearProps: "transform" }
    );
  }

  const sections = view.querySelectorAll(
    ".card, .stat-card, .piket-day, .edu-card, .notice-row, .check-row, .activity-row"
  );
  sections.forEach((section, index) => {
    const stop = inView(section, () => {
      if (animatedSections.has(section)) return;
      animatedSections.add(section);
      animate(
        section,
        { opacity: [0, 1], y: [12, 0] },
        { duration: 0.42, delay: (index % 5) * 0.04, ease: "easeOut" }
      );
    }, { margin: "0px 0px -8% 0px", once: true });
    inViewCleanups.push(stop);
  });

  if (lenis && window.scrollY > 0) lenis.scrollTo(0, { duration: 0.65 });
}

window.EcoMotion = { enterPage };
enterPage(document.querySelector(".view.active"));
