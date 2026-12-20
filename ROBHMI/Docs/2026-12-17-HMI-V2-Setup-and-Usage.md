# ROBITF V2 — HMI setup and usage

- Updated: 2026-12-17.
- Scope: `ROBHMI` local V2 HMI project and the corresponding V2 PLC HMI interfaces in ROBITF_Library.
- Status: common controls, devices, features, responsive layout, context selection, parameter drafts and diagnostics implemented in source; runtime commissioning pending.
- V1 controls and pages remain in the project during migration; do not assume that their PLC bindings or behavior have been converted to V2.
- Cell operation and whole process demonstration controls are described in [Cell production control](2026-12-20-Cell-Production-Control.md). The final V2 user-role policy remains deferred.

## 1. Architecture

- The PLC owns machine state, request validation, execution, recovery, and diagnostic lifecycle.
- HMI displays PLC status, prepares operator commands and submits requests using the corresponding PLC mailbox.
- The HMI does not implement a second machine state machine and must not replace PLC interlocks, safety functions or independent watchdogs.
- Device controls follow PLC inheritance through nested UserControl hosts.
- Feature controls are independently reusable and composed alongside the selected device rather than permanently embedded in each device type.
- Parameter editors prepare local drafts independently from the command buttons.
- The device registry describes physical PLC instances; the device catalog describes reusable UserControl types.
- The main data flow is:

  ```mermaid
  flowchart TD
      A["Desktop.view / Pages"] --> B["UC_DeviceWorkspace"]
      A --> D["Diagnostics / Events"]
      R["DeviceRegistry.js"] --> M["DeviceManager.js"]
      C["DeviceCatalog.js"] --> M
      B --> M
      M --> U["Nested device UserControl"]
      M --> F["Independent feature UserControls"]
      M --> E["Parameter editors"]
      E --> DM["DraftManager.js"]
      DM --> U
      DM --> F
      U --> Q["RequestManager.js"]
      F --> Q
      Q -->|HMI_*_C requests| P["V2 PLC"]
      P -->|HMI_*_S status| U
      P -->|HMI_*_S status| F
      P -->|Messenger snapshots| DG["DiagnosticsManager.js"]
      M -->|Registered targets| DG
      DG --> D
      P -->|TcMessage events| H["TwinCAT EventLogger"]
      H --> D
  ```

## 2. Folder structure

- `ROBHMI/` is the HMI project root.

  ```text
  ROBHMI/
  ├── ROBHMI.hmiproj
  ├── packages.config
  ├── Desktop.view
  ├── Properties/
  │   └── tchmiconfig.json
  ├── Pages/
  ├── UserControl/
  │   ├── Common/             6 controls
  │   ├── Devices/            9 controls
  │   │   ├── Motion/
  │   │   ├── Camera/
  │   │   └── Tool/
  │   ├── Features/           8 controls
  │   │   ├── Communication/
  │   │   ├── Motion/
  │   │   ├── Safety/
  │   │   ├── Jog/
  │   │   └── Points/
  │   ├── Context/            1 control
  │   ├── Parameters/         9 controls
  │   ├── Diagnostics/        6 controls
  │   └── ...                 retained V1 controls
  ├── Scripts/
  ├── Styles/
  ├── Themes/
  │   ├── Base/
  │   └── Base-Dark/
  ├── Server/
  ├── Localization/
  ├── Images/
  ├── Fonts/
  ├── Imports/
  ├── KeyboardLayouts/
  ├── Docs/
  └── Tests/                  retained legacy files
  ```

- `Desktop.view`: startup shell, header, navigation, center content region and global diagnostic summary.
- `Pages/*.content`: page composition and navigation targets; do not duplicate reusable functionality here.
- `UserControl/*.usercontrol`: markup, nested hosts, bindings and UI event actions.
- `UserControl/*.usercontrol.json`: parameter declarations, data types, property getters and setters for the corresponding markup file.
- `Scripts/`: browser-side behavior; shared managers are loaded once for the application.
- `Styles/`: shared classes, typography and responsive geometry.
- `Themes/`: light/dark palettes and theme class registration.
- `Properties/tchmiconfig.json`: startup view, dependencies, internal symbols, themes, content and UserControl registration.
- `ROBHMI.hmiproj`: engineering project and file registration.
- `Server/`: ADS, HMI server, EventLogger, alarm, EtherCAT diagnostics, recipe, user management and other server-extension configurations.
- `packages.config`: authoritative package versions; use package restore instead of copying generated binaries between installations.
- `Localization/`, `Fonts/`, `Images/`, `KeyboardLayouts/`: shared presentation resources.

