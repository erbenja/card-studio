import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokensInText } from '../src/domain/token.js';
import { tokenColor, toRenderText, applyPatch } from '../src/domain/card.js';

test('reads a creature token with color, P/T, subtypes and keyword abilities', () => {
  assert.deepEqual(tokensInText('At the beginning of your end step, create a 1/1 green Zesty Human creature token with lifelink and haste.'), [{
    name: 'Zesty Human', type: 'Token Creature — Zesty Human', pt: '1/1', tokenColor: 'G', oracle: 'Lifelink, haste',
    phrase: 'create a 1/1 green Zesty Human creature token with lifelink and haste',
  }]);
});

test('multicolor, legendary, named, artifact creature, quoted ability, numbers', () => {
  const [t] = tokensInText('Create two 2/2 red and white Knight creature tokens with first strike, vigilance, and "This creature gets +1/+0 as long as you control a Zesty."');
  assert.equal(t.tokenColor, 'M'); assert.equal(t.type, 'Token Creature — Knight'); assert.equal(t.oracle, 'First strike, vigilance\nThis creature gets +1/+0 as long as you control a Zesty.');
  for (const text of ['create a legendary 3/3 blue Zesty Human Scout creature token named Little Zlatan.', 'create Little Zlatan, a legendary 3/3 blue Zesty Human Scout creature token.']) {
    const [n] = tokensInText(text);
    assert.equal(n.name, 'Little Zlatan', text); assert.equal(n.type, 'Token Legendary Creature — Zesty Human Scout'); assert.equal(n.pt, '3/3');
  }
  const [a] = tokensInText('Create a 1/1 colorless Thopter artifact creature token with flying.');
  assert.deepEqual([a.type, a.tokenColor, a.oracle], ['Token Artifact Creature — Thopter', 'A', 'Flying']);
  assert.equal(tokensInText('create X 1/1 white Spirit creature tokens with flying')[0].pt, '1/1');
});

test('two tokens in one sentence: abilities stop where the next token starts', () => {
  assert.deepEqual(tokensInText('create a 1/1 green Zesty Human creature token with lifelink and a Treasure token.').map((t) => [t.name, t.oracle]),
    [['Zesty Human', 'Lifelink'], ['Treasure', '{T}, Sacrifice this artifact: Add one mana of any color.']]);
  assert.deepEqual(tokensInText('create a 2/2 black Zombie creature token with menace and deathtouch.').map((t) => t.oracle), ['Menace, deathtouch']);
});

test('predefined tokens and text without tokens', () => {
  assert.deepEqual(tokensInText('When this creature enters, create a Treasure token.').map((t) => [t.name, t.type, t.oracle]),
    [['Treasure', 'Token Artifact — Treasure', '{T}, Sacrifice this artifact: Add one mana of any color.']]);
  assert.equal(tokensInText('Create a Food token. Then create a Food token.').length, 1, 'same token once');
  assert.deepEqual(tokensInText('Flying\nWhenever this creature attacks, draw a card.'), []);
});

test('token frame color: explicit, from mana, from type; rendered only for the token template', () => {
  assert.equal(tokenColor({ tokenColor: 'G' }), 'G');
  assert.equal(tokenColor({ mana: '{1}{W}{U}' }), 'M');
  assert.equal(tokenColor({ type: 'Token Artifact — Treasure' }), 'A');
  assert.equal(tokenColor({ type: 'Token Land — Forest' }), 'L');
  assert.equal(toRenderText({ template: 'token', tokenColor: 'R' }).tokenColor, 'R');
  assert.equal(toRenderText({ template: 'regular' }).tokenColor, undefined);
  assert.equal(applyPatch({ footer: {} }, { tokenColor: 'nope' }).tokenColor, '');
});
