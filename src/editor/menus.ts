import { fonts } from '../core/text'

export const textSizes = [8, 9, 10, 12, 14, 18, 24, 36, 48, 72, 96]
// Menu bar contents. One item per line: "Label<tab>Shortcut", "-" is a separator,
// a trailing ">" marks a submenu. Everything is disabled until a feature wires it up.
const m = (title: string, items: string) => [title, items.trim().split('\n').map((s) => s.trim())] as const

/** Mac OS X theme: the Apple menu and the application menu, which also take About, Preferences and Quit. */
export const macMenus = [
  m('', `
    About This Mac
    -
    Software Update...
    Mac OS X Software...
    -
    System Preferences...
    Dock>
    -
    Recent Items>
    -
    Force Quit...
    -
    Sleep
    Restart...
    Shut Down...
    -
    Log Out...`),
  m('Fish MX', `
    About Mackerelmedia Fish MX
    -
    Preferences...
    Keyboard Shortcuts...
    -
    Services>
    -
    Hide Fish MX
    Hide Others
    Show All
    -
    Quit Fish MX\tCtrl+Q`),
]
/** What moves into the application menu on a Mac, so it leaves File, Edit and Help. */
export const macMoved = new Set(['Exit', 'Preferences...', 'Keyboard Shortcuts...', 'About Mackerelmedia Fish MX'])

export const menus = [
  m('File', `
    New\tCtrl+N
    New From Template...
    Open...\tCtrl+O
    Open as Library...\tCtrl+Shift+O
    Close\tCtrl+W
    -
    Save\tCtrl+S
    Save As...\tCtrl+Shift+S
    Save As Template...
    Revert
    -
    Import...\tCtrl+R
    Import to Library...
    Export Movie...\tCtrl+Alt+Shift+S
    Export Image...
    -
    Publish Settings...\tCtrl+Shift+F12
    Publish Preview>
    Publish\tShift+F12
    -
    Page Setup...
    Print Preview
    Print...\tCtrl+P
    -
    Send...
    -
    Exit\tCtrl+Q`),
  m('Edit', `
    Undo\tCtrl+Z
    Redo\tCtrl+Y
    -
    Cut\tCtrl+X
    Copy\tCtrl+C
    Paste\tCtrl+V
    Paste in Place\tCtrl+Shift+V
    Paste Special...
    Clear\tBackspace
    -
    Duplicate\tCtrl+D
    Select All\tCtrl+A
    Deselect All\tCtrl+Shift+A
    -
    Cut Frames\tCtrl+Alt+X
    Copy Frames\tCtrl+Alt+C
    Paste Frames\tCtrl+Alt+V
    Clear Frames\tAlt+Backspace
    Select All Frames\tCtrl+Alt+A
    -
    Edit Symbols\tCtrl+E
    Edit Selected
    Edit in Place
    Edit All
    -
    Preferences...
    Keyboard Shortcuts...
    Font Mapping...`),
  m('View', `
    Goto>
    -
    Zoom In\tCtrl+=
    Zoom Out\tCtrl+-
    Magnification>
    -
    Outlines\tCtrl+Alt+Shift+O
    Fast\tCtrl+Alt+Shift+F
    Antialias\tCtrl+Alt+Shift+A
    Antialias Text\tCtrl+Alt+Shift+T
    -
    Timeline\tCtrl+Alt+T
    Work Area\tCtrl+Shift+W
    -
    Rulers\tCtrl+Alt+Shift+R
    Grid>
    Guides>
    -
    Snap to Objects\tCtrl+Shift+/
    Snap to Pixels
    -
    Show Shape Hints\tCtrl+Alt+H
    -
    Hide Edges\tCtrl+H
    Hide Panels\tF4`),
  m('Insert', `
    Convert to Symbol...\tF8
    New Symbol...\tCtrl+F8
    -
    Layer
    Layer Folder
    Motion Guide
    -
    Frame\tF5
    Remove Frames\tShift+F5
    -
    Keyframe\tF6
    Blank Keyframe\tF7
    Clear Keyframe\tShift+F6
    -
    Create Motion Tween
    -
    Scene
    Remove Scene`),
  m('Modify', `
    Layer...
    Scene...\tShift+F2
    Document...\tCtrl+J
    -
    Smooth
    Straighten
    Optimize...\tCtrl+Alt+Shift+C
    Shape>
    -
    Swap Symbol...
    Duplicate Symbol...
    Swap Bitmap...
    Trace Bitmap...
    -
    Transform>
    Arrange>
    Align>
    -
    Frames>
    -
    Group\tCtrl+G
    Ungroup\tCtrl+Shift+G
    -
    Break Apart\tCtrl+B
    Distribute to Layers\tCtrl+Shift+D`),
  m('Text', `
    Font>
    Size>
    Style>
    Align>
    Tracking>
    -
    Scrollable`),
  m('Control', `
    Play\tEnter
    Rewind\tCtrl+Alt+R
    Step Forward\t.
    Step Backward\t,
    -
    Test Movie\tCtrl+Enter
    Debug Movie\tCtrl+Shift+Enter
    Test Scene\tCtrl+Alt+Enter
    -
    Loop Playback
    Play All Scenes
    -
    Enable Simple Frame Actions\tCtrl+Alt+F
    Enable Simple Buttons\tCtrl+Alt+B
    Mute Sounds\tCtrl+Alt+M
    Enable Live Preview`),
  m('Window', `
    New Window\tCtrl+Alt+N
    -
    Toolbars>
    Tools\tCtrl+F2
    Timeline\tCtrl+Alt+T
    Properties\tCtrl+F3
    Answers\tAlt+F1
    -
    Align\tCtrl+K
    Color Mixer\tShift+F9
    Color Swatches\tCtrl+F9
    Info\tCtrl+I
    Scene\tShift+F2
    Transform\tCtrl+T
    -
    Actions\tF9
    Debugger\tShift+F4
    Movie Explorer\tAlt+F3
    Reference\tShift+F1
    Output\tF2
    -
    Accessibility\tAlt+F2
    Components\tCtrl+F7
    Component Parameters\tAlt+F7
    Library\tF11
    Common Libraries>
    -
    Panel Sets>
    Save Panel Layout...
    Close All Panels
    -
    Theme>
    -
    Cascade
    Tile`),
  m('Help', `
    Using Fish\tF1
    ActionScript Dictionary
    Lessons>
    Tutorials>
    -
    What's New
    Welcome
    -
    About Mackerelmedia Fish MX`),
]

