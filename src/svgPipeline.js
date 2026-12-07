import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { exportTo3MF } from 'three-3mf-exporter';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import ClipperLib from 'clipper-lib';
import polygonClipping from 'polygon-clipping';
import { getTransform, identityTransform, transformPoint } from './itemTransform.js';
import { createSketchGeometry } from './geometry/sketch.js';
import { applySketchTransform, isSketch } from './geometry/sketchTransform.js';
import { BASE_PLATE_TARGET } from './geometry/cutoutTargets.js';
import { isWatertightMesh, removeDegenerateTriangles } from './geometry/meshValidation.js';

const loader = new SVGLoader();
const stlExporter = new STLExporter();
const CLIPPER_SCALE = 1000;

export class UnsupportedClipPathError extends Error {}

function boxesOverlapInVolume(a, b) {
  return a.min.x < b.max.x && a.max.x > b.min.x &&
    a.min.y < b.max.y && a.max.y > b.min.y &&
    a.min.z < b.max.z && a.max.z > b.min.z;
}

/**
 * Remove consecutive near-duplicate points so ExtrudeGeometry never hits
 * zero-length edges or NaN normals.
 */
function cleanRing(points, flipY = false, minArea = 1e-6) {
  const out = [];
  const epsSq = 1e-8;
  for (const pt of points) {
    const x = Array.isArray(pt) ? pt[0] : pt.x;
    const rawY = Array.isArray(pt) ? pt[1] : pt.y;
    const y = flipY ? -rawY : rawY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const prev = out[out.length - 1];
    if (!prev || (x - prev.x) ** 2 + (y - prev.y) ** 2 > epsSq) {
      out.push(new THREE.Vector2(x, y));
    }
  }
  if (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if ((first.x - last.x) ** 2 + (first.y - last.y) ** 2 <= epsSq) {
      out.pop();
    }
  }
  if (out.length < 3) return null;
  if (Math.abs(THREE.ShapeUtils.area(out)) < minArea) return null;
  return out;
}

/**
 * Deduplicate an open or closed polyline without discarding 0-area lines.
 */
function cleanPolyline(points, flipY = false) {
  const out = [];
  const epsSq = 1e-8;
  for (const pt of points) {
    const x = pt.x;
    const y = flipY ? -pt.y : pt.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const prev = out[out.length - 1];
    if (!prev || (x - prev.x) ** 2 + (y - prev.y) ** 2 > epsSq) {
      out.push(new THREE.Vector2(x, y));
    }
  }
  return out;
}

function gradientAverageColor(xml, colorStr, seen = new Set()) {
  const id = /^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/i.exec(colorStr?.trim() || '')?.[1];
  if (!id || seen.has(id)) return null;
  seen.add(id);
  const node = Array.from(xml.querySelectorAll('[id]')).find((el) => el.getAttribute('id') === id);
  if (!node) return null;
  const stops = Array.from(node.querySelectorAll('stop'));
  if (!stops.length) {
    const href = node.getAttribute('href') || node.getAttribute('xlink:href');
    if (href?.startsWith('#')) return gradientAverageColor(xml, `url(${href})`, seen);
  }
  const total = [0, 0, 0];
  let count = 0;
  for (const stop of stops) {
    const styleColor = /stop-color\s*:\s*([^;]+)/i.exec(stop.getAttribute('style') || '')?.[1];
    const value = (styleColor || stop.getAttribute('stop-color') || 'black').trim();
    try {
      const rgb = new THREE.Color().setStyle(value).getRGB({}, THREE.SRGBColorSpace);
      total[0] += rgb.r;
      total[1] += rgb.g;
      total[2] += rgb.b;
      count += 1;
    } catch {
      // Ignore unparsable stops
    }
  }
  if (!count) return null;
  const average = new THREE.Color().setRGB(total[0] / count, total[1] / count, total[2] / count, THREE.SRGBColorSpace);
  return `#${average.getHexString()}`;
}

