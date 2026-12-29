// Public surface of the lesson video renderer. Import lazily from the UI:
//   const { renderLessonVideo } = await import('../video')
export {
  renderLessonVideo,
  supportedFormats,
  estimateRenderSeconds,
  videoBitrate,
  widenFov,
  type RenderInput,
  type RenderResult,
  type RenderProgress,
  type RenderPhase,
  type VideoOptions,
  type VideoFormat,
} from './render'
export { videoSizes, videoSize, videoLayout, type Aspect, type Resolution, type VideoLayout, type Rect } from './layout'
export { drawOverlay, projectLabels, formatReadout, formulasOf, theme, type OverlayAssets, type OverlayState, type OverlayOptions, type ScreenLabel } from './draw'
export { texImage, texFallbackText, canRasterizeTex } from './tex'
