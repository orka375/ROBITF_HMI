# HMI styling and sizing audit

The 30 authored UI files (10 contents, 19 usercontrols and Desktop.view) now use 14 shared application classes, plus three existing framework divider classes. The old UI used 43 distinct class names. Styling lives in `Styles/Controls.css`; Base and Base-Dark supply palettes and the same class registry. There are no jog-specific or status-specific style classes.

Audited from source commit `91a8fd884fee59a5c428afabf23539ec8e028cd8`, reconciled with main commit `b3d652f23165908dd5d6d1be4c6cc5ced9842aea`. The newer communication port and axis mode-label settings are retained. Other PLC, server and repository files are outside this change.

## Shared classes

| Class Names entry | Purpose |
| --- | --- |
| `hmi-surface` | Application canvas |
| `hmi-panel` | Section/card surface |
| `hmi-cell` | Nested group surface |
| `hmi-header` | Dark header/footer; light child labels/titles |
| `hmi-title` | All section headings |
| `hmi-label` | Labels and ordinary text |
| `hmi-value` | Readouts and input controls |
| `hmi-action` | Operator actions |
| `hmi-stop` | Emphasis on the existing global software stop |
| `hmi-indicator` | Indicator base appearance |
| `hmi-success`, `hmi-info`, `hmi-warning`, `hmi-danger` | Indicator meanings; danger also modifies actions |

Assign these unprefixed names in TE2000 Class Names. CSS uses `.tchmi-class-…`. The obsolete class definitions and unused robot/HTML layout CSS were removed after inspecting all authored UI files and both project scripts. Beckhoff splash, loading-spinner and navigation CSS remain. Add future classes only for a distinct visual role, not for a particular page or robot.

## Why text was cut

No authored control had an explicit TextFontSize attribute. Theme defaults and CSS competed with template/inline styling. Some CSS used unprefixed selectors, while theme Class Names produce prefixed classes. The project uses `scaleMode: None`: designer viewport dimensions do not turn pixel fonts into responsive fonts.

Status rows use the internal `TextHeight` value of 20px. Old readouts added 5px top and bottom padding plus borders, leaving too little room for the font. Shared readouts now use 1px top/bottom padding; the font can shrink to 12px. TextHeight remains 20px so nested fixed-size status hosts do not unexpectedly grow. Status_Comm had controls in row 5 of a five-row grid; their indexes are now 0–4.

Jog headers originally allocated a small factor row to six side-by-side groups. They now use a 68px strip with a 28px title row and a status row. Jog footers use 64px and gaps use 8px. Settings previously declared eight columns with 320px minimum widths (2560px total) and six empty cards. It now has two functional cards in 320px minimum columns.

## Text sizing policy

| Role | Preferred size on screens ≥1280px | Minimum |
| --- | --- | --- |
| Labels, readouts, text/numeric inputs, comboboxes | 14px | 12px |
| Titles | 18px | 12px |
| Actions | 16px | 12px |
| Global software stop text | 20px | 12px |

Below 1280px, preferred sizes decrease moderately (to 85% of their preferred size, never below the minimum). `Scripts/ResponsiveText.js` then measures the actual rendered text and available width/height, including input padding and narrower templates. It selects the largest fitting size within the bounds. Resizing, PLC text changes, input value changes, navigation, visibility changes and font loading trigger remeasurement. Increasing space restores the preferred size. Input-property updates that do not emit DOM events are checked every 500ms.

At 12px, arbitrary long strings cannot always fit. Textblocks then expose overflow scrolling and an automatically updated tooltip unless an author tooltip already exists. Inputs retain native caret scrolling and receive the same overflow tooltip. The script does not truncate or rewrite values. Template selectors need verification against the installed Beckhoff control versions.

Configure the numeric font tokens in `Styles/Controls.css`. To exclude a specialized control from fitting in a future revision, change the script selector and matching CSS deliberately; do not add per-page font overrides.

## Containers, buttons and textfields

