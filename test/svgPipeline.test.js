import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { ShapeUtils } from 'three';
import { parseSvgShapes } from '../src/svgPipeline.js';

const { window } = new JSDOM('');
globalThis.DOMParser = window.DOMParser;
globalThis.XMLSerializer = window.XMLSerializer;

function area(item) {
  return Math.abs(ShapeUtils.area(item.contour)) -
    item.holes.reduce((total, hole) => total + Math.abs(ShapeUtils.area(hole)), 0);
}

test('imports clipped QR-like modules as separate colored shapes', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">
    <defs>
      <clipPath id="modules">
        <rect x="1" y="1" width="2" height="2"/>
        <rect x="6" y="1" width="2" height="2"/>
      </clipPath>
    </defs>
    <rect width="10" height="5" fill="#ffffff"/>
    <rect width="10" height="5" fill="#112233" clip-path="url('#modules')"/>
  </svg>`;
  const parsed = parseSvgShapes(svg, 12, false);
  assert.equal(parsed.items.length, 3);
  assert.deepEqual(parsed.items.map((item) => item.color), ['#ffffff', '#112233', '#112233']);
  assert.deepEqual(parsed.items.map(area), [50, 4, 4]);
  assert.deepEqual(parsed.items.map((item) => item.id), ['shape-1', 'shape-2', 'shape-3']);
  assert.equal(parseSvgShapes(svg, 12, false, true, { ignoreClipPaths: true }).items.length, 2);
});

test('clips to the painted bounds, unions overlapping clip elements, and honors transforms', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">
    <defs><clipPath id="clip">
      <rect x="1" y="0" width="3" height="2"/>
      <rect x="3" y="0" width="3" height="2"/>
    </clipPath></defs>
    <g transform="translate(10 5)"><rect width="5" height="2" clip-path="url(#clip)"/></g>
  </svg>`;
  const parsed = parseSvgShapes(svg, 12, false);
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items.reduce((total, item) => total + area(item), 0), 8);
  assert.equal(parsed.bounds.minX, 11);
  assert.equal(parsed.bounds.maxX, 15);
  assert.equal(parsed.bounds.minY, 5);
  assert.equal(parsed.bounds.maxY, 7);
});

test('preserves even-odd holes and rejects unsupported clip references', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">
    <defs><clipPath id="ring">
      <path clip-rule="evenodd" d="M0 0H10V10H0Z M2 2H8V8H2Z"/>
    </clipPath></defs>
    <rect width="10" height="10" clip-path="url(#ring)"/>
  </svg>`;
  const parsed = parseSvgShapes(svg, 12, false);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].holes.length, 1);
  assert.equal(area(parsed.items[0]), 64);
  assert.throws(() => parseSvgShapes(svg.replace('url(#ring)', 'url(#missing)')), /missing SVG clip path/);
  assert.throws(() => parseSvgShapes(svg.replace('<clipPath id="ring">', '<clipPath id="ring" clipPathUnits="objectBoundingBox">')), /clipPathUnits/);
});

test('intersects group and element clips without changing unclipped SVGs', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">
    <defs>
      <clipPath id="outer"><rect width="8" height="8"/></clipPath>
      <clipPath id="inner"><rect x="4" y="4" width="8" height="8"/></clipPath>
    </defs>
    <g clip-path="url(#outer)" transform="translate(2 3)">
      <rect width="12" height="12" style="clip-path: url(#inner)"/>
    </g>
  </svg>`;
  const parsed = parseSvgShapes(svg, 12, false);
  assert.equal(parsed.items.length, 1);
  assert.equal(area(parsed.items[0]), 16);
  assert.equal(parsed.bounds.minX, 6);
  assert.equal(parsed.bounds.minY, 7);
  assert.equal(parsed.bounds.maxX, 10);
  assert.equal(parsed.bounds.maxY, 11);

  const plain = parseSvgShapes('<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="3" fill="#ff0000"/></svg>', 12, false);
  assert.equal(plain.items.length, 1);
  assert.equal(plain.items[0].color, '#ff0000');
  assert.equal(area(plain.items[0]), 12);
});

test('reports embedded SVG images that cannot be converted to geometry', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">
    <rect width="4" height="3"/><image href="data:image/png;base64,AA==" width="2" height="2"/>
  </svg>`;
  const parsed = parseSvgShapes(svg);
  assert.equal(parsed.items.length, 1);
  assert.match(parsed.warnings.join(' '), /images are not imported/);
});

test('resolves gradient fills to their average stop color instead of white', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>
    </defs>
    <rect width="10" height="10" fill="url('#g')"/>
  </svg>`;
  const parsed = parseSvgShapes(svg, 12, false);
  assert.equal(parsed.items[0].color, '#800080');
  assert.equal(parsed.warnings.length, 1);
});
