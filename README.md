# SVG to STL

A browser-based SVG-to-3D editor. Import an SVG, adjust geometry and colors, and download STL or 3MF files. Geometry processing and project files stay in the browser; the app does not use the electronics inventory API or save models to a server. Collapsed-panel preferences are stored in browser local storage.

The app loads a Google tag on page load, including during local development. The tag and its configured destinations can collect analytics data; review their configuration and applicable consent requirements before deployment.

## Run and build

Requires Node.js 18.18 or newer.

```bash
npm ci
npm test
npm run dev
npm run build
```

The production build is `dist/index.html`. Serve `dist/` using a static HTTP server. A browser with WebGL support is required.

## Project files

Use **Download Project** to save an editable `.svg2stl.json` file containing the SVG, geometry settings, and shape edits. Use **Open Project** to restore it. STL and 3MF exports are printable models, not editable project files. Save a project before closing the page; edits are not saved automatically.

Existing inventory STL projects remain in inventory and are not migrated automatically.

## Container and publishing

The Dockerfile builds the app and serves the static output as a non-root user on port 8080. For a local-only test:

```bash
docker build -t svg-to-stl:local .
docker run --rm -p 127.0.0.1:8080:8080 svg-to-stl:local
```

Create a public Docker Hub repository named `svg-to-stl`. In the GitHub repository's Actions settings, set the `DOCKERHUB_USERNAME` variable and `DOCKERHUB_TOKEN` secret. The workflow needs permission to create Git tags.

Every push to `main` runs the project-file tests, reserves `v1.0.<workflow-run-number>` as a Git tag, and publishes version and SHA tags to Docker Hub. The successful run summary shows the version. A failed build can leave a reserved Git tag without an image; only deploy versions from successful runs. To retry, start a new workflow run on `main` rather than rerunning the same run. Manually pushed `v*` tags also publish images.

Publishing does not deploy the image. After a successful publish, configure a separate homelab workload and Cloudflare Tunnel route, and manually update its image tag in GitOps for future releases.
