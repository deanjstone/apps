import { fakeEmbed } from '../knowledge-fixtures'

// Stands in for the knowledge module's lib/embed-client.ts so the harness never downloads a model.
export type ProgressCallback = (name: string, loaded: number, total: number) => void

// `?embed=40` shows the model-download banner at 40%, so the strip above the tab bar can be seen.
const embedPercent = Number(new URLSearchParams(window.location.search).get('embed'))

export const embedClient = {
  onProgress: null as ProgressCallback | null,
  latestProgress: embedPercent > 0
    ? { name: 'Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx', loaded: embedPercent, total: 100 }
    : null,
  start(): void {},
  async embed(text: string): Promise<number[]> {
    return fakeEmbed(text)
  },
}
