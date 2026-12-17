# RobotHMI user-control parameter convention

## Scope

This naming contract applies to TwinCAT HMI user-control public parameters and their parent/child bindings. The PLC runtime and its variable/structure names are unchanged.

## Status and commands

- PLC `ST_HMI_<COMPONENT>_S` is exposed as HMI parameter `<COMPONENT>_S` (read/status).
- PLC `ST_HMI_<COMPONENT>_C` is exposed as HMI parameter `<COMPONENT>_C` (write/commands).
- For the shared base, use `B_S` for `ST_HMI_BASE_S` and `B_DBG` for `DEBUG_BASE`; there is no `ST_HMI_BASE_C`.
- For communication, use `COMM_S`, `COMM_B_S`, `COMM_B_DBG`.
- For robot/unit, use `UNIT_S` (and `UNIT_C` only in controls that actually consume `ST_HMI_UNIT_C`).
- For manipulator, use `MANIP_S` when consuming `ST_HMI_UNIT_MANIP_S`; the current Status_Manip reads `ST_HMI_UNIT_S.TCPPos_HMIUnit` and therefore uses `UNIT_S`.
- For axis, use `AXIS_S` and `AXIS_C`; for tool, `TOOL_S` and `TOOL_C`; for skill, `SKILL_S` and `SKILL_C`; for point manager, `PM_S` and `PM_C`.
- Non-HMI structures retain their domain names: `J` for `FB_Jog`, `P` for skill parameter structures, `index` and selection/visibility scalars as already used.

## Public parameter metadata

For a property `TOOL_C`, use:
- `propertyName: "TOOL_C"`, `name: "data-tchmi-tool_c"`
- `propertySetterName: "setTOOL_C"`, `propertyGetterName: "getTOOL_C"`
- `type: "tchmi:server#/definitions/ADS-PLC1.ST_HMI_TOOL_C"`

The status/command suffix describes the PLC data contract, not the HMI parameter metadata's `readOnly` flag. Preserve the HMI host binding ability; command parameters must permit two-way wiring where required.

Every rename must update the JSON definition, `%pp%...` expressions within the user control, and `data-tchmi-*` bindings on every parent host (including page content). Bind the PLC symbols at the page boundary where appropriate and pass structured parameters through nested controls.

## Validation

Run `node Tests/validate-hmi-params.cjs` from `RobotHMI`. Build/deploy against the matching running PLC and verify the ADS server exposes `ADS-PLC1.ST_HMI_*` schema definitions. The source-level checks cannot prove that live ADS metadata is current.
