# Unit error recovery (A / D / C / F)

Recovery and restart are distinct. Fault entry inhibits motion and requests a functional stop. Authorized unit recovery requests the same COMM lifecycle even for a unit-only fault. COMM reconnects if necessary (bounded), aborts active commands, requests a functional stop, runs the native controller reset, requests one fresh supervised stop, then requests native power-off/deactivation. The stop supervisor remains bounded by its existing timeout. The recovery sequence waits for the stop attempt to terminate, not for MotionStopped to become true. A healthy connection is retained. Fresh evidence of actual movement rejects the power-off phase; missing evidence is not treated as standstill. A bounded best-effort power-off fallback is available after a failed recovery or denied safety permission without attempting a native reset.

StopUnconfirmed, blocking diagnostics, native motion admission and ownership release rules remain fail-closed. They may prevent lifecycle completion or reconfiguration until valid standstill is established; a stop fault is never silently cleared. Software cleanup is not proof of physical safety.

| Unit | Native reset | Power-off request |
| --- | --- | --- |
| A UR | Dashboard restart safety, for specifically authorized safety fault/violation only; no universal UR reset exists | Dashboard power off; wait for command reply, not physical power state |
| D Beckhoff | MC_Reset and fault-clear feedback | MC_Power.Enable false |
| C Meca | ResetError and error-code clear | RequestDeactivate |
| F Xenax | JS_MC_Reset and fault-clear feedback | JS_MC_Power.Enable false |

## Operator restart
The configured bAutoConfigure value is preserved during recovery. After successful recovery, automatic configuration resumes when enabled and restart prerequisites are satisfied; otherwise use the existing CONFIGURE command. A recovered COMM remains Unconfigured until its owner begins configuration. An explicit Configure request can be retried after its previous terminal FAILURE has been reported once; automatic retries use tAutoRecoveryRetryDelay (minimum 100 ms) and nMaxAutoRecoveryAttempts, independently of the error-recovery counter. Configuration may energize and home hardware: do not use it as acknowledgement. Current standstill, safety permission and released motion ownership are required before restart. Existing MAIN activation TEST loops are unchanged and may activate units after successful automatic configuration. COMM can remain connected while lifecycle state is Unconfigured. An explicit Shutdown still disconnects.

## UR native safety restart
Inspect the cause and controller error log before restarting safety. The ordinary Reset command does not authorize a safety restart by itself. The new UR_COMM.AuthorizeSafetyRestart() RPC is a separate one-shot permission, available only in ErrorProcessing with valid safety feedback, a safety fault/violation and no emergency/protective stop, and with owner safety permission. It expires after 30 seconds, is consumed when the Dashboard command is queued, and must be paired with an explicit manual Reset. This separate RPC is not wired to the HMI; use a controlled engineering/operator interface and verify the installed controller supports it. If the native safety gates reject the request, resolve the fault at the pendant; never automatically unlock a protective stop or emergency stop. A submitted Dashboard command cannot be recalled. Reference: https://www.universal-robots.com/manuals/EN/HTML/SW5_26/Content/prod-dashboard/Dashboard_table.htm

No safety-rated function is added. A power-off request or accepted response is not proof that the robot is physically de-energized.

## Commissioning checks (simulation / motion disabled first)
1. Compile PLC and HMI; verify native adapter override signatures, ADS RPC access and Dashboard responses against installed controller versions.
2. For A/D/C/F, test a skill-only fault, native controller fault, active jog, stop rejection/timeout, missing feedback, reconnect exhaustion and failed power-off request. Check that a healthy connection remains and explicit Shutdown disconnects.
3. Verify the stop supervisor, StopUnconfirmed, motion leases, existing blocking diagnostics and restart gates. Do not allow motion, homing or energization while standstill is unconfirmed. Stop failures can leave ErrorProcessing active with a failed-recovery indication.
4. With bAutoConfigure FALSE, verify Reset leaves the component Unconfigured. With bAutoConfigure TRUE, verify configuration resumes only after restart gates permit it and the owning unit has completed recovery. Test temporary prerequisites, terminal configuration failure, bounded delayed retries and a new explicit attempt. Existing MAIN activation logic is unchanged. Test with motion disabled first: configuration may energize or home equipment.
5. UR: test clear-safety feedback, rejection without separate authorization, expiration, manually authorized restart only after cause inspection, emergency/protective stop rejection, Dashboard rejection/timeout and power-off reply. Never deliberately induce a hazardous condition.
6. Verify C/D/F deactivation/power-off requests when feedback permits, including a failed functional stop with unknown motion. Fresh evidence of movement must prevent the power-off phase; verify independently that actual machine power/state is appropriate.