| Sizing choice | Result |
| --- | --- |
| WidthMode/HeightMode `Parent` | Fill the parent/grid cell minus the specified edge offsets; explicit Width/Height values are ignored |
| `Value` with px | Fixed dimension; it does not grow with its parent |
| `Value` with % | Proportion of the parent dimension |
| Grid `factor` rows/columns | Divide available space by weights after fixed tracks and constraints |
| `Content` | Derive size from child content; this differs from filling a parent |
| Min/max sizes | Limit shrinking/growth; a scrollable region is needed when content cannot fit |

The outer geometry follows the same rules across containers, buttons and textfields. Their inner templates, padding, borders, icons and fonts differ. Changing the box size alone does not make their text scale equally. This revision explicitly sets Parent modes for controls with opposing edge anchors, including stretched usercontrol roots previously set to Content. Content sizing is retained on the Settings page/grid.

The authored project currently uses 80 clickable Textblocks for actions and no standalone TcHmiButton controls. Their bindings and pressed/released scripts are retained. NumericInput, Textbox, Input, Combobox and Textblock share the bounded font policy. Built-in composite widgets such as Header, navigation, EventGrid, Recipe editors and diagnostics retain their package layout; their complete generated internals require runtime testing.

Most functional contents now have a 760×520px minimum canvas. Jogging uses 1100×700px for its side-by-side jog and point-manager controls. Below that, Region_Center's existing scrolling keeps controls accessible instead of shrinking the whole HMI indefinitely. These are content-region dimensions, so the complete browser viewport also includes header/navigation space. Diagnostics pages remain unconstrained.

## Validation

Passed:

- `python3 Tests/validate-styles.py`: all 30 UI files, 568 remaining controls, embedded JSON, unique IDs/classes, grid indexes, both theme registries, CSS class coverage and project/dependency registration.
- `node Tests/responsive-text-unit.cjs`: bounded shrinking/restoration, screen resizing, short rows, dynamic text/input values, hidden controls, suppression of self-triggered mutation loops, and cleanup/restart. Geometry is stubbed in this test.
- JavaScript syntax checks and `git diff --check`.
- Compared original controls against edits: PLC bindings, text, types, usercontrol targets, state symbols and behavior scripts are preserved. Six empty Settings containers were removed.

Not completed: `node Tests/responsive-text.cjs` requires Playwright and Chromium. Chromium is absent here and installation failed, so real-browser fixture tests and screenshots have not passed. The TwinCAT HMI runtime, control packages and a live PLC are also unavailable. This is a draft for TE2000/runtime review, not a verified deployed HMI.

Before merging, build RobotHMI in TE2000 and open both themes at 1920×1080, 1280×800, 1024×768 and 800×600. Inspect every content and usercontrol, long German/English labels, long PLC state/name/value strings, input editing, hidden/visible controls and enabled/disabled actions. Verify scroll access when the minimum canvas or 12px font limit is reached, then run the real-browser suite where Chromium is installed.

## Per-file class audit

Every authored content/usercontrol was inspected. Structural grids do not need a style class unless they have a visual surface. The table includes inherited/default roles added to previously unstyled text and inputs.

