# V2-Komponentenregistrierung: implementierter Vertrag

Die Library registriert eine Komponente während ihres erfolgreichen `Setup()` automatisch, wenn `HMI_REGISTRY` gesetzt ist. Die aktuelle Application bindet alle direkt eingerichteten Komponenten vor `Setup()` beziehungsweise `Initialize()` an `GVL_HMI.Registry`.

```iecst
MY_AXIS.HMI_REGISTRY := GVL_HMI.Registry;
MY_AXIS.sHmiPath := 'MAIN.MY_AXIS';
check := MY_AXIS.Setup(ctx);
```

Identität, Name, Owner, Kategorie, HMI-Typ und gegebenenfalls das Skill-Parameterschema stammen aus der Instanz. Bei einer weiteren Instanz eines bekannten Typs sind keine Einträge in JavaScript, kein eigener Menüpunkt und keine neue HMI-Seite nötig. Eigene FB-Typen können die geschützten Methoden `GetHmiType`, `GetHmiCategory`, `GetHmiParameterSchema` und `GetHmiHasSequence` überschreiben.

Die eingebauten Motion-Features `MOTION`, `SAFETY`, `PM`, `JOG` und die UR-Kommunikation übernehmen Registry und relativen Pfad automatisch. Extern verdrahtete Kommunikation wird an ihrem eigenen Application-Pfad registriert. Tool-Beziehungen entstehen beim tatsächlichen `RegisterTool()`; Feature-/Skill-Beziehungen und die Unit-Zuordnung werden beim Veröffentlichen aus den registrierten Ownern aufgelöst. Zusätzliche statische Beziehungen können über `Registry.Relate()` vor `Publish()` ergänzt werden.

Die Registry ist ein Setup-Katalog, unabhängig vom Betriebszustand. Sie startet mit `Reset()`, akzeptiert bis zu 256 Komponenten und 512 Beziehungen und wird durch `Publish()` versiegelt. Doppelte Identitäten/Pfade, fehlende Feature-/Skill-Owner, ungültige Beziehungen und Kapazitätsüberschreitungen verhindern die Freigabe und stehen im Header als Diagnose. Strukturelle Änderungen erfolgen mit erneutem Application-Setup; dies ist keine Online-Hotplug-Verwaltung. Nach `Reset()` müssen auch die Komponenten erneut eingerichtet werden; ein Reset allein veröffentlicht bereits eingerichtete Instanzen nicht erneut.

## HMI-Verbindung

Einziger Discovery-Einstieg ist das lesbare Symbol:

```text
ADS.PLC1.GVL_HMI.Registry.HMI_REGISTRY_S
```

Es enthält Header, Komponenten und Beziehungen. Die Sitzung wird aus der PLC-Systemzeit erzeugt und als String übertragen; JavaScript rundet dadurch keine 64-Bit-Kennung. Der Client prüft Sitzung und Revision vor und nach dem Snapshot. Fehler oder Verbindungsverlust entfernen die alten Manager-Ziele und entwerten deren Auswahlkontext. Identitäten und benötigte Status-/Control-Symbole werden beim Auswählen weiterhin konkret geprüft.

`RegistryClient.start()` wird beim Anfügen der Desktop-Ansicht aufgerufen. Zusätzlich startet der Client nach dem Laden seiner Abhängigkeiten über `DOMContentLoaded` (beziehungsweise sofort bei bereits geladenem Dokument). Dieser idempotente Fallback versorgt auch ältere Engineering-Liveviews mit Discovery. Desktop-Initialisierung und Responsive-Layout verwenden eine gemeinsame Triggerdefinition; zwei Definitionen desselben Attributes würden sich überschreiben. Ein anderer Alias oder Registry-Pfad kann vor dem ersten Start einmalig an `start({runtime: 'PLC2', path: 'GVL_HMI.Registry.HMI_REGISTRY_S'})` übergeben werden. Die ADS-Typreferenzen der Controls müssen ebenfalls zum verwendeten Runtime-Alias passen.

