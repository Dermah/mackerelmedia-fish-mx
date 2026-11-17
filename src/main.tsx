import { render } from 'preact'
import { App } from './editor/App'
import './editor/chrome.css'

render(<App />, document.getElementById('app')!)