| File | Controls now | Previous Class Names | Current Class Names |
| --- | ---: | --- | --- |
| `Desktop.view` | 6 | `divider`, `divider-left`, `divider-top`, `global-software-estop`, `hmi-action-danger`, `hmi-clickable-text` | `divider`, `divider-left`, `divider-top`, `hmi-action`, `hmi-danger`, `hmi-stop` |
| `Pages/Diagnostics/EtherCAT.content` | 4 | `background-container`, `headline-2`, `hmi-panel-surface`, `overview-surface` | `hmi-panel`, `hmi-surface`, `hmi-title` |
| `Pages/Diagnostics/Page.content` | 1 | `overview-surface` | `hmi-surface` |
| `Pages/Diagnostics.content` | 1 | `overview-surface` | `hmi-surface` |
| `Pages/Events.content` | 4 | `hmi-section-title` | `hmi-surface`, `hmi-title` |
| `Pages/Jogging.content` | 8 | None | `hmi-label`, `hmi-surface` |
| `Pages/Overview.content` | 12 | None | `hmi-label`, `hmi-surface`, `hmi-value` |
| `Pages/Recipe.content` | 5 | None | `hmi-surface` |
| `Pages/Settings.content` | 9 | `background-container`, `headline-2`, `headline-3`, `hmi-cell-surface`, `overview-manipulator-grid`, `overview-surface` | `hmi-cell`, `hmi-panel`, `hmi-surface`, `hmi-title` |
| `Pages/SkillControl.content` | 14 | None | `hmi-label`, `hmi-surface`, `hmi-value` |
| `Pages/Skills/SkillsOverview.content` | 10 | None | `hmi-label`, `hmi-surface`, `hmi-value` |
| `UserControl/Skill_Paras/AxisMoveDemo.usercontrol` | 15 | `hmi-section-title` | `hmi-label`, `hmi-surface`, `hmi-title`, `hmi-value` |
| `UserControl/Skill_Paras/Counter.usercontrol` | 7 | `hmi-section-title`, `status-info-value` | `hmi-label`, `hmi-surface`, `hmi-title`, `hmi-value` |
| `UserControl/Skill_Paras/PickPlace.usercontrol` | 38 | `hmi-section-title`, `hmi-subsection-title` | `hmi-label`, `hmi-surface`, `hmi-title`, `hmi-value` |
| `UserControl/Status_Base.usercontrol` | 8 | `background-container_dark`, `hmi-indicator`, `hmi-indicator-busy`, `status-grid`, `status-info-label`, `status-info-value` | `hmi-cell`, `hmi-indicator`, `hmi-label`, `hmi-panel`, `hmi-value`, `hmi-warning` |
| `UserControl/Status_Cell.usercontrol` | 1 | `background-container` | `hmi-panel` |
| `UserControl/Status_Comm.usercontrol` | 14 | `hmi-indicator`, `hmi-indicator-busy`, `hmi-indicator-ok`, `status-grid`, `status-info-label`, `status-info-value`, `usercontrol-surface` | `hmi-cell`, `hmi-indicator`, `hmi-label`, `hmi-success`, `hmi-surface`, `hmi-value`, `hmi-warning` |
| `UserControl/Status_Manip.usercontrol` | 14 | `background-container_dark`, `status-grid`, `status-info-label`, `status-info-value` | `hmi-cell`, `hmi-label`, `hmi-panel`, `hmi-value` |
| `UserControl/Status_Rob.usercontrol` | 16 | `background-container_dark`, `headline-3`, `hmi-indicator`, `hmi-indicator-fault`, `hmi-indicator-info`, `hmi-indicator-ok`, `status-composite`, `status-grid`, `status-info-label`, `status-info-value`, `status-panel` | `hmi-cell`, `hmi-danger`, `hmi-indicator`, `hmi-info`, `hmi-label`, `hmi-panel`, `hmi-success`, `hmi-title`, `hmi-value` |
| `UserControl/Status_Skill.usercontrol` | 23 | `hmi-indicator`, `hmi-indicator-busy`, `hmi-indicator-info`, `hmi-indicator-ok`, `status-info-label`, `status-info-title`, `status-info-value`, `status-panel`, `usercontrol-surface` | `hmi-indicator`, `hmi-info`, `hmi-label`, `hmi-panel`, `hmi-success`, `hmi-surface`, `hmi-title`, `hmi-value`, `hmi-warning` |
| `UserControl/Status_Tool.usercontrol` | 15 | `hmi-indicator`, `hmi-indicator-ok`, `status-info-label`, `status-info-title`, `status-info-value`, `status-panel`, `usercontrol-surface` | `hmi-indicator`, `hmi-label`, `hmi-panel`, `hmi-success`, `hmi-surface`, `hmi-title`, `hmi-value` |
| `UserControl/TopBar_RobotSelection.usercontrol` | 6 | `hmi-indicator`, `hmi-indicator-compact`, `hmi-indicator-ok` | `hmi-indicator`, `hmi-label`, `hmi-success`, `hmi-surface`, `hmi-value` |
| `UserControl/UC_AxisControl.usercontrol` | 17 | `hmi-action-danger`, `hmi-clickable-text`, `hmi-section-title`, `jog-button` | `hmi-action`, `hmi-danger`, `hmi-label`, `hmi-surface`, `hmi-title`, `hmi-value` |
| `UserControl/UC_Jog.usercontrol` | 90 | `background-container`, `hmi-action-danger`, `hmi-cell-surface`, `hmi-clickable-text`, `hmi-dark-header`, `hmi-indicator`, `hmi-indicator-compact`, `hmi-indicator-fault`, `hmi-indicator-info`, `hmi-indicator-ok`, `jog-body`, `jog-button`, `jog-footer`, `jog-footer-label`, `jog-header`, `jog-header-status`, `jog-header-title`, `jog-label`, `jog-layout`, `jog-panel`, `jog-readout-native`, `jog-section-title`, `jog-slider`, `text-centered`, `usercontrol-surface` | `hmi-action`, `hmi-cell`, `hmi-danger`, `hmi-header`, `hmi-indicator`, `hmi-info`, `hmi-label`, `hmi-panel`, `hmi-success`, `hmi-surface`, `hmi-title`, `hmi-value` |
| `UserControl/UC_Jog_Axis.usercontrol` | 90 | `background-container`, `hmi-action-danger`, `hmi-cell-surface`, `hmi-clickable-text`, `hmi-dark-header`, `hmi-indicator`, `hmi-indicator-compact`, `hmi-indicator-fault`, `hmi-indicator-info`, `hmi-indicator-ok`, `jog-body`, `jog-button`, `jog-footer`, `jog-footer-label`, `jog-header`, `jog-header-status`, `jog-header-title`, `jog-label`, `jog-layout`, `jog-panel`, `jog-readout-native`, `jog-section-title`, `jog-slider`, `text-centered`, `usercontrol-surface` | `hmi-action`, `hmi-cell`, `hmi-danger`, `hmi-header`, `hmi-indicator`, `hmi-info`, `hmi-label`, `hmi-panel`, `hmi-success`, `hmi-surface`, `hmi-title`, `hmi-value` |
| `UserControl/UC_MANIPULATOR.usercontrol` | 7 | `headline-2` | `hmi-surface`, `hmi-title` |
| `UserControl/UC_PointManager.usercontrol` | 44 | `background-container`, `hmi-action-danger`, `hmi-clickable-text`, `usercontrol-surface` | `hmi-action`, `hmi-danger`, `hmi-label`, `hmi-panel`, `hmi-surface`, `hmi-value` |
| `UserControl/UC_SkillControl.usercontrol` | 22 | `hmi-action-danger`, `hmi-clickable-text`, `hmi-section-title`, `status-info-value` | `hmi-action`, `hmi-danger`, `hmi-label`, `hmi-surface`, `hmi-title`, `hmi-value` |
| `UserControl/UC_Skills_Overview.usercontrol` | 51 | `hmi-clickable-text` | `hmi-action`, `hmi-label`, `hmi-surface`, `hmi-title`, `hmi-value` |
| `UserControl/UC_ToolControl.usercontrol` | 16 | `hmi-clickable-text`, `hmi-section-title` | `hmi-action`, `hmi-label`, `hmi-surface`, `hmi-title` |

