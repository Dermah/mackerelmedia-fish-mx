import { logo } from './logo'
// All icons are drawn for this project in the style of the era; none are Macromedia artwork.
const S = 'fill="none" stroke="#000"'
const icons = {
  fish: `<g transform="scale(.5)">${logo}</g>`,
  arrow: `<path d="M4 1v11l3-2.5 2 4.5 1.5-.7-2-4.300H12z"/>`,
  subselect: `<path d="M4.5 1.5v10l2.5-2 2 4.300.9-.4-2-4.400h3z" fill="#fff" stroke="#000"/>`,
  line: `<path d="M3 13L13 3" ${S}/>`,
  lasso: `<ellipse cx="8" cy="6" rx="5.5" ry="3.5" ${S}/><path d="M5 9c-1.5 1-1.5 2.5 0 3s1 2-.5 3" ${S}/>`,
  pen: `<path d="M8 14.5l-3-6 1.5-4h3l1.5 4z" fill="#fff" stroke="#000"/><path d="M8 14V9.5M6.5 1.5h3v3h-3z" stroke="#000"/><circle cx="8" cy="9" r="1"/>`,
  text: `<text x="8" y="13.5" text-anchor="middle" font-family="Times New Roman,serif" font-weight="bold" font-size="15">A</text>`,
  oval: `<circle cx="8" cy="8" r="5.5" ${S}/>`,
  rect: `<rect x="2.5" y="3.5" width="11" height="9" ${S}/>`,
  pencil: `<path d="M11.5 1.5l3 3-8.5 8.5-4 1 1-4z" fill="#fc6" stroke="#000"/><path d="M3 10l3 3" stroke="#000"/>`,
  brush: `<path d="M14 1.5l.5.5-6 7.5L7 8z"/><path d="M6.5 9L8 10.5c0 3-3 4-6.5 3.5 2-1 1.5-5 5-5z"/>`,
  freeTransform: `<rect x="3.5" y="3.5" width="9" height="9" ${S} stroke-dasharray="2 1"/><path d="M2 2h3v3H2zM11 2h3v3h-3zM2 11h3v3H2zM11 11h3v3h-3z"/>`,
  fillTransform: `<rect x="2.5" y="4.5" width="8" height="8" fill="#9cf" stroke="#000"/><path d="M6.5 8.5l5-3.5" stroke="#000"/><circle cx="12.5" cy="4.5" r="2" fill="#fff" stroke="#000"/>`,
  inkBottle: `<path d="M5.5 6.5h5l1 2v6h-7v-6z" fill="#fff" stroke="#000"/><path d="M5 11h6v3H5z" fill="#36c"/><path d="M6.5 3.5h3v3h-3z" stroke="#000"/>`,
  paintBucket: `<path d="M2.5 8.5l5-5 5 5-5 5z" fill="#fff" stroke="#000"/><path d="M7.5 5V1.5" stroke="#000"/><path d="M12.5 9c1 1.800 2 3 2 4.200a1.5 1.5 0 01-3 0c0-1.200 1-2.400 1-4.200z" fill="#36c"/>`,
  dropper: `<path d="M11.5 1.5l3 3-2 2 .8.8-1.300 1.300-.8-.8-5.700 5.700-2.5.5.5-2.5 5.700-5.700-.8-.8 1.300-1.300.8.8z" fill="#fff" stroke="#000"/>`,
  eraser: `<path d="M1.5 10.5l6-6h7l-6 6z" fill="#f9c" stroke="#000"/><path d="M1.5 10.5V13h7l6-6V4.5M8.5 10.5V13" ${S}/>`,
  hand: `<path d="M4.5 9V4a1 1 0 012 0v3.5-5a1 1 0 012 0v5-4a1 1 0 012 0v4.5-2.5a1 1 0 012 0v5c0 2.5-1.5 4-4.5 4-2 0-3-.8-4-2.5L2 9.5c-.5-1 .8-1.800 1.5-1z" fill="#fff" stroke="#000" stroke-linejoin="round"/>`,
  zoom: `<circle cx="6.5" cy="6.5" r="4" fill="#fff" stroke="#000"/><path d="M9.5 9.5l4.5 4.5" stroke="#000" stroke-width="2"/>`,
  defaultColors: `<rect x="6.5" y="6.5" width="7" height="7" fill="#fff" stroke="#000"/><rect x="2.5" y="2.5" width="7" height="7"/>`,
  noColor: `<rect x="3.5" y="3.5" width="9" height="9" fill="#fff" stroke="#000"/><path d="M4 12l8-8" stroke="#f00"/>`,
  swap: `<path d="M4.5 13V5.5H11M8.5 3l2.5 2.5L8.5 8" ${S}/>`,
  magnet: `<path d="M3.5 2.5v6a4.5 4.5 0 009 0v-6h-3v6a1.5 1.5 0 01-3 0v-6z" fill="#c00" stroke="#000"/>`,
  lassoPolygon: `<path d="M2.5 6.5l5-4 6 3-2 7-7-1z" fill="#fff" stroke="#000" stroke-dasharray="2 1"/>`,
  lockFill: `<defs><linearGradient id="lf-g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#36c"/></linearGradient></defs><rect x="1.5" y="6.5" width="13" height="8" fill="url(#lf-g)" stroke="#000"/><rect x="5.5" y="4.5" width="5" height="4" fill="#fc3" stroke="#000"/><path d="M6.5 4.5V3a1.5 1.5 0 013 0v1.5" fill="none" stroke="#000"/>`,
  smooth: `<path d="M3 12C5 2 11 2 13 12" ${S}/><path d="M12 13.5h3" stroke="#000"/>`,
  straighten: `<path d="M3 12l5-8 5 8" ${S}/><path d="M12 13.5h3" stroke="#000"/>`,
  eye: `<path d="M1.5 8c2-3.5 11-3.5 13 0-2 3.5-11 3.5-13 0z" fill="#fff" stroke="#000"/><circle cx="8" cy="8" r="2"/>`,
  lock: `<rect x="3.5" y="7.5" width="9" height="6" fill="#fc3" stroke="#000"/><path d="M5.5 7.5V5a2.5 2.5 0 015 0v2.5" ${S}/>`,
  box: `<rect x="3.5" y="3.5" width="9" height="9" ${S}/>`,
  layer: `<path d="M2.5 2.5h8l3 3v8h-11z" fill="#fff" stroke="#000"/><path d="M10.5 2.5v3h3" ${S}/>`,
  newLayer: `<path d="M1.5 5.5h7l3 3v5h-10z" fill="#fff" stroke="#000"/><path d="M12 1v5M9.5 3.5h5" stroke="#000"/>`,
  plainGuide: `<path d="M3 13L13 3M9 3h4v4" fill="none" stroke="#000"/><path d="M2 14h6" stroke="#000"/>`,
  mask: `<path d="M1.5 4.5h13v8h-13z" fill="#fff" stroke="#000"/><circle cx="8" cy="8.5" r="3" fill="#36c"/>`,
  guide: `<path d="M2 13C4 5 10 3 14 4" fill="none" stroke="#06c" stroke-dasharray="2 1"/><circle cx="4" cy="10.5" r="2" fill="#c00"/>`,
  folder: `<path d="M1.5 4.5h5l1 1.5h7v7h-13z" fill="#fc6" stroke="#000"/>`,
  duplicate: `<rect x="2.5" y="2.5" width="8" height="8" fill="#fff" stroke="#000"/><rect x="5.5" y="5.5" width="8" height="8" fill="#fff" stroke="#000"/>`,
  trash: `<path d="M4.5 5.5h7v8h-7zM3 5.5h10M6.5 3.5h3v2h-3zM6.5 7.5v4M9.5 7.5v4" ${S}/>`,
  center: `<rect x="2.5" y="4.5" width="11" height="7" fill="#fff" stroke="#000"/><rect x="6.5" y="4.5" width="3" height="7" fill="#c00"/>`,
  onion: `<rect x="2.5" y="2.5" width="8" height="8" fill="#fff" stroke="#888"/><rect x="5.5" y="5.5" width="8" height="8" fill="#9cf" stroke="#000"/>`,
  onionOutline: `<rect x="2.5" y="2.5" width="8" height="8" fill="none" stroke="#888"/><rect x="5.5" y="5.5" width="8" height="8" ${S}/>`,
  onionEdit: `<rect x="2.5" y="2.5" width="8" height="8" fill="#9cf" stroke="#000"/><rect x="5.5" y="5.5" width="8" height="8" fill="#9cf" stroke="#000"/>`,
  onionMarkers: `<path d="M4.5 3.5h-2v9h2M11.5 3.5h2v9h-2" ${S}/><rect x="6.5" y="5.5" width="3" height="5"/>`,
  scene: `<rect x="2.5" y="6.5" width="11" height="7" fill="#fff" stroke="#000"/><path d="M2.5 5.5l11-3" stroke="#000" stroke-width="2"/>`,
  symbol: `<circle cx="6" cy="6" r="3.5" fill="#c33" stroke="#000"/><rect x="7.5" y="7.5" width="6" height="6" fill="#39c" stroke="#000"/>`,
  bitmap: `<rect x="1.5" y="3.5" width="13" height="10" fill="#9cf" stroke="#000"/><path d="M2 13l4-5 3 3 2-2 3 4z" fill="#393"/><circle cx="11" cy="6.5" r="1.3" fill="#fc3"/>`,
  options: `<path d="M2 4.5h8M2 7.5h8M2 10.5h8" stroke="#000"/><path d="M11 6h4l-2 3z"/>`,
  doc: `<path d="M3.5 1.5h6l3 3v10h-9z" fill="#fff" stroke="#000"/><path d="M9.5 1.5v3h3" ${S}/>`,
}

export type IconName = keyof typeof icons

export const Icon = ({ name }: { name: IconName }) => (
  <svg class="icon" viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icons[name] }} />
)
