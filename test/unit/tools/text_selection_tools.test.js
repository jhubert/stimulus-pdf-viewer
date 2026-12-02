import { describe, it, expect, vi, beforeEach } from "vitest"
import { TextSelectionTool } from "../../../src/lib/tools/text_selection_tool.js"
import { UnderlineTool } from "../../../src/lib/tools/underline_tool.js"
import { HighlightTool } from "../../../src/lib/tools/highlight_tool.js"
import { AnnotationType, FREE_HIGHLIGHT_SUBJECT } from "../../../src/lib/annotation_types.js"
import { stubRect, clientRect } from "../../helpers/dom.js"

/**
 * A pages container holding one page with a text layer, matching the DOM the
 * core viewer produces.
 */
function makeHost({ scale = 1, pageRect = { left: 100, top: 50, width: 600, height: 800 } } = {}) {
  const pagesContainer = document.createElement("div")
  document.body.appendChild(pagesContainer)

  const page = document.createElement("div")
  page.className = "pdf-page"
  page.dataset.pageNumber = "1"
  pagesContainer.appendChild(page)
  stubRect(page, pageRect)

  const textLayer = document.createElement("div")
  textLayer.className = "textLayer"
  page.appendChild(textLayer)

  const viewer = {
    getScale: vi.fn(() => scale),
    getPageContainer: vi.fn((n) => (n === 1 ? page : null))
  }

  return {
    pagesContainer,
    page,
    textLayer,
    viewer,
    annotationManager: { createAnnotation: vi.fn(async (d) => ({ id: 1, ...d })) },
    getHighlightColor: vi.fn(() => "#FFA500")
  }
}

/** A Selection over the text layer, with the client rects a browser would report. */
function selectionOver(textLayer, rects, text = "selected text") {
  const node = document.createTextNode(text)
  textLayer.appendChild(node)

  return {
    toString: () => text,
    removeAllRanges: vi.fn(),
    getRangeAt: () => ({
      getClientRects: () => rects,
      startContainer: node
    })
  }
}

describe("TextSelectionTool", () => {
  let host

  beforeEach(() => {
    host = makeHost()
  })

  it("requires subclasses to implement annotation creation", async () => {
    const tool = new TextSelectionTool(host)

    await expect(tool.createAnnotationFromSelection("t", 1, [], []))
      .rejects.toThrow("Subclasses must implement createAnnotationFromSelection()")
  })

  describe("mode classes", () => {
    it("adds the subclass mode class on activate", () => {
      const tool = new UnderlineTool(host)
      tool.activate()

      expect(host.pagesContainer.classList.contains(tool.getModeClass())).toBe(true)
    })

    it("removes it on deactivate", () => {
      const tool = new UnderlineTool(host)
      tool.activate()
      tool.deactivate()

      expect(host.pagesContainer.classList.contains(tool.getModeClass())).toBe(false)
    })

    it("marks text layers highlightable while active", () => {
      // Mirrors PDF.js: the class is what makes the invisible text layer
      // selectable.
      const tool = new UnderlineTool(host)
      tool.activate()

      expect(host.textLayer.classList.contains("highlighting")).toBe(true)
    })

    it("unmarks them on deactivate", () => {
      const tool = new UnderlineTool(host)
      tool.activate()
      tool.deactivate()

      expect(host.textLayer.classList.contains("highlighting")).toBe(false)
    })

    it("clears the transient selecting class on deactivate", () => {
      const tool = new UnderlineTool(host)
      tool.activate()
      host.pagesContainer.classList.add("is-selecting-text")

      tool.deactivate()

      expect(host.pagesContainer.classList.contains("is-selecting-text")).toBe(false)
    })
  })

  describe("_handleTextSelection", () => {
    it("creates an annotation from the selection", async () => {
      const tool = new UnderlineTool(host)
      const selection = selectionOver(host.textLayer, [
        clientRect({ left: 150, top: 100, right: 250, bottom: 120 })
      ])

      await tool._handleTextSelection(selection)

      expect(host.annotationManager.createAnnotation).toHaveBeenCalledOnce()
    })

    it("passes page number, quads, and bounding rect through", async () => {
      const tool = new UnderlineTool(host)
      const selection = selectionOver(host.textLayer, [
        clientRect({ left: 150, top: 100, right: 250, bottom: 120 })
      ])

      await tool._handleTextSelection(selection)

      const [payload] = host.annotationManager.createAnnotation.mock.calls[0]
      expect(payload.page).toBe(1)
      expect(payload.quads).toHaveLength(1)
      expect(payload.rect).toEqual([50, 50, 100, 20])
    })

    it("clears the browser selection so the highlight is visible", async () => {
      const tool = new UnderlineTool(host)
      const selection = selectionOver(host.textLayer, [
        clientRect({ left: 150, top: 100, right: 250, bottom: 120 })
      ])

      await tool._handleTextSelection(selection)

      expect(selection.removeAllRanges).toHaveBeenCalled()
    })

    it("ignores a selection with no client rects", async () => {
      const tool = new UnderlineTool(host)

      await tool._handleTextSelection(selectionOver(host.textLayer, []))

      expect(host.annotationManager.createAnnotation).not.toHaveBeenCalled()
    })

    it("ignores a selection outside any text layer", async () => {
      const tool = new UnderlineTool(host)
      const stray = document.createElement("div")
      document.body.appendChild(stray)
      const node = document.createTextNode("outside")
      stray.appendChild(node)

      await tool._handleTextSelection({
        toString: () => "outside",
        removeAllRanges: vi.fn(),
        getRangeAt: () => ({
          getClientRects: () => [clientRect({ left: 0, top: 0, right: 10, bottom: 10 })],
          startContainer: node
        })
      })

      expect(host.annotationManager.createAnnotation).not.toHaveBeenCalled()
    })

    it("ignores a selection whose rects are all phantom", async () => {
      const tool = new UnderlineTool(host)
      const selection = selectionOver(host.textLayer, [
        clientRect({ left: 150, top: 100, right: 250, bottom: 100 })
      ])

      await tool._handleTextSelection(selection)

      expect(host.annotationManager.createAnnotation).not.toHaveBeenCalled()
    })
  })
})

