# SVG to STL

A browser-based SVG-to-3D editor. Import an SVG, adjust geometry and colors, and download STL or 3MF files. Geometry processing and project files stay in the browser; the app does not use the electronics inventory API or save models to a server. Local projects and collapsed-panel preferences are stored in browser local storage.

For step-by-step feature instructions, open **File > Documentation** in the editor or visit the [user guide](./public/docs/index.html).

Use the **File** icon at the top-left of the workarea to start a new empty project, import an SVG, open or save a project, or export 3MF, STL, or STL by color. Starting a new project asks before discarding the current project. Edit the project title at the top center of the viewport; it is also used as the name for saved and exported files. Import adds to the current scene without replacing its existing objects or changing the project title. Each imported SVG starts centered on the build plate at 1 SVG unit = 1 mm, so it can overlap other objects. The **Settings** cog opens the build plate size (width and height in mm, which only resizes the viewport plate and never changes model geometry) and geometry controls; changes apply immediately. See the [keyboard shortcuts](./public/docs/index.html#shortcuts) in the user guide.

Imported SVG parts start as flat faces with outlines. Select individual faces and use **Extrude** to make bodies, or click **Make bodies** beside an SVG in the Shapes tree to extrude its remaining faces to the default 4 mm height. Existing bodies keep their heights. Faces have no thickness, do not subtract from solids, and are not exported. SVG strokes are imported as outlined filled regions when Include Strokes is enabled; this is not a general-purpose SVG line editor.

See [the modeling feature plan](./FEATURE_PLAN.md) for the planned sketch and body workflows.

The app loads a Google tag on page load, including during local development. The tag and its configured destinations can collect analytics data; review their configuration and applicable consent requirements before deployment.

## Run and build

Requires Node.js 18.18 or newer.

```bash
npm ci
npm test
npm run dev
npm run build
```

The production build includes the editor at `dist/index.html` and the user guide at `dist/docs/index.html`. Serve the entire `dist/` directory using a static HTTP server. A browser with WebGL support is required for the editor.

## View navigation

The view cube in the upper-right follows the camera. Click a face, edge, or corner for a corresponding view, or drag the cube to orbit. Use Home to reset the view. Camera selects perspective, orthographic, or perspective with orthographic face views; in the latter mode, orbiting or choosing an edge or corner returns to perspective. The existing Top and Reset View buttons remain available. Cube directions use the viewer's Y-up axes: Top is above the build plate and Front is the positive viewer Z direction.

Use the eye beside a shape to show or hide it. The left edge of the viewport has Extrude, Move, and Scale tools; hover over or focus an icon to see its name and shortcut.

## Extruding shapes

Select one or more shapes, sketch faces, or bodies, then press **E** or click **Extrude (E)**. Drag the arrow to preview the height, or type the total height in millimeters in the input near the cursor. For sketches the arrow follows the projected extrusion direction; if selected directions differ or point toward the camera, enter a height instead. While extruding, left-drag on the viewport to orbit, middle-drag to pan, and scroll to zoom; clicking the viewport or the sidebar does not end the operation. All selected items receive that same physical extrusion length, including selected cutouts. Press **Enter** or click **Apply** to confirm; right-click, press **Escape**, or click **Cancel** to restore the previous heights. Heights must be at least 0.2 mm. This adjusts the existing shape extrusion, not individual faces or Fusion-style boolean operations.

## Moving and scaling shapes

Select one or more shapes, then press **M** (**Move**) or **S** (**Scale**), or use the buttons in the viewport. These work like Extrude: orbit, pan and zoom stay available, **Enter**/**Apply** confirms, and right-click, **Escape** or **Cancel** restores the previous state.

- **Move** takes X, Y and Z offsets in millimeters. For one shape, the values show its current offset from its imported origin: the center of its original XY bounds, at its original Z offset. Reopening Move retains those values; entering zero returns that origin to its imported position. For multiple shapes, values are relative to the start of the operation and move the selection together. Drag the colored arrows to move along an axis. Z changes the shape's Z offset.
- **Scale** takes a factor per axis (1 = unchanged). Drag the colored X, Y, or Z handle to scale along that axis; uncheck **Uniform** to scale axes independently. With Uniform checked, dragging an axis scales all three together. The yellow handle scales all axes together regardless of the checkbox. An axis handle is hidden when it points too close to the camera; orbit the view or use the inputs instead. X and Y scale about the center of the selection; Z scales shape heights and Z offsets from the lowest selected shape, so the selection stays on the build plate.

Sketch faces and bodies can be moved and scaled alongside SVG shapes and cubes in model-world axes. For a single sketch, Move shows the displacement of its original plane origin, including displacement caused by scaling. Nonuniform world scaling also scales the extrusion vector: on an angled sketch, the resulting extrusion may no longer be perpendicular to the transformed face. Scaling that would make an existing sketch extrusion thinner than 0.2 mm is rejected.

Moves and scales are saved in project files, including older files without explicit origin data. SVG shape transforms use SVG coordinates, which equal millimeters; sketches and cubes also use millimeters. Projects saved with the former print width setting now load at 1 SVG unit = 1 mm. These origins are specific to this app, not Fusion component coordinate systems.

## Shape names and selection

Each imported SVG appears as a collapsible parent in the Shapes tree, named after the file without its extension, with its parts underneath. Cubes and sketches appear at the root. Expanding or collapsing a parent does not change its children's selection or visibility. The parent's eye hides all of its children; showing it again restores their individual visibility settings. The parent and its children can be renamed with their pencils. Press Enter or click away to save, or Escape to cancel. Names and visibility are saved in project files. Selected visible shapes have an orange outline. Select shapes in the list or viewport to see their height (H) and Z offset in the upper-left; differing values for a multi-selection appear as Mixed. Change height with Extrude and Z offset with Move.

Press **Delete** to remove the selected shapes, including multiple selections. The shortcut is inactive while editing text or using an editing operation. Deleted SVG parts remain deleted when settings change or the project is reopened.

## Undo and redo

Use the arrows at the top-left or **Ctrl/Cmd+Z** to undo and **Ctrl/Cmd+Shift+Z** (or **Ctrl+Y**) to redo project edits, including imports, geometry, colors, names, visibility, and settings. Move, scale, and extrusion previews become one history step when applied; undo or redo during one of these operations cancels its preview first. While drawing a sketch, undo removes the last point rather than changing project history. Text fields retain their native undo behavior, except during an active move, scale, or extrude operation.

History holds up to 50 edits in memory; making a new edit after undo clears the redo branch. Opening a project starts a fresh history. History is not saved in project files and does not survive reloading the page. Selection and camera navigation are not history steps.

## Adding a cube

Right-click the viewport and choose **Cube** under **Add Parts** to add a selected 10 mm cube at the build-plate center. Right-dragging still pans, and right-clicking during an editing operation cancels it instead of opening the menu. It can be renamed, colored, hidden, moved, scaled, extruded, made into a cutout, or deleted using its X button. Cubes use millimeter coordinates and keep their size and position when another SVG is imported. They participate in the existing overlap settings; adding a cube at the center can overlap existing shapes.

## Drawing and extruding sketches

In the Shapes panel, click **Draw lines** and choose XY, XZ, YZ, or **Select model face**. For a face, click a visible mesh surface to set a fixed plane at that point. On curved meshes this is the plane of the clicked triangle, not a parametric CAD face. The plane does not follow subsequent changes to the source object.

Click to place the first point and subsequent line endpoints. Pointer positions are projected onto the plane using the current perspective or orthographic camera. To specify a length, move the pointer to set the direction, enter the length in millimeters, and press Enter or click the next endpoint. Click within 10 pixels of the first point to close the profile. A typed closing length must reach the first point; clear it to close without a length constraint. Undo removes the last point; Escape, right-click, or Cancel discards the unfinished profile. Middle-drag pans and scroll zooms while drawing.

Closed, non-self-intersecting profiles appear as faces. Each sketch currently contains one simple loop; holes, intersecting lines, multiple profiles, and dimensional constraints are not supported. Edit the listed plane-local vertices and click **Apply**; changing extrusion from 0 to at least 0.2 mm and applying creates a body along the sketch's extrusion direction. Select **Reverse extrusion direction** to extrude on the opposite side of the plane, for example inward from an exterior face. Setting extrusion back to 0 restores the face. The vertex coordinates remain plane-local even after moving or scaling. A face has no thickness and is not included in STL or 3MF exports. Completed sketches and their transforms are saved in project files; unfinished lines are not.

Sketches share selection, naming, visibility, color, deletion, move, scale, and extrusion controls with other shapes. Toggle a sketch's **Face** or **Body** button to **Cutout**, extrude it, and check the SVG shapes, cubes, or sketch bodies it should subtract from. An empty target list subtracts nothing. Hidden cutters do not subtract; hidden targets and targets that are faces or cutouts do not receive a subtraction until they become visible solids. Existing SVG and cube cutouts continue to subtract from all intersecting solids, including sketch bodies. Cutouts are not included in exports.

Sketch solids remain independent: touching or intersecting bodies are not fused, and SVG overlap settings do not apply to sketch bodies. Importing another SVG preserves existing sketch targets. Changing SVG parsing settings clears sketch targets referring to SVG shapes and displays a warning; reselect those targets afterward. Deleting a target removes its reference. A fixed face-plane does not update when the body it came from is edited.

Subtraction uses mesh booleans rather than a parametric CAD engine. Some intersections may fail or produce a result that cannot be verified as watertight; the app reports the failure and disables exports until the geometry is adjusted. The watertightness check is conservative and does not guarantee a printable, self-intersection-free mesh. These limitations and planned work are tracked in [the modeling feature plan](./FEATURE_PLAN.md).

## Project files

Use **File > Save** or **Ctrl/Cmd+S** to save an editable project in this browser, and **File > Open Local Project** to choose a saved project. The first save of a new project or opened project file prompts for a name, which also becomes the project title. If that name already exists, confirm before replacing it. If multiple existing projects have that name, choose a different name or open the intended project to update it. Cancel leaves the project unsaved. Subsequent saves update the same local entry without prompting, even after renaming it. An asterisk next to the title indicates unsaved changes; undo or redo back to the saved state clears it. Finish or cancel active operations before saving. Edits are not automatically saved.

Local storage is specific to the browser and site and can be cleared or unavailable; use **File > Export > Project File** to download a portable `.svg2stl.json` backup and **File > Open Project File** to restore it. Exporting does not mark the local project as saved. STL and 3MF exports are printable models, not editable project files.

Select a project in **Open Local Project** to see a thumbnail of its viewport at the last save, including the camera view and visibility settings. Projects saved before previews were added show a placeholder until opened and saved again. If a preview cannot be created, the project is still saved and a warning appears. Thumbnails use additional browser storage and are not included in exported project files.

Projects containing cubes use version 2 of the project format; version 1 projects without cubes remain supported. Older app versions cannot open version 2 projects.
Projects containing sketches used version 4, including sketch transforms. Sketch cutout targets and reverse extrusion used version 5. Version 7 added multiple SVG sources and scene order; version 8 added SVG parent visibility; version 9 added flat imported faces. Nonempty saves use version 10 to retain deleted SVG parts; empty projects use version 11. Versions 1 through 10 remain readable, but older app versions cannot open version 11. Base plates are no longer supported: opening a project that used one removes the plate and its cutout targets, returns SVG shapes and cubes to their unraised positions, and displays a warning. The original file is not modified.

Existing inventory STL projects remain in inventory and are not migrated automatically.

The importer supports SVG user-space clip paths containing basic shapes, as used by the QR generator. Object-bounding-box clips, nested clips, embedded images, and gradient or pattern fills are not supported. Older projects whose shape counts change retain their original geometry; re-import the SVG to apply the clips.

## Container and publishing

The Dockerfile builds the app and serves the static output as a non-root user on port 8080. For a local-only test:

```bash
docker build -t svg-to-stl:local .
docker run --rm -p 127.0.0.1:8080:8080 svg-to-stl:local
```

Create a public Docker Hub repository named `svg-to-stl`. In the GitHub repository's Actions settings, set the `DOCKERHUB_USERNAME` variable and `DOCKERHUB_TOKEN` secret. The workflow needs permission to create Git tags.

Every push to `main` runs the project-file tests, reserves `v1.0.<workflow-run-number>` as a Git tag, and publishes version and SHA tags to Docker Hub. The successful run summary shows the version. A failed build can leave a reserved Git tag without an image; only deploy versions from successful runs. To retry, start a new workflow run on `main` rather than rerunning the same run. Manually pushed `v*` tags also publish images.

Publishing does not deploy the image. After a successful publish, configure a separate homelab workload and Cloudflare Tunnel route, and manually update its image tag in GitOps for future releases.
