# Region-to-Content-Stream Reversing Implementation

## Overview

The PDF Inspector implements bidirectional mapping between:
1. **Visual regions** on the rendered PDF canvas (user selections)
2. **Content stream instructions** (PDF operators) that drew those regions

This document explains the mathematical and algorithmic implementation of this reversing mechanism.

## Coordinate Systems

### 1. PDF Space (User Space)
- Origin: Bottom-left corner of the page
- Y-axis: Points upward
- Units: PDF points (1/72 inch)

### 2. Canvas Space (Viewport Space)  
- Origin: Top-left corner of the canvas
- Y-axis: Points downward (inverted from PDF)
- Units: CSS pixels at current zoom level

### 3. Transformation Pipeline
```
PDF coordinates --[CTM + Text Matrix]--> Canvas coordinates
```

The Current Transformation Matrix (CTM) transforms from PDF user space to device space. PDF.js handles the PDF→Canvas flip automatically in its viewport.

## Algorithm: Selection to Operator Mapping

### Step 1: Capture Selection in Canvas Space
When user drags on canvas:
```typescript
selection = {
  x1: startX,  y1: startY,  // Canvas pixels
  x2: endX,    y2: endY
}
```

Convert to normalized bounding box:
```typescript
selBBox = [
  min(x1, x2), min(y1, y2),  // Left, Top
  max(x1, x2), max(y1, y2)   // Right, Bottom
]
```

### Step 2: Pre-compute Operator Bounding Boxes
During page rendering, we run a **graphics state simulator** that processes every operator and computes its canvas-space bounding box:

```typescript
// Graphics state stack
gstack = []           // Save/Restore stack
ctm = identity()      // Current transformation matrix
textMat = identity()  // Text matrix
textLineMat = identity()
fontSize = 12

// For each operator in content stream:
for (op of operators) {
  bbox = null
  
  switch (op.fn) {
    case OPS.save:
      gstack.push({ctm, textMat, textLineMat, fontSize})
      break
      
    case OPS.restore:
      state = gstack.pop()
      ctm = state.ctm
      textMat = state.textMat
      // ... restore all state
      break
      
    case OPS.transform:
      ctm = multiply(ctm, op.args)  // Matrix multiplication
      break
      
    case OPS.rectangle:
      // Rectangle corners in PDF space
      corners = [
        transform(ctm, x, y),
        transform(ctm, x+w, y),
        transform(ctm, x+w, y+h),
        transform(ctm, x, y+h)
      ]
      // Convert to canvas space via viewport
      bbox = pdfBBoxToCanvas(corners, viewport)
      break
      
    case OPS.showText:
      // Text origin in page space
      origin = transform(ctm, textMat[4], textMat[5])
      // Approximate bbox from font metrics
      fw = fontSize * 0.55 * charCount
      fh = fontSize * abs(textMat[3])
      canvasPt = viewport.convertToViewportPoint(origin[0], origin[1])
      bbox = [canvasPt[0]-1, canvasPt[1]-fh, canvasPt[0]+fw, canvasPt[1]+4]
      break
      
    // ... other operators
  }
  
  results.push({fn, args, bbox, index})
}
```

### Step 3: Intersection Test
Once user selects a region, find all operators whose pre-computed bboxes intersect:

```typescript
function bboxIntersects(a, b) {
  return a && b && 
    a[0] < b[2] && a[2] > b[0] &&  // x-overlap
    a[1] < b[3] && a[3] > b[1]     // y-overlap
}

// Filter operators
selectedOps = analyzedOps.filter(op => 
  bboxIntersects(op.bbox, selBBox)
)
```

## Graphics State Simulation Details

### Why Simulation is Required
PDF content streams are **stateful**. To compute accurate bounding boxes, we must simulate the graphics state machine:

1. **Transformation Stack**: `save`/`restore` push/pop CTM and text state
2. **Coordinate Transforms**: All coordinates are relative to current CTM
3. **Text State**: Font, size, and text matrices affect text positioning
4. **Path Accumulation**: Path operations (moveTo, lineTo, etc.) build up geometry

### Matrix Mathematics

**Point Transformation**:
```
[x']   [a b 0]   [x]   [ax + by + e]
[y'] = [c d 0] * [y] = [cx + dy + f]
[1 ]   [e f 1]   [1]   [1          ]
```

Where matrix is `[a, b, c, d, e, f]` in PDF.js format.

**Matrix Multiplication** (for save/restore concat):
```typescript
function multiplyMatrix(m1, m2) {
  return [
    m1[0]*m2[0] + m1[1]*m2[2],
    m1[0]*m2[1] + m1[1]*m2[3],
    m1[2]*m2[0] + m1[3]*m2[2],
    m1[2]*m2[1] + m1[3]*m2[3],
    m1[4]*m2[0] + m1[5]*m2[2] + m2[4],
    m1[4]*m2[1] + m1[5]*m2[3] + m2[5]
  ]
}
```

### Bounding Box Computation by Operator Type

**Path Construction** (m, l, c, re, etc.):
- Accumulate points in `pathPts` array
- Transform each point by current CTM
- On stroke/fill, compute bbox from all points

**Text** (Tj, TJ, etc.):
- Transform text matrix origin by CTM
- Estimate width from font metrics and character count
- Height = font size × text matrix vertical scale
- Note: This is an approximation; actual glyph metrics not available without font parsing

**Images** (Do):
- Image occupies 1×1 user space unit
- Transform corners: (0,0), (1,0), (1,1), (0,1)
- Resulting quad is the image bbox in canvas space

**XObjects** (forms):
- Same bounding box approach as images
- Uses CTM that was active at invocation time

## Bidirectional Mapping

### Selection → Operators (Forward)
1. User drags selection on canvas
2. Normalize to `[x1,y1,x2,y2]` bbox
3. Intersect with pre-computed operator bboxes
4. Filter operator list to show only matches

### Operator → Selection (Reverse)
1. User hovers over operator in inspector list
2. Look up pre-computed `bbox` for that operator index
3. Render highlight overlay at that canvas position

## Edge Cases & Approximations

1. **Text Accuracy**: Bounding boxes are approximate (0.55×fontSize per char estimate). True bounds require glyph metrics.

2. **Non-rectangular selections**: Rectangular selection box may include operators outside actual visible region. Uses axis-aligned bounding box intersection.

3. **Nested XObjects**: Form XObjects are treated as single operators. Inner operators of forms get separate bboxes.

4. **Clip Paths**: Clipping operators have bboxes but don't affect child operator bboxes (no visual hierarchy enforcement).

5. **Gradient/Pattern Fills**: Shading fills get approximate bbox from coordinate arguments.

## Performance Considerations

- Bounding boxes computed once during initial render (O(n) where n = operator count)
- Intersection checks are O(m) where m = operators in selection (typically << n)
- Graphics state simulation is linear pass through operator list
- No re-computation on zoom changes—must re-render page at new scale

## Files Involved

- `src/utils/matrix.ts` - Matrix math utilities
- `src/utils/pdfOperators.ts` - `analyzeOperators()` function (graphics state simulator)
- `src/hooks/usePDF.ts` - Orchestrates rendering and analysis
- `src/components/PDFViewer.tsx` - Selection capture and rendering
- `src/components/OperatorList.tsx` - Intersection filtering and display
