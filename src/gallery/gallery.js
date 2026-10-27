(function () {
  'use strict';

  var box = document.getElementById('lightbox');
  var image = document.getElementById('lb-image');
  var counter = document.getElementById('lb-counter');
  var title = document.getElementById('lb-title');
  var caption = document.getElementById('lb-caption');
  var save = document.getElementById('lb-save');
  var strip = document.getElementById('lb-strip');
  var closeButton = document.getElementById('lb-close');

  var figures = [].slice.call(document.querySelectorAll('figure[data-shot]')).filter(function (figure) {
    return figure.querySelector('a[href]');
  });
  var shots = figures.map(function (figure) {
    var link = figure.querySelector('a[href]');
    return {
      href: link.getAttribute('href'),
      title: figure.getAttribute('data-title') || '',
      text: figure.getAttribute('data-text') || '',
      figure: figure,
      link: link,
    };
  });

  if (!box || !shots.length) return;

  var current = 0;
  var opener = null;

  var ACTIVE_CLASS = '!border-accent';
  var thumbs = shots.map(function (shot, index) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className =
      'h-12 w-16 flex-shrink-0 cursor-pointer overflow-hidden rounded-lg ' +
      'border-2 border-transparent p-0 transition-all hover:border-white/50';
    button.setAttribute('aria-label', 'Screenshot ' + (index + 1));

    var thumb = document.createElement('img');
    thumb.src = shot.href;
    thumb.alt = '';
    thumb.loading = 'lazy';
    thumb.className = 'h-full w-full object-cover object-top';
    button.appendChild(thumb);

    button.addEventListener('click', function () {
      show(index);
    });
    strip.appendChild(button);
    return button;
  });

  function show(index) {
    current = (index + shots.length) % shots.length;
    var shot = shots[current];

    image.src = shot.href;
    image.alt = shot.title;
    save.href = shot.href;
    save.setAttribute('download', baseName(shot.href));
    counter.textContent = current + 1 + ' / ' + shots.length;
    title.textContent = shot.title;
    caption.textContent = shot.text;

    thumbs.forEach(function (button, i) {
      button.classList.toggle(ACTIVE_CLASS, i === current);
    });

    var active = thumbs[current];
    if (active && active.scrollIntoView) {
      active.scrollIntoView({ inline: 'center', block: 'nearest' });
    }
  }

  function baseName(href) {
    return href.split(/[?#]/)[0].split('/').pop();
  }

  function focusables() {
    return [].slice.call(box.querySelectorAll('a[href], button:not([disabled])')).filter(function (el) {
      return el.getClientRects().length > 0;
    });
  }

  function trapTab(event) {
    var items = focusables();
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    var inside = box.contains(document.activeElement);
    if (event.shiftKey && (!inside || document.activeElement === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
      event.preventDefault();
      first.focus();
    }
  }

  function open(index) {
    opener = document.activeElement;
    box.hidden = false;
    document.body.style.overflow = 'hidden';
    show(index);
    closeButton.focus();
  }

  function close() {
    box.hidden = true;
    document.body.style.overflow = '';
    if (opener && opener.focus) opener.focus();
    opener = null;
  }

  shots.forEach(function (shot, index) {
    shot.link.addEventListener('click', function (event) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
        return;
      }
      event.preventDefault();
      open(index);
    });
  });

  closeButton.addEventListener('click', close);
  document.getElementById('lb-prev').addEventListener('click', function () {
    show(current - 1);
  });
  document.getElementById('lb-next').addEventListener('click', function () {
    show(current + 1);
  });

  box.addEventListener('click', function (event) {
    if (event.target === box) close();
  });

  document.addEventListener('keydown', function (event) {
    if (box.hidden) return;
    if (event.key === 'Tab') trapTab(event);
    else if (event.key === 'Escape') close();
    else if (event.key === 'ArrowRight') show(current + 1);
    else if (event.key === 'ArrowLeft') show(current - 1);
  });
})();
