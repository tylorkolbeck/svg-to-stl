---
name: svg-to-stl-features
description: Use when adding or extending a feature in the SVG-to-STL app. Keep features modular and testable, organize files clearly, and make safe, directly related improvements without breaking existing functionality.
---

# SVG-to-STL feature workflow

1. Inspect the affected feature, its callers, existing tests, and related documentation before making changes.
2. Implement the requested feature with focused modules and clear folder organization. Reuse existing helpers and patterns where appropriate; avoid unnecessary abstractions.
3. If the code being changed can be improved or reorganized, make a focused improvement when it supports the feature. Preserve existing behavior and avoid unrelated refactors.
4. Add focused tests for new behavior and relevant edge cases. Verify affected existing behavior, including project-file compatibility and editing workflows when relevant.
5. Run the smallest relevant tests and the production build. Update directly related documentation and report any limitations or validation that could not be completed.
