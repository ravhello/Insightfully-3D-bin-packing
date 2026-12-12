(() => {
  "use strict";

  const timelineLabels = {
    it: ["Riproduzione", "Riproduci", "Pausa", "Rivedi", "Indietro di 3 secondi", "Avanti di 3 secondi", "Posizione nel replay"],
    en: ["Playback", "Play", "Pause", "Replay", "Back 3 seconds", "Forward 3 seconds", "Replay position"],
    fr: ["Lecture", "Lire", "Pause", "Revoir", "Reculer de 3 secondes", "Avancer de 3 secondes", "Position de lecture"],
  };
  const timeLabel = ms => {
    const seconds = Math.floor(ms / 1000);
    return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  };

  // Each demo owns its clock. This control only requests a position and mirrors the rendered frame.
  window.createProjectTimeline = ({root, after, duration, isPlaying, pause, play, seek, segmentAt, canResume = () => true}) => {
    if (!after || !root) return null;
    const [group, start, stop, again, backward, forward, position] =
      timelineLabels[document.documentElement.lang] ?? timelineLabels.it;
    const element = document.createElement("div");
    element.className = "project-timeline";
    element.setAttribute("role", "group");
    element.setAttribute("aria-label", group);
    const button = (label, path) => {
      const control = document.createElement("button");
      control.type = "button";
      control.setAttribute("aria-label", label);
      control.title = label;
      control.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
      element.append(control);
      return control;
    };
    const playIcon = "M7 4.5v15l12-7.5Z";
    const toggle = button(start, playIcon);
    const icon = toggle.querySelector("path");
    const back = button(backward, "M18 5 10 12l8 7M6 5v14");
    const range = document.createElement("input");
    range.type = "range";
    range.min = "0";
    range.max = String(duration);
    range.step = "1";
    range.value = "0";
    range.setAttribute("aria-label", position);
    const clock = document.createElement("span");
    clock.className = "project-time";
    clock.setAttribute("aria-hidden", "true");
    element.append(range, clock);
    const next = button(forward, "M6 5l8 7-8 7M18 5v14");
    after.after(element);
    let activePointer = null;
    let resume = false;
    let elapsed = 0;
    function update(ms, length = duration, playing = isPlaying()) {
      duration = Math.max(1, Math.round(length));
      elapsed = Math.max(0, Math.min(duration, Math.round(ms)));
      const segmented = segmentAt > 0 && segmentAt < duration;
      if (range.max !== String(duration)) range.max = String(duration);
      if (range.value !== String(elapsed)) range.value = String(elapsed);
      range.style.setProperty("--played", (100 * elapsed / duration).toFixed(3) + "%");
      if (segmented) range.style.setProperty("--segment-at", (100 * segmentAt / duration).toFixed(3) + "%");
      element.toggleAttribute("data-segmented", segmented);
      element.toggleAttribute("data-alternate-segment", segmented && elapsed >= segmentAt);
      const label = timeLabel(elapsed) + " / " + timeLabel(duration);
      if (clock.textContent !== label) {
        clock.textContent = label;
        range.setAttribute("aria-valuetext", label);
      }
      const action = playing ? stop : elapsed === duration ? again : start;
      if (toggle.title !== action) {
        toggle.title = action;
        toggle.setAttribute("aria-label", action);
        icon.setAttribute("d", playing ? "M8 5v14M16 5v14" :
          elapsed === duration ? "M3 5v6h6M3 11a9 9 0 1 1 2 7" : playIcon);
      }
      back.disabled = elapsed === 0;
      next.disabled = elapsed === duration;
    }

    function move(target, anchor = element) {
      const continuePlayback = activePointer === null && isPlaying();
      const time = Math.min(duration, Math.max(0, target));
      const top = anchor?.getBoundingClientRect().top;
      if (continuePlayback) pause();
      seek(time);
      if (anchor?.isConnected) {
        const shift = anchor.getBoundingClientRect().top - top;
        if (Math.abs(shift) > 1) window.scrollBy({top: shift, behavior: "instant"});
      }
      if (continuePlayback && elapsed < duration && canResume()) play();
    }
    toggle.addEventListener("click", () => isPlaying() ? pause() : play());
    back.addEventListener("click", () => move(elapsed - 3000));
    next.addEventListener("click", () => move(elapsed + 3000));
    range.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      activePointer = event.pointerId;
      resume = isPlaying();
      if (resume) pause();
      range.setPointerCapture(event.pointerId);
    });
    const finish = event => {
      if (activePointer !== event.pointerId) return;
      activePointer = null;
      if (resume && elapsed < duration && !document.hidden && canResume()) play();
      resume = false;
    };
    range.addEventListener("pointerup", finish);
    range.addEventListener("lostpointercapture", finish);
    range.addEventListener("pointercancel", finish);
    range.addEventListener("input", () => move(Number(range.value)));
    range.addEventListener("keydown", event => {
      const offsets = {ArrowLeft: -1000, ArrowDown: -1000, ArrowRight: 1000, ArrowUp: 1000, PageDown: -3000, PageUp: 3000};
      if (!Object.hasOwn(offsets, event.key)) return;
      event.preventDefault();
      move(elapsed + offsets[event.key]);
    });
    update(0);
    return {element, range, update, jumpTo: (time, anchor = null) => move(time, anchor)};
  };

  function viewportThreshold({ width, height }, startCoverage) {
    if (!width || !height) return startCoverage;

    // A tall stage can never reach 55% of its full area on a short screen.
    const viewport = document.documentElement;
    const availableWidth = Math.min(width, viewport.clientWidth || window.innerWidth);
    const availableHeight = Math.min(height, viewport.clientHeight || window.innerHeight);
    return startCoverage * (availableWidth / width) * (availableHeight / height);
  }

  window.observeProjectPlayback = (target, onEnter, onExit, { startCoverage = 0.55 } = {}) => {
    if (!target) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let observer;
    let threshold;
    let pendingResize = 0;
    let enteredInView = false;
    let wasVisible = false;

    function leave(reason) {
      enteredInView = false;
      onExit(reason);
    }

    function observe(force = false) {
      if (!("IntersectionObserver" in window)) return;
      const nextThreshold = viewportThreshold(target.getBoundingClientRect(), startCoverage);
      if (observer && !force && threshold === nextThreshold) return;

      observer?.disconnect();
      threshold = nextThreshold;
      const currentObserver = new IntersectionObserver((entries) => {
        if (observer !== currentObserver || !entries.length) return;
        const entry = entries[entries.length - 1];
        const visible = entry.isIntersecting && entry.intersectionRatio > 0;
        if (!visible) {
          if (wasVisible) leave("out-of-view");
          wasVisible = false;
          return;
        }
        wasVisible = true;

        if (enteredInView || document.hidden || motion.matches) return;
        // The layout can change between measuring and receiving this entry.
        if (viewportThreshold(entry.boundingClientRect, startCoverage) !== threshold) {
          requestMeasure();
          return;
        }
        const startThreshold = currentObserver.thresholds[1] ?? threshold;
        if (entry.intersectionRatio < startThreshold) return;

        enteredInView = true;
        onEnter();
      }, { threshold: [0, threshold] });
      observer = currentObserver;
      observer.observe(target);
    }

    function requestMeasure() {
      if (pendingResize) return;
      pendingResize = window.requestAnimationFrame(() => {
        pendingResize = 0;
        observe();
      });
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) leave("hidden");
      else if (!motion.matches) observe(true);
    });
    motion.addEventListener?.("change", () => {
      if (motion.matches) leave("reduced-motion");
      else if (!document.hidden) observe(true);
    });

    if ("IntersectionObserver" in window) {
      observe();
      window.addEventListener("resize", requestMeasure);
      if ("ResizeObserver" in window) new ResizeObserver(requestMeasure).observe(target);
    }
  };
})();