describe("UnderlineTool", () => {
  let host

  beforeEach(() => {
    host = makeHost()
  })

  it("creates annotations with the canonical underline type", async () => {
    // Regression: this emitted "line", which no longer matched the download
    // manager's dispatch and dropped underlines from exports.
    const tool = new UnderlineTool(host)

    await tool.createAnnotationFromSelection("some text", 1, [{}], [0, 0, 10, 10])

    const [payload] = host.annotationManager.createAnnotation.mock.calls[0]
    expect(payload.annotation_type).toBe(AnnotationType.UNDERLINE)
  })

  it("stores the selected text as the title", async () => {
    const tool = new UnderlineTool(host)

    await tool.createAnnotationFromSelection("underlined words", 1, [{}], [])

    expect(host.annotationManager.createAnnotation.mock.calls[0][0].title).toBe("underlined words")
  })

  it("truncates very long selections to the column limit", async () => {
    const tool = new UnderlineTool(host)

    await tool.createAnnotationFromSelection("x".repeat(500), 1, [{}], [])

    expect(host.annotationManager.createAnnotation.mock.calls[0][0].title).toHaveLength(255)
  })

  it("marks the subject so readers show a meaningful label", async () => {
    const tool = new UnderlineTool(host)

    await tool.createAnnotationFromSelection("text", 1, [{}], [])

    expect(host.annotationManager.createAnnotation.mock.calls[0][0].subject).toBe("Underline")
  })
})

