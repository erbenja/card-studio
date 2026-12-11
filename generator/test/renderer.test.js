// The Renderer seam: what a renderer returns for a card (the PNG and its layout facts). Runs the renderer the developer
// switch picks (CARD_RENDERER), or every renderer when it isn't set: Card Conjurer needs Google Chrome.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openRenderer, rendererName, RENDERER_NAMES } from '../src/renderers/index.js';
import { CARD_RENDERER } from '../src/config.js';
import { browserTestSkip, longTestSkip } from './studio-helper.js';

const frameNames = (png) => png.layoutFacts.frames.map((f) => f.name);

for (const name of CARD_RENDERER ? [rendererName()] : RENDERER_NAMES) {
  const skip = name === 'cardconjurer' ? await browserTestSkip() : longTestSkip;
  const renderer = skip ? null : await openRenderer({ renderer: name, jobs: 2 });
  after(async () => { await renderer?.close(); });

  test(`a legendary white creature: its frames in drawing order, the crown last (${name})`, { skip }, async () => {
    const png = await renderer.render({ name: 'Aelira, Dawn Marshal', mana: '{2}{W}{W}', type: 'Legendary Creature — Human Knight', rules: 'Other creatures you control get +1/+1.', pt: '3/4' }, { template: 'regular' });
    assert.deepEqual(frameNames(png), ['White Frame', 'White Frame', 'White Frame', 'White Frame', 'White Frame', 'White Frame',
      'White Power/Toughness', 'Legend Crown Border Cover', 'White Legend Crown']);
    assert.deepEqual(png.layoutFacts.frames.slice(0, 6).map((f) => f.masks), [['Border'], ['Frame'], ['Rules'], ['Title'], ['Type'], ['Pinline']]);
    assert.equal(png.layoutFacts.frames[0].src, '/img/frames/m15/regular/m15FrameW.png');
  });

  test(`text facts: the lines of each box, its final text size and its box (${name})`, { skip }, async () => {
    const footer = { rarity: 'R', number: '0002', set: 'CUS', language: 'EN', artist: 'Placeholder', year: '2026' };
    const png = await renderer.render({ name: 'Aelira, Dawn Marshal', mana: '{2}{W}{W}', type: 'Legendary Creature — Human Knight', rules: 'Other creatures you control get +1/+1.{flavor}Dawn comes.', pt: '3/4', footer }, { template: 'regular' });
    const { text } = png.layoutFacts;
    assert.deepEqual(text.name, { lines: ['Aelira, Dawn Marshal'], size: 107, box: { x: 172, y: 147, width: 1357, height: 153 } });
    assert.deepEqual(text.rules.lines, ['Other creatures you control get', '+1/+1.', '{bar}', 'Dawn comes.']);
    assert.equal(text.rules.size, 102);
    assert.equal(text.rules.box.height, 749); // ends above the holo stamp tab (rare)
    assert.deepEqual(text.pt.lines, ['3/4']);
    assert.deepEqual([text['footer.line1'].lines, text['footer.right'].lines], [['R 0002'], ['© 2026']]);
    assert.match(text['footer.line2'].lines[0], /^CUS • EN {2}.Placeholder$/);
  });

  test(`long rules text shrinks and ends above the P/T box (${name})`, { skip }, async () => {
    const png = await renderer.render({ name: 'Big', mana: '{G}', type: 'Creature — Beast', pt: '4/4',
      rules: 'Trample, vigilance, reach, haste, lifelink, deathtouch, menace, hexproof\nWhen this creature enters, draw a card for each creature you control with power 4 or greater. Then put a +1/+1 counter on each of them.' }, { template: 'regular' });
    assert.equal(png.ptAvoided, true);
    assert.equal(png.layoutFacts.text.rules.size, 99);
    assert.equal(png.layoutFacts.text.rules.lines.at(-1), '+1/+1 counter on each of them.');
  });

  test(`Text tags that read Card Conjurer's editor are dropped and reported; mana symbols show as their code (${name})`, { skip }, async () => {
    const png = await renderer.render({ name: 'Grim Tutor of {elemidinfo-set}', mana: '{1}{B}{B}', type: 'Sorcery', rules: 'Search your library for a card, put it into your hand. Flashback {3}{B}' }, { template: 'regular' });
    assert.deepEqual(png.layoutFacts.droppedTags, ['{elemidinfo-set}']);
    assert.deepEqual(png.layoutFacts.text.name.lines, ['Grim Tutor of']);
    assert.deepEqual(png.layoutFacts.text.rules.lines, ['Search your library for a card, put it', 'into your hand. Flashback {3}{b}']);
  });

  test(`frames on edge cases: the frames the layout module picks, as Card Conjurer's autoFrame picks them (${name})`, { skip }, async () => {
    const { pickFrames, withHoloStamp, isStamped } = await import('../src/domain/card-layout.js');
    const R = { rarity: 'M', set: 'CUS' };
    const cards = [
      { name: 'Nyx', mana: '{1}{W}{U}', type: 'Legendary Enchantment Creature — God', rules: 'Flying', pt: '4/5', footer: R },
      { name: 'Nyx hybrid', mana: '{G/W}{G/W}', type: 'Enchantment Creature — Spirit', rules: 'Vigilance', pt: '2/2' },
      { name: 'Phyrexian', mana: '{1}{G}{W/P}', type: 'Creature — Phyrexian', rules: 'Trample', pt: '3/3', footer: R },
      { name: 'Hybrid Phyrexian', mana: '{G/W/P}', type: 'Instant', rules: 'Destroy target artifact.' },
      { name: 'Snow', mana: '{1}{U}', type: 'Snow Creature — Snowman', rules: 'Ward {1}', pt: '1/3' },
      { name: 'Dual', mana: '', type: 'Land — Island Swamp', rules: '({T}: Add {U} or {B}.){flavor}Mountain mist.', footer: R },
      { name: 'Fetch', mana: '', type: 'Land', rules: 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.' },
      { name: 'Tri land', mana: '', type: 'Legendary Land', rules: '{T}: Add {R}, {G}, or {W}.' },
      { name: 'Vehicle', mana: '{3}', type: 'Artifact — Vehicle', rules: 'Crew 2', pt: '5/5' },
      { name: 'Gold', mana: '{B}{R}{G}', type: 'Legendary Sorcery', rules: 'Win.', footer: R },
      { name: 'Colorless', mana: '{4}{C}', type: 'Creature — Eldrazi', rules: 'Devoid', pt: '4/4' },
    ];
    for (const template of ['regular', 'borderless'].filter((t) => renderer.templates.includes(t))) {
      for (const c of cards) {
        // Card Conjurer can't draw a two-color legendary Nyx card borderless: it asks for an inner crown image that
        // doesn't exist ("m15InnerCrownUundefined.png"), and the render fails
        if (template === 'borderless' && c.name === 'Nyx') continue;
        const png = await renderer.render(c, { template });
        let expected = pickFrames(c, template);
        if (isStamped(c, c.footer)) expected = withHoloStamp(expected, c, template);
        assert.deepEqual(png.layoutFacts.frames, expected.map((f) => ({ name: f.name, src: f.src, masks: f.masks.map((m) => m.name) })), `${c.name} (${template})`);
      }
    }
  });
}

test('the renderer switch: CARD_RENDERER or the name given; an unknown one is refused', async () => {
  assert.equal(rendererName(''), 'cardconjurer');
  assert.equal(rendererName('cardconjurer'), 'cardconjurer');
  assert.equal(rendererName('skia'), 'skia');
  assert.throws(() => rendererName('nope'), /unknown renderer "nope" \(available: cardconjurer, skia\)/);
  await assert.rejects(openRenderer({ renderer: 'nope' }), /unknown renderer/);
});
