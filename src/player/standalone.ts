// The script inlined into a published movie: reads the document from the page and plays it full-window.
import { parseDoc } from '../core/model'
import { playMovie } from './player'

const doc = parseDoc(document.getElementById('movie')!.textContent!)
playMovie(document.querySelector('canvas')!, doc, false, doc.publish)