function resolveStyleColorHex(colorStr, fallbackColor, xml) {
  if (/^url\(/i.test(colorStr?.trim() || '')) {
    return gradientAverageColor(xml, colorStr) || `#${fallbackColor.getHexString()}`;
  }
  try {
    if (colorStr && colorStr !== 'none' && colorStr !== 'transparent') {
      return `#${new THREE.Color().setStyle(colorStr).getHexString()}`;
    }
  } catch {
    // Fall back to SVGLoader parsed color
  }
  return `#${fallbackColor.getHexString()}`;
}

/**
 * Convert a stroked SVG ShapePath into filled 2D contour/hole descriptors using ClipperLib.
 */
function strokePathToShapes(path, style, curveSegments, flipY) {
  const strokeWidth = Math.max(0.1, Number(style.strokeWidth) || 1);
  const delta = (strokeWidth / 2) * CLIPPER_SCALE;

  const joinType =
    style.strokeLinejoin === 'round'
      ? ClipperLib.JoinType.jtRound
      : style.strokeLinejoin === 'bevel'
        ? ClipperLib.JoinType.jtSquare
        : ClipperLib.JoinType.jtMiter;

  const openEndType =
    style.strokeLinecap === 'round'
      ? ClipperLib.EndType.etOpenRound
      : style.strokeLinecap === 'square'
        ? ClipperLib.EndType.etOpenSquare
        : ClipperLib.EndType.etOpenButt;

  const miterLimit = Math.max(1, Number(style.strokeMiterlimit) || 2.0);
  const arcTolerance = Math.max(20, Math.round(delta / 24));
  const tagName = path.userData?.node?.tagName?.toLowerCase() || '';
  const alwaysClosedTag = ['rect', 'circle', 'ellipse', 'polygon'].includes(tagName);

  const co = new ClipperLib.ClipperOffset(miterLimit, arcTolerance);
  let added = 0;

  for (const subPath of path.subPaths || []) {
    const pts = cleanPolyline(subPath.getPoints(curveSegments), flipY);
    if (pts.length < 2) continue;

    const first = pts[0];
    const last = pts[pts.length - 1];
    const endsMeet =
      pts.length > 2 && (first.x - last.x) ** 2 + (first.y - last.y) ** 2 < 1e-4;
    const isClosed = alwaysClosedTag || subPath.autoClose === true || endsMeet;

    const cPath = [];
    const limit = isClosed && endsMeet ? pts.length - 1 : pts.length;
    for (let i = 0; i < limit; i++) {
      cPath.push({
        X: Math.round(pts[i].x * CLIPPER_SCALE),
        Y: Math.round(pts[i].y * CLIPPER_SCALE),
      });
    }
    if (cPath.length < 2) continue;

    co.AddPath(
      cPath,
      joinType,
      isClosed ? ClipperLib.EndType.etClosedLine : openEndType
    );
    added += 1;
  }

  if (!added) return [];

  const solution = new ClipperLib.Paths();
  co.Execute(solution, delta);
  if (!solution.length) return [];

  const outers = [];
  const holes = [];
  for (const ring of solution) {
    const area = ClipperLib.Clipper.Area(ring);
    if (area > 1) outers.push({ ring, area, holes: [] });
    else if (area < -1) holes.push(ring);
  }

  outers.sort((a, b) => a.area - b.area);
  for (const hole of holes) {
    if (!hole.length) continue;
    const probe = hole[0];
    for (const outer of outers) {
      if (ClipperLib.Clipper.PointInPolygon(probe, outer.ring) !== 0) {
        outer.holes.push(hole);
        break;
      }
    }
  }

  const result = [];
  for (const outer of outers) {
    const contour = cleanRing(
      outer.ring.map((p) => ({ x: p.X / CLIPPER_SCALE, y: p.Y / CLIPPER_SCALE })),
      false
    );
    if (!contour) continue;
    const holeRings = [];
    for (const h of outer.holes) {
      const cleanedHole = cleanRing(
        h.map((p) => ({ x: p.X / CLIPPER_SCALE, y: p.Y / CLIPPER_SCALE })),
        false
      );
      if (cleanedHole) holeRings.push(cleanedHole);
    }
    result.push({ contour, holes: holeRings });
  }
  return result;
}

function inlineStyleProperty(node, name) {
  const declarations = (node.getAttribute('style') || '').split(';');
  for (const declaration of declarations.reverse()) {
    const colon = declaration.indexOf(':');
    if (colon >= 0 && declaration.slice(0, colon).trim().toLowerCase() === name) {
      return declaration.slice(colon + 1).trim();
    }
  }
  return null;
}

function clipPathsForNode(node, curveSegments, flipY, cache) {
  const clips = [];
  for (let target = node; target; target = target.parentElement) {
    const value = inlineStyleProperty(target, 'clip-path') || target.getAttribute('clip-path');
    if (!value || value === 'none') continue;
    if (cache.has(target)) {
      clips.push(cache.get(target));
      continue;
    }

    const match = /^url\(\s*(['"]?)#([^'")\s]+)\1\s*\)$/.exec(value.trim());
    const clip = match && node.ownerDocument.getElementById(match[2]);
    if (!clip || clip.localName !== 'clipPath') {
      throw new UnsupportedClipPathError(`Unsupported or missing SVG clip path: ${value}`);
    }
    const units = clip.getAttribute('clipPathUnits');
    if (units && units !== 'userSpaceOnUse') {
      throw new UnsupportedClipPathError(`Unsupported SVG clipPathUnits: ${units}`);
    }
    const supportedTags = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line']);
    if ([clip, ...clip.querySelectorAll('*')].some((element) =>
      (element !== clip && !supportedTags.has(element.localName)) ||
      ['clip-path', 'mask'].some((name) => {
        const property = inlineStyleProperty(element, name) || element.getAttribute(name);
        return property && property.trim() !== 'none';
      })
    )) {
      throw new UnsupportedClipPathError('Nested, referenced, or unsupported SVG clip path content.');
    }

    const doc = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'image/svg+xml');
    let parent = doc.documentElement;
    const ancestors = [];
    for (let ancestor = target; ancestor; ancestor = ancestor.parentElement) ancestors.unshift(ancestor);
    for (const ancestor of [...ancestors, clip]) {
      const transform = ancestor.getAttribute('transform');
      if (!transform) continue;
      const group = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.setAttribute('transform', transform);
      parent.appendChild(group);
      parent = group;
    }
    for (const child of clip.children) parent.appendChild(doc.importNode(child, true));

    const inheritedClipRule = inlineStyleProperty(clip, 'clip-rule') || clip.getAttribute('clip-rule');
    if (inheritedClipRule) parent.setAttribute('fill-rule', inheritedClipRule);
    for (const element of parent.querySelectorAll('*')) {
      const clipRule = inlineStyleProperty(element, 'clip-rule') || element.getAttribute('clip-rule');
      if (clipRule) {
        element.setAttribute('fill-rule', clipRule);
        element.setAttribute('style', `${element.getAttribute('style') || ''};fill-rule:${clipRule}`);
      }
    }

    const clipData = loader.parse(new XMLSerializer().serializeToString(doc));
    const polygons = [];
    for (const path of clipData.paths) {
      const style = path.userData?.style || {};
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      for (const shape of SVGLoader.createShapes(path)) {
        const extracted = shape.extractPoints(curveSegments);
        const contour = cleanRing(extracted.shape, flipY);
        if (!contour) continue;
        const holes = extracted.holes.map((ring) => cleanRing(ring, flipY)).filter(Boolean);
        polygons.push(toClipPolygon({ contour, holes }, 0, 0, 1));
      }
    }
    cache.set(target, polygons);
    clips.push(polygons);
  }
  return clips;
}

function clipShape(contour, holes, clips) {
  let pieces = [toClipPolygon({ contour, holes }, 0, 0, 1)];
  for (const polygons of clips) {
    const next = [];
    for (const piece of pieces) {
      const pieceBounds = computePolygonAabb(piece);
      const accepted = [];
      for (const polygon of polygons) {
        const bounds = computePolygonAabb(polygon);
        if (!aabbOverlaps(pieceBounds, bounds, 0)) continue;
        let result = polygonClipping.intersection([piece], [polygon]);
        const overlapping = accepted.filter((entry) => aabbOverlaps(bounds, entry.bounds, 0));
        if (result.length && overlapping.length) {
          result = polygonClipping.difference(result, ...overlapping.map((entry) => [entry.polygon]));
        }
        for (const clipped of result) {
          next.push(clipped);
          accepted.push({ polygon: clipped, bounds: computePolygonAabb(clipped) });
        }
      }
    }
    pieces = next;
  }
  return pieces.map((polygon) => ({
    contour: cleanRing(polygon[0], false),
    holes: polygon.slice(1).map((ring) => cleanRing(ring, false)).filter(Boolean),
  })).filter((shape) => shape.contour);
}

/**
 * Parse an SVG string into normalized shape descriptors (raw 2D point rings
 * before mm scaling, preserving original SVG colors, fills, strokes, and holes).
 */
export function parseSvgShapes(
  svgMarkup,
  curveSegments = 12,
  flipY = true,
  includeStrokes = true,
  { ignoreClipPaths = false } = {}
) {
  const data = loader.parse(svgMarkup);
  const items = [];
  const warnings = [];
  if (data.xml.querySelector('image')) {
    warnings.push('SVG images are not imported as geometry.');
  }
  if (data.paths.some((path) => /^url\(/i.test(path.userData?.style?.fill?.trim() || ''))) {
    warnings.push('SVG gradients are imported as their average color, and patterns are not supported.');
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  let shapeCounter = 0;
  const clipCache = new Map();

  const pushItem = (contour, holes, colorHex, baseLabel, isStroke = false) => {
    for (const p of contour) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    shapeCounter += 1;
    const label = baseLabel
      ? isStroke
        ? `${baseLabel} (stroke)`
        : baseLabel
      : isStroke
        ? `Stroke ${shapeCounter}`
        : `Shape ${shapeCounter}`;

    items.push({
      id: `shape-${shapeCounter}`,
      label,
      defaultColor: colorHex,
      color: colorHex,
      visible: true,
      role: 'solid',
      customDepth: null,
      zOffset: 0,
      transform: identityTransform(),
      isStroke,
      contour,
      holes,
    });
  };

  for (const path of data.paths) {
    const style = path.userData?.style || {};
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (style.opacity !== undefined && Number(style.opacity) === 0) continue;

    const nodeId = path.userData?.node?.id;
    const baseLabel = nodeId ? `#${nodeId}` : '';
    const hasFill =
      style.fill !== 'none' &&
      style.fill !== 'transparent' &&
      (style.fillOpacity === undefined || Number(style.fillOpacity) !== 0);
    const hasStroke =
      includeStrokes &&
      style.stroke &&
      style.stroke !== 'none' &&
      style.stroke !== 'transparent' &&
      (style.strokeOpacity === undefined || Number(style.strokeOpacity) !== 0);
    if (!hasFill && !hasStroke) continue;

    const clips = ignoreClipPaths ? [] : clipPathsForNode(path.userData.node, curveSegments, flipY, clipCache);
    const pushClipped = (contour, holes, colorHex, isStroke) => {
      const shapes = clips.length ? clipShape(contour, holes, clips) : [{ contour, holes }];
      for (const shape of shapes) {
        pushItem(shape.contour, shape.holes, colorHex, baseLabel, isStroke);
      }
    };

    if (hasFill) {
      const fillColorHex = resolveStyleColorHex(style.fill, path.color, data.xml);
      const shapes = SVGLoader.createShapes(path);
      for (const shape of shapes) {
        const extracted = shape.extractPoints(curveSegments);
        const contour = cleanRing(extracted.shape, flipY);
        if (!contour) continue;

        const holes = [];
        for (const holePts of extracted.holes) {
          const cleanedHole = cleanRing(holePts, flipY);
          if (cleanedHole) holes.push(cleanedHole);
        }
        pushClipped(contour, holes, fillColorHex, false);
      }
    }

    if (hasStroke) {
      const strokeColorHex = resolveStyleColorHex(style.stroke, path.color, data.xml);
      const strokeShapes = strokePathToShapes(path, style, curveSegments, flipY);
      for (const s of strokeShapes) {
        pushClipped(s.contour, s.holes, strokeColorHex, true);
      }
    }
  }

  if (items.length === 0 || !Number.isFinite(minX)) {
    return {
      items: [],
      warnings,
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
    };
  }

  return {
    items,
    warnings,
    bounds: {
      minX,
      minY,
      maxX,
      maxY,
      width: maxX - minX,
      height: maxY - minY,
    },
  };
}

function toClosedClipRing(vec2List, cx, cy, scale, transform) {
  const ring = vec2List.map((p) => {
    const [x, y] = transformPoint(transform, p.x, p.y);
    return [(x - cx) * scale, (y - cy) * scale];
  });
  if (ring.length > 0) {
    ring.push([ring[0][0], ring[0][1]]);
  }
  return ring;
}

function toClipPolygon(item, cx, cy, scale) {
  if (item.primitive) {
    cx = 0;
    cy = 0;
    scale = 1;
  }
  const transform = getTransform(item);
  const outer = toClosedClipRing(item.contour, cx, cy, scale, transform);
  const holes = item.holes.map((h) => toClosedClipRing(h, cx, cy, scale, transform));
  return [outer, ...holes];
}

function computePolygonAabb(clipPoly) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of clipPoly[0]) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function aabbOverlaps(a, b, eps = 1e-4) {
  return (
    a.maxX > b.minX + eps &&
    a.minX < b.maxX - eps &&
    a.maxY > b.minY + eps &&
    a.minY < b.maxY - eps
  );
}

function multiPolygonArea(multiPoly) {
  let total = 0;
  for (const poly of multiPoly) {
    if (!poly.length) continue;
    const outer = cleanRing(poly[0], false, 0);
    if (outer) total += Math.abs(THREE.ShapeUtils.area(outer));
    for (let h = 1; h < poly.length; h++) {
      const hole = cleanRing(poly[h], false, 0);
      if (hole) total -= Math.abs(THREE.ShapeUtils.area(hole));
    }
  }
  return total;
}

function multiPolygonToThreeShapes(multiPoly) {
  const shapes = [];
  for (const poly of multiPoly) {
    if (!poly.length) continue;
    const contourPts = cleanRing(poly[0], false, 1e-4);
    if (!contourPts) continue;
    if (THREE.ShapeUtils.isClockWise(contourPts)) {
      contourPts.reverse();
    }
    const shape = new THREE.Shape(contourPts);

    for (let h = 1; h < poly.length; h++) {
      const holePts = cleanRing(poly[h], false, 1e-4);
      if (!holePts) continue;
      if (!THREE.ShapeUtils.isClockWise(holePts)) {
        holePts.reverse();
      }
      shape.holes.push(new THREE.Path(holePts));
    }
    shapes.push(shape);
  }
  return shapes;
}

function buildRoundedRectShape(width, height, radius) {
  const w = width;
  const h = height;
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const x = -w / 2;
  const y = -h / 2;

  const shape = new THREE.Shape();
  if (r <= 0.01) {
    shape.moveTo(x, y);
    shape.lineTo(x + w, y);
    shape.lineTo(x + w, y + h);
    shape.lineTo(x, y + h);
    shape.closePath();
    return shape;
  }

  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

function extrudeGrounded(threeShape, depth, bevelOpts) {
  const geo = new THREE.ExtrudeGeometry(threeShape, {
    depth,
    bevelEnabled: Boolean(bevelOpts?.enabled),
    bevelSize: bevelOpts?.size ?? 0.4,
    bevelThickness: bevelOpts?.thickness ?? 0.4,
    bevelSegments: bevelOpts?.segments ?? 2,
    curveSegments: 1,
  });
  geo.computeBoundingBox();
  if (geo.boundingBox && geo.boundingBox.min.z !== 0) {
    geo.translate(0, 0, -geo.boundingBox.min.z);
    geo.computeBoundingBox();
  }
  return geo;
}

/**
 * Build a Z-up (slicer coordinate space) THREE.Group in millimeter units,
 * applying the model's SVG units and independent sketch transforms.
 * Returns { group, ghostGroup, dimensions, triangles, visibleCount }.
 */
export function buildModelGroup(model, options) {
  const {
    targetWidth,
    defaultDepth,
    overlapMode = 'cutout',
    bevelEnabled = false,
    bevelSize = 0.4,
    bevelThickness = 0.4,
    bevelSegments = 2,
    baseEnabled,
    baseThickness,
    basePadding,
    baseRadius,
    baseColor,
    wireframe,
    selectedShapeIds,
  } = options;

  const selectedSet =
    selectedShapeIds instanceof Set
      ? selectedShapeIds
      : new Set(selectedShapeIds || []);

  const group = new THREE.Group();
  const ghostGroup = new THREE.Group();
  const errors = [];
  const { items, bounds } = model;

  if (!items.length) {
    return {
      group,
      ghostGroup,
      dimensions: { width: 0, height: 0, depth: 0 },
      triangles: 0,
      visibleCount: 0,
      errors,
    };
  }

  const bevelOpts = {
    enabled: bevelEnabled,
    size: Math.max(0.05, bevelSize),
    thickness: Math.max(0.05, bevelThickness),
    segments: Math.max(1, Math.round(bevelSegments)),
  };

  const hasSvgBounds = bounds.width > 0;
  const scale = hasSvgBounds ? targetWidth / bounds.width : 1;
  const scaledHeight = bounds.height * scale;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const zBase = baseEnabled && hasSvgBounds ? Math.max(0.2, baseThickness) : 0;

  const solidParts = [];

  if (baseEnabled && hasSvgBounds) {
    const plateW = targetWidth + basePadding * 2;
    const plateH = scaledHeight + basePadding * 2;
    const plateShape = buildRoundedRectShape(plateW, plateH, baseRadius);
    const plateGeo = new THREE.ExtrudeGeometry(plateShape, {
      depth: zBase,
      bevelEnabled: false,
      curveSegments: 16,
    });
    const plateMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(baseColor),
      roughness: 0.55,
      metalness: 0.08,
      wireframe,
    });
    solidParts.push({
      geometry: plateGeo,
      material: plateMat,
      zStart: 0,
      name: 'Base Plate',
      userData: { isBasePlate: true, colorHex: baseColor.toLowerCase() },
    });
  }

  const visibleEntries = items
    .filter((item) => !isSketch(item) && item.visible)
    .map((item) => {
      const poly = toClipPolygon(item, cx, cy, scale);
      return {
        item,
        poly,
        aabb: computePolygonAabb(poly),
        depth: Math.max(0.2, item.customDepth ?? defaultDepth),
        zOffset: Number(item.zOffset) || 0,
      };
    });

  const solidEntries = visibleEntries.filter((e) => e.item.role !== 'cutout');
  const cutoutEntries = visibleEntries.filter((e) => e.item.role === 'cutout');

  // Build 3D CSG brushes for any Cutout shapes
  const cutoutBrushes = [];
  for (const entry of cutoutEntries) {
    const { item, poly, depth, zOffset } = entry;
    const shapes = multiPolygonToThreeShapes([poly]);
    const zStart = zBase + zOffset;
    const isSelected = selectedSet.has(item.id);

    for (const threeShape of shapes) {
      const geo = extrudeGrounded(threeShape, depth, null);
      const brush = new Brush(geo, new THREE.MeshBasicMaterial());
      brush.position.z = zStart;
      brush.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(brush);
      cutoutBrushes.push({ brush, box, label: item.label, targets: null });

      if (isSelected) {
        const ghostMat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          wireframe: true,
          transparent: true,
          opacity: 0.65,
        });
        const ghostMesh = new THREE.Mesh(geo.clone(), ghostMat);
        ghostMesh.position.z = zStart;
        ghostGroup.add(ghostMesh);
      }
    }
  }

  for (const item of items) {
    if (!isSketch(item) || item.role !== 'cutout' || item.depth === 0 || item.visible === false) continue;
    const geo = createSketchGeometry(item.plane, item.points, item.depth, item.reverse);
    const brush = new Brush(geo, new THREE.MeshBasicMaterial());
    applySketchTransform(brush, item);
    brush.updateMatrixWorld(true);
    cutoutBrushes.push({
      brush, box: new THREE.Box3().setFromObject(brush), label: item.label,
      targets: new Set(item.cutoutTargets || []),
    });
    if (selectedSet.has(item.id)) {
      const ghost = new THREE.Mesh(geo.clone(), new THREE.MeshBasicMaterial({
        color: 0xef4444, wireframe: true, transparent: true, opacity: 0.65,
      }));
      applySketchTransform(ghost, item);
      ghostGroup.add(ghost);
    }
  }

  const stackedEntries = [];
  let visibleCount = 0;

  for (let i = 0; i < solidEntries.length; i++) {
    const entry = solidEntries[i];
    const { item, poly, aabb, depth, zOffset } = entry;
    let targetMultiPoly = [poly];
    let zStart = zBase + zOffset;

    if (overlapMode === 'cutout') {
      const upperOverlaps = [];
      for (let j = i + 1; j < solidEntries.length; j++) {
        if (aabbOverlaps(aabb, solidEntries[j].aabb)) {
          upperOverlaps.push(solidEntries[j].poly);
        }
      }
      if (upperOverlaps.length > 0) {
        try {
          targetMultiPoly = polygonClipping.difference([poly], ...upperOverlaps);
        } catch (err) {
          console.warn(`[SVG to STL] Clip fallback for ${item.label}:`, err);
          targetMultiPoly = [poly];
        }
      }
    } else if (overlapMode === 'stack') {
      let stackBase = zBase;
      for (const prev of stackedEntries) {
        if (!aabbOverlaps(aabb, prev.aabb)) continue;
        try {
          const inter = polygonClipping.intersection([poly], [prev.poly]);
          if (inter.length > 0 && multiPolygonArea(inter) > 1e-4) {
            stackBase = Math.max(stackBase, prev.zTop);
          }
        } catch {
          // Ignore intersection check errors
        }
      }
      zStart = stackBase + zOffset;
      const topHeight = bevelOpts.enabled && !item.primitive ? depth + bevelOpts.thickness * 2 : depth;
      stackedEntries.push({ poly, aabb, zTop: zStart + topHeight });
    }

    const threeShapes = multiPolygonToThreeShapes(targetMultiPoly);
    if (!threeShapes.length) continue;

    const isSelected = selectedSet.has(item.id);
    visibleCount += 1;

    for (const threeShape of threeShapes) {
      const geo = extrudeGrounded(threeShape, depth, item.primitive ? null : bevelOpts);
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(item.color),
        emissive: isSelected ? new THREE.Color(0x2563eb) : new THREE.Color(0x000000),
        emissiveIntensity: isSelected ? 0.35 : 0,
        roughness: 0.45,
        metalness: 0.1,
        wireframe,
      });
      solidParts.push({
        geometry: geo,
        material: mat,
        zStart,
        name: item.label,
        userData: {
          shapeId: item.id,
          colorHex: item.color.toLowerCase(),
        },
      });
    }
  }

  let hasSketchBody = false;
  for (const item of items) {
    if (!isSketch(item) || item.role === 'cutout' || item.depth === 0 || item.visible === false) continue;
    const geometry = createSketchGeometry(item.plane, item.points, item.depth, item.reverse);
    const selected = selectedSet.has(item.id);
    const material = new THREE.MeshStandardMaterial({
      color: item.color, roughness: 0.45, metalness: 0.1, wireframe,
      emissive: selected ? 0x2563eb : 0x000000, emissiveIntensity: selected ? 0.35 : 0,
    });
    solidParts.push({
      geometry, material, sketch: item, name: item.label,
      userData: { colorHex: item.color.toLowerCase(), sketchId: item.id, shapeId: item.id },
    });
    visibleCount++;
    hasSketchBody = true;
  }

  // Apply 3D CSG subtraction if any cutout shapes are active
  const evaluator = cutoutBrushes.length > 0 ? new Evaluator() : null;
  const sketchEvaluator = cutoutBrushes.length > 0 ? new Evaluator() : null;
  if (sketchEvaluator) {
    sketchEvaluator.useCDTClipping = true;
    sketchEvaluator.useGroups = false;
  }
  let totalTriangles = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const part of solidParts) {
    let finalGeo = part.geometry;
    let finalPosZ = part.zStart ?? 0;

    if (evaluator) {
      let currentBrush = new Brush(part.geometry, part.material);
      if (part.sketch) applySketchTransform(currentBrush, part.sketch);
      else currentBrush.position.z = part.zStart;
      currentBrush.updateMatrixWorld(true);
      let solidBox = new THREE.Box3().setFromObject(currentBrush);
      let didCut = false;
      const targetId = part.userData.isBasePlate ? BASE_PLATE_TARGET : part.userData.shapeId;
      const validateResult = Boolean(part.sketch || cutoutBrushes.some((cut) =>
        cut.targets?.has(targetId) && boxesOverlapInVolume(solidBox, cut.box)));

      for (const cut of cutoutBrushes) {
        if (cut.targets && !cut.targets.has(targetId)) continue;
        if (!boxesOverlapInVolume(solidBox, cut.box)) continue;
        try {
          const resultBrush = (validateResult ? sketchEvaluator : evaluator).evaluate(currentBrush, cut.brush, SUBTRACTION);
          if (validateResult && (!removeDegenerateTriangles(resultBrush) || !isWatertightMesh(resultBrush))) {
            resultBrush.geometry.dispose();
            throw new Error('The resulting mesh is not watertight; adjust the intersecting geometry.');
          }
          if (didCut) currentBrush.geometry.dispose();
          else part.geometry.dispose();
          currentBrush = resultBrush;
          currentBrush.updateMatrixWorld(true);
          solidBox = new THREE.Box3().setFromObject(currentBrush);
          didCut = true;
        } catch (err) {
          errors.push(`Cutout "${cut.label}" failed on "${part.name}": ${err.message}`);
          console.error('[SVG to STL] CSG subtraction failed:', err);
        }
      }

      if (didCut) {
        finalGeo = currentBrush.geometry;
        finalPosZ = currentBrush.position.z;
      }
    }

    const triCount = finalGeo.index
      ? finalGeo.index.count / 3
      : finalGeo.attributes.position.count / 3;
    if (triCount <= 0) {
      finalGeo.dispose();
      part.material.dispose();
      continue;
    }

    if (!finalGeo.boundingBox) finalGeo.computeBoundingBox();
    if (finalGeo.boundingBox) {
      minZ = Math.min(minZ, finalGeo.boundingBox.min.z + finalPosZ);
      maxZ = Math.max(maxZ, finalGeo.boundingBox.max.z + finalPosZ);
    }

    const mesh = new THREE.Mesh(finalGeo, part.material);
    if (part.sketch) applySketchTransform(mesh, part.sketch);
    else mesh.position.z = finalPosZ;
    mesh.name = part.name;
    mesh.userData = part.userData;
    group.add(mesh);

    totalTriangles += triCount;
  }

  for (const cut of cutoutBrushes) {
    cut.brush.geometry.dispose();
    cut.brush.material.dispose();
  }

  if (hasSketchBody) {
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());
    return {
      group, ghostGroup,
      dimensions: { width: size.x, height: size.y, depth: size.z },
      triangles: Math.round(totalTriangles), visibleCount, errors,
    };
  }

  const modelBounds = !hasSvgBounds ? new THREE.Box3().setFromObject(group) : null;
  const finalW = hasSvgBounds ? (baseEnabled ? targetWidth + basePadding * 2 : targetWidth)
    : modelBounds.isEmpty() ? 0 : modelBounds.max.x - modelBounds.min.x;
  const finalH = hasSvgBounds ? (baseEnabled ? scaledHeight + basePadding * 2 : scaledHeight)
    : modelBounds.isEmpty() ? 0 : modelBounds.max.y - modelBounds.min.y;
  const depthSpan = Number.isFinite(maxZ) && Number.isFinite(minZ) ? Math.max(0, maxZ - minZ) : 0;

  return {
    group,
    ghostGroup,
    dimensions: {
      width: finalW,
      height: finalH,
      depth: depthSpan,
    },
    triangles: Math.round(totalTriangles),
    visibleCount,
    errors,
  };
}