## 3. Initial installation and configuration

- Extract the source archive and open `ROBHMI.hmiproj` in TwinCAT HMI Engineering (TE2000).
- Restore all packages from `packages.config`; the current project declares Framework 14.6.3, Controls 14.8.2 and Server.Engineering 24.0.7.
- Use the current ROBITF V2 Library containing the new HMI messenger structures and acknowledgement logic.
- Reference the Library from ROBITF_Application, build the PLC projects and deploy the correct application to the target runtime before refreshing HMI symbols.
- Verify the target AMS Net ID, ADS route, runtime status and port in the HMI server configuration.
- The checked-in ADS default configuration declares runtime alias `PLC1`, AMS Net ID `192.168.250.100.1.1` and port `851`; these are existing project values, not universal installation defaults.
- Configure the actual target in engineering/server settings; inspect both default and remote configuration before deployment.
- Refresh/import PLC symbol types and map the published V2 HMI structures in the ADS server. The current source archive does not include verified V2 server mappings.
- Keep the runtime alias `PLC1` where practical: both registry paths and UserControl schema references currently use it.
- If a different alias is used, adapt both mapped names and the typed schema references, for example `tchmi:server#/definitions/ADS-PLC1.ST_HMI_COMPONENT_S`.
- Ensure the server grants only the required read and write permissions to authorized users; UI button enablement alone is not access control.
- Configure the EventLogger target to the corresponding PLC system, including the matching event definitions and translations.
- Verify that the engineering project resolves the new PLC types, loads the scripts in their dependency order, and includes all UserControl markup/metadata files.
- Publish to the intended HMI server only after the actual application, mappings, security, command feedback and failure handling are commissioned.

## 4. PLC/HMI interface convention

- Each component/device/feature publishes its relevant HMI structures through its PLC function block.
- `ST_HMI_XX_S`: status type, read from the corresponding `HMI_XX_S` instance member.
- `ST_HMI_XX_C`: control/request type, written only through the corresponding `HMI_XX_C` mailbox where implemented.
- Not every inheritance level has a separate control structure; expose only interfaces the PLC actually implements.
- Keep UI parameter names `XX_S` and `XX_C` aligned with PLC member names; do not create parallel status storage or copy values through global selected-device aliases.
- Example Robot base-interface bindings for the existing registry entry:

  - `COMPONENT_S` → `%s%ADS.PLC1.MAIN.UR_ALPHA.HMI_COMPONENT_S%/s%`
  - `COMPONENT_C` → `%s%ADS.PLC1.MAIN.UR_ALPHA.HMI_COMPONENT_C%/s%`
  - `MESSENGER_S` → `%s%ADS.PLC1.MAIN.UR_ALPHA.HMI_MESSENGER_S%/s%`
  - `DEVICE_S` → `%s%ADS.PLC1.MAIN.UR_ALPHA.HMI_DEVICE_S%/s%`
  - `MOTIONDEVICE_S` → `%s%ADS.PLC1.MAIN.UR_ALPHA.HMI_MOTIONDEVICE_S%/s%`
  - `MOTIONDEVICE_C` → `%s%ADS.PLC1.MAIN.UR_ALPHA.HMI_MOTIONDEVICE_C%/s%`
  - `COMPONENT_PATH` → literal `ADS.PLC1.MAIN.UR_ALPHA` (not a symbol expression).

- Use the actual type definitions generated from the deployed PLC. Do not infer units, axis numbering, enum values, supported capabilities or limits from display labels.
- Status and mailbox availability are checked before mounting a device/feature; identity is checked again before relevant requests.
- DeviceManager constructs these bindings automatically for registered contexts; manually mounted command controls must receive the same correct concrete paths and typed parameters.

## 5. Common and device UserControls

- `Common/UC_Component` composes:
  - `Status_Component`: inherited component status.
  - `Commands_Component`: permitted start, stop, reset and recover requests.
  - `Status_ComponentRecovery`: recovery state and information.
  - `UC_RequestResult`: PLC request receipt and result.
  - `UC_Messenger`: compact component diagnostic information and link to diagnostics.
