// Downloads the offline speech-recognition model before a demo, so the first upload needs no network.
// The model is stored in <DATA_DIR>/models, where the server looks for it.
import path from 'node:path'
import { settings } from '../server/app'
import { loadRecognizer, whisperModel } from '../server/video/transcribe'

const { dataDirectory } = settings()
const started = Date.now()
console.log(`Preparing ${whisperModel()} in ${path.join(dataDirectory, 'models')}…`)
await loadRecognizer(path.join(dataDirectory, 'models'))
console.log(`Speech recognition is ready (${Math.round((Date.now() - started) / 1000)} s).`)
