import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

test('guide navigation points to existing sections and assets', () => {
  const guideUrl = new URL('../public/docs/index.html', import.meta.url);
  const doc = new JSDOM(readFileSync(guideUrl, 'utf8')).window.document;
  const links = [...doc.querySelectorAll('a[href^="#"]')];
  assert.ok(links.length > 1);
  for (const link of links) {
    assert.ok(doc.getElementById(link.hash.slice(1)), `Missing target: ${link.hash}`);
  }
  const stylesheet = doc.querySelector('link[rel="stylesheet"]');
  assert.ok(stylesheet);
  assert.ok(existsSync(new URL(stylesheet.getAttribute('href'), guideUrl)));
  assert.equal(doc.querySelector('a.editor-link').getAttribute('href'), '../index.html');
});
