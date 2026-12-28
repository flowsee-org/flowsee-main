(() => {
  'use strict';

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ------------------------------------------------------------------------
     Sticky header state
     ------------------------------------------------------------------------ */
  const header = document.getElementById('site-header');
  let scrollTicking = false;

  const updateHeader = () => {
    header.classList.toggle('is-scrolled', window.scrollY > 24);
    scrollTicking = false;
  };

  updateHeader();
  window.addEventListener('scroll', () => {
    if (!scrollTicking) {
      scrollTicking = true;
      window.requestAnimationFrame(updateHeader);
    }
  }, { passive: true });

  /* ------------------------------------------------------------------------
     Mobile menu
     ------------------------------------------------------------------------ */
  const menuToggle = document.getElementById('menu-toggle');
  const mobileMenu = document.getElementById('mobile-menu');
  const menuClose = document.getElementById('menu-close');
  const mobileLinks = mobileMenu.querySelectorAll('a');
  let menuIsOpen = false;

  const getMenuFocusable = () => Array.from(
    mobileMenu.querySelectorAll('a[href], button:not([disabled])')
  ).filter((element) => element.offsetParent !== null);

  const openMenu = () => {
    if (menuIsOpen) return;
    menuIsOpen = true;
    mobileMenu.classList.add('is-open');
    mobileMenu.setAttribute('aria-hidden', 'false');
    menuToggle.setAttribute('aria-expanded', 'true');
    menuToggle.setAttribute('aria-label', 'بستن منو');
    document.body.classList.add('menu-open');
    window.setTimeout(() => menuClose.focus(), 80);
  };

  const closeMenu = (restoreFocus = true) => {
    if (!menuIsOpen) return;
    menuIsOpen = false;
    mobileMenu.classList.remove('is-open');
    mobileMenu.setAttribute('aria-hidden', 'true');
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', 'باز کردن منو');
    document.body.classList.remove('menu-open');
    if (restoreFocus) menuToggle.focus();
  };

  menuToggle.addEventListener('click', () => {
    menuIsOpen ? closeMenu() : openMenu();
  });

  menuClose.addEventListener('click', () => closeMenu());

  mobileLinks.forEach((link) => {
    link.addEventListener('click', () => closeMenu(false));
  });

  document.addEventListener('keydown', (event) => {
    if (!menuIsOpen) return;

    if (event.key === 'Escape') {
      closeMenu();
      return;
    }

    if (event.key === 'Tab') {
      const focusable = getMenuFocusable();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  /* ------------------------------------------------------------------------
     Reveal on scroll and image clip reveals
     ------------------------------------------------------------------------ */
  const revealItems = document.querySelectorAll('[data-reveal], .image-reveal');

  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, {
      rootMargin: '0px 0px -8% 0px',
      threshold: 0.1
    });

    revealItems.forEach((item) => revealObserver.observe(item));
  } else {
    revealItems.forEach((item) => item.classList.add('is-visible'));
  }

  /* ------------------------------------------------------------------------
     Active navigation link while scrolling
     ------------------------------------------------------------------------ */
  const navLinks = Array.from(document.querySelectorAll('.desktop-nav .nav-link'));
  const navTargets = navLinks
    .map((link) => document.querySelector(link.getAttribute('href')))
    .filter(Boolean);
  let navTicking = false;

  const updateActiveNav = () => {
    const marker = window.innerHeight * 0.38;
    let activeId = null;

    navTargets.forEach((section) => {
      const rect = section.getBoundingClientRect();
      if (rect.top <= marker && rect.bottom > marker) activeId = section.id;
    });

    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      activeId = 'contact';
    }

    navLinks.forEach((link) => {
      const isCurrent = link.getAttribute('href') === `#${activeId}`;
      link.classList.toggle('is-active', isCurrent);
      if (isCurrent) {
        link.setAttribute('aria-current', 'location');
      } else {
        link.removeAttribute('aria-current');
      }
    });

    navTicking = false;
  };

  updateActiveNav();
  window.addEventListener('scroll', () => {
    if (!navTicking) {
      navTicking = true;
      window.requestAnimationFrame(updateActiveNav);
    }
  }, { passive: true });
  window.addEventListener('resize', updateActiveNav);

  /* ------------------------------------------------------------------------
     Membership plan selector
     ------------------------------------------------------------------------ */
  const planData = window.__FLOWSEE_PLANS__ || {
    seat: {
      name: 'میز اشتراکی سالن اصلی',
      desc: 'برای کار روزانه یا چند ساعته روی میز چوبی، با صندلی ارگونومیک و پریز برق رومیزی.',
      features: [
        'اینترنت فیبر نوری',
        'چای رایگان',
        'دسترسی به آشپزخانه و فضای استراحت',
        'کمد اختصاصی در پلن ماهانه'
      ],
      from: 'شروع از',
      price: '۴۰٬۰۰۰',
      unit: 'تومان / ساعت',
      note: '۸ ساعت: ۳۰٬۰۰۰ تومان به ازای هر ساعت\nروزانه: ۳۰۰٬۰۰۰ تومان',
      ctaLabel: 'رزرو میز در ازنو',
      href: 'https://azno.space/space/105822'
    },
    meeting: {
      name: 'اتاق جلسه چهارنفره',
      desc: 'اتاقی جدا با در شیشه‌ای صدای‌گیر، نور طبیعی، وایت‌برد، تلویزیون و اتصال مستقیم LAN.',
      features: [
        'کابل HDMI و VGA',
        'میکروفون',
        'امکان آوردن پذیرایی',
        'مناسب جلسات تیمی و آموزش‌های کوچک'
      ],
      from: 'شروع از',
      price: '۲۵۰٬۰۰۰',
      unit: 'تومان / ساعت',
      note: '۵ ساعت: ۲۰۰٬۰۰۰ تومان به ازای هر ساعت',
      ctaLabel: 'رزرو اتاق جلسه',
      href: 'https://azno.space/space/105886'
    },
    monthly: {
      name: 'عضویت ماهانه و دفتر اختصاصی',
      desc: 'برای کار مداوم یا تیم کوچک؛ جزئیات پلن ماهانه و دفتر اختصاصی را از فلوسی بپرسید.',
      features: [
        'کمد اختصاصی در پلن ماهانه',
        'امکان استفاده روزانه از فضای کار',
        'مناسب برای کار مداوم یا تیم کوچک',
        'شرایط دفتر اختصاصی و استودیو'
      ],
      from: 'شرایط عضویت',
      price: 'استعلام',
      unit: 'برای عضویت ماهانه یا دفتر اختصاصی',
      note: 'قیمت ثابتی برای این بخش ثبت نشده است.\nبرای شرایط و ظرفیت، پیام بدهید.',
      ctaLabel: 'استعلام درباره شرایط عضویت',
      href: 'https://instagram.com/flowsee.ir'
    }
  };

  const planTabs = Array.from(document.querySelectorAll('.plan-tab'));
  const planPanel = document.getElementById('plan-panel');
  const planName = planPanel.querySelector('[data-plan-name]');
  const planDesc = planPanel.querySelector('[data-plan-desc]');
  const planFeatures = planPanel.querySelector('[data-plan-features]');
  const planFrom = planPanel.querySelector('[data-plan-from]');
  const planPrice = planPanel.querySelector('[data-plan-price]');
  const planUnit = planPanel.querySelector('[data-plan-unit]');
  const planNote = planPanel.querySelector('[data-plan-note]');
  const planCta = planPanel.querySelector('[data-plan-cta]');
  const planCtaLabel = planPanel.querySelector('[data-plan-cta-label]');
  let planSwitchTimer = null;

  const paintPlan = (key) => {
    const plan = planData[key];
    if (!plan) return;

    planName.textContent = plan.name;
    planDesc.textContent = plan.desc;
    planFrom.textContent = plan.from;
    planPrice.textContent = plan.price;
    planUnit.textContent = plan.unit;
    planNote.textContent = plan.note;
    planCta.href = plan.href;
    planCtaLabel.textContent = plan.ctaLabel;

    const fragment = document.createDocumentFragment();
    plan.features.forEach((feature) => {
      const item = document.createElement('li');
      item.textContent = feature;
      fragment.appendChild(item);
    });
    planFeatures.replaceChildren(fragment);
  };

  const selectPlan = (tab, moveFocus = false) => {
    const key = tab.dataset.plan;
    if (!key || tab.getAttribute('aria-selected') === 'true') return;

    planTabs.forEach((item) => {
      const active = item === tab;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', String(active));
      item.tabIndex = active ? 0 : -1;
    });

    planPanel.setAttribute('aria-labelledby', tab.id);
    if (moveFocus) tab.focus();

    window.clearTimeout(planSwitchTimer);
    if (reducedMotion.matches) {
      paintPlan(key);
      return;
    }

    planPanel.classList.add('is-switching');
    planSwitchTimer = window.setTimeout(() => {
      paintPlan(key);
      window.requestAnimationFrame(() => planPanel.classList.remove('is-switching'));
    }, 170);
  };

  planTabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectPlan(tab));
    tab.addEventListener('keydown', (event) => {
      let nextIndex = null;

      if (event.key === 'ArrowLeft') nextIndex = (index + 1) % planTabs.length;
      if (event.key === 'ArrowRight') nextIndex = (index - 1 + planTabs.length) % planTabs.length;
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = planTabs.length - 1;

      if (nextIndex !== null) {
        event.preventDefault();
        selectPlan(planTabs[nextIndex], true);
      }
    });
  });

  // Sync the initial panel with CMS-provided plan data (falls back to the built-in defaults).
  paintPlan(planTabs.find((tab) => tab.classList.contains('is-active'))?.dataset.plan || 'seat');

  /* ------------------------------------------------------------------------
     Gallery lightbox
     ------------------------------------------------------------------------ */
  let galleryButtons = Array.from(document.querySelectorAll('[data-gallery-src]'));
  const refreshGalleryButtons = () => {
    galleryButtons = Array.from(document.querySelectorAll('[data-gallery-src]'));
  };
  const lightbox = document.getElementById('lightbox');
  const lightboxImage = document.getElementById('lightbox-image');
  const lightboxTitle = document.getElementById('lightbox-title');
  const lightboxCount = document.getElementById('lightbox-count');
  const lightboxClose = document.getElementById('lightbox-close');
  const lightboxPrev = document.getElementById('lightbox-prev');
  const lightboxNext = document.getElementById('lightbox-next');
  let currentGalleryIndex = 0;

  const renderGalleryItem = (index) => {
    currentGalleryIndex = (index + galleryButtons.length) % galleryButtons.length;
    const trigger = galleryButtons[currentGalleryIndex];
    lightboxImage.src = trigger.dataset.gallerySrc;
    lightboxImage.alt = trigger.dataset.galleryAlt || '';
    lightboxTitle.textContent = trigger.dataset.galleryTitle || '';
    lightboxCount.textContent = `${currentGalleryIndex + 1} / ${galleryButtons.length}`;

    const nextTrigger = galleryButtons[(currentGalleryIndex + 1) % galleryButtons.length];
    const preloadNext = new Image();
    preloadNext.src = nextTrigger.dataset.gallerySrc;
  };

  const openLightbox = (index) => {
    refreshGalleryButtons();
    if (!galleryButtons.length) return;
    renderGalleryItem(index);
    document.body.classList.add('lightbox-open');
    if (typeof lightbox.showModal === 'function') {
      lightbox.showModal();
    } else {
      lightbox.setAttribute('open', '');
    }
  };

  const closeLightbox = () => {
    if (typeof lightbox.close === 'function' && lightbox.open) {
      lightbox.close();
    } else {
      lightbox.removeAttribute('open');
      document.body.classList.remove('lightbox-open');
    }
  };

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest ? event.target.closest('[data-gallery-src]') : null;
    if (!trigger) return;
    refreshGalleryButtons();
    const index = galleryButtons.indexOf(trigger);
    if (index >= 0) openLightbox(index);
  });

  window.addEventListener('flowsee:cms-updated', refreshGalleryButtons);

  lightboxClose.addEventListener('click', closeLightbox);
  lightboxPrev.addEventListener('click', () => renderGalleryItem(currentGalleryIndex - 1));
  lightboxNext.addEventListener('click', () => renderGalleryItem(currentGalleryIndex + 1));

  lightbox.addEventListener('click', (event) => {
    if (event.target === lightbox || event.target.classList.contains('lightbox-shell')) {
      closeLightbox();
    }
  });

  lightbox.addEventListener('close', () => {
    document.body.classList.remove('lightbox-open');
  });

  lightbox.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      renderGalleryItem(currentGalleryIndex + 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      renderGalleryItem(currentGalleryIndex - 1);
    }
  });
})();
