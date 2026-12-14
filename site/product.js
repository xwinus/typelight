(() => {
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

  // Keep the native disclosure open until its answer has finished folding away.
  function disclosure(details, reduced) {
    const answer = details.querySelector('p');
    let animation;
    function settle() {
      details.open = !answer.inert;
      answer.inert = false;
      if (animation) {
        animation.onfinish = animation.oncancel = null;
        animation.cancel();
        animation = null;
      }
    }
    function show(open) {
      if (!answer?.animate || reduced.matches) {
        if (animation) settle();
        details.open = open;
        return;
      }
      if (open === (details.open && !answer.inert)) return;
      answer.inert = !open;
      details.open = true;
      try {
        if (animation) {
          animation.reverse();
          return;
        }
        const frames = [
          { height: '0px', opacity: 0 },
          { height: answer.getBoundingClientRect().height + 'px', opacity: 1 },
        ];
        animation = answer.animate(open ? frames : frames.reverse(), {
          duration: open ? 310 : 240, easing: 'cubic-bezier(.3, 0, .2, 1)', fill: 'both',
        });
        animation.onfinish = animation.oncancel = settle;
      } catch {
        settle();
      }
    }
    details.querySelector('summary').addEventListener('click', event => {
      if (event.defaultPrevented || (!animation && (!answer?.animate || reduced.matches))) return;
      event.preventDefault();
      show(!details.open || answer.inert);
    });
    return show;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { launchMail, disclosure };
    return;
  }

  const email = document.querySelector('[data-launch]');
  const mail = launchMail(email.dataset.recipient, location.href);
  email.href = mail.href;
  email.querySelector('span').textContent = mail.label;
  document.querySelector('[data-mail-note]').textContent = mail.note;
  email.hidden = false;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const answers = new Map();
  for (const details of document.querySelectorAll('.questions details')) {
    const show = disclosure(details, reduced);
    if (details.id) answers.set('#' + details.id, show);
  }
  const openAnswer = () => answers.get(location.hash)?.(true);
  window.addEventListener('hashchange', openAnswer);
  for (const link of document.querySelectorAll('footer nav a')) {
    link.addEventListener('click', () => {
      if (location.hash === link.hash) openAnswer();
    });
  }
  openAnswer();
})();
