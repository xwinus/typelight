const assert = require('node:assert/strict');

module.exports = async function checkScroll({ run, until, el, sheet }) {
  await until('!!document.querySelector(".product.printing")');
  const preview = el('.product iframe') + '.contentDocument';
  const text = preview + '.getElementById("ta").value';
  const scroll = position => run('scrollTo({top: innerHeight * ' + position + ', behavior: "instant"})');
  const motion = () => run(`(() => {
    const doc = ${preview};
    const head = doc.getElementById('head').getBoundingClientRect();
    const sheet = doc.querySelector('.sheet').getBoundingClientRect();
    return { x: head.left, y: head.top, paper: sheet.top };
  })()`);
  await scroll(.8);
  await until(text + '.length < 225');
  const early = await motion();
  await scroll(1.01);
  await until(text + '.endsWith("house b") || ' + text + '.endsWith("house by")');
  const margin = await motion();
  await scroll(1.2);
  await until(text + '.endsWith("the river.")');
  assert.ok(await run(el('#experience') + '.getBoundingClientRect().top < -innerHeight * .18'),
    'The illustration scrolls with the page without holding the section in place');
  const returned = await motion();
  assert.ok(early.x < margin.x && returned.x < early.x, 'The lamp advances and returns to the left');
  assert.ok(returned.y === early.y && returned.paper < early.paper, 'The paper rises under a fixed rail');
  await scroll(1.48);
  await until(text + '.includes("the river. She")');
  const partial = await run(text);
  assert.ok(!partial.endsWith('the key.'));
  await scroll(1.82);
  await until(text + '.endsWith("the key.")');
  const example = el('.screens iframe') + '.contentDocument.getElementById("ta").value';
  assert.equal((await run(text)).replaceAll('\n', ' '), await run(example),
    'The incoming editor already matches the travelling sheet before the crossfade');
  await scroll(1.48);
  await until(text + ' === ' + JSON.stringify(partial));
  await scroll(.8);
  await until(text + '.length < 225');
  assert.equal((await motion()).paper, early.paper, 'Reverse scrolling restores the previous line');
  assert.equal(await run(sheet + '.value'), 'První věta.', 'Scroll playback never replaces the visitor’s draft');
};
