import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger, configureLogging, setLogSink } from '../src/util/logger.js';

function capture(fn) {
  const lines = [];
  const prev = setLogSink((level, line) => lines.push([level, line]));
  try { fn(); } finally { setLogSink(prev); configureLogging({ level: 'info', format: 'pretty' }); }
  return lines;
}

test('pretty lines carry time, level, scope and fields', () => {
  const [[level, line]] = capture(() => createLogger('studio').info('saved card', { id: 'abc', note: 'two words' }));
  assert.equal(level, 'info');
  assert.match(line, /^\d{4}-\d\d-\d\dT[\d:.]+Z INFO  studio  saved card id=abc note="two words"$/);
});

test('level filters lower levels; child scopes nest', () => {
  const lines = capture(() => {
    configureLogging({ level: 'warn' });
    const log = createLogger('studio').child('render');
    log.info('hidden'); log.warn('shown'); log.error('also', new Error('boom'));
  });
  assert.deepEqual(lines.map(([l]) => l), ['warn', 'error']);
  assert.match(lines[0][1], /WARN  studio:render  shown$/);
  assert.match(lines[1][1], /also error=boom$/);
});

test('plain loggers print just the message', () => {
  const lines = capture(() => createLogger('render', { plain: true }).info('✓ card.png', { ms: 12 }));
  assert.deepEqual(lines, [['info', '✓ card.png ms=12']]);
});

test('json format', () => {
  const lines = capture(() => { configureLogging({ format: 'json' }); createLogger('http', { plain: true }).debug('x'); createLogger('http').warn('slow', { ms: 900 }); });
  assert.equal(lines.length, 1);
  const o = JSON.parse(lines[0][1]);
  assert.deepEqual({ ...o, time: undefined }, { time: undefined, level: 'warn', scope: 'http', msg: 'slow', ms: 900 });
});
