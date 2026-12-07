import { parseSvgShapes } from './svgPipeline.js';

export const emptyBounds = () => ({ minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 });

export function svgSourceName(filename) {
  return filename.replace(/\.svg$/i, '').trim() || 'SVG';
}

export function nextSvgId(sources) {
  const ids = new Set(sources.map((source) => source.id));
  let n = 1;
  while (ids.has(`svg-${n}`)) n++;
  return `svg-${n}`;
}

export function parseSource(source, options, sceneBounds) {
  const parsed = parseSvgShapes(source.svgText, options.curveSegments, options.flipY, options.includeStrokes, {
    ignoreClipPaths: source.legacyClipPaths,
  });
  const reference = source.bounds || parsed.bounds;
  const bounds = sceneBounds?.width > 0 ? sceneBounds : reference;
  const factor = reference.width > 0 ? bounds.width / reference.width : 1;
  const dx = (bounds.minX + bounds.maxX - factor * (reference.minX + reference.maxX)) / 2;
  const yDirection = source.flipY === options.flipY ? 1 : -1;
  const dy = (bounds.minY + bounds.maxY - factor * yDirection * (reference.minY + reference.maxY)) / 2;
  const deletedShapeIds = new Set(source.deletedShapeIds || []);
  for (const item of parsed.items) {
    if (!source.legacyIds) item.id = `${source.id}-${item.id}`;
    item.sourceId = source.id;
    item.source = source;
    if (source.importAsFaces) item.customDepth = 0;
    for (const ring of [item.contour, ...item.holes]) {
      for (const point of ring) {
        point.x = point.x * factor + dx;
        point.y = point.y * factor + dy;
      }
    }
  }
  parsed.items = parsed.items.filter((item) => !deletedShapeIds.has(item.id));
  return { ...parsed, bounds, sourceBounds: reference };
}

export function parseSources(sources, options, sceneBounds) {
  const model = { items: [], warnings: [], bounds: sceneBounds || emptyBounds() };
  for (const source of sources) {
    const parsed = parseSource(source, options, model.bounds);
    if (!model.bounds.width) model.bounds = parsed.bounds;
    for (const item of parsed.items) model.items.push(item);
    for (const warning of parsed.warnings) model.warnings.push(warning);
  }
  return model;
}
