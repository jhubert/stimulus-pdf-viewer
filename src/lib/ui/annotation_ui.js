// An annotation on the page, and the controls that act on the selected one.
// They sit inside the pages container, where the tools listen, so a press on
// any of them is for that annotation and never the start of a new one.
const ANNOTATION_UI = ".annotation, .annotation-edit-toolbar, .annotation-detail-panel"

export function isAnnotationUi(target) {
  return Boolean(target?.closest?.(ANNOTATION_UI))
}
