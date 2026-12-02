export class BaseTool {
  constructor(pdfViewer) {
    this.pdfViewer = pdfViewer
    this.viewer = pdfViewer.viewer
    this.annotationManager = pdfViewer.annotationManager
    this.isActive = false

    // Bind event handlers - use pointer events for unified mouse/touch/pen support
    this._onPointerDown = this._onPointerDown.bind(this)
    this._onPointerMove = this._onPointerMove.bind(this)
    this._onPointerUp = this._onPointerUp.bind(this)
  }

  activate() {
    this.isActive = true
    this._addEventListeners()
    this.onActivate()
  }

  deactivate() {
    this.isActive = false
    this._removeEventListeners()
    this.onDeactivate()
  }

  _addEventListeners() {
    const container = this.pdfViewer.pagesContainer
    // Pointer events unify mouse, touch, and pen/stylus input
    container.addEventListener("pointerdown", this._onPointerDown)
    container.addEventListener("pointermove", this._onPointerMove)
    container.addEventListener("pointerup", this._onPointerUp)
    container.addEventListener("pointercancel", this._onPointerUp)
  }

  _removeEventListeners() {
    const container = this.pdfViewer.pagesContainer
    container.removeEventListener("pointerdown", this._onPointerDown)
    container.removeEventListener("pointermove", this._onPointerMove)
    container.removeEventListener("pointerup", this._onPointerUp)
    container.removeEventListener("pointercancel", this._onPointerUp)
  }

  _onPointerDown(event) {
    if (!this.isActive) return
    this._lastPointerType = event.pointerType
    if (this._isFingerLeftToScroll(event)) return
    this.onPointerDown(event)
  }

  _onPointerMove(event) {
    if (!this.isActive) return
    if (this._isFingerLeftToScroll(event)) return
    this.onPointerMove(event)
  }

  _onPointerUp(event) {
    if (!this.isActive) return
    if (this._isFingerLeftToScroll(event)) return
    this.onPointerUp(event)
  }

  /**
   * Whether this tool marks by dragging across the page. With such a tool a
   * finger can't both mark and scroll, so the tool takes every touch on the
   * page for itself. Once a pen has been used on the document that trade is no
   * longer needed: the pen marks, and fingers go back to scrolling and zooming.
   */
  get marksByDragging() {
    return false
  }

  /**
   * True for a finger contact this tool leaves to the browser, because a pen
   * is in use (PdfViewer#penInUse). Takes a pointer event or a touch event.
   */
  _isFingerLeftToScroll(event) {
    if (!this.marksByDragging || !this.pdfViewer.penInUse) return false
    if (event.pointerType !== undefined) return event.pointerType === "touch"

    // A touch event. Safari says which contact is the Pencil; elsewhere go by
    // the pointerdown that the same contact fired just before it.
    const touchType = (event.changedTouches?.[0] ?? event.touches?.[0])?.touchType
    if (touchType) return touchType !== "stylus"
    return this._lastPointerType === "touch"
  }

  /**
   * Create an annotation from an event handler that nothing waits on.
   *
   * The annotation manager reports a failed save to the reader itself
   * (pdf-viewer:error) and then rejects. Tools call it from pointer and click
   * handlers, where that rejection has no one to catch it.
   * @returns {Promise<Object|null>} The saved annotation, or null if saving failed
   */
  async _saveAnnotation(data) {
    try {
      return await this.annotationManager.createAnnotation(data)
    } catch {
      return null
    }
  }

  // Override in subclasses - pointer events work like mouse events but also support touch/pen
  onActivate() {}
  onDeactivate() {}
  onPointerDown(event) {}
  onPointerMove(event) {}
  onPointerUp(event) {}
  onTextLayerReady(pageNumber, textLayer) {}

  destroy() {
    this.deactivate()
  }
}
