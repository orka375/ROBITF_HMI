# Layoutprüfung ROBHMI

Bearbeitet wurden die Dateien direkt; XAE wurde nach der Benutzerkorrektur nicht mehr verwendet. Bestandsänderungen anderer Arbeiten wurden beibehalten.

## Ergebnis

- Gesamte verfügbare Inhaltsbreite statt fester 360-px-Kartenraster; Umbruch bei schmalen Fenstern.
- Standardschrift 16 px, Mindestgröße 14 px; Kopfzeile separat 12–14 px. Fehlerhafte Messung gegen schrumpfende Textcontainer korrigiert. Umgebrochene Statusmeldungen können vertikal wachsen.
- Buttons zentral auf 240 px begrenzt, Jog-Tasten separat; mindestens 44 px Höhe. Keine Änderung an Freigaben oder Bedienbedingungen.
- Native LinearGauge-Slider mit sichtbaren Grenzen, Werten und Einheiten; mehr Höhe für die komplette Darstellung.
- Tabletmenüs mit lesbaren Titeln; konsistente Ausrichtung, rechtsbündige Labels und abgerundete Karten.
- Einstellungen: 0-px-Seitenhöhe repariert, responsive Panels und 44-px-Auswahlfelder.
- Diagnosedetails als kompakte Label/Wert-Karten gruppiert. Kurze Tabellen reservieren weniger Leerraum.
- Vier Beschriftungen korrigiert, die durch die TwinCAT-ID-Ersetzung zu langen IDs wurden: Create point, Measure scene, Grip object, Release object. Control-IDs und Events blieben erhalten.

## Entfernte Leerflächen und Hilfen

Drei reine Draft-Hinweisfelder samt ihrer Gridzelle entfernt: MotionDraftNotice, AxisDraftNotice, CameraDraftNotice. Der Text steht nun im vorhandenen nativen Tooltip der jeweiligen Sektion. Die Voraussetzung zur vollständigen Werkzeugkonfiguration bleibt sichtbar.

Zwölf leere CommandFeedback-Flächen werden nur bei tatsächlich leerem Text eingeklappt. Die Controls bleiben für RequestManager vorhanden und erscheinen bei einer Rückmeldung wieder. Erforderliche Statusanzeigen und Achsgrenzen wurden nicht gelöscht; fehlende Werte erhalten den neutralen Marker „—“. Eingabewerte, Nullen und N/A werden nicht ersetzt.

## Live-Prüfung und Grenzen

Geprüft: Roboterübersicht, Kommunikation, Jog, Punktverwaltung, technische Roboterdetails einschließlich Sicherheitsstatus; Greiferübersicht, Parameter und technische Details; Execution mit PickAt/verschachtelten Sequence-Controls; Diagnostics einschließlich aufgeklapptem Komponentenfilter und Detailbereich; Event history, Einstellungen mit Auswahlmenü sowie EtherCAT-Fehleransicht. Prüfung überwiegend bei 1024 × 768 und 1718 × 1214, zusätzlich 1366 × 768 und 768 × 768. Lange Seiten wurden durchgescrollt. Das JSON-Protokoll enthält die tatsächlich beobachteten Seiten-IDs, Größen und Scrollmaße.

Nicht vollständig erledigt: Nicht registrierte Geräte- und Featurevarianten sind nur im Quellcode erfasst und von den zentralen Styles abgedeckt. Nicht jede eigenständige Content-Route wurde separat geöffnet. Die letzte kompakte Umgruppierung der Diagnosedetails und einzelne Beschriftungskorrekturen wurden nach der abschließenden Benutzeraufforderung nicht nochmals in allen Größen visuell geprüft. EtherCAT ist wegen der nicht geladenen Server-Extension nur als Fehleransicht erreichbar. Im Jog fehlen teilweise Live-Werte; sie wurden nicht durch erfundene Werte ersetzt. Die Punktliste liefert bei Punktanzahl 0 weiterhin PLC-Array-Platzhalter; diese datenabhängigen Zeilen wurden nicht entfernt. Die native Punktetabelle zeigte im großen Fenster zusätzlich einen kleinen internen horizontalen Scrollbereich; die äußeren geprüften Seiten hatten keinen horizontalen Überlauf.

Es wurden keine Maschinen-, PLC-, Quittier-, Speicher- oder Parameteraktionen ausgeführt. Geprüfte Events und Bindings blieben erhalten. Der Browser wurde zur Navigation, zum Scrollen und zum Öffnen rein visueller Auswahlmenüs genutzt.

## Validierung

