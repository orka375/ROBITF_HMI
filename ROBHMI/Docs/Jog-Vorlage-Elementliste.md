# Jog-Fenster: vollständiger Quellvergleich

Vorlage: `Masterproject2/10_Twincat/ROBITF/ROBHMI/UserControl/UC_Jog.usercontrol`.
Aktuell: `ROBITF_HMI/ROBHMI/UserControl/Features/Jog/UC_Jog.usercontrol`.

Statischer Vergleich der Quelldateien; keine Live View, Builds oder Laufzeittests.

## Funktionale Elemente

- Kopf: Operational/Ready, Bewegung, E-Stop, Kollision.
- Joint Jog: J1–J6, jeweils Minus, untere Grenze, Istwert, obere Grenze, Plus (36 Elemente).
- TCP Jog: X±, Y±, Z±, Rx±, Ry±, Rz± (12 Richtungstasten).
- TCP: separate Anzeigerahmenwahl BRF/WRF/TRF/CRF, X/Y/Z/Rx/Ry/Rz, Align TCP Z to BRF Z.
- Parameter: TCP-Geschwindigkeitsslider, Joint-Geschwindigkeitsslider, Jog-Frame, lineare und angulare Schrittweite; STOP.
- Zusätzlich: direkt editierbare Gelenkschrittweite, Winkelgeschwindigkeit und Step/Continuous-Auswahl. Kein Draft-Dialog.
- Gelenkgrenzen und TCP-Anzeigepose kommen aus der PLC; keine erfundenen Grenzwerte.
- Die in der vorherigen Aufgabe verschobenen Zusatzdiagnosen bleiben unter Technische Details.

## Startwerte und Herkunft

| Wert | Vorgabe | Quelle |
|---|---:|---|
| Lineargeschwindigkeit | 200 mm/s | MAIN, SET_UR_ALPHA.DefaultLinearVelocity |
| Gelenkgeschwindigkeit | 1,6 rad/s | MAIN, SET_UR_ALPHA.DefaultJointVelocity |
| Linearbeschleunigung | 1000 mm/s² | MAIN, SET_UR_ALPHA.DefaultLinearAcceleration |
| Winkelbeschleunigung | 2 rad/s² | MAIN, SET_UR_ALPHA.DefaultJointAcceleration |
| Linearschritt | 10 mm | verwendeter FB_Jog_Base, MAIN setzt keinen eigenen Wert |
| Winkelschritt | 10° = 0,1745329252 rad | FB_Jog_Base |
| Gelenkschritt | 10° = 0,1745329252 rad | FB_Jog_Base |
| Winkelgeschwindigkeit | 0,25 rad/s | FB_Jog_Base, nicht explizit in MAIN gesetzt |
| Bewegungsrahmen | BRF | FB_Jog_Base |
| TCP-Anzeigerahmen | BRF | neue reine Anzeigeeinstellung |
| Startmodus | Schrittbetrieb | FB_Jog: bStepJog=TRUE, bContinuousJog=FALSE |

Defaults stehen in GVL_SETTINGS.SET_UR_ALPHA.JOG. Sie sind Initialwerte, keine zyklischen Überschreibungen von Bedienereingaben. HMI-Winkelanzeigen in Grad; PLC-Werte weiterhin in Radiant.

## Sämtliche Elemente der Vorlage einschließlich Container