/** Submenu contents, by the label of the item that opens them (or 'Menu/label' where labels repeat). Submenus not listed stay greyed. */
export const submenus: Record<string, string[]> = {
  'Common Libraries': ['Buttons', 'Sounds', 'Learning Interactions'],
  Transform: [
    'Free Transform', 'Distort', 'Envelope', 'Scale', 'Rotate and Skew', 'Scale and Rotate...\tCtrl+Alt+S', '-',
    'Rotate 90° CW\tCtrl+Shift+9', 'Rotate 90° CCW\tCtrl+Shift+7', '-', 'Flip Vertical', 'Flip Horizontal', '-', 'Remove Transform',
  ],
  Arrange: ['Bring to Front\tCtrl+Shift+Up', 'Bring Forward\tCtrl+Up', 'Send Backward\tCtrl+Down', 'Send to Back\tCtrl+Shift+Down', '-', 'Lock\tCtrl+Alt+L', 'Unlock All\tCtrl+Alt+Shift+L'],
  Font: fonts,
  Size: textSizes.map(String),
  'Text/Align': ['Align Left\tCtrl+Shift+L', 'Align Center\tCtrl+Shift+C', 'Align Right\tCtrl+Shift+R', 'Justify\tCtrl+Shift+J'],
  Tracking: ['Increase\tCtrl+Alt+Right', 'Decrease\tCtrl+Alt+Left', 'Reset\tCtrl+Alt+Up'],
  Style: ['Plain\tCtrl+Shift+P', 'Bold\tCtrl+Shift+B', 'Italic\tCtrl+Shift+I'],
  Frames: ['Reverse', 'Synchronize Symbols', 'Convert to Keyframes\tF6', 'Convert to Blank Keyframes\tF7'],
  Theme: ['Windows Classic', 'Mac OS X'],
  'Publish Preview': ['Default - (HTML)', 'HTML'],
  Shape: ['Convert Lines to Fills', 'Expand Fill...', 'Soften Fill Edges...', '-', 'Add Shape Hint\tCtrl+Shift+H', 'Remove All Hints'],
  Magnification: ['25%', '50%', '100%\tCtrl+1', '200%', '400%', '800%', '-', 'Show Frame\tCtrl+2', 'Show All\tCtrl+3'],
}
