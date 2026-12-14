import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixHindi, speechFixer } from '../src/ai/speech.js';

test('Huddle always speaks of herself as a woman', () => {
  assert.equal(fixHindi('मैं कोशिश कर रहा हूँ।'), 'मैं कोशिश कर रही हूँ।');
  assert.equal(fixHindi('मैं बताऊँगा, मैं समझ सकता हूँ।'), 'मैं बताऊँगी, मैं समझ सकती हूँ।');
});

test('words about other people, and "here", are left alone', () => {
  for (const text of ['Raju आ रहा है।', 'मैं यहाँ हूँ।', 'वह आएगा।', 'Mehta-ji को call लगा है।', 'I am here.']) {
    assert.equal(fixHindi(text), text);
  }
});

test('glued Hindi and English words are separated', () => {
  assert.equal(fixHindi('आपका परfamily'), 'आपका पर family');
});

test('a reply is fixed the same way however it is cut into pieces', () => {
  const text = 'घबराइए मत, मैं अभी कोशिश कर रहा हूँ। Raju भी आ रहा है, मैं बताऊँगा';
  for (const size of [1, 2, 3, 7, 200]) {
    let heard = '';
    const fixer = speechFixer((piece) => (heard += piece));
    for (let i = 0; i < text.length; i += size) fixer.push(text.slice(i, i + size));
    fixer.flush();
    assert.equal(heard, fixHindi(text));
  }
});

test('a name the model half turned into Hindi is written in full', () => {
  assert.equal(fixHindi('रamesh-ji की दवाई', ['Ramesh-ji']), 'Ramesh-ji की दवाई');
  assert.equal(fixHindi('रamesh-जी की दवाई', ['Ramesh-ji']), 'Ramesh-ji की दवाई');
  assert.equal(fixHindi('Ramesh-ji की दवाई', ['Ramesh-ji']), 'Ramesh-ji की दवाई');
});