- `Devices/UC_Device`: adds generic device status on top of `UC_Component`.
- `Devices/Motion/UC_MotionDevice`: adds motion feedback and supported motion commands.
- `UC_Axis`: extends the motion-device UI with axis-specific interfaces.
- `UC_Robot`: extends the motion-device UI and includes `UC_ActualPosition`.
- `UC_Manipulator`: extends the robot UI with manipulator-specific status/commands.
- `UC_Camera`: extends the generic device UI with camera-specific status/commands.
- `UC_Tool`: extends the generic device UI with tool-specific status/commands.
- `UC_Gripper`: extends the tool UI with gripper-specific status/commands.
- Reuse the deepest applicable UserControl for the selected PLC type; do not mount all its ancestors as separate cards.

  ```mermaid
  flowchart TD
      C["UC_Component"] --> D["UC_Device"]
      D --> M["UC_MotionDevice"]
      D --> CA["UC_Camera"]
      D --> T["UC_Tool"]
      T --> G["UC_Gripper"]
      M --> A["UC_Axis"]
      M --> R["UC_Robot"]
      R --> MA["UC_Manipulator"]
      R -. includes .-> POS["UC_ActualPosition"]
  ```

## 6. Feature UserControls

- `UC_Feature`: shared feature status.
- `Communication/UC_Communication`: common communication status and applicable actions.
- `Communication/UC_UnitCommunication`: communication extension for a unit.
- `Motion/UC_MotionManager`: readout of motion management state.
- `Safety/UC_RobotSafety`: robot safety status/readouts, not a safety-rated control.
- `Jog/UC_Jog`: supported jog directions, parameters, state and hold-request behavior.
- `Points/UC_PointManager`: point selection, editing and file-related command interfaces.
- `Points/UC_PalletManager`: pallet target and parameter interface.
- Register each feature with its own concrete PLC function block path; its identity and interface may differ from the parent device.
- Only register features present in the actual PLC application.
- Use the feature catalog type to determine its inherited and specific HMI parameters.
- Do not automatically add a feature to every device of the same type; the application registration defines composition.

## 7. Device registry and workspace setup

- `Scripts/DeviceCatalog.js`: defines the URL, required parameters and group for each supported device/feature type.
- `Scripts/DeviceRegistry.js`: contains application-specific device registrations.
- `Scripts/DeviceManager.js`: validates registration, selects a device, reads symbol types/values and identities, mounts UserControl hosts, and watches for identity changes.
- The registry currently contains one application entry: UR Alpha, key `UR_ALPHA`, type `ROBOT`, expected component ID `100`.
- Existing example registration (adapt to the actual compiled PLC; do not duplicate the existing key):

  ```javascript
  const root = 'ADS.PLC1.MAIN.UR_ALPHA';
  window.RobitfDeviceManager.register({
      key: 'UR_ALPHA',
      label: 'UR Alpha',
      type: 'ROBOT',
      path: root,
      expectedId: 100,
      features: [
          { type: 'UNITCOMMUNICATION', path: root + '.UR_COMM',
            label: 'UR communication' },
          { type: 'MOTIONMANAGER', path: root + '.MOTION',
            label: 'Motion management' },
          { type: 'ROBOTSAFETY', path: root + '.SAFETY',
            label: 'Robot safety' },
          { type: 'POINTMANAGER', path: root + '.PM',
            label: 'Point management' },
          { type: 'JOG', path: root + '.JOG',
            label: 'Jog', jogHoldEnabled: false }
      ]
  });
  ```

- Registry settings:
  - `key`: unique logical key, independent of the displayed label.
  - `label`: operator-facing name.
  - `type`: existing catalog entry, e.g. `ROBOT`, `AXIS`, `MANIPULATOR`, `CAMERA`, `TOOL` or `GRIPPER`.
  - `path`: exact mapped ADS instance prefix, with no trailing HMI member name.
  - `expectedId`: expected nonzero PLC identity; optional in code, but explicit identities are recommended for commissioned devices and features.
  - `features`: list of feature types, paths, labels and optional expected IDs.
  - `draftSeeds`: optional local parameter defaults keyed by draft kind; see section 9.
  - `jogHoldEnabled`: feature setting; defaults to false, keep false until commissioned.
