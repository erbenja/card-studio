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

test('log files: lines go to a daily file with time, level and scope; old files are pruned', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const { addLogFile, createLogger, setLogSink } = await import('../src/util/logger.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logs-'));
  fs.writeFileSync(path.join(dir, 'studio-2000-01-01.log'), 'old\n');
  const prev = setLogSink(() => {}); // keep the console quiet
  const files = addLogFile(dir, { level: 'info' });
  try {
    createLogger('test').info('hello file', { n: 1 });
    createLogger('test').debug('not at info');
  } finally { files.close(); setLogSink(prev); }
  const names = fs.readdirSync(dir);
  assert.deepEqual(names.filter((f) => f.startsWith('studio-2000')), [], 'old file pruned');
  const text = fs.readFileSync(path.join(dir, names[0]), 'utf8');
  assert.match(text, /^\d{4}-\d{2}-\d{2}T\S+ INFO {2}test {2}hello file n=1\n$/);
  fs.rmSync(dir, { recursive: true, force: true });
});
