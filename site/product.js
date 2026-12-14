(() => {
  const captions = {
    pages: 'See your draft at a glance and jump to a page.',
    find: 'Find a word and replace it once or throughout the draft.',
    reading: 'Switch to even light and crisp type to read your work back.',
  };

  function viewFor(name) {
    return typeof name === 'string' && Object.hasOwn(captions, name) ? name : 'pages';
  }

  function launchMail(recipient, page) {
    const target = typeof recipient === 'string' && /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(recipient) ? recipient : '';
    const subject = target ? 'Typelight desktop beta notification' : 'Typelight for desktop';
    const body = target
      ? 'Please email me when the Typelight desktop beta is available. Thank you!'
      : 'Try Typelight and check desktop beta availability here.\r\n\r\n' + page.split(/[?#]/)[0] + '#desktop';
    return {
      href: 'mailto:' + target + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body),
      label: target ? 'Notify me at launch' : 'Email the link',
      note: target ? 'Send the prepared email to request a launch notice.' : 'Email this page to yourself to check back later.',
    };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { viewFor, launchMail };
    return;
  }

  const buttons = [...document.querySelectorAll('[data-view]')];
  const preview = document.querySelector('.screens');
  const shots = preview.querySelectorAll('img');
  function select(name) {
    const view = viewFor(name);
    buttons.forEach((item, index) => {
      const current = item.dataset.view === view;
      item.setAttribute('aria-pressed', String(current));
      shots[index].hidden = !current;
      if (current) preview.href = shots[index].src;
    });
    document.querySelector('.workbench figcaption').textContent = captions[view];
  }
  buttons.forEach(item => item.addEventListener('click', () => select(item.dataset.view)));

  const email = document.querySelector('[data-launch]');
  const mail = launchMail(email.dataset.recipient, location.href);
  email.href = mail.href;
  email.querySelector('span').textContent = mail.label;
  document.querySelector('[data-mail-note]').textContent = mail.note;
  email.hidden = false;

  function openAnswer() {
    if (location.hash === '#privacy' || location.hash === '#licence') {
      document.querySelector(location.hash).open = true;
    }
  }
  window.addEventListener('hashchange', openAnswer);
  openAnswer();
})();