Die bisherigen Dateien `DeviceRegistry.js` und `ExecutionRegistry.js` enthalten keine Instanzen mehr. Die Typkataloge bleiben bestehen. Unbekannte Gerätetypen verwenden die gemeinsame Geräteansicht, unbekannte Feature-Typen den Feature-Status. Unbekannte Parameterschemas werden nicht durch erfundene Editorfelder ersetzt. Manuelle Execution, Parameteränderung und Jog-Halten bleiben explizite Application-Policies zusätzlich zur tatsächlichen PLC-Berechtigung.

Für die bisherigen PickAt- und Jog-Freigaben setzt die Application die entsprechenden Metadaten an `PICK` beziehungsweise `UR_ALPHA`. Andere automatisch gefundene Ausführungen werden standardmäßig nur angezeigt. Das führt keine automatische Aktivierung oder Ausführung neuer Komponenten ein.

## Bedienung

Das Hauptmenü führt über **Geräte** auf `Pages/Devices.content`. Die gemeinsame Ansicht enthält:

- **Unit**: registrierte Roboter, Achsen und eigenständige Kameras.
- **Gerät / Tool**: die Unit und ihre zugeordneten Tools.
- **Ansicht**: Übersicht, technische Details, gegebenenfalls Parameter und jede konkret registrierte Feature-Instanz.
- **Auswahl neu verbinden**: den ausgewählten Kontext nach einem individuellen Verbindungs- oder Identitätsverlust erneut prüfen.

Jede Auswahl bleibt im Browser; sie schreibt keine globale SelectedUnit-Referenz in die PLC. Ein Tool in der Ansicht auszuwählen ändert das montierte Werkzeug nicht. Instanz-IDs bleiben unabhängig von Reihenfolge und Anzeigename. Alte instanzspezifische Content-Dateien sind als Ansichts-Routen für den aktuellen Kontext erhalten; die neue Navigation verwendet sie nicht mehr.

Die Ausführungsübersicht erhält alle registrierten Executables einschließlich ihrer tatsächlichen IDs und bietet einen dynamischen Unit-Filter einschließlich „Alle Units“. Executables ohne Sequence-Schnittstelle werden anhand des Descriptor-Felds `bHasSequence` ohne ungültigen Sequence-Lesezugriff angezeigt. Diagnoseziele stammen aus der gesamten Registry, einschließlich eigenständiger Features.

## Engineering und Prüfung

Die neuen Dateien sind in den PLC-/HMI-Projektdateien eingetragen. Nach dem Library-Export muss die Application gegen die neuen Libraries gebaut werden. Danach sind die neue Registry und die konkreten `HMI_*_S`-/`HMI_*_C`-Symbole im HMI-Server mit den tatsächlichen PLC-Typen zu importieren beziehungsweise zu mappen. `Tests/map-plc-hmi.ps1` durchsucht hierfür jetzt die Application-Komponenten und den Registry-FB, statt drei feste Instanzen vorauszusetzen. Seine Identitätsprüfung vergleicht mit der laufenden PLC-Registry. Das Skript ändert Server-Mappings nur bei ausdrücklichem Aufruf; es wurde für diese Quellcodeänderung nicht gegen eine laufende Anlage ausgeführt.

Gezielte Checks:

```text
python ROBITF_HMI/ROBHMI/Tests/sync-server-mappings.py --check
python ROBITF_HMI/ROBHMI/Tests/test_server_mappings.py
python ROBITF_Library/tools/test_hmi_registration.py
python ROBITF_Library/tools/check_diagnostic_declarations.py
node --test ROBITF_HMI/tests/component-registry.test.cjs
node --test ROBITF_HMI/tests/request-manager-jog.test.cjs ROBITF_HMI/tests/request-manager-joints.test.cjs
node ROBITF_HMI/ROBHMI/Tests/skill-parameters.cjs
node ROBITF_HMI/ROBHMI/Tests/validate-hmi-params.cjs
```

Diese Tests prüfen Registry-Import, Auswahlkontexte, Protokollgrenzen, Quellverträge und vorhandene Controls. Die endgültige Prüfung gegen den neu geladenen PLC-Stand und das HMI-Server-Mapping ist ein separater Integrationstest.

