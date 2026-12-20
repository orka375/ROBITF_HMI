# Skill-Parameter im HMI

Unter **Execution → Skill** erscheint der Parameterbereich vor den Status- und Sequenzdetails. Für alle zehn konkreten Skills sind UserControls und Parameterschemata vorbereitet. Die Anwendung registriert weiterhin ausschließlich die tatsächlich vorhandene PickAt-Instanz. Ein Eingabefeld gehört jeweils zu einem konkreten Parameter bzw. einem Blatt einer Struktur.

Unterstützte Feldtypen sind Text, Zahl, BOOL-Auswahl, ENUM-Auswahl und TIME. Labels, Einheiten, Grenzen, Gruppen und bedingte Sichtbarkeit kommen aus `Scripts/SkillParameterSchemas.js`. Die Felder werden mit den bereits eingebundenen nativen Beckhoff-Controls erzeugt. Pose-Werte stehen untereinander: X, Y, Z, Rx, Ry, Rz.

## PickAt

Quelle ist `ADS.PLC1.GVL_SETTINGS.PICK_PARAM` (`COMMON.ST_ManipulationParameters`). `MAIN.ApplyInputs` überträgt diese Struktur zyklisch nach `PICK.Param`; ein Schreiben auf `MAIN.PICK.Param` würde dabei überschrieben.

Angezeigt werden Zielmodus, Punktname oder explizites Ziel mit Bezugsrahmen/Pose, Offset-Pose, Annäherungsrichtung und -abstand, schnelle/langsame Geschwindigkeit, Beschleunigung, Gelenk-Annäherungsdynamik und Schritt-Timeout. Die Grenzen und Beziehungen sind aus `FB_E4_PickAt.BuildTargets`/`ValidPose` übernommen. Das explizite Ziel muss für PickAt in BRF liegen. Gelenkwerte 0 wählen die vorhandenen Geräte-Defaults.

Andere Mitglieder der gemeinsam genutzten `ST_ManipulationParameters`, die PickAt nicht verwendet, werden nicht als wirkungsvolle PickAt-Optionen dargestellt. Sie bleiben beim Speichern erhalten. Die BOOL-Freigaben und Sicherheitsbedingungen der Anwendung sind keine Skill-Parameter dieses Editors.

## Bearbeiten und Speichern

1. Die Werte werden aus der PLC gelesen. Fehlende Daten führen zu einer sichtbaren Fehlermeldung und gesperrten Feldern.
2. Änderungen bleiben bis **Save parameters** ausschließlich im Browser. Es gibt keinen Prepare-Schritt.
3. Vor dem Schreiben prüft das HMI Werte, ausgewählten Skill, Generation, PLC-Komponentenidentität, Control-Freigabe, inaktiven Ausführungszustand und eine leere Ausführungs-Mailbox erneut.
4. Externe Änderungen an angezeigten Parametern werden als Konflikt gemeldet. Sie werden nicht still überschrieben.
5. Bei Skills mit `Param` schreibt das HMI die vollständige Parameterstruktur einmal und bestätigt das Ergebnis durch erneutes Lesen. Unveränderte Felder behalten ihre PLC-Präzision; nicht angezeigte Felder werden aus dem aktuellen PLC-Wert übernommen.
6. Bei unbestätigtem Schreiben wird nicht automatisch wiederholt. Vor einem weiteren Versuch muss neu geladen werden.

**Speicherumfang:** Das sind PLC-Laufzeitwerte. `PICK_PARAM` ist derzeit `VAR_GLOBAL`, nicht `RETAIN`/`PERSISTENT`. Der Editor ändert keine PLC-Deklarationen und behauptet deshalb keine Neustartpersistenz. `allowManualExecution:false` bleibt unverändert; das Speichern startet keinen Skill.

## Verfügbare Skill-Controls

Alle Controls liegen unter `UserControl/Execution/Skills/` und bestehen aus `.usercontrol` und `.usercontrol.json`. Die konkreten Controls reichen die geerbten HMI-Schnittstellen an `UC_Skill` weiter. Der gemeinsame Editor erhält sein Schema aus der ausgewählten Registrierung.

