'use client';

import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(useGSAP, ScrollTrigger);
}

export const MOTION = {
  duration: {
    heroLine: 0.6,
    bento: 0.45,
    workspace: 0.25,
    drawer: 0.25,
    float: 5,
  },
  ease: {
    enter: 'power3.out',
    exit: 'power2.in',
    float: 'sine.inOut',
  },
  stagger: {
    landing: 0.08,
    workspace: 0.04,
  },
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function animateHeroLines(targets: gsap.TweenTarget) {
  if (prefersReducedMotion()) return;
  gsap.fromTo(
    targets,
    { y: 24, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: MOTION.duration.heroLine,
      stagger: MOTION.stagger.landing,
      ease: MOTION.ease.enter,
      clearProps: 'transform,opacity',
    }
  );
}

export function animateScrollReveal(target: gsap.TweenTarget, trigger: Element | null) {
  if (!trigger || prefersReducedMotion()) return;
  gsap.from(target, {
    y: 20,
    opacity: 0,
    duration: 0.5,
    ease: MOTION.ease.enter,
    clearProps: 'transform,opacity',
    scrollTrigger: {
      trigger,
      start: 'top 95%',
      once: true,
    },
  });
}

export function animateBentoStagger(targets: gsap.TweenTarget, trigger: Element | null) {
  if (!trigger || prefersReducedMotion()) return;
  gsap.from(targets, {
    y: 20,
    opacity: 0,
    duration: MOTION.duration.bento,
    stagger: MOTION.stagger.landing,
    ease: MOTION.ease.enter,
    clearProps: 'transform,opacity',
    scrollTrigger: {
      trigger,
      start: 'top 95%',
      once: true,
    },
  });
}

export function refreshScrollTriggers() {
  if (typeof window !== 'undefined') {
    ScrollTrigger.refresh();
  }
}

export function animateFloatLoop(target: gsap.TweenTarget) {
  if (prefersReducedMotion()) return;
  gsap.to(target, {
    y: -6,
    duration: MOTION.duration.float / 2,
    ease: MOTION.ease.float,
    repeat: -1,
    yoyo: true,
  });
}

export function animateWorkspaceEnter(targets: gsap.TweenTarget) {
  if (prefersReducedMotion()) return;
  gsap.fromTo(
    targets,
    { y: 8, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: MOTION.duration.workspace,
      stagger: MOTION.stagger.workspace,
      ease: MOTION.ease.enter,
      clearProps: 'transform,opacity',
    }
  );
}

export function animateDrawerIn(backdrop: Element | null, panel: Element | null) {
  if (prefersReducedMotion()) return;
  if (backdrop) {
    gsap.fromTo(
      backdrop,
      { opacity: 0 },
      { opacity: 1, duration: MOTION.duration.drawer, ease: MOTION.ease.enter, clearProps: 'opacity' }
    );
  }
  if (panel) {
    gsap.fromTo(
      panel,
      { x: 40, opacity: 0 },
      { x: 0, opacity: 1, duration: MOTION.duration.drawer, ease: MOTION.ease.enter, clearProps: 'transform,opacity' }
    );
  }
}

export function animateDrawerOut(backdrop: Element | null, panel: Element | null, onDone: () => void) {
  if (prefersReducedMotion() || !panel) {
    onDone();
    return;
  }
  const tl = gsap.timeline({ onComplete: onDone });
  if (backdrop) {
    tl.to(backdrop, { opacity: 0, duration: 0.2, ease: MOTION.ease.exit }, 0);
  }
  tl.to(panel, { x: 40, opacity: 0, duration: 0.22, ease: MOTION.ease.exit }, 0);
}

export function animateModalIn(backdrop: Element | null, dialog: Element | null) {
  if (prefersReducedMotion()) return;
  if (backdrop) {
    gsap.fromTo(
      backdrop,
      { opacity: 0 },
      { opacity: 1, duration: 0.2, ease: MOTION.ease.enter, clearProps: 'opacity' }
    );
  }
  if (dialog) {
    gsap.fromTo(
      dialog,
      { y: 8, opacity: 0 },
      { y: 0, opacity: 1, duration: MOTION.duration.workspace, ease: MOTION.ease.enter, clearProps: 'transform,opacity' }
    );
  }
}

export { gsap, useGSAP };
