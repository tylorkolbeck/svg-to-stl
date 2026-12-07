import { Vector2 } from 'three';

export function reviveHistoryScene(snapshot) {
  for (const item of snapshot.model.items) {
    if (!item.contour) continue;
    item.contour = item.contour.map((point) => new Vector2(point.x, point.y));
    item.holes = item.holes.map((ring) => ring.map((point) => new Vector2(point.x, point.y)));
  }
  return { model: snapshot.model, svgSources: snapshot.svgSources };
}