| PLC-Baustein | UserControl | `skillType` / Schema | Parameterquelle |
| --- | --- | --- | --- |
| FB_E3_Skill | UC_Skill | SKILL (Basistyp, ohne eigenes Schema) | Keine eigenen Parameter |
| FB_E4_ChangeTool | UC_ChangeTool | CHANGE_TOOL | Einzelne VAR_INPUT-Mitglieder |
| FB_E4_DetectColor | UC_DetectColor | DETECT_COLOR | ST_ManipulationParameters: Szene, Timeout |
| FB_E4_DropAt | UC_DropAt | DROP_AT | ST_ManipulationParameters: Ziel, Offset, Bewegung, Timeout |
| FB_E4_FindObjectZ | UC_FindObjectZ | FIND_OBJECT_Z | Zusätzlich Sensortool, Suchrichtung/-strecke, Sensoroffset, Rückzug |
| FB_E4_Landmark | UC_Landmark | LANDMARK | Einzelne VAR_INPUT-Mitglieder |
| FB_E4_PickAt | UC_PickAt | PICK_AT | ST_ManipulationParameters: Ziel, Offset, Bewegung, Timeout |
| FB_E4_PickPlace | UC_PickPlace | PICK_PLACE | Zusätzlich zweites Ziel mit Offset/Annäherung, optionaler Zwischenpunkt |
| FB_E4_PlaceAt | UC_PlaceAt | PLACE_AT | ST_ManipulationParameters: Ziel, Offset, Bewegung, Timeout |
| FB_E4_PressButton | UC_PressButton | PRESS_BUTTON | Zusätzlich Druckrückmeldung und optionale Heimfahrt |
| FB_E4_Unstack | UC_Unstack | UNSTACK | Suche wie FindObjectZ, Zplus und Name des zu speichernden Punktes |

Grundlagen sind die aktuellen DUTs in `ROBITF_Library/TwinCAT Project1/COMMON/DUTs/` und die Eingänge und Verwendung in `EXECUTION/POUs/Skills/FB_E4_*.TcPOU`. Ältere `stParam_*`-Dateien aus Masterproject2 beschreiben andere Schnittstellen und werden nicht kopiert. Geräte-Referenzen, Laufzeitfreigaben und physische Rückmeldungen sind keine editierbaren Skill-Parameter.

ChangeTool bietet Punktnamen, Zielwerkzeug-ID, Roboter-/Achsdynamik und Timeout. Landmark bietet Fotopunkt, Szene, Gelenkdynamik, Kamera-/QR-Transformationen, Abstand und Messgrenzen, Beruhigungszeit, erwarteten Code sowie optional Höhe und Lineardynamik für die anschließende Annäherung. Posen werden als X/Y/Z in mm und Rx/Ry/Rz in rad dargestellt; für die Achsdynamik des Werkzeugwechslers ist die Einheit anwendungsabhängig. Die Pose-Editoren begrenzen Translationen auf ±1e6 mm und Winkel auf ±1e4 rad.

### Neue Instanzen anbinden

`ExecutionCatalog.js` enthält alle konkreten Skill-Typen. In `ExecutionRegistry.js` wird `type:'SKILL'` beibehalten und `skillType` ergänzt. Typ und Schema müssen zusammenpassen. Beispiel für eine tatsächlich in der eigenen Anwendung einzurichtende Instanz (Platzhalter ersetzen):

```js
window.RobitfExecutionManager.register({
    key: 'MY_DROP', label: 'DropAt', type: 'SKILL', skillType: 'DROP_AT',
    path: 'ADS.PLC1.MAIN.MY_DROP', expectedId: 301,
    children: [], allowManualExecution: false,
    parameters: {
        schema: 'DROP_AT',
        path: 'ADS.PLC1.GVL_SETTINGS.MY_DROP_PARAM',
        editable: true
    }
});
```

Der Parameterpfad muss die tatsächliche Quelle sein, die die Anwendung nicht zyklisch überschreibt. Bei `CHANGE_TOOL` und `LANDMARK` zeigt er auf den Besitzer der einzelnen Eingänge, z. B. die vorhandene FB-Instanz oder eine passende anwendungseigene Einstellungsstruktur. `storage:'members'` liest und schreibt ausschließlich die im Schema genannten obersten Mitglieder; niemals den gesamten FB mit seinen Geräte-Referenzen und Rückmeldungen. Alle benötigten Mitglieder samt PLC-Typen sowie HMI-Status und Mailbox müssen auf dem Server gemappt sein. Ohne entsprechende PLC-Instanz gibt es keine zusätzliche Registrierung oder erfundene ADS-Zuordnung.