describe("HighlightTool", () => {
  let host

  beforeEach(() => {
    host = makeHost()
  })

  describe("text highlights", () => {
    it("creates a highlight annotation from selected text", async () => {
      const tool = new HighlightTool(host)

      await tool._createTextHighlightFromData(
        [clientRect({ left: 150, top: 100, right: 250, bottom: 120 })],
        "highlighted words",
        host.textLayer
      )

      const [payload] = host.annotationManager.createAnnotation.mock.calls[0]
      expect(payload.annotation_type).toBe(AnnotationType.HIGHLIGHT)
      expect(payload.title).toBe("highlighted words")
    })

    it("encodes translucency into the color's alpha channel", async () => {
      // The backend derives opacity from the alpha, so it must be present.
      const tool = new HighlightTool(host)

      await tool._createTextHighlightFromData(
        [clientRect({ left: 150, top: 100, right: 250, bottom: 120 })],
        "text",
        host.textLayer
      )

      const [payload] = host.annotationManager.createAnnotation.mock.calls[0]
      expect(payload.color).toMatch(/^#[0-9A-Fa-f]{6}CC$/)
      expect(payload.opacity).toBe(0.4)
    })

    it("uses the viewer's current highlight color", async () => {
      host.getHighlightColor = vi.fn(() => "#00FF00")
      const tool = new HighlightTool(host)

      await tool._createTextHighlightFromData(
        [clientRect({ left: 150, top: 100, right: 250, bottom: 120 })],
        "text",
        host.textLayer
      )

      expect(host.annotationManager.createAnnotation.mock.calls[0][0].color).toContain("00FF00")
    })

    it("does nothing when the selection yields no usable quads", async () => {
      const tool = new HighlightTool(host)

      await tool._createTextHighlightFromData(
        [clientRect({ left: 150, top: 100, right: 250, bottom: 100 })],
        "text",
        host.textLayer
      )

      expect(host.annotationManager.createAnnotation).not.toHaveBeenCalled()
    })
  })

  describe("freehand highlights", () => {
    it("creates an ink annotation marked as a free highlight", async () => {
      const tool = new HighlightTool(host)
      await tool._createFreehandHighlight([{ x: 150, y: 100 }, { x: 250, y: 120 }], 1)

      const [payload] = host.annotationManager.createAnnotation.mock.calls[0]
      expect(payload.annotation_type).toBe(AnnotationType.INK)
      expect(payload.subject).toBe(FREE_HIGHLIGHT_SUBJECT)
    })

    it("converts screen points into page coordinates", async () => {
      const tool = new HighlightTool(host)
      await tool._createFreehandHighlight([{ x: 150, y: 100 }, { x: 250, y: 120 }], 1)

      const [payload] = host.annotationManager.createAnnotation.mock.calls[0]
      expect(payload.ink_strokes[0].points).toEqual([{ x: 50, y: 50 }, { x: 150, y: 70 }])
    })

    it("scales points and thickness by the zoom level", async () => {
      const zoomed = makeHost({ scale: 2 })
      const tool = new HighlightTool(zoomed)
      tool.freehandThickness = 24

      await tool._createFreehandHighlight([{ x: 300, y: 250 }, { x: 500, y: 290 }], 1)

      const [payload] = zoomed.annotationManager.createAnnotation.mock.calls[0]
      expect(payload.ink_strokes[0].points[0]).toEqual({ x: 100, y: 100 })
      expect(payload.thickness).toBe(12)
    })

    it("encodes the highlight opacity into the color alpha", async () => {
      const tool = new HighlightTool(host)
      await tool._createFreehandHighlight([{ x: 150, y: 100 }, { x: 250, y: 120 }], 1)

      // 0.4 * 255 = 102 = 0x66
      expect(host.annotationManager.createAnnotation.mock.calls[0][0].color).toMatch(/66$/)
    })

    it("ignores a stroke with fewer than two points", async () => {
      const tool = new HighlightTool(host)
      await tool._createFreehandHighlight([{ x: 150, y: 100 }], 1)

      expect(host.annotationManager.createAnnotation).not.toHaveBeenCalled()
    })

    it("ignores a stroke with no page", async () => {
      const tool = new HighlightTool(host)
      await tool._createFreehandHighlight([{ x: 150, y: 100 }, { x: 250, y: 120 }], null)

      expect(host.annotationManager.createAnnotation).not.toHaveBeenCalled()
    })
  })
})

describe("HighlightTool freehand strokes and failed saves", () => {
  let host, tool

  function pointer(pointerId, x, y) {
    return { pointerType: "pen", pointerId, clientX: x, clientY: y, target: host.page, preventDefault: vi.fn() }
  }

  beforeEach(() => {
    host = makeHost()
    host.page.setPointerCapture = vi.fn()
    host.page.hasPointerCapture = vi.fn(() => false)
    host.page.matches = () => false
    tool = new HighlightTool(host)
    tool.activate()
  })

  it("ignores a second pointer while a stroke is in progress", () => {
    tool.onPointerDown(pointer(1, 150, 100))
    tool.onPointerDown(pointer(2, 400, 500))
    tool.onPointerMove(pointer(2, 410, 510))
    tool.onPointerMove(pointer(1, 250, 120))

    expect(host.page.querySelectorAll(".freehand-preview")).toHaveLength(1)
    expect(tool.freehandPoints).toEqual([{ x: 150, y: 100 }, { x: 250, y: 120 }])
  })

  it("lets only the drawing pointer finish the stroke", async () => {
    tool.onPointerDown(pointer(1, 150, 100))
    tool.onPointerMove(pointer(1, 250, 120))

    await tool.onPointerUp(pointer(2, 400, 500))
    expect(host.annotationManager.createAnnotation).not.toHaveBeenCalled()

    await tool.onPointerUp(pointer(1, 250, 120))
    expect(host.annotationManager.createAnnotation).toHaveBeenCalledOnce()
  })

  it("lets the next stroke start while the last one is still saving", async () => {
    let settle
    host.annotationManager.createAnnotation = vi.fn(() => new Promise((resolve) => { settle = resolve }))
    tool.onPointerDown(pointer(1, 150, 100))
    tool.onPointerMove(pointer(1, 250, 120))
    const saving = tool.onPointerUp(pointer(1, 250, 120))

    tool.onPointerDown(pointer(2, 300, 300))
    tool.onPointerMove(pointer(2, 350, 320))
    settle({ id: 1 })
    await saving

    // The first stroke's preview is gone; the second is untouched
    expect(host.page.querySelectorAll(".freehand-preview")).toHaveLength(1)
    expect(tool.isFreehand).toBe(true)
    expect(tool.freehandPoints).toEqual([{ x: 300, y: 300 }, { x: 350, y: 320 }])
  })

  it("clears the preview and does not reject when the save fails", async () => {
    // The annotation manager reports the failure itself; a pointer handler
    // has no one to catch a rejection.
    host.annotationManager.createAnnotation = vi.fn(async () => { throw new Error("offline") })
    tool.onPointerDown(pointer(1, 150, 100))
    tool.onPointerMove(pointer(1, 250, 120))

    await expect(tool.onPointerUp(pointer(1, 250, 120))).resolves.toBeUndefined()
    expect(host.page.querySelectorAll(".freehand-preview")).toHaveLength(0)
  })

  it("does not reject when a text highlight or underline fails to save", async () => {
    host.annotationManager.createAnnotation = vi.fn(async () => { throw new Error("offline") })
    const underlineTool = new UnderlineTool(host)

    await expect(underlineTool.createAnnotationFromSelection("text", 1, [], [0, 0, 1, 1])).resolves.toBeUndefined()
    await expect(tool._saveAnnotation({})).resolves.toBeNull()
  })
})

describe("touches on the annotation detail panel", () => {
  // Regression: the highlight tool cancels every touch on the page so a finger
  // draws instead of scrolling. The panel sits inside the page, so its buttons
  // (close, delete, colour) and anything a host puts in it never got a click.
  function touchStartOn(host, target) {
    document.elementFromPoint = vi.fn(() => target)
    const event = new Event("touchstart", { bubbles: true, cancelable: true })
    event.touches = [{ clientX: 10, clientY: 10 }]
    host.pagesContainer.dispatchEvent(event)
    return event
  }

  function panelButton(host) {
    const panel = document.createElement("div")
    panel.className = "annotation-detail-panel"
    const button = document.createElement("button")
    panel.appendChild(button)
    host.page.appendChild(panel)
    return button
  }

  it("leaves a touch on the panel alone", () => {
    const host = makeHost()
    const tool = new HighlightTool(host)
    tool.activate()

    expect(touchStartOn(host, panelButton(host)).defaultPrevented).toBe(false)
  })

  it("still cancels a touch on the page itself", () => {
    const host = makeHost()
    const tool = new HighlightTool(host)
    tool.activate()

    expect(touchStartOn(host, host.page).defaultPrevented).toBe(true)
  })
})

describe.each([
  ["HighlightTool", HighlightTool],
  ["UnderlineTool", UnderlineTool]
])("%s with a pen in use", (_name, Tool) => {
  // Once a pen has touched the document (PdfViewer#penInUse), fingers scroll
  // and zoom and only the pen marks.
  let host, tool, span

  function dispatchPointer(name, type, target, pointerId = 1) {
    const event = new Event(name, { bubbles: true, cancelable: true })
    Object.assign(event, { pointerType: type, pointerId, clientX: 150, clientY: 100 })
    target.dispatchEvent(event)
    return event
  }

  function touch(name, target, touchType) {
    document.elementFromPoint = vi.fn(() => target)
    const event = new Event(name, { bubbles: true, cancelable: true })
    const contact = { clientX: 10, clientY: 10, touchType }
    event.touches = [contact]
    event.changedTouches = [contact]
    host.pagesContainer.dispatchEvent(event)
    return event
  }

  beforeEach(() => {
    host = makeHost()
    span = document.createElement("span")
    host.textLayer.appendChild(span)
    for (const el of [host.page, host.textLayer, span]) {
      el.setPointerCapture = vi.fn()
      el.hasPointerCapture = vi.fn(() => false)
    }
    document.caretRangeFromPoint = vi.fn(() => null)
    tool = new Tool(host)
    tool.activate()
  })

  it("a finger on text still selects before any pen has been seen", () => {
    dispatchPointer("pointerdown", "touch", span)

    expect(tool.isSelectingText).toBe(true)
    expect(touch("touchstart", span, "direct").defaultPrevented).toBe(true)
  })

  it("a finger on text no longer starts a selection", () => {
    host.penInUse = true

    dispatchPointer("pointerdown", "touch", span)

    expect(tool.isSelectingText).toBe(false)
    expect(host.pagesContainer.classList.contains("is-selecting-text")).toBe(false)
  })

  it("leaves a finger's touch on text alone, so it scrolls", () => {
    host.penInUse = true

    expect(touch("touchstart", span, "direct").defaultPrevented).toBe(false)
    expect(touch("touchmove", span, "direct").defaultPrevented).toBe(false)
  })

  it("still cancels the pen's own touch on text", () => {
    host.penInUse = true

    expect(touch("touchstart", span, "stylus").defaultPrevented).toBe(true)
  })

  it("the pen still selects", () => {
    host.penInUse = true

    dispatchPointer("pointerdown", "pen", span)

    expect(tool.isSelectingText).toBe(true)
  })

  it("a lifted finger doesn't end the pen's selection", () => {
    host.penInUse = true
    dispatchPointer("pointerdown", "pen", span, 1)

    dispatchPointer("pointerup", "touch", host.page, 2)

    expect(tool.isSelectingText).toBe(true)
  })
})

describe("HighlightTool freehand with a pen in use", () => {
  let host, tool

  function dispatchPointer(name, type, pointerId, x, y) {
    const event = new Event(name, { bubbles: true, cancelable: true })
    Object.assign(event, { pointerType: type, pointerId, clientX: x, clientY: y })
    host.page.dispatchEvent(event)
    return event
  }

  beforeEach(() => {
    host = makeHost()
    host.page.setPointerCapture = vi.fn()
    host.page.hasPointerCapture = vi.fn(() => false)
    tool = new HighlightTool(host)
    tool.activate()
  })

  it("a finger no longer draws a freehand highlight", () => {
    host.penInUse = true

    dispatchPointer("pointerdown", "touch", 1, 150, 100)

    expect(tool.isFreehand).toBe(false)
    expect(host.page.querySelectorAll(".freehand-preview")).toHaveLength(0)
  })

  it("leaves a finger's touch on the page alone, so it scrolls", () => {
    host.penInUse = true
    document.elementFromPoint = vi.fn(() => host.page)
    const event = new Event("touchstart", { bubbles: true, cancelable: true })
    event.touches = event.changedTouches = [{ clientX: 10, clientY: 10, touchType: "direct" }]

    host.pagesContainer.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
  })

  it("lets a pen take over from the hand that landed before it", () => {
    dispatchPointer("pointerdown", "touch", 1, 400, 500)
    dispatchPointer("pointermove", "touch", 1, 410, 510)

    dispatchPointer("pointerdown", "pen", 2, 150, 100)

    expect(host.page.querySelectorAll(".freehand-preview")).toHaveLength(1)
    expect(tool.freehandPoints).toEqual([{ x: 150, y: 100 }])
    expect(tool.freehandPointerId).toBe(2)
  })
})
