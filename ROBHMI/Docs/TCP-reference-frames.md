# TCP reference frames and point teaching

The manipulator jogging page has two independent frame selections: the existing jogging direction (BRF / WRF / TRF / CRF) and the TCP readout (BRF / WRF / CRF). The readout shows mm and degrees and displays N/A when feedback or the requested frame is unavailable. Single-axis readout is unchanged.

Point Manager uses a PLC-validated frame request (BRF / WRF / CRF). Changing the frame of an edited point re-expresses its position and orientation using the current unit transforms, without changing the physical target. For an empty edit buffer the selection sets the frame for CREATE. CREATE and TOUCH UP use the actual BRF pose, then convert to the selected frame. SAVE POINT commits the edited coordinates and frame to RAM; SAVE FILE persists the same existing CSV schema. No automatic motion is issued when changing a frame. TRF is not available for absolute point teaching; legacy TRF records are still identifiable in the stored column. Non-planar conversions of 2D records are rejected.

CRF points intentionally follow the current configured CRF (e.g. Landmark). Reconfiguring CRF after teaching therefore changes the physical target while keeping the saved local coordinates. The TCP readout selection is independent of the point's frame. Do not bind HMI edits directly to editedPoint.ref_frame.

## Commissioning checklist (simulation or drives disabled first)

1. Refresh PLC symbols / ADS schema in the HMI engineering environment after compiling the changed DUTs. Build the PLC and HMI together; do not use the old HMI with the new runtime.
2. Verify BRF, WRF and CRF live readouts with a nonidentity base transform and a translated and rotated custom frame. Change the TCP display frame and confirm the jog direction remains unchanged. Check mm/deg, including nonzero orientation.
3. Disconnect feedback and select an unconfigured CRF: the manipulator readout must show N/A. CREATE and TOUCH UP must reject unavailable feedback or frames and leave the edit buffer unchanged.
4. CREATE and TOUCH UP separately in each supported frame. SAVE POINT, SAVE FILE, READ FILE and reload the point; check both the six saved coordinates and ref_frame (0 / 1 / 3).
5. Re-express an edited 3D point from BRF to WRF to CRF and back. Compare the physical BRF target with the original (compare orientation matrices, not raw Euler angles). Confirm RAM stays unchanged until SAVE POINT.
6. Try changing to unconfigured CRF and verify the request reverts, the edited pose is unchanged, and pending MOVE is rejected. Verify a planar 2D point stays planar or the conversion is rejected.
7. Update CRF through Landmark; confirm the live CRF readout updates, saved CRF coordinates stay fixed, and the resolved BRF target follows the updated CRF. Verify the resolved target with motion disabled before commanding motion.
8. Switch between manipulators and axis units. Check per-unit frame selections, point selection/load/discard, unchanged axis readout, and existing motion ownership / recovery behavior.