Abschlussprüfung: 29 Node-Tests für Registrierung/Jog/Joints, die Skill-Parameter- und Point-Save-Prüfungen, fünf Discovery-Quellvertragsprüfungen sowie Interface-, Parameter- und Layoutprüfungen erfolgreich. Der PLC-Check in der isolierten Application meldet `IEC check: True`; der Codegenerator beendet den Build mit 0 Fehlern und zwei bestehenden Baumer-Adapterwarnungen. Der neue Registry-Reset erzeugt keine Stack-Warnung. Sieben Libraries wurden exportiert und lokal installiert. Die erzeugte `RUNTIME.tmc` wurde in das Application-Projekt übernommen und enthält `GVL_HMI.Registry` und die neuen Registry-Typen.

Der ROBHMI-MSBuild-Projektlauf endet mit 0 Fehlern und 0 Warnungen; dieser Kommandozeilenlauf erzeugt laut Buildlog keine `Default.html`. Eine vollständige Engineering-/Browserprüfung und das anschließende Publizieren bleiben Teil der HMI-Inbetriebnahme. Es wurde keine PLC-Konfiguration aktiviert, kein PLC-Programm heruntergeladen und kein Online-ADS-Mapping ausgeführt.

### Abgleich mit ROBITF_APP

Die gespeicherte HMI-Serverkonfiguration wurde anhand von `ROBITF_Application/ROBITF_APP/ROBITF_APP/RUNTIME/RUNTIME.tmc` aktualisiert: 439 Mappings (418 HMI-Status-/Control-Strukturen und 21 Parameterblöcke) für 58 Komponenten einschließlich eingebetteter Features und Procedures sowie den Registry-Einstieg `GVL_HMI.Registry.HMI_REGISTRY_S`. 119 benötigte ADS-Typdefinitionen werden aus dem TMC übernommen, einschließlich Registry-Arraygrößen, Enums und Stringlängen. Statussymbole sind nur lesbar; Control- und Parameterstrukturen sind les-/schreibbar. Die explizite Symbolfreigabe für angemeldete Standardbenutzer entspricht diesen Zugriffsrechten. Alte Demo-Komponentenmappings wurden entfernt.

`Tests/sync-server-mappings.py` erneuert ausschließlich die gespeicherte Konfiguration; `--check` prüft sie ohne Änderung. Nach einem erneuten PLC-Build kann der Abgleich wiederholt werden. Das Online-Skript `Tests/map-plc-hmi.ps1` verwendet denselben aktuellen TMC-Pfad und berücksichtigt sämtliche FB-Wurzeln sowie die veröffentlichten Parameterpfade; `-ListTargets` listet seine Ziele ohne Verbindung zur Anlage. Die fünf Mapping-Regressionstests prüfen Registry-Schema, repräsentative Komponententypen, Vollständigkeit, Typreferenzen und Benutzerrechte.

Die Aktualisierung führt kein Online-Mapping und kein Publizieren aus. Die Ziel-PLC muss den passenden Programmstand ausführen und der HMI-Server die aktualisierte Konfiguration laden. Der globale Speed-Slider verwendet jetzt `Scripts/CellSpeedManager.js`: Er findet die einzige registrierte Cell, prüft Identität und HMI-Steuerfreigabe und zeigt deren tatsächlichen `HMI_CELL_S.lrSpeedOverride` im Bereich 0–100 Prozent an. Nach Abschluss einer Bedieninteraktion wird einmalig die vollständige `HMI_CELL_C`-Struktur mit ausschließlich `bApplySpeed := TRUE` und einer gegenüber Mailbox und Status erhöhten UDINT-Request-ID geschrieben. Die Rückmeldung wird anhand von `nLastHmiAttemptId`, `nLastHmiRequestId` und `bLastHmiAccepted` korreliert. Ablehnung, Timeout oder Kontextverlust führen zu keiner automatischen Wiederholung; Ablehnungsgrund und tatsächlicher Speed werden angezeigt. Der alte Alias `GlobalSpeedOverride` und die Bindung an `MAIN.UR_ALPHA` sind entfernt. Zehn Tests in `node --test ROBITF_HMI/tests/cell-speed.test.cjs` prüfen diesen Ablauf; der lokale ROBHMI-Build ist erfolgreich. Eine Bedienprüfung gegen die laufende PLC wurde nicht ausgeführt.
