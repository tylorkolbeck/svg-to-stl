# Modeling feature plan

The goal is to introduce plane-aware sketches and bodies without losing the
existing SVG editing and export workflows. New sketch planes selected from
faces are fixed in space; they do not follow later changes to the source face.
Existing project-file compatibility is not a requirement for the new model.

## 1. Plane-aware sketches and extrusion

- [x] Select an origin plane or a planar model face as a fixed sketch plane.
- [x] Draw connected lines by clicking, optionally entering segment lengths in
      millimeters. Project pointer positions through the current camera onto
      the sketch plane and snap to the start to close a profile.
- [x] Display closed profiles as faces, retain editable sketch geometry in
      project files, and extrude profiles into printable bodies.
- [x] Test perspective and orthographic placement, invalid profiles, saving and
      reopening, and STL and 3MF exports.

## 2. Unify the model and body editing

- [x] Represent imported SVG shapes and cubes alongside sketch bodies in a
      common 3D-aware model, preserving their current geometry and unit behavior.
      They share a model collection and build entry point; SVG layer processing
      and independent sketch geometry retain their distinct rules.
- [x] Unify selection, naming, visibility, color and deletion for SVG shapes,
      cubes, sketches and extruded bodies.
- [x] Extend move and scale to arbitrary-plane bodies in world coordinates;
      preserve existing multi-selection and cancel behavior.
- [x] Extend extrusion editing to arbitrary-plane bodies and make its direction
      and numeric controls match the body.
- [x] Preserve bulk editing, height and offset display, shortcuts, operation
      cancellation, SVG re-import, and project saving.
- [x] Test mixed selections and editing after a project round-trip.

## 3. Overlaps, cutouts and export

- [x] Define and implement solid overlap and cutout behavior for arbitrary-plane
      bodies, including interactions with SVG shapes and cubes. Solids remain
      independent; sketch cutouts use explicit targets.
- [x] Preserve the existing SVG layer overlap modes. Base plates were later removed.
- [x] Verify mixed-body STL, color-separated STL and 3MF exports, including
      non-intersecting and intersecting bodies.

Mesh booleans can fail on difficult intersections; exports are blocked when a
subtraction fails or a sketch-involved result fails the watertightness check.
This check does not prove that the result is free of self-intersections.

## 4. Parametric modeling

- [ ] Design stable feature dependencies and face references before attaching
      sketches to moving or changing faces.
- [ ] Add constraints, dimensions and a feature history incrementally, with
      explicit handling of invalid or broken dependencies.
- [ ] Evaluate whether the mesh-based geometry engine remains sufficient for
      the intended modeling operations before expanding boolean functionality.