- `Context/UC_DeviceWorkspace` contains the device selector and dynamically populated device, feature and editor sections.
- To use it in a new V2 page:
  - Create a `.content` page and place a `TcHmiUserControlHost` targeting `UserControl/Context/UC_DeviceWorkspace.usercontrol`.
  - Use Parent width and Content height within a suitable scrollable page region.
  - Add the page to the engineering project/content registration and intended navigation entry in `Desktop.view`.
  - This is an integration step still required: the workspace is implemented but is not yet connected to the retained V1 navigation/overview.
- At startup no device is automatically selected and no device request is sent.
- Selecting a device loads its concrete mapped status/control interfaces, checks its component ID and creates hosts for the valid device and features.
- An unavailable feature is reported and omitted; a missing/mismatched device blocks selection.
- A context change invalidates previous drafts, destroys old hosts and prevents managed requests from targeting the old selection.
- Loss of identity/status communication clears the active context; reselect once the problem has been resolved.

## 8. Command processing

- `Scripts/RequestManager.js` is the shared command submission layer for V2 component, device and feature requests.
- Avoid direct button bindings that write individual command bits or continuously write an entire PLC control structure.
- A typical command flow:
  - Operator prepares parameters locally if needed.
  - Operator triggers a command in the device/feature UserControl.
  - RequestManager checks current context, concrete path, PLC identity, permissions/capabilities, pending mailbox and parameter validity as applicable.
  - A new nonzero increasing request ID is assigned, considering existing mailbox/receipt/result IDs.
  - The request is written to the appropriate `HMI_XX_C` mailbox.
  - The PLC accepts or rejects the request and reports its result via status; controls show the receipt and result where available.
- ADS write success is not equivalent to PLC acceptance or successful execution.
- On unknown outcome, do not repeat the request blindly; inspect the mailbox and latest receipt/result.
- Browser-side locking is local to the client. The PLC remains responsible for arbitration, replay prevention and safety, especially with multiple clients.
- Jog:
  - Hold controls remain opt-in via `jogHoldEnabled`.
  - Browser logic sends serialized heartbeat/direction requests and attempts a neutral request when released, detached, hidden or cancelled.
  - Do not rely on browser transmission or pointer events as the stopping guarantee; the independent PLC watchdog and safety mechanisms remain authoritative.
  - Confirm the PLC jog protocol, interlocks, reference frames, permitted speeds and loss-of-communication behavior before commissioning.

## 9. Parameter editors and settings

- `Scripts/DraftManager.js`: holds local working and prepared values for a particular context generation, instance path, PLC component ID and draft kind.
- `draftSeeds` are HMI command defaults, not persistent PLC configuration and not replacements for PLC `ST_Settings_XX`.
- PLC settings such as device configuration, inherited settings pointers, communication settings and feature configuration remain owned by the PLC application/library.
- Generic pose/joint/target editors are nested building blocks:
  - `UC_PoseEditor`
  - `UC_JointEditor`
  - `UC_TargetEditor`
- Context-mounted editors:
  - `UC_MotionParameters` for `MOTION` and `AXIS`
  - `UC_JogParameters` for `JOG`
  - `UC_PointEditor` for `POINTMANAGER`
  - `UC_PalletParameters` for `PALLETMANAGER`
  - `UC_CameraParameters` for `CAMERA`
  - `UC_ToolParameters` for `TOOL`
- The editor context includes `CONTEXT_PATH`, `CONTEXT_ID`, `CONTEXT_GENERATION`, `DRAFT_KIND` and `FIELD_PREFIX`.
- Operator workflow:
  - Select the device.
  - Edit the parameters in the appropriate editor.
  - Check the target and application-defined units, frame, motion dynamics and limits.
  - Prepare the draft; successful validation publishes a local snapshot and associates it with the correct component ID.
  - Submit the desired command separately in the device/feature control.
  - Inspect PLC receipt and result.