**Einzelschreibzugriffe sind keine Transaktion.** Vor jedem geänderten Mitglied werden Identität, Freigabe, Ausführungszustand, Kontext und externe Änderungen erneut geprüft. Posen werden als vollständiges Pose-Mitglied geschrieben. Ein Fehler nach dem ersten Schreiben kann bereits übernommene Teiländerungen hinterlassen; der Editor meldet dies, sperrt weitere Schreibversuche und verlangt Neuladen. Es gibt kein automatisches Wiederholen oder Zurückschreiben. Eine Anwendung mit atomarer Übernahme muss eine entsprechende PLC-Schnittstelle bereitstellen. Wenn die Anwendung die Eingänge zyklisch setzt, muss der Editor stattdessen deren maßgebliche Einstellungsquelle verwenden.

## Weitere Skills ergänzen

Der gemeinsame Parameterbereich ist in `UC_Skill.usercontrol` eingebunden. Die konkreten UserControls komponieren diese Basis; eine separate kopierte HMI-Seite je Skill ist nicht nötig.

1. Den tatsächlichen PLC-Parametertyp und die vom Skill verwendeten Mitglieder prüfen.
2. In `SkillParameterSchemas.js` einen Schemaeintrag mit `label`, `plcType` und `fields` anlegen. Jedes Feld enthält `path`, `label`, `kind` und `group`; Zahlen enthalten `min`/`max` und ggf. `unit`, ENUMs ihre echten `options`. Mit `visibleWhen` werden abhängige Felder angezeigt. `validate(values)` prüft Beziehungen zwischen Feldern.
3. In `ExecutionRegistry.js` die konkrete Instanz mit `type:'SKILL'`, passendem `skillType`, Schema und tatsächlichem Parameterpfad binden. PickAt zeigt die bestehende Registrierung:

```js
parameters: {
    schema: 'PICK_AT',
    path: 'ADS.PLC1.GVL_SETTINGS.PICK_PARAM',
    editable: true
}
```

4. Den konkreten Parameterpfad mit dem passenden Typ auf dem HMI-Server mappen. Für PickAt sind der Alias, `ST_ManipulationParameters` und `E_Directions` in `Server/TcHmiSrv/TcHmiSrv.Config.default.json` ergänzt. Bestehende Mappings und Berechtigungen werden nicht ersetzt.
5. Neue Feldtypen ggf. im gemeinsamen Manager ergänzen; Schema und Typen anhand der echten PLC-DUTs prüfen. Bei fehlender Registrierung zeigt das HMI eine Meldung statt erfundener Parameterfelder.

## Prüfung

`node Tests/skill-parameters.cjs` prüft zusätzlich alle zehn Skill-Formulare gegen die aktuellen PLC-Feldtypen und die Projektregistrierung, Ganzzahl- und bedingte Validierung, einzelne Eingangs-/Pose-Schreibzugriffe sowie Abbruch bei Teilfehlern. Es prüft mit simulierten Controls/PLC: Feldanzahl und Typen, keine Schreibzugriffe beim Laden/Bearbeiten, explizites Speichern und Rücklesen, Präzision, nicht angezeigte Felder, Wertevalidierung, externe Änderungen, aktive Ausführung, Identitäts-/Kontextwechsel und Fehler ohne automatischen Wiederholversuch.

`node Tests/point-save.cjs` prüft zusätzlich den zuvor umgebauten Punkteditor: ein Speichern-Button, automatische lokale Validierung ohne Prepare, Übernahmebestätigung vor dem Speichern und Abbruch bei Kontext-, Ziel-, Werte- oder Freigabeänderung.

Die Quellcode- und Simulationstests laufen ohne echte PLC-Schreibzugriffe. Eine neue Live-View-Prüfung war nicht möglich: Der derzeit sichtbare HMI-Link auf Port 3019 lieferte beim Öffnen einer eigenen Prüfseite „The resource cannot be found“. Ein Build/Deployment und eine echte Schreibprobe wurden nicht durchgeführt.
