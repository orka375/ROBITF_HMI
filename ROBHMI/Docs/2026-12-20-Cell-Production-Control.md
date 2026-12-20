# Cell and whole process operation

The startup page and navigation entry **Cell / Production** expose mode selection,
registered process selection, named recipes, Start whole process, Stop, Pause,
Continue and Reset. The permanent **STOP CELL** button remains accessible on other
pages. It is a functional software stop through CELL.

Select a process, apply Automatic mode, load the desired recipe, then use Start
whole process when the PLC permits it. Cell readiness, start inhibit reasons,
admission feedback and the asynchronous operation result remain visible. Reset
does not start a new order. A completed Start operation confirms dispatch, not
completion of production; follow the live process in Execution.

## Interfaces

`CellControlManager.js` discovers the sole CELL through the PLC registry and
validates its identity against `HMI_COMPONENT_S`. All production commands use
`HMI_CELL_C` with a strictly increasing UDINT request ID and exactly one flag.
Acknowledgement uses `HMI_CELL_S.nLastHmiAttemptId`, `nLastHmiRequestId`,
`bLastHmiAccepted` and `stLastHmiError`. Ticket progress is shown from
`stLastCellReceipt` and `stCellRequestResult`. Commands are never automatically
replayed after a timeout or rejection.

The global speed slider shares the command coordinator with the production page
to avoid simultaneous mailbox writes within one browser. Stop can be requested
while another transaction is awaiting acknowledgement; it waits for that
transaction and then submits once, without overwriting an occupied mailbox.
Registry session or revision changes invalidate pending selection contexts.
Separate browser clients can still contend; PLC request IDs, admission checks,
ownership and interlocks remain authoritative.

## Whole process demonstration controls

The process detail in Execution offers **Start process**, **Stop process**,
Pause and Resume when its descriptor explicitly permits demonstration controls.
These buttons select the process by its registered component identity and send
the corresponding CELL command. Stop process requests a global cell stop, including
the whole process and registered devices. They do not use the process execution
mailbox to impersonate another owner. Automatic mode and all PLC start conditions
still apply. A different process cannot be selected while the cell is active.

The application opts `GVL_Processes.P_DEMO` into this UI using
`bHmiManualExecutionAllowed := TRUE` before registry publication. Rebuild and
deploy the updated application for that metadata to appear; existing running PLC
registry data will continue to show the process as monitoring only until then.

## Recipe migration

The Demo recipe type now contains one structured `Recipe` member mapped to
`ADS.PLC1.GVL_Processes.P_DEMO_pp`, replacing the obsolete `P_DEMO.Recipe::*`
symbols. Its complete schema matches `ST_App_Recipe_Demo`: count 1–5, alignment
booleans, and the current numeric disc enum (`YELLOW = 0`, `BLUE = 1`). Valid BLUE
presets are retained. Unsupported RED and Dummy presets are removed; new YELLOW
presets have explicit names rather than silently reinterpreting RED values.

The screen lists compatible root-level Demo recipes using the installed
`TcHmi.Server.RecipeManagement` API. Load reads the selected recipe, checks the
process descriptor and idle execution, writes its entire draft once, and verifies
readback. Loading never starts execution. The PLC copies the draft through `Param`
into `ActiveRecipe` in `OnAcceptParameters`; active production uses that snapshot.
An existing server's stored recipes must be migrated with the supplied default
configuration during deployment; editing project defaults does not rewrite an
already running server's persistent configuration. Custom older recipes must be
converted to the same structured member and valid enum values before use.

## Validation

Run `node --test tests/cell-control.test.cjs tests/cell-speed.test.cjs
tests/registry-startup.test.cjs` from ROBITF_HMI. These checks mock PLC access and
cover command flags, acknowledgements, rejection/timeouts, mailbox conflicts,
session changes, whole process routing and recipe write/readback validation.
The existing skill parameter, saved ADS mapping and UI style checks also apply.
An HMI build validates resource inclusion; operational commissioning requires the
updated PLC registry and deployed recipe server configuration.