## Beckhoff references

- [CSS theme and tchmi-class prefix](https://infosys.beckhoff.com/content/1033/te2000_tc3_hmi_engineering/5096459659.html)
- [WidthMode](https://infosys.beckhoff.com/content/1033/te2000_tc3_hmi_engineering/3848576267.html)
- [Grid RowOptions](https://infosys.beckhoff.com/content/1033/te2000_tc3_hmi_engineering/3848553227.html)
- [Theme levels](https://infosys.beckhoff.com/content/1033/te2000_tc3_hmi_engineering/4991045259.html)


## Enum displays

All 16 existing enum text displays now bind through the native `TcHmi.Functions.Beckhoff.EnumToMemberName` function. This resolves PLC member names from symbol metadata instead of duplicating numeric mappings in JavaScript. The Functions package is already installed. The former PlcEnumFormatter helper and its registrations have been removed. Tool grip/release enablement remains intact. Enum selectors retain their named choices and numeric write bindings.

Example: `%f%TcHmi.Functions.Beckhoff.EnumToMemberName(%pp%B::eStatus%/pp%)%/f%`. Skill-overview rows use the same expression around their ADS symbols.

Three pre-existing bindings remain unresolved in the current PLC DTOs: StatusBaseHealth and StatusCommHealth reference `B::MyHealth`, absent from `stHMI_BASE`; StatusRobMode references `R::eModus`, absent from `stHMI_ROB`. Their source paths are preserved rather than assigning unrelated fields. These need valid exposed enum symbols before runtime display can work. The jog screens' static mode placeholders are unchanged because the robot DTO exposes no mode enum.

Reference: https://infosys.beckhoff.com/content/1033/te2000_tc3_hmi_engineering/20622084107.html

Runtime verification: check enum schema availability, initial member names, live value changes, repeated user-control navigation, and responsive fitting of long member names with a connected PLC. Static validation cannot verify server symbol metadata.


## RobotHMI responsive layout contract (2026-11-08)

Scope: Desktop.view, Overview, Jogging, Skills, Recipe, Events and their referenced UserControls. Settings, EtherCAT and Diagnostics are deliberately excluded.

- Keep `scaleMode: None`. The Desktop view adapts to its browser viewport.
- Use `Parent` sizing for hosted UserControl roots, except explicit content-sized inner grids.
- Common HMI internal symbols: `HMI_RowHeight=48`, `HMI_RowMinHeight=44`, `MaxRowHeight=64`, `HMI_ParameterRowHeight=48`, `HMI_TitleHeight=56`, `HMI_GroupTitleHeight=40`, `HMI_ButtonHeight=64`, `HMI_GridGap=8`, `HMI_PanelPadding=16` (pixels). These are *project-selected* design tokens, not Beckhoff-prescribed dimensions.
- Use shared `Value/px` rows for aligned status/parameter fields. Use `factor` tracks only for distributing truly flexible regions.
- Ten skill parameter forms bind all row heights to the shared tokens. Their inner grids bind their total height to the number of rows of each type; the outer `hmi-skill-form` scrolls vertically if the height exceeds its host.
- `SkillControl.content` allocates 64px for robot selection, 300px for the skill overview and remaining space for selected skill / parameter editing. `UC_SkillControl` reserves its 456px fixed minimum (56 + 7×48 + 64), allowing scrolling if the available host is smaller.
- Other large panels use `data-hmi-scroll="true"`, styled through `Styles/Controls.css`. This is a fallback to keep excess content reachable; child controls may need additional TE2000 runtime-specific scroll ownership adjustments.
- Grid row overflow flags are **not** a scrollbar. An actual sized scrolling container and full-height content are required.
- Do not change PLC symbol bindings or emergency-stop semantics as part of layout-only changes.

Runtime acceptance tests are mandatory: open pages and all ten skill types at 1920×1080, 1280×800, 1024×768 and 800×600, in both themes, with German/English strings. Verify all last rows and all skill action buttons can be reached; confirm scrolling in all long skill forms, the point manager, jogging and overview. Verify hit-target physical sizes on target panel hardware.

Source checks are not a substitute for building in TwinCAT/TE2000 and rendering with the Beckhoff HMI runtime. No runtime screenshots or hardware acceptance have been completed by this commit.

Implementation sources:
- Beckhoff, Positioning and calculation of the size of controls: https://infosys.beckhoff.com/content/1033/te2000_tc3_hmi_engineering/3904571915.html
- Beckhoff, Grid RowOptions: https://infosys.beckhoff.com/content/1033/te2000_tc3_hmi_engineering/3848553227.html
- Beckhoff, Grid application: https://infosys.beckhoff.com/content/1033/te2000_tc3_hmi_engineering/4009343755.html