/**
 * Export a THREE.Object3D (already in Z-up mm space) to a binary STL Blob.
 */
export function exportObjectToBinaryStlBlob(object3d) {
  const exportRoot = object3d.clone(true);
  exportRoot.updateMatrixWorld(true);
  const dataView = stlExporter.parse(exportRoot, { binary: true });
  return new Blob([dataView], { type: 'application/octet-stream' });
}

/**
 * Export a THREE.Group (already in Z-up mm space) to a multi-color 3MF Blob
 * compatible with Bambu Studio, OrcaSlicer, and PrusaSlicer.
 */
export async function exportObjectTo3mfBlob(zUpGroup, title = 'SVG to STL Model') {
  zUpGroup.updateMatrixWorld(true);
  return exportTo3MF(zUpGroup, {
    metadata: {
      Application: 'Electronics Inventory - SVG to STL Plugin',
      ApplicationTitle: title,
    },
  });
}

/**
 * Group visible meshes in the Z-up group by colorHex and export one STL Blob
 * per color for multi-material / AMS 3D printing.
 */
export function exportByColorGroups(zUpGroup) {
  const byColor = new Map();
  for (const child of zUpGroup.children) {
    if (!child.isMesh) continue;
    const key = (child.userData?.colorHex || '#cccccc').replace('#', '');
    if (!byColor.has(key)) {
      byColor.set(key, new THREE.Group());
    }
    const clone = new THREE.Mesh(child.geometry, child.material);
    clone.position.copy(child.position);
    clone.rotation.copy(child.rotation);
    clone.scale.copy(child.scale);
    byColor.get(key).add(clone);
  }

  const outputs = [];
  for (const [colorKey, group] of byColor.entries()) {
    outputs.push({
      colorKey,
      blob: exportObjectToBinaryStlBlob(group),
    });
  }
  return outputs;
}

export function disposeGroup(group) {
  if (!group) return;
  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.geometry?.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material?.dispose();
      }
    }
  });
}
