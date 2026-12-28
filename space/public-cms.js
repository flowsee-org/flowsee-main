(() => {
  'use strict';

  const safeUrl = (value, fallback = '#') => {
    const url = String(value || '').trim();
    if (!url) return fallback;
    if (url.startsWith('#') || url.startsWith('/') || /^https?:\/\//i.test(url) || /^mailto:/i.test(url)) return url;
    return fallback;
  };

  const isExternal = (url) => /^https?:\/\//i.test(url);

  const setText = (selector, value) => {
    if (value === undefined || value === null) return;
    document.querySelectorAll(selector).forEach((el) => { el.textContent = String(value); });
  };

  const setLink = (el, url, label, labelSelector = 'span') => {
    if (!el) return;
    const href = safeUrl(url, '#');
    el.setAttribute('href', href);
    if (isExternal(href)) {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    } else {
      el.removeAttribute('target');
      el.removeAttribute('rel');
    }
    if (label !== undefined && label !== null) {
      const labelEl = el.querySelector(labelSelector);
      if (labelEl) labelEl.textContent = String(label);
    }
  };

  const safeImage = (value) => {
    const url = String(value || '').trim();
    return url.startsWith('/') || /^https?:\/\//i.test(url) ? url : '';
  };

  const hydrate = (payload) => {
    if (!payload || typeof payload !== 'object') return;
    const site = payload.site || {};
    const content = payload.content || {};

    /* Site-wide identity and contact */
    setText('.brand-fa', site.brandFa);
    setText('.brand-en', site.brandEn);
    if (site.logoUrl) {
      document.querySelectorAll('[data-cms-logo]').forEach((img) => { img.src = safeUrl(site.logoUrl, '/images/flowsee-mark.png'); });
    }
    document.querySelectorAll('[data-site-link="aznoUrl"]').forEach((el) => setLink(el, site.aznoUrl));
    document.querySelectorAll('[data-site-link="instagramUrl"]').forEach((el) => setLink(el, site.instagramUrl));
    const contactMap = {
      description: site.description,
      address: site.address,
      hours: site.hours,
      instagramHandle: site.instagramHandle
    };
    document.querySelectorAll('[data-cms-contact]').forEach((el) => {
      const value = contactMap[el.dataset.cmsContact];
      if (value !== undefined) el.textContent = String(value);
    });
    const mobileContact = document.querySelector('[data-cms-mobile-contact]');
    if (mobileContact && (content.home?.location || site.hours)) {
      mobileContact.textContent = `${content.home?.location || site.address || ''} · ${site.hours || ''}`;
    }

    /* Hero */
    const home = content.home || {};
    setText('[data-cms="home.kicker"]', home.kicker);
    const heroTitle = document.querySelector('[data-cms-hero-title]');
    if (heroTitle && home.title) {
      heroTitle.textContent = '';
      heroTitle.append(document.createTextNode(`${home.title} `));
      if (home.titleAccent) {
        const accent = document.createElement('span');
        accent.textContent = String(home.titleAccent);
        heroTitle.append(accent);
      }
    }
    setText('[data-cms="home.lead"]', home.lead);
    setText('[data-cms="home.hours"]', home.hours);
    setText('[data-cms="home.location"]', home.location);
    setText('[data-cms="home.tag"]', home.tag);
    const heroImg = document.querySelector('[data-cms-image="home"]');
    if (heroImg && safeImage(home.imageUrl)) {
      heroImg.src = safeImage(home.imageUrl);
      if (home.imageAlt) heroImg.alt = String(home.imageAlt);
    }
    const primaryCta = document.querySelector('[data-cms-link="home.primaryCta"]');
    if (primaryCta && home.primaryCta) setLink(primaryCta, home.primaryCta.url, home.primaryCta.label);
    const secondaryCta = document.querySelector('[data-cms-link="home.secondaryCta"]');
    if (secondaryCta && home.secondaryCta) {
      secondaryCta.setAttribute('href', safeUrl(home.secondaryCta.url, '#workspace'));
      const label = secondaryCta.querySelector('span');
      if (label) label.textContent = String(home.secondaryCta.label || '');
    }

    /* About & principles */
    const about = content.about || {};
    setText('[data-cms="about.title"]', about.title);
    setText('[data-cms="about.lead"]', about.lead);
    setText('[data-cms="about.body"]', about.body);
    const aboutLink = document.querySelector('[data-cms-link="about.link"]');
    if (aboutLink && about.linkLabel) {
      aboutLink.setAttribute('href', safeUrl(about.linkUrl || '#workspace', '#workspace'));
      const label = aboutLink.querySelector('span');
      if (label) label.textContent = String(about.linkLabel);
    }
    if (Array.isArray(about.principles)) {
      about.principles.forEach((principle, index) => {
        const item = document.querySelector(`[data-principle-index="${index}"]`);
        if (!item) return;
        const title = item.querySelector('h3');
        const body = item.querySelector('p');
        if (title && principle.title) title.textContent = String(principle.title);
        if (body && principle.body) body.textContent = String(principle.body);
      });
    }

    /* Workspace tiles & facilities */
    const workspace = content.workspace || {};
    setText('[data-cms="workspace.title"]', workspace.title);
    setText('[data-cms="workspace.lead"]', workspace.lead);
    const tiles = workspace.tiles || {};
    ['main', 'meeting', 'office'].forEach((key) => {
      const tile = tiles[key];
      const el = document.querySelector(`[data-space-tile="${key}"]`);
      if (!tile || !el) return;
      const href = safeUrl(tile.url || '#', '#');
      el.setAttribute('href', href);
      if (isExternal(href)) {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      } else {
        el.removeAttribute('target');
        el.removeAttribute('rel');
      }
      const img = el.querySelector('[data-tile-image]');
      if (img && safeImage(tile.imageUrl)) {
        img.src = safeImage(tile.imageUrl);
        if (tile.imageAlt) img.alt = String(tile.imageAlt);
      }
      const title = el.querySelector('[data-tile-title]');
      if (title && tile.title) title.textContent = String(tile.title);
      if (key === 'main') {
        const meta = el.querySelector('[data-tile-meta]');
        const desc = el.querySelector('[data-tile-desc]');
        if (meta && tile.meta) meta.textContent = String(tile.meta);
        if (desc && tile.desc) desc.textContent = String(tile.desc);
      } else {
        const sub = el.querySelector('[data-tile-sub]');
        if (sub && tile.sub) sub.textContent = String(tile.sub);
      }
    });
    const facilities = workspace.facilities || {};
    setText('[data-cms="workspace.facilities.title"]', facilities.title);
    setText('[data-cms="workspace.facilities.sourceNote"]', facilities.sourceNote);
    if (Array.isArray(facilities.groups)) {
      facilities.groups.forEach((group, index) => {
        const container = document.querySelectorAll('.facility-grid > div')[index];
        if (!container) return;
        const title = container.querySelector('h4');
        const text = container.querySelector('p');
        if (title && group.title) title.textContent = String(group.title);
        if (text && group.text) text.textContent = String(group.text);
      });
    }

    /* Gallery (rebuilt so added/removed photos are reflected) */
    const gallery = content.gallery || {};
    setText('[data-cms="gallery.title"]', gallery.title);
    setText('[data-cms="gallery.lead"]', gallery.lead);
    const grid = document.querySelector('[data-cms-gallery-grid]');
    if (grid && Array.isArray(gallery.items) && gallery.items.length) {
      const allowedSlots = new Set(['main', 'desk', 'cover', 'meeting']);
      const fragment = document.createDocumentFragment();
      gallery.items.forEach((item, index) => {
        const slot = allowedSlots.has(item.slot) ? item.slot : 'desk';
        const src = safeImage(item.imageUrl);
        if (!src) return;
        const title = String(item.title || '');
        const alt = String(item.imageAlt || title);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `gallery-item gallery-item--${slot}`;
        button.dataset.gallerySrc = src;
        button.dataset.galleryTitle = title;
        button.dataset.galleryAlt = alt;
        const img = document.createElement('img');
        img.src = src;
        img.alt = alt;
        img.loading = 'lazy';
        img.decoding = 'async';
        if (slot === 'main') { img.width = 1500; img.height = 899; }
        else if (slot === 'desk') { img.width = 1500; img.height = 878; }
        else if (slot === 'cover') { img.width = 400; img.height = 226; }
        else { img.width = 600; img.height = 450; }
        const caption = document.createElement('span');
        caption.className = 'gallery-caption';
        const label = document.createElement('span');
        label.textContent = title;
        caption.append(label);
        if (slot === 'main') {
          const zoom = document.createElement('span');
          zoom.className = 'gallery-zoom';
          zoom.textContent = 'بزرگ‌نمایی';
          caption.append(zoom);
        }
        button.append(img, caption);
        fragment.append(button);
      });
      const note = document.createElement('div');
      note.className = 'gallery-note';
      const mark = document.createElement('img');
      mark.src = safeUrl(site.logoUrl, '/images/flowsee-mark.png');
      mark.width = 30; mark.height = 29; mark.loading = 'lazy'; mark.alt = '';
      const noteText = document.createElement('p');
      noteText.textContent = String(gallery.note || '');
      note.append(mark, noteText);
      fragment.append(note);
      grid.replaceChildren(fragment);
    }

    /* Membership */
    const membership = content.membership || {};
    setText('[data-cms="membership.title"]', membership.title);
    setText('[data-cms="membership.lead"]', membership.lead);
    setText('[data-cms="membership.sourceNote"]', membership.sourceNote);
    if (Array.isArray(membership.steps)) {
      membership.steps.forEach((step, index) => {
        const item = document.querySelectorAll('.booking-steps li')[index];
        if (!item) return;
        const title = item.querySelector('h3');
        const body = item.querySelector('p');
        if (title && step.title) title.textContent = String(step.title);
        if (body && step.body) body.textContent = String(step.body);
      });
    }

    window.dispatchEvent(new CustomEvent('flowsee:cms-updated'));
  };

  if (window.__FLOWSEE_CONTENT__) {
    hydrate({
      site: window.__FLOWSEE_SITE__ || {},
      content: window.__FLOWSEE_CONTENT__,
      plans: window.__FLOWSEE_PLANS__ || {}
    });
  } else if (window.fetch && /^https?:$/.test(window.location.protocol)) {
    fetch('/api/public/content', { headers: { Accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (data) hydrate(data); })
      .catch(() => {});
  }
})();