- Editing or resetting a prepared draft invalidates it; prepare again before issuing another parameterized command.
- A change of device/context clears drafts. They are intentionally not persisted across context changes or browser sessions.
- The default motion/jog dynamics contain uncommissioned zero values; they are not ready-to-run motion defaults.
- The tool editor requires an explicitly configured complete, application-specific `draftSeeds.TOOL`; there is no generic assumed tool configuration.
- Use `DraftManager.js` and the deployed PLC DUTs to determine exact data shape, including nested target/pose, joints and enum fields.
- A draft being prepared does not establish that physical execution is allowed; final validation is PLC-side.

  ```mermaid
  flowchart LR
      A["Edit working draft"] --> B["Prepare and validate"]
      B --> C["Prepared snapshot"]
      C --> D["Separate command action"]
      D --> E["PLC mailbox"]
      E --> F["PLC receipt / result"]
      C -->|Edit, reset, context change| A
  ```

## 10. Diagnostics and event history

- `FB_Messenger` on the PLC maintains diagnostic state and emits TwinCAT events.
- `HMI_COMPONENT_S` supplies component identity/control permission; `HMI_MESSENGER_S` supplies the diagnostic snapshot.
- `HMI_MESSENGER_C` is the separate acknowledgement mailbox introduced in V2.
- The updated messenger status provides up to 16 diagnostic slots, counts, revision, session identity, acknowledgement result, overflow and log-failure information.
- `Scripts/DiagnosticsManager.js` collects the registered device and feature targets, reads snapshots in bounded batches (six targets concurrently), and schedules refreshes approximately every two seconds after a polling cycle.
- Missing, stale or mismatching sources are reported as unknown, not as healthy. The current freshness threshold is 15 seconds.
- `V2_DiagnosticHeader`: internal HMI string updated by DiagnosticsManager and displayed in the desktop header; it is not a persistent setting.
- `Pages/Diagnostics.content` hosts `Diagnostics/UC_Diagnostics`:
  - `UC_DiagnosticSummary`: summary counts and source state.
  - `UC_DiagnosticFilter`: filter by component, severity, category and state.
  - `UC_DiagnosticList`: list/grid of current diagnostic records.
  - `UC_DiagnosticDetails`: selected diagnostic, timestamps, message, acknowledgement and causal context where uniquely available.
- `Common/UC_Messenger` opens the global diagnostics page scoped to the component.
- To acknowledge:
  - Filter or locate the required diagnostic.
  - Select the row and open its details.
  - Confirm the correct component and diagnostic activation.
  - Use Acknowledge when allowed; inspect the PLC acknowledgement result.
- The request uses component ID, diagnostic activation ID, session and revision; array-index-based acknowledgement is no longer used by V2 controls.
- If the snapshot changes before acknowledgement, reselect the current diagnostic.
- Acknowledge does not resolve the underlying fault or reset/recover the component.
- `Pages/Events.content` hosts `UC_EventHistory`, using the native TcHmiEventGrid connected to the EventLogger extension.
- Current diagnostics and historical events serve different purposes; resolved messages may no longer be visible in the active snapshot, and complete history depends on EventLogger configuration and retention.
- Register all relevant components/features if they must appear in the global diagnostic summary; unregistered components are not automatically discovered.

## 11. Global style and responsive sizing

- Change appearance globally, not inside individual V2 controls.
- `Styles/Layout.css`: the source of V2 geometry tokens.
  - `--hmi-layout-gap`: responsive 6–12 px.
  - `--hmi-layout-padding`: responsive 8–16 px.
  - `--hmi-layout-row-height`: responsive 36–48 px.
  - `--hmi-layout-button-height`: responsive 44–64 px.
  - `--hmi-layout-title-height`: responsive 40–56 px.
  - `--hmi-layout-message-height`: 64–120 px.
  - `--hmi-layout-table-height`: 180–360 px.
  - `--hmi-layout-history-height`: 280–980 px.
  - Pair minimum width: 240 px; command minimum width: 156 px.
  - Label/value column factors: 1.3fr / 1fr.
- `Styles/Controls.css`: shared control appearance and font-size tokens.
  - Preferred ordinary text: 14 px.
  - Preferred headings: 18 px.
  - Preferred actions: 16 px.
  - Preferred global software stop text: 20 px.
  - Minimum font size: 12 px.
