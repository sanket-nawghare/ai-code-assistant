# Editor beta 0.1.0 workflow feedback

Date: 2026-11-30  
Channel: private local/internal beta  
Review type: maintainer acceptance pilot (not external user research)

## Observations

- Native diff review needs the exact editor document version to remain visible
  to the apply boundary. The beta now fails closed when a dirty buffer changes,
  closes, or is renamed after review.
- Validation was initially easy to misread as covering unsaved text. The host
  now blocks validation while workspace buffers are dirty and explicitly says
  that commands run against saved files on disk.
- Multi-root windows need an explicit root choice rather than an inferred
  cross-root context. Every run is now bound to one selected folder.
- Cancellation must be part of extension unload, not only a Command Palette
  action. Reload acceptance now verifies that the old activation cancels its
  active run and the new activation has no inherited run state.
- Provider failures, denials, cancellations, stale buffers, and partial edits
  require distinct terminal truth. The acceptance suite exercises each class
  without converting it into success.

## Distribution decision

Proceed with the private/internal editor beta for workflow feedback. Do not
publish to the public Marketplace or expand into inline completion, code lenses,
or autonomous background workflows yet. Those features remain follow-up
proposals after the beta feedback questions shipped with the artifact have been
answered by additional users.