| Nr. | Original-ID | Typ / Funktion | Aktuelle Entsprechung |
|---:|---|---|---|
| 1 | UC_Jog | TcHmiUserControl | UC_Jog |
| 2 | JogManipGrid | TcHmiGrid | JogFeatureGrid |
| 3 | JogHeaderGrid | TcHmiGrid | JogBasicStatus |
| 4 | JogOperationalStatusContainer | TcHmiGrid | S0Pair |
| 5 | JogOperationalStatusLabel | TcHmiTextblock | S0Label |
| 6 | JogOperationalStatus | TcHmiIndicatorLight | S0Value |
| 7 | JogMovingStatusContainer | TcHmiGrid | S1Pair |
| 8 | JogMovingStatusLabel | TcHmiTextblock | S1Label |
| 9 | JogMovingStatus | TcHmiIndicatorLight | S1Value |
| 10 | JogEStopStatusContainer | TcHmiGrid | JogEStopPair |
| 11 | JogEStopStatusLabel | TcHmiTextblock · E-Stop | JogEStopLabel |
| 12 | JogEStopStatus | TcHmiIndicatorLight | JogEStopValue |
| 13 | JogCollisionStatusContainer | TcHmiGrid | JogCollisionPair |
| 14 | JogCollisionStatusLabel | TcHmiTextblock · Collision | JogCollisionLabel |
| 15 | JogCollisionStatus | TcHmiIndicatorLight | JogCollisionValue |
| 16 | JogBodyGrid | TcHmiGrid | JogBodyPanels |
| 17 | JointJogGrid | TcHmiGrid | JointJogPanel |
| 18 | JointJogTitle | TcHmiTextblock · JOINT JOG | JointJogTitle |
| 19 | JointJogTableGrid | TcHmiGrid | JointRow1 … JointRow6 |
| 20 | JointJogJ1Label | TcHmiTextblock · J1 | JointRow1Label |
| 21 | JointJogJ1Min | TcHmiTextblock | Joint1LowerLimit |
| 22 | JointJogJ1Minus | TcHmiTextblock · - | JogJoint1Minus |
| 23 | JointJogJ1Max | TcHmiTextblock | Joint1UpperLimit |
| 24 | JointJogJ1Value | TcHmiTextblock | Joint1ActualValue |
| 25 | JointJogJ1Plus | TcHmiTextblock · + | JogJoint1Plus |
| 26 | JointJogJ2Label | TcHmiTextblock · J2 | JointRow2Label |
| 27 | JointJogJ2Min | TcHmiTextblock | Joint2LowerLimit |
| 28 | JointJogJ2Minus | TcHmiTextblock · - | JogJoint2Minus |
| 29 | JointJogJ3Label | TcHmiTextblock · J3 | JointRow3Label |
| 30 | JointJogJ3Min | TcHmiTextblock | Joint3LowerLimit |
| 31 | JointJogJ3Minus | TcHmiTextblock · - | JogJoint3Minus |
| 32 | JointJogJ3Max | TcHmiTextblock | Joint3UpperLimit |
| 33 | JointJogJ3Value | TcHmiTextblock | Joint3ActualValue |
| 34 | JointJogJ3Plus | TcHmiTextblock · + | JogJoint3Plus |
| 35 | JointJogJ4Label | TcHmiTextblock · J4 | JointRow4Label |
| 36 | JointJogJ4Min | TcHmiTextblock | Joint4LowerLimit |
| 37 | JointJogJ4Minus | TcHmiTextblock · - | JogJoint4Minus |
| 38 | JointJogJ4Max | TcHmiTextblock | Joint4UpperLimit |
| 39 | JointJogJ4Value | TcHmiTextblock | Joint4ActualValue |
| 40 | JointJogJ5Label | TcHmiTextblock · J5 | JointRow5Label |
| 41 | JointJogJ5Min | TcHmiTextblock | Joint5LowerLimit |
| 42 | JointJogJ5Minus | TcHmiTextblock · - | JogJoint5Minus |
| 43 | JointJogJ5Max | TcHmiTextblock | Joint5UpperLimit |
| 44 | JointJogJ5Value | TcHmiTextblock | Joint5ActualValue |
| 45 | JointJogJ5Plus | TcHmiTextblock · + | JogJoint5Plus |
| 46 | JointJogJ6Label | TcHmiTextblock · J6 | JointRow6Label |
| 47 | JointJogJ6Min | TcHmiTextblock | Joint6LowerLimit |
| 48 | JointJogJ6Minus | TcHmiTextblock · - | JogJoint6Minus |
| 49 | JointJogJ2Plus | TcHmiTextblock · + | JogJoint2Plus |
| 50 | JointJogJ2Max | TcHmiTextblock | Joint2UpperLimit |
| 51 | JointJogJ2Value | TcHmiTextblock | Joint2ActualValue |
| 52 | JointJogJ4Plus | TcHmiTextblock · + | JogJoint4Plus |
| 53 | JointJogJ6Plus | TcHmiTextblock · + | JogJoint6Plus |
| 54 | JointJogJ6Max | TcHmiTextblock | Joint6UpperLimit |
| 55 | JointJogJ6Value | TcHmiTextblock | Joint6ActualValue |
| 56 | TcpJogGrid | TcHmiGrid | TcpJogPanel |
| 57 | TcpTranslationTitle | TcHmiTextblock · TCP JOG - TRANSLATION [mm] | TcpTranslationTitle |
| 58 | TcpOrientationTitle | TcHmiTextblock · TCP JOG - ORIENTATION [deg] | TcpOrientationTitle |
| 59 | TcpTranslationGrid | TcHmiGrid | TranslationPad |
| 60 | TcpJogYPlus | TcHmiTextblock · Y+ | JogYPlus |
| 61 | TcpJogZPlus | TcHmiTextblock · Z+ | JogZPlus |
| 62 | TcpJogXMinus | TcHmiTextblock · X- | JogXMinus |
| 63 | TcpJogXPlus | TcHmiTextblock · X+ | JogXPlus |
| 64 | TcpJogYMinus | TcHmiTextblock · Y- | JogYMinus |
| 65 | TcpJogZMinus | TcHmiTextblock · Z- | JogZMinus |
| 66 | TcpOrientationGrid | TcHmiGrid | RotationPad |
| 67 | TcpJogRxMinus | TcHmiTextblock · Rx- | JogRxMinus |
| 68 | TcpJogRxPlus | TcHmiTextblock · Rx+ | JogRxPlus |
| 69 | TcpJogRyMinus | TcHmiTextblock · Ry- | JogRyMinus |
| 70 | TcpJogRyPlus | TcHmiTextblock · Ry+ | JogRyPlus |
| 71 | TcpJogRzMinus | TcHmiTextblock · Rz- | JogRzMinus |
| 72 | TcpJogRzPlus | TcHmiTextblock · Rz+ | JogRzPlus |
| 73 | TCPShowGrid | TcHmiGrid | TcpPositionPanel / AlignRow |
| 74 | TcpPositionGrid | TcHmiGrid | TcpPositionPanel |
| 75 | TcpPositionXLabel | TcHmiTextblock · X | PosexActualLabel |
| 76 | TcpPositionXValue | TcHmiTextblock | PosexActualValue |
| 77 | TcpPositionYLabel | TcHmiTextblock · Y | PoseyActualLabel |
| 78 | TcpPositionYValue | TcHmiTextblock | PoseyActualValue |
| 79 | TcpPositionZLabel | TcHmiTextblock · Z | PosezActualLabel |
| 80 | TcpPositionZValue | TcHmiTextblock | PosezActualValue |
| 81 | TcpPositionRxLabel | TcHmiTextblock · Rx | PoserollActualLabel |
| 82 | TcpPositionRxValue | TcHmiTextblock | PoserollActualValue |
| 83 | TcpPositionRyLabel | TcHmiTextblock · Ry | PosepitchActualLabel |
| 84 | TcpPositionRyValue | TcHmiTextblock | PosepitchActualValue |
| 85 | TcpPositionRzLabel | TcHmiTextblock · Rz | PoseyawActualLabel |
| 86 | TcpPositionRzValue | TcHmiTextblock | PoseyawActualValue |
| 87 | AlignTcpZButton | TcHmiTextblock · ALIGN TCP Z TO BRF Z | AlignRow / AlignTcpZ |
| 88 | TcpDisplayFrameSelector | TcHmiCombobox | TcpDisplayFrameSelector |
| 89 | TcpPositionTitle | TcHmiTextblock · TCP | TcpPositionTitle |
| 90 | JogFooterGrid | TcHmiGrid | JogDirectParameters |
| 91 | JogSpeedRow | TcHmiGrid | DirectfLinearVelocityPair |
| 92 | JogSpeedLabel | TcHmiTextblock · TCP speed | DirectfLinearVelocityLabel |
| 93 | JogSpeedSlider | TcHmiLinearGauge | DirectfLinearVelocity |
| 94 | JogStopButton | TcHmiTextblock · STOP | StopRow / StopJog |
| 95 | JogJointSpeedRow | TcHmiGrid | DirectfJointVelocityPair |
| 96 | JogJointSpeedLabel | TcHmiTextblock · Joint speed | DirectfJointVelocityLabel |
| 97 | JogJointSpeedSlider | TcHmiLinearGauge | DirectfJointVelocity |
| 98 | JogSettingsRow | TcHmiGrid | JogDirectParameters |
| 99 | TcpJogFrameSelector | TcHmiCombobox | DirecteFrame |
| 100 | JogStepLabel | TcHmiTextblock · Jog step [mm] | DirectfLinearStepLabel |
| 101 | JogAngularStepLabel | TcHmiTextblock · Jog step [deg] | DirectfAngularStepLabel |
| 102 | TcHmiTextbox_1 | TcHmiTextbox | DirectfLinearStep |
| 103 | TcHmiTextbox_2 | TcHmiTextbox | DirectfAngularStep |
| 104 | TCPLabel | TcHmiTextblock · TCP | DirecteFrameLabel |

## Übernahme in die Runtime

Die neuen Jog-Statusfelder und eDisplayFrame benötigen die aktualisierte PLC-Bibliothek und aktualisierte ADS-Typinformationen. Die Quelldateien wurden angepasst; es wurde kein Build, Download oder Online-Test ausgeführt.