- `Scripts/ResponsiveText.js`: fits text within actual available dimensions and restores larger text when space allows.
- `Scripts/ResponsiveLayout.js`: synchronizes native container and host geometry with the CSS-based layout, including nested controls.
- `Themes/Base/BaseStyle.css` and `Themes/Base-Dark/Base-DarkStyle.css`: palette variables for light and dark themes.
- Corresponding `.theme` files register shared classes; keep both theme registries aligned.
- Use semantic class names in the engineering tool, without the `tchmi-class-` CSS prefix:
  - `hmi-surface`, `hmi-panel`, `hmi-cell`, `hmi-header`
  - `hmi-title`, `hmi-label`, `hmi-value`, `hmi-action`, `hmi-stop`
  - `hmi-indicator`, `hmi-success`, `hmi-info`, `hmi-warning`, `hmi-danger`
- Use native `TcHmiGridContainer` with data attributes:
  - `data-hmi-layout-grid`: `stack`, `section`, `row`, `pair` or `commands`.
  - `data-hmi-layout-cell`: `row`, `button`, `title`, `message`, `table`, `history`, `detail` or `host` as applicable.
- Prefer relative columns, content-height nested hosts, and scrollable outer pages instead of fixed screen-coordinate layouts.
- Current project selects theme `Base` and `scaleMode: None`; responsive behavior comes from layout rules and scripts rather than scaling the entire viewport.
- Legacy internal geometry symbols remain for retained V1 controls; do not use them as the new V2 sizing authority.
- Additional viewport/layout and theme behavior should be verified in the installed HMI runtime.

## 12. Adding and maintaining controls

- Add a new physical device of an existing type:
  - Implement/configure the PLC instance and its unique component ID.
  - Map all catalog-required HMI status/control members and messenger interfaces.
  - Add the physical instance and features to `DeviceRegistry.js`.
  - Reuse the existing catalog entry; do not duplicate the UserControl for a new physical device.
- Add a new device type:
  - Create the corresponding PLC HMI interface.
  - Create markup and parameter metadata in the appropriate `UserControl/Devices/` subfolder.
  - Nest the nearest applicable parent UserControl and forward inherited parameters; add only the type-specific UI.
  - Register the type, URL and parameters in `DeviceCatalog.js`.
  - Extend RequestManager only for new command protocols; extend draft handling only when necessary.
- Add a new feature type:
  - Create its own control and metadata in `UserControl/Features/`.
  - Nest the shared or inherited feature UI where appropriate.
  - Register it as group `Features` in DeviceCatalog and in the physical device registration.
- Add a parameter editor:
  - Define the correct draft kind and complete structure using the corresponding PLC interfaces.
  - Update draft initialization and validation in DraftManager.
  - Register the editor URL in DeviceManager and expose the corresponding draft parameters through the catalog.
  - Use the prepare/submit separation and context-specific authorization.
- Add an HMI page:
  - Create a `.content` file in `Pages/`.
  - Compose existing controls; keep PLC-specific commands in the reusable controls/managers.
  - Register content and navigation; use shared layout/style classes.
- When adding files, verify both `ROBHMI.hmiproj` and `Properties/tchmiconfig.json` contain their required registration.
- Register new scripts in `dependencyFiles` before scripts that consume them.
- Existing V2 initialization order: DeviceCatalog → DraftManager → DeviceManager → DeviceRegistry → RequestManager; DiagnosticsManager is loaded later.
- Keep control parameter metadata and markup consistent and synchronize schema changes when PLC DUT definitions change.
- Avoid arbitrary local overrides, copied status structures and hard-coded instance paths inside reusable controls.

## 13. Current integration status and limitations

- Source implementations available: 39 V2 UserControls across six groups, shared responsive layout, context management, local drafts and diagnostics.
- Current registry: UR Alpha only; actual deployment-specific device/feature mappings are still required.
- Workspace is available but must still be integrated into the final V2 navigation/page architecture; legacy Overview, Jogging, Settings and SkillControl pages are not a finished V2 operator application.
- Cell/process operation is implemented; see [Cell production control](2026-12-20-Cell-Production-Control.md). Final global user permission policy remains deferred.
- HMI server configuration and package versions are inherited from the existing project and must be reconciled with the commissioning environment.
- The new code has not been built or validated against a live PLC/TwinCAT HMI runtime in this workspace.
- Before operational deployment, confirm the actual ADS mappings, type compatibility, operator permissions, target identity, PLC command/recovery behavior, diagnostics acknowledgements, EventLogger configuration and responsive layout.
- Do not enable browser jog functionality or treat the existing global software stop as a safety function without the appropriate PLC and independent safety design.