- 73 Quelldateien: 1 View, 20 Contents, 52 UserControls vollständig eingelesen und strukturell geprüft.
- 1668 bestehende Controls behalten Bindings, Events, Enable-Bedingungen, Grenzwerte, Einheiten und Datenquellen (Vergleich mit Arbeitsstand vor diesen Änderungen).
- validate-hmi-params.cjs: 52 Parameterkonfigurationen bestanden.
- responsive-text-unit.cjs: bestanden, einschließlich Regression für schrumpfende Textcontainer.
- validate-styles.py: bestanden, beide Themes und Ressourcenregistrierung; umfasst auch generierte UI-Dateien.
- JavaScript-Syntaxprüfung bestanden. Kein Gesamtbuild und kein Deployment durchgeführt.

## Vorher / Nachher

Identische Fenstergröße 1718 × 1214, Kommunikation:

| Vorher | Nachher |
| --- | --- |
| ![Vorher](Screenshots/before-communication-wide.jpg) | ![Nachher](Screenshots/after-communication-wide.jpg) |

Weitere Screenshots liegen im Unterordner Screenshots. Maßgeblich für die Seitenzuordnung sind die DOM-Seiten-IDs in live-checks.json.

## Vorhandene Standardcontrols und Pakete

Beibehalten: TcHmiGridContainer, TcHmiTextblock, TcHmiButton, TcHmiNumericInput, TcHmiTextbox, TcHmiCombobox, TcHmiLinearGauge, TcHmiDatagrid, TcHmiIndicatorLight, TcHmiAccordionNavigation, TcHmiHeader, TcHmiEventGrid, TcHmiLocalizationSelect, TcHmiThemeSelect und TcHmiEcDiagnostics. Es wurden keine neuen Pakete installiert. APIs und CSS-Templates wurden anhand der lokal vorhandenen NuGet-Pakete geprüft.

- `Beckhoff.TwinCAT.HMI.Alarm` 24.0.7
- `Beckhoff.TwinCAT.HMI.BaseTemplate` 14.6.1
- `Beckhoff.TwinCAT.HMI.Controls` 14.8.2
- `Beckhoff.TwinCAT.HMI.EcDiagnostics` 24.0.7
- `Beckhoff.TwinCAT.HMI.Framework` 14.6.3
- `Beckhoff.TwinCAT.HMI.Functions` 14.6.2
- `Beckhoff.TwinCAT.HMI.Industries.Common` 14.6.1
- `Beckhoff.TwinCAT.HMI.ResponsiveNavigation` 14.5.1
- `Beckhoff.TwinCAT.HMI.Server.Engineering` 24.0.7
- `Microsoft.TypeScript.MSBuild` 5.9.2
- `Beckhoff.TwinCAT.HMI.EcDiagnosticsControl` 14.6.3
- `Beckhoff.TwinCAT.HMI.EventLogger` 24.0.7
- `Beckhoff.TwinCAT.HMI.Motion` 14.6.1
- `Beckhoff.TwinCAT.HMI.RecipeManagement` 24.0.7

## Vollständiges Inventar

40 UserControls sind über eindeutige primäre Grids oder explizite Host-URLs im Live-DOM belegt; 12 sind ausschließlich als Quellcodeprüfung ausgewiesen. Gemeinsame untergeordnete Feld-IDs gelten nicht als Live-Nachweis.

