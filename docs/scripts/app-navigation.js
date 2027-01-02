(() => {
  const viewCopy = {
    today: {
      title: "Today, at your pace",
      description: "A calm overview of what matters to you today."
    },
    "check-in": {
      title: "Check in with yourself",
      description: "A few small notes about how you are feeling and caring for your body."
    },
    plan: {
      title: "Make room for what matters",
      description: "Shape a flexible plan without turning it into pressure."
    },
    reflect: {
      title: "Notice your patterns",
      description: "Gentle reflections from the details you choose to track."
    },
    more: {
      title: "A little something extra",
      description: "Music, words, and planning tools to support your day."
    }
  };
  const buttons = Array.from(document.querySelectorAll("[data-app-view-button]"));
  const cards = Array.from(document.querySelectorAll(".app-dashboard-grid > [data-app-view]"));
  const title = document.querySelector("[data-app-view-title]");
  const description = document.querySelector("[data-app-view-description]");
  const grid = document.querySelector(".app-dashboard-grid");
  const dashboard = document.querySelector(".dashboard");
  const cardIntroDurationMs = 1300;
  let cardIntroStarted = false;
  let cardIntroTimer = 0;

  function scrollDashboardToTop() {
    const rootStyle = document.documentElement.style;
    const previousBehavior = rootStyle.getPropertyValue("scroll-behavior");
    const previousPriority = rootStyle.getPropertyPriority("scroll-behavior");
    rootStyle.setProperty("scroll-behavior", "auto", "important");
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    window.scrollTo(0, 0);
    if (previousBehavior) {
      rootStyle.setProperty("scroll-behavior", previousBehavior, previousPriority);
    } else {
      rootStyle.removeProperty("scroll-behavior");
    }
  }

  function finishInitialCardIntro() {
    window.clearTimeout(cardIntroTimer);
    dashboard?.classList.remove("cards-intro");
  }

  function startInitialCardIntro() {
    if (
      cardIntroStarted
      || !dashboard
      || dashboard.classList.contains("preload-shell")
      || getComputedStyle(dashboard).display === "none"
    ) return;

    cardIntroStarted = true;
    dashboard.classList.add("cards-intro");
    cardIntroTimer = window.setTimeout(finishInitialCardIntro, cardIntroDurationMs);
  }

  function selectView(view, shouldScroll = true) {
    const copy = viewCopy[view];
    if (!copy || !grid || !title || !description) return;

    grid.dataset.activeView = view;
    title.textContent = copy.title;
    description.textContent = copy.description;
    cards.forEach((card) => {
      card.hidden = card.dataset.appView !== view;
    });
    window.dispatchEvent(new CustomEvent("lumevine:dashboard-view-change", { detail: { view } }));
    buttons.forEach((button) => {
      if (button.dataset.appViewButton === view) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    });

    if (shouldScroll) scrollDashboardToTop();
  }

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      finishInitialCardIntro();
      selectView(button.dataset.appViewButton);
    });
  });

  window.setDashboardView = (view, shouldScroll = true) => {
    finishInitialCardIntro();
    selectView(view, shouldScroll);
  };

  selectView("today", false);
  if (dashboard) {
    const dashboardObserver = new MutationObserver(startInitialCardIntro);
    dashboardObserver.observe(dashboard, { attributes: true, attributeFilter: ["class", "style"] });
    startInitialCardIntro();
  }
})();