| Datei | Controls | Prüfumfang |
| --- | ---: | --- |
| `Desktop.view` | 7 | Live View: 1024 × 768, 768 × 768, 1366 × 768, 1718 × 1214 |
| `Pages/Devices/Device_GRIPPER.content` | 2 | Live View: 1024 × 768, 1718 × 1214 |
| `Pages/Devices/Device_UR_ALPHA.content` | 2 | Live View: 1024 × 768, 1718 × 1214 |
| `Pages/Devices/GRIPPER_details.content` | 2 | Live View: 1024 × 768 |
| `Pages/Devices/GRIPPER_diagnostics.content` | 2 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `Pages/Devices/GRIPPER_overview.content` | 2 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `Pages/Devices/GRIPPER_parameters.content` | 2 | Live View: 1024 × 768 |
| `Pages/Devices/UR_ALPHA_details.content` | 2 | Live View: 1024 × 768, 1718 × 1214 |
| `Pages/Devices/UR_ALPHA_diagnostics.content` | 2 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `Pages/Devices/UR_ALPHA_JOG.content` | 2 | Live View: 1024 × 768, 1718 × 1214 |
| `Pages/Devices/UR_ALPHA_MOTIONMANAGER.content` | 2 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `Pages/Devices/UR_ALPHA_overview.content` | 2 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `Pages/Devices/UR_ALPHA_POINTMANAGER.content` | 2 | Live View: 1024 × 768, 1718 × 1214 |
| `Pages/Devices/UR_ALPHA_ROBOTSAFETY.content` | 2 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `Pages/Devices/UR_ALPHA_UNITCOMMUNICATION.content` | 2 | Live View: 1024 × 768, 1718 × 1214 |
| `Pages/Diagnostics.content` | 2 | Live View: 1024 × 768 |
| `Pages/EtherCAT.content` | 4 | Live View: 1366 × 768 |
| `Pages/Events.content` | 2 | Live View: 1024 × 768 |
| `Pages/Execution.content` | 2 | Live View: 1024 × 768 |
| `Pages/Overview.content` | 2 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `Pages/Settings.content` | 9 | Live View: 1024 × 768, 768 × 768 |
| `UserControl/Common/Commands_Component.usercontrol` | 14 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Common/Status_Component.usercontrol` | 31 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Common/Status_ComponentRecovery.usercontrol` | 17 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Common/UC_Component.usercontrol` | 7 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Common/UC_Messenger.usercontrol` | 34 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Common/UC_RequestResult.usercontrol` | 31 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Context/UC_DeviceWorkspace.usercontrol` | 6 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Devices/Camera/UC_Camera.usercontrol` | 40 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Devices/Motion/UC_ActualPosition.usercontrol` | 53 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Devices/Motion/UC_Axis.usercontrol` | 44 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Devices/Motion/UC_Manipulator.usercontrol` | 30 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Devices/Motion/UC_MotionDevice.usercontrol` | 98 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Devices/Motion/UC_Robot.usercontrol` | 4 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Devices/Tool/UC_Gripper.usercontrol` | 44 | Live View: 1024 × 768 |
| `UserControl/Devices/Tool/UC_Tool.usercontrol` | 52 | Live View: 1024 × 768 |
| `UserControl/Devices/UC_Device.usercontrol` | 12 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Diagnostics/UC_DiagnosticDetails.usercontrol` | 28 | Live View: 1024 × 768 |
| `UserControl/Diagnostics/UC_DiagnosticFilter.usercontrol` | 19 | Live View: 1024 × 768 |
| `UserControl/Diagnostics/UC_DiagnosticList.usercontrol` | 5 | Live View: 1024 × 768 |
| `UserControl/Diagnostics/UC_Diagnostics.usercontrol` | 6 | Live View: 1024 × 768 |
| `UserControl/Diagnostics/UC_DiagnosticSummary.usercontrol` | 29 | Live View: 1024 × 768 |
| `UserControl/Diagnostics/UC_EventHistory.usercontrol` | 5 | Live View: 1024 × 768 |
| `UserControl/Execution/Common/Commands_Execution.usercontrol` | 11 | Live View: 1024 × 768 |
| `UserControl/Execution/Common/Status_Execution.usercontrol` | 32 | Live View: 1024 × 768 |
| `UserControl/Execution/Common/UC_Executable.usercontrol` | 12 | Live View: 1024 × 768 |
| `UserControl/Execution/Common/UC_ExecutionResult.usercontrol` | 33 | Live View: 1024 × 768 |
| `UserControl/Execution/Procedures/UC_Procedure.usercontrol` | 3 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Execution/Processes/UC_Process.usercontrol` | 3 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Execution/Sequence/UC_Sequence.usercontrol` | 6 | Live View: 1024 × 768 |
| `UserControl/Execution/Sequence/UC_SequenceChildren.usercontrol` | 16 | Live View: 1024 × 768 |
| `UserControl/Execution/Sequence/UC_SequenceContext.usercontrol` | 25 | Live View: 1024 × 768 |
| `UserControl/Execution/Sequence/UC_SequenceFailure.usercontrol` | 25 | Live View: 1024 × 768 |
| `UserControl/Execution/Skills/UC_Skill.usercontrol` | 3 | Live View: 1024 × 768 |
| `UserControl/Execution/UC_ExecutionWorkspace.usercontrol` | 9 | Live View: 1024 × 768 |
| `UserControl/Features/Communication/UC_Communication.usercontrol` | 81 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Features/Communication/UC_UnitCommunication.usercontrol` | 61 | Live View: 1718 × 1214 |
| `UserControl/Features/Jog/UC_Jog.usercontrol` | 129 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Features/Jog/UC_JogTechnical.usercontrol` | 33 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Features/Motion/UC_MotionManager.usercontrol` | 30 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Features/Points/UC_PalletManager.usercontrol` | 99 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Features/Points/UC_PointManager.usercontrol` | 148 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Features/Safety/UC_RobotSafety.usercontrol` | 26 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Features/UC_Feature.usercontrol` | 15 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Parameters/UC_CameraParameters.usercontrol` | 19 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Parameters/UC_JogParameters.usercontrol` | 37 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Parameters/UC_JointEditor.usercontrol` | 25 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Parameters/UC_MotionParameters.usercontrol` | 29 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Parameters/UC_PalletParameters.usercontrol` | 34 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Parameters/UC_PointEditor.usercontrol` | 19 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Parameters/UC_PoseEditor.usercontrol` | 25 | Live View: 1024 × 768, 1718 × 1214 |
| `UserControl/Parameters/UC_TargetEditor.usercontrol` | 9 | Nur Quellcode / zentrale Styles; nicht separat live geprüft |
| `UserControl/Parameters/UC_ToolParameters.usercontrol` | 13 | Live View: 1024 × 768 |
