# V2: automatische Komponentenregistrierung und HMI-Auswahl

Stand: 20.12.2026. Ursprünglicher Plan aus der Quellcodeanalyse des Masterprojects und der V2. Der Kern ist inzwischen umgesetzt: automatische Setup-Registrierung, zentrale PLC-Registry, dynamische Geräte-/Feature-Auswahl, Execution-Unit-Filter und generische Gerätenavigation. Der tatsächlich implementierte Vertrag und die Integration sind in [Registry-Implementation](2026-12-20-HMI-V2-Registry-Implementation.md) beschrieben. Die folgenden Abschnitte dokumentieren die ursprüngliche Planung einschließlich weiterführender Ausbaustufen.

## 1. Entscheidung

Der Ansatz aus dem Masterproject ist übertragbar: Komponenten werden zentral bekannt gemacht; Listen, Auswahl und wiederverwendbare Ansichten entstehen daraus. Für V2 empfehle ich eine PLC-seitige Registrierungsquelle und eine lokale Auswahl pro HMI-Client. Die vorhandenen V2-Manager bleiben für konkrete Bindings, Identitätsprüfung, Requests und Drafts zuständig.

Die wesentliche Änderung ist, dass eine neue Instanz nicht zusätzlich in `DeviceRegistry.js`, `ExecutionRegistry.js`, `Desktop.view` und mehreren instanzspezifischen Seiten eingetragen werden muss.

Die Registrierung beschreibt vorhandene Komponenten. Betriebszustand, Steuerberechtigung und ausführbare Aktionen kommen weiterhin aus deren tatsächlichen Statusschnittstellen. Ein ausgeschalteter Roboter bleibt registriert und sichtbar.

## 2. Was im Masterproject funktioniert

| Baustein | Aufgabe im untersuchten Stand | Übernahme in V2 |
|---|---|---|
| `SETUP.HMI_Units[1..7]` | Gemeinsame Registry der Units | Zentrale Registry übernehmen; Kapazität konfigurierbar und nicht auf sieben Units festlegen |
| `FB_HMI_UnitRef.BindManipulator/BindAxis` | Status-, Steuer- und Feature-Referenzen einer Unit bündeln | Einheitliche Beschreibung der Komponenten und Beziehungen übernehmen |
| `nHMIIndex` | Unit einem festen Registry-Slot zuordnen | Durch stabile Component-ID ersetzen; Reihenfolge nur Darstellung |
| `FB_1_Tool.SETUP_TOOL` | Erstes freies Tool-Feld der Unit suchen und binden | Registrierung mit der bestehenden Tool-Zuordnung verbinden |
| `FB_1_Skill.SETUP_SKILL` | Skill aus Owner-Beziehung und Skill-Position in HMI-Liste einordnen | Owner-/Unit-Beziehung übernehmen; keine Skill-Offsets als HMI-Identität verwenden |
| `PRG_BACKGROUND_ROBOTINTERFACE` | Gültige Einträge zählen, Namen und kompakte Statuslisten bilden | Abgeleitete Listen und kompakte Übersicht übernehmen |
| `Update_HMI_Selection` | Auswahl validieren, auf gültigen Eintrag zurückfallen, leere Referenzen verwenden | Gültigkeitsprüfung und expliziten Leerzustand übernehmen |
| `HMI_SelectedPointList`, `HMI_AvailableToolList` | Flache ADS-Arrays für Comboboxen bereitstellen | Flache Listeneinträge verwenden; dynamische Teilmengen im HMI bilden |
| `TopBar_RobotSelection` | Unit zentral auswählen und mehrere Seiten damit bedienen | Einen gemeinsamen Auswahlkontext pro Client einsetzen |

Die Referenz ist bereits teilweise automatisiert, aber nicht vollständig: Es gibt weiterhin sieben feste Unit-Slots, sechs Tool-Slots, sechzehn Skill-Slots, explizite Bind-Aufrufe und eine feste Unit-Combobox. `nHMIIndex` und die Owner-Verdrahtung sind Voraussetzungen. Die kompakte Cell-Anzeige wird im Background-Code nur für Slots 1 bis 6 aktualisiert, obwohl sieben Units vorgesehen sind.

Die Auswahlkorrektur verwendet sinnvollerweise gültige Slots und nicht nur die Anzahl registrierter Objekte. Dieses Verhalten ist auch bei Lücken, ausgeblendeten Komponenten und späteren Erweiterungen notwendig.

## 3. Aktuelle Probleme in V2

| Befund | Konkrete Folge |
|---|---|
| `DeviceRegistry.js` enthält nur `UR_ALPHA` und `GRIPPER` | Weitere PLC-Instanzen erscheinen nicht automatisch |
| Dort ist `GRIPPER.expectedId = 200`; die Application setzt `GRIPPER` auf ID 110 | Die vorhandene Identitätsprüfung lehnt diese Auswahl ab |
| `ExecutionRegistry.js` enthält `PICK.expectedId = 300`; die Application setzt `PICK` auf ID 124 | Die vorhandene Identitätsprüfung lehnt diesen Ausführungseintrag ab |
| `Desktop.view` enthält Geräte und deren Unterseiten nochmals als feste Navigation | Eine Registry-Erweiterung erzeugt noch keinen Menüeintrag |
| `Pages/Devices/UR_ALPHA_*.content` und `GRIPPER_*.content` tragen feste `data-device-key`-/Abschnittswerte | Instanzen benötigen zusätzliche Seiten oder kopierte Dateien |
| `DeviceManager.register()` vergibt eine laufende Browser-ID | Combobox-ID ist keine stabile PLC-Identität |
| Feature-Pfade werden in der Device-Registry einzeln wiederholt | Die PLC-Komposition und das HMI können auseinanderlaufen |
| Mehrere Stellen wählen Features über ihren Typ mit `find()` | Zwei Features desselben Typs lassen sich nicht eindeutig auswählen |
| `MAIN.RegisterComponent()` kennt nur `I_Component`-Referenzen | Noch keine HMI-Typen, Symbolpfade oder Anzeigezuordnungen verfügbar |
| Diese Application-Registrierung wird über `TrackLifecycle()` gefüllt | Sie ist keine vollständige, unabhängig vom Lifecycle geführte Discovery-Liste |
| `ST_SetupContext.nOwnerId` beschreibt bestehende Ownership | Ownership allein ist keine vollständige HMI-Hierarchie, insbesondere bei gemeinsam genutzten Ressourcen |

Bereits brauchbar sind die V2-Typkataloge, die dynamische Control-Erzeugung, `DeviceManager`-Generationen, Identitätsüberwachung, RequestManager und DraftManager. `ExecutionManager` besitzt bereits eine generische Liste mit Detailansicht. Diese Teile sollten angepasst und weiterverwendet werden.

Die Setup-Dokumentation vom 17.12. ist nicht an allen Stellen aktuell: Sie beschreibt beispielsweise nur eine Device-Registrierung, während der aktuelle Code zwei enthält. Die konkrete Analyse stützt sich deshalb auf die Dateien, nicht ausschließlich auf dieses Dokument.

## 4. Zielarchitektur und Zuständigkeiten

```mermaid
flowchart LR
    A[Application: Instanzen und Verdrahtung] --> B[HMI-Registry in PLC]
    P[Komponenten: Identität und HMI-Typ] --> B
    B --> C[GVL_HMI: flache Beschreibungen und Beziehungen]
    C --> D[RegistryClient im HMI]
    D --> E[Listen und lokale Auswahl]
    E --> F[DeviceManager / ExecutionManager]
    K[Typkataloge und Parameterschemas] --> F
    F --> G[Wiederverwendbare Controls]
    G --> Q[RequestManager]
    Q --> R[Konkrete HMI_C-Mailbox der Instanz]
```

| Ebene | Vorgesehene Aufgabe | Bewusst dort nicht enthalten |
|---|---|---|
| `COMMON` | DUTs für Descriptor, Beziehungen, Registry-Header und optionale Provider-Schnittstelle | Konkrete Gerätepfade und Browser-Menüs |
| `CORE` | Wiederverwendbarer `FB_U_HmiRegistry`: prüfen, deduplizieren, speichern, veröffentlichen | Kenntnis von `MAIN.UR_ALPHA` oder HMI-Server-Alias `PLC1` |
| `DEVICES`, `FEATURES`, `EXECUTION`, `CELL` | Je Typ Beschreibung liefern; gebundene Kinder und Beziehungen aus vorhandener Komposition anbieten | Eigene parallele HMI-Zustandsmaschinen |
| Application | Registry instanziieren; Instanzen, Pfade, externe Bindungen und Anzeige-/Bedienpolitik einmal verbinden | Doppelte Listenpflege in JavaScript |
| `GVL_HMI` | ADS-lesbare Registry-Snapshots veröffentlichen | Globale umschaltbare Steuerreferenzen auf die ausgewählte Unit |
| HMI `RegistryClient` | Registry laden, Version prüfen, atomar aktualisieren, Manager speisen | Typen oder Rechte aus Anzeigenamen erraten |
| HMI `SelectionManager` | Auswahl pro Browser-Client, gefilterte Listen und Ansichten | Prozesswahl oder Toolmontage in der PLC durch bloßes Auswählen verändern |
| Typkataloge | HMI-Typ auf Control, Pflichtschnittstellen und Editor abbilden | Konkrete Instanz-IDs |

## 5. Eine verbindliche Registry, zwei öffentliche Arrays

Vorgeschlagene Namen sind neue Verträge und existieren noch nicht im Projekt.

### `GVL_HMI.HMI_REGISTRY_HEADER`

Felder: `nSchemaVersion`, `nRegistryRevision`, `nComponentCount`, `nRelationCount`, `bReady`, `bOverflow`, `sDiagnostic` sowie eine Runtime-Sitzungskennung. Die Sitzungskennung muss nach Neustart einen vorherigen Auswahlkontext zuverlässig ungültig machen. Ob dafür bereits eine passende bestehende Runtime-Kennung wiederverwendet werden kann, ist vor der Umsetzung zu prüfen.

`bReady` bedeutet, dass der veröffentlichte Snapshot konsistent ist. Es bedeutet nicht, dass die Maschinen betriebsbereit sind. Eine neue Revision wird erst nach vollständiger Prüfung veröffentlicht.

Der Client liest Header, Arrays und anschließend den Header erneut. Nur bei unveränderter Sitzung/Revision und `bReady = TRUE` übernimmt er den Snapshot; andernfalls wiederholt er den Lesevorgang begrenzt. Eine Veröffentlichung benötigt eine eindeutige Schreib-/Lesekonsistenz, etwa durch einen gesperrten Aufbau und anschließende Freigabe oder doppelte Puffer. Die Anzeige darf keine halb aktualisierten Beziehungen übernehmen.

### `GVL_HMI.HMI_COMPONENTS[]` aus `ST_HMI_ComponentDescriptor`

| Feld | Bedeutung / Herkunft |
|---|---|
| `bRegistered` | Gültiger Descriptor; unabhängig von READY/EXECUTING |
| `nComponentId` | Tatsächliche Identität aus `GetIdentity()`, nicht erneut in JS eingeben |
| `sInstanceName`, `sDisplayName` | PLC-Name und optionale lesbare Anzeige |
| `eCategory` | `UNIT`, `TOOL`, `FEATURE`, `SKILL`, `PROCEDURE`, `PROCESS`, `CELL`, `COMPONENT` |
| `eUiType` | Tiefster unterstützter HMI-Typ, z. B. `MANIPULATOR`, `AXIS`, `GRIPPER`, `POINTMANAGER` |
| `sPlcPath` | Konkreter, qualifizierter PLC-Instanzpfad, z. B. `MAIN.GRIPPER`; ohne `ADS.PLC1` |
| `nPrimaryUnitId` | Primäre Anzeigezuordnung; kein Ersatz für Ressourcen- oder Execution-Ownership |
| `nSortOrder`, `bVisible`, `bSimulation` | Darstellung und Filter; nicht aus dem Namen ableiten |
| `nInterfaceVersion` | Version des veröffentlichten HMI-Vertrags |
| `sParameterPath`, `sParameterSchema` | Nur für Komponenten mit deklarierter Parameterquelle |
| `bManualExecutionAllowed`, `bParameterEditingAllowed` | Explizite Application-Policy; zusätzliche Voraussetzung zu aktuellen PLC-Rechten |
| `bJogHoldEnabled` | Bestehende Application-Freigabe für Jog-Halten, standardmäßig FALSE |

Runtime-Alias und ADS-Präfix gehören in eine einmalige HMI-Verbindungskonfiguration. Ein Client bildet daraus beispielsweise `ADS.PLC1` + `MAIN.GRIPPER`.

Es werden keine Interface-Pointer oder `REFERENCE TO` als öffentliches Discovery-Format benötigt. Status und Requests bleiben auf den vorhandenen `HMI_*_S`-/`HMI_*_C`-Strukturen der tatsächlichen Instanz.

### `GVL_HMI.HMI_RELATIONS[]` aus `ST_HMI_ComponentRelation`

Felder: `bValid`, `nSourceComponentId`, `nTargetComponentId`, `eRelation`, `nOrder`.

| Beziehung | Beispiel | Verwendung |
|---|---|---|
| `HAS_FEATURE` | UR Alpha → Jog | Feature-Auswahl einer Unit |
| `HAS_TOOL` | UR Alpha → Gimatic | Verfügbare Tools; aus tatsächlicher Tool-Registrierung |
| `HAS_SKILL` | UR Alpha → PickAt; Gripper → GripRelease | Skills nach Unit/Tool filtern |
| `EXECUTION_CHILD` | Procedure → Skill | Statische Ausführungsstruktur; Reihenfolge falls definiert |
| `USES_RESOURCE` | Skill → Camera | Weitere benutzte Ressourcen sichtbar machen |

Ein Tool oder eine Kamera wird nur einmal als Komponente registriert und kann mehrere Beziehungen haben. Bei einer Unit-Auswahl werden auch Skills ihrer Tools berücksichtigt. Die transitive Zuordnung muss gegen Zyklen geschützt sein. Aus der Nummer einer Component-ID wird keine Beziehung berechnet.

Ausführungsstatus und aktive Sequence-Children aus `HMI_SEQUENCE_S` bleiben laufzeitbezogene Information. Sie werden nicht als dauerhafte Komponententopologie interpretiert. Beim Typ `CELL` können vorhandene registrierte Devices/Processes und deren kompakte `HMI_CELL_S`-Einträge als Quelle dienen; diese Liste deckt jedoch nicht alle Features und Skills ab.

## 6. Welche Listen wofür?

Die folgenden Listen werden im HMI aus den beiden PLC-Arrays abgeleitet. Sie sind keine separat von Hand gepflegten PLC-Registries.

| Liste | Inhalt / Filter | HMI-Verwendung |
|---|---|---|
| `UnitList` | Sichtbare Hauptgeräte: Roboter, Achsen, eigenständige Kameras | Zentrale Unit-Dropdown |
| `DeviceList` | Alle bedienbaren Geräte inklusive Tools | Geräteübersicht, Suche und direkter Zugriff |
| `ToolList(selectedUnitId)` | `HAS_TOOL` der gewählten Unit | Tool-Dropdown und Tool-Ansicht |
| `FeatureList(selectedComponentId)` | `HAS_FEATURE`, nach echter Component-ID | Kommunikation, Jog, Punkte, Motion, Safety |
| `SkillList(selectedUnitId, selectedToolId?)` | Zugeordnete Skills inklusive Tool-Skills | Skill-/Execution-Übersicht |
| `ExecutionList(scope)` | Skills, Procedures und Processes, global oder nach Unit gefiltert | Bestehenden Execution-Workspace versorgen |
| `ExecutionChildren(selectedExecutionComponentId)` | `EXECUTION_CHILD` plus getrennte aktuelle Sequence-Anzeige | Struktur und Ausführungsdetails |
| `PointList(selectedPointManagerId)` | Vorhandene Punktliste des konkreten PointManagers | Punkt-Dropdown; Punkt-ID ist keine Component-ID |
| `CellOverviewList` | Kompakte Statusprojektion der registrierten Units | Zellübersicht statt fester sechs Statusplätze |
| `DiagnosticTargetList` | Alle sichtbaren Komponenten mit Diagnostics-Schnittstelle | Diagnosefilter und Diagnose-Aggregation |
| `ViewList(selectedComponentId)` | Unterstützte Ansichten aus Typkatalog und vorhandenen Beziehungen | Dynamische Tabs oder Ansichts-Dropdown |

Jeder Auswahl-Eintrag enthält mindestens `{id, text}`; `id` ist innerhalb einer Runtime die tatsächliche Component-ID. Registry-Slot, Array-Index und Label sind keine Identität. Für mehrere Runtimes ist der Schlüssel `(runtimeKey, componentId)`.

Kapazitäten als Planungsstart: 256 Komponenten und 512 Beziehungen, je Application konfigurierbar. Diese Werte sind vor Umsetzung anhand vollständiger Instanzzahl, Stringgrößen, ADS-Transfer und Speicherbedarf zu prüfen. Die vorhandene Lifecycle-Kapazität 128 hat einen anderen Zweck. Ein voller HMI-Katalog erzeugt eine konkrete Registrierungsdiagnose und überschreibt keine Einträge.

## 7. Registrierung möglichst automatisch machen

### Stufe A: Komponente einmal an ihrer Verdrahtungsstelle bekannt machen

Nach erfolgreichem `Setup()` beziehungsweise `Initialize()` ruft die Application eine Registrierungsfunktion auf. Diese liest Component-ID und Namen aus der Instanz, ergänzt HMI-Typ und UI-Metadaten über eine optionale neue Provider-Schnittstelle und erhält den PLC-Pfad einmalig aus der Application.

Schematisches Ziel, noch keine bestehende API:

```text
HmiRegistry.RegisterTree(UR_ALPHA, 'MAIN.UR_ALPHA');
HmiRegistry.RegisterTool(UR_ALPHA, GRIPPER, 'MAIN.GRIPPER');
HmiRegistry.RegisterSkill(UR_ALPHA, PICK, 'MAIN.PICK',
    parameterPath := 'GVL_SETTINGS.PICK_PARAM', schema := 'PICK_AT');
HmiRegistry.Publish();
```

Die hier dargestellten Zuordnungen sollen aus der eigentlichen Verdrahtung gespeist werden. `RegisterTool` der Maschinenlogik bleibt maßgeblich; die HMI-Beziehung darf nicht unabhängig davon einen weiteren Werkzeugbestand definieren. Eine gemeinsame Application-Hilfsfunktion kann zuerst die echte Registrierung ausführen und anschließend deren Descriptor/Beziehung melden.

HMI-Registrierung ist unabhängig von erfolgreicher Aktivierung oder einem angenommenen Config-Request. Auch eine korrekt instanziierte, aber nicht betriebsbereite Komponente muss mit ihrer Diagnose sichtbar sein. Fehlgeschlagenes Setup kann als nicht bedienbarer Diagnoseeintrag veröffentlicht werden, wenn Identität und Pfad bereits eindeutig sind.

Die bestehende Methode `MAIN.RegisterComponent()` kann auf eine gemeinsame Registrierungsbasis ausgerichtet werden. Ihr heutiger Aufruf nur aus `TrackLifecycle()` reicht dafür nicht: headless/idle oder noch nicht konfigurierte Komponenten dürfen nicht fehlen. Lifecycle-Tracking darf nicht zur Voraussetzung für Sichtbarkeit werden.

### Stufe B: Bereits gebundene Kinder automatisch melden

Eine neue optionale Schnittstelle, beispielsweise `I_HmiDescriptorProvider`, liefert Typ/Metadaten sowie eine begrenzte Enumeration bekannter Kinder. Die genaue IEC-Signatur wird bei der Implementierung festgelegt.

- Intern enthaltene Features wie `MOTION`, `SAFETY`, `PM`, `JOG` melden sich über die Elternkomponente mit ihrem echten Interface und einem bekannten relativen Pfad.
- Die UR-Kommunikation kann bei der konkreten UR-Implementierung als `UR_COMM` gemeldet werden.
- Extern gebundene Kommunikation wie `MAIN.COMM_MECA_CHARLIE` benötigt ihren tatsächlichen Application-Pfad. Aus `COMM` als Interface-Eingang darf kein fiktiver Pfad `MAIN.MECA_CHARLIE.COMM` erzeugt werden.
- Tools folgen den tatsächlichen registrierten Tool-Referenzen.
- Skills und Procedures folgen ihren expliziten Zuordnungen; gemeinsam verwendete Ressourcen bekommen weitere Beziehungen.
- Generische oder eigene FB-Typen können einen Descriptor manuell ergänzen und sonst eine gemeinsame Statusansicht erhalten.

Die neue optionale Schnittstelle ist gegenüber einer sofortigen Erweiterung von `I_Component` vorzuziehen: Nicht jede fremde oder bestehende Implementierung muss im ersten Schritt verändert werden. Die konkrete Abfrage/Vererbung ist in einem TwinCAT-Build zu überprüfen.

### Stufe C: Engineering-Automation für verbleibende Pfade

Der Instanzpfad ist mit den heutigen `I_Component`-/`ST_SetupContext`-Verträgen nicht automatisch verfügbar. Die erste belastbare Umsetzung hinterlegt ihn einmal bei der Application-Registrierung. Anschließend kann ein Generator aus expliziten HMI-Metadaten und PLC-Projektinformationen die Registrierungsaufrufe und Symbolmapping-Vorlagen erzeugen.

Die erste Umsetzung soll nicht auf einem unbestätigten Reflection- oder Instanzpfad-Mechanismus beruhen. Ebenso soll ein Generator nicht beliebige ST-Zuweisungen mit einfachen Regex-Ausdrücken als vollständige Verdrahtung interpretieren. Dynamische Bindungen und eigene Wrapper benötigen einen expliziten Vertrag.

Automatisch möglich sind dann IDs/Namen, Listen, Navigation, bekannte Kinder, Controls und Diagnoseziele. Fachliche Beziehungen, Parameterquellen und manuelle Bedienfreigaben bleiben einmalig explizit, sofern sie nicht bereits zuverlässig aus vorhandener Verdrahtung kommen.

## 8. Auswahlzustände: lokal und eindeutig

| Zustand | Geltungsbereich | Regel |
|---|---|---|
| `selectedUnitId` | Pro HMI-Client | Roboter/Achse/Kamera als Arbeitskontext |
| `selectedDeviceId` | Pro HMI-Client | Im Gerätebereich tatsächlich angezeigte Komponente, z. B. Tool |
| `selectedToolId` | Pro HMI-Client und Unit | Muss in deren ToolList liegen; sonst 0 |
| `selectedFeatureId` | Pro HMI-Client und Komponente | Nach Component-ID auswählen, nicht nur nach Typ |
| `selectedExecutionComponentId` | Pro HMI-Client | Identität des FB, dessen Ausführung angezeigt wird |
| `selectedView` | Pro HMI-Client | Nur erlaubter Eintrag der ViewList |
| `selectedPointId` | Zum gewählten PointManager | Punkt-ID separat behandeln |
| `contextGeneration` | Pro HMI-Client | Bei Zielwechsel, Registry-Sitzungswechsel oder Verlust erhöhen |

Diese IDs werden nicht als globale TwoWay-Writes in `SETUP.nHMISelectedUnit` umgesetzt. Zwei Browser sollen unabhängig auswählen können. Die echte Prozessauswahl einer Cell, aktive Ressourcen und das montierte Tool bleiben PLC-Zustand und werden separat angezeigt.

Beim Unit-Wechsel:

1. Alte Controls und Watches abbauen, Jog-Halteanforderungen nach bestehendem Vertrag beenden und alte Draft-Autorisierung ungültig machen.
2. Neue Auswahl anhand der konsistenten Registry prüfen; ungültige abhängige Auswahl auf 0 setzen.
3. Explizit gewünschte oder erste gültige Unit als Anzeige wählen; das startet keine Komponente. Bei leerer Registry bleibt die Auswahl 0.
4. Tool/Feature/Execution nur erhalten, wenn weiterhin zugeordnet. Tool-Anzeige und tatsächlich montiertes Tool getrennt kennzeichnen.
5. Neue konkrete Instanzpfade und Identitäten lesen; danach Controls neu erzeugen.
6. Verspätete Antworten mit alter Generation verwerfen. Ein Request verwendet das beim Klick erfasste feste Ziel und darf durch einen späteren Auswahlwechsel nicht auf eine andere Instanz umgelenkt werden.

Ein Verbindungs- oder Identitätsverlust zeigt die Komponente als nicht verfügbar und deaktiviert ihre Bedienung. Er entfernt nicht ihre Stammdaten aus der Registry. Wiederverbindung darf Anzeigen wiederherstellen, aber keine zuvor vorbereitete Bedienfreigabe oder alten Draft automatisch reaktivieren.

Die Registry wird beim Verbindungsaufbau und bei Versionsänderungen geladen. Große Geräte-/Feature-Statusstrukturen werden bevorzugt für die aktive Ansicht abonniert; die Zellübersicht verwendet kompakte Statusdaten. Metadaten werden nicht in jedem PLC-Zyklus vollständig neu aufgebaut oder im HMI laufend für alle Instanzen abgefragt.

## 9. HMI-Navigation: Dropdown statt Instanz-Untermenüs

Empfehlung: Das linke Menü enthält feste Arbeitsbereiche, keine Liste sämtlicher Geräteinstanzen und deren Unterseiten.

```text
Links:  Zelle | Geräte | Ausführungen | Diagnose | Einstellungen

Geräte
  Unit: [ UR Alpha                 v ]   Status: Bereit
  Ansicht: Übersicht | Jog | Punkte | Tools | Parameter | Details
  Tools-Ansicht: [ Gimatic          v ]   Montiert: Gimatic
  Details:      [ Kommunikation     v ]   weitere Features nach Bedarf

Ausführungen
  Unit: [ UR Alpha                 v ]   Filter: [ Skills / alle v ]
  Such-/Statusliste der zugeordneten Ausführungen + bestehende Detailansicht
```

| Bereich | Geplante Änderung |
|---|---|
| `Desktop.view` | Feste Einträge `Device_UR_ALPHA`, `Device_GRIPPER` und deren Untermenüs durch generischen Gerätebereich ersetzen |
| Gemeinsame Kopfzeile | Neue `UC_UnitSelection` mit dynamischer UnitList, Name, Status und Kennzeichnung Simulation |
| Gerätebereich | Eine generische `Pages/Devices.content` und vorhandener `UC_DeviceWorkspace` |
| Ansichten | Dynamisch aus ViewList: Übersicht immer; Jog/Punkte nur bei passendem Feature; Tools nur bei zugeordneten Tools; Parameter nur bei vorhandenem Editor |
| Breiter Bildschirm | Kleine Zahl kontextbezogener Ansichten als Tabs/Buttons |
| Schmaler Bildschirm | Dieselbe ViewList als Dropdown; kein zusätzlicher Navigationsbaum |
| Tools | Eigene Tool-Auswahl innerhalb der Unit; zusätzlich über die globale Geräteübersicht auffindbar |
| Features | Bei mehreren Instanzen desselben Typs Auswahl per ID mit Name, nicht implizit das erste Feature nehmen |
| Ausführungen | Bestehende Tabelle und Details weiterverwenden; Registry und Unit-Filter dynamisch einspeisen |
| Zelle | Dynamische Statuskarten/Liste aus CellOverviewList; keine feste Zahl von Lampen |
| Diagnose | Component-/Unit-Filter aus derselben Registry und direkter Link zur betroffenen Ansicht |
| Einstellungen | Registry-Status, Version, Komponentenzahl und konkrete fehlende Bindings sichtbar machen |

Bei einer Kamera erscheinen z. B. Übersicht, Kamera, Parameter, Kommunikation und Details. Bei einer Achse erscheinen Übersicht, Jog, Punkte und Details gemäß vorhandener Komposition. Ein passives Tool bekommt keine Grip-Bedienung. Ein manipulatorfähiger FB soll als `MANIPULATOR` beschrieben werden, damit zusätzliche Schnittstellen des vorhandenen Katalogs genutzt werden können.

Die global angezeigte Geschwindigkeit muss weiter dem tatsächlichen Application-/Cell-Vertrag folgen. Die aktuelle feste Enable-Bindung auf `MAIN.UR_ALPHA` ist bei der Migration zu prüfen; sie soll weder eine andere ausgewählte Unit sperren noch versehentlich eine globale Stellgröße als lokale ausgeben.

## 10. Konkrete Arbeitspakete und Dateien

| Reihenfolge | Paket | Dateien / Zuständigkeit | Abnahmekriterium |
|---|---|---|---|
| 1 | Bestand und Vertrag festlegen | Application `MAIN.InitializeApplication`, V2-Typen; neue Registry-DUTs in COMMON | Alle heutigen Hauptgeräte, Tools, Features und Ausführungen mit Identitäten, Pfaden und Beziehungen inventarisiert; heutige ID-Abweichungen dokumentiert |
| 2 | PLC-Registry implementieren | Neue `CORE/POUs/HMI/FB_U_HmiRegistry`, COMMON-DUTs/Provider; Projektdateien | Doppelte ID/Pfade, fehlende Eltern, ungültige Beziehungen, Kapazität und veröffentlichte Revision geprüft |
| 3 | Application integrieren | Neue Application `GVL_HMI`; `MAIN.InitializeApplication` und Registrierungshilfen | Registry entsteht aus einmaliger Verdrahtung, ohne JS-Instanzdaten; nicht gestartete Komponenten sichtbar |
| 4 | Typen und Kindregistrierung | CORE-Basis; relevante DEVICES-/FEATURES-/EXECUTION-/CELL-Bausteine | Bekannte interne Features automatisch, externe Bindungen mit echten Pfaden; keine Vervielfachung gemeinsamer Komponenten |
| 5 | HMI anbinden | Neue `Scripts/RegistryClient.js`, `SelectionManager.js`; `DeviceManager.js`, `ExecutionManager.js`, `DiagnosticsManager.js` | Registry wird konsistent übernommen; feste erwartete Identitäten stammen aus PLC; Instanzen nicht mehr manuell in JS pflegen |
| 6 | Navigation umbauen | `Desktop.view`, neuer Unit-Selector, generische Geräteseite, `UC_DeviceWorkspace`, Layout/Localization | Neue registrierte Unit erzeugt Auswahl und verfügbare Ansichten ohne neue Content-Dateien |
| 7 | Altbestand ablösen | `DeviceRegistry.js`, `ExecutionRegistry.js`, instanzspezifische Pages, `tchmiconfig.json`, `.hmiproj` | Keine widersprüchlichen Quellen; alte Seitenverweise entfernt oder kontrolliert auf generische Route überführt |
| 8 | Integration prüfen und ausliefern | Library-Build, abhängige Application, HMI-Symbolimport/Mapping und Setup-Dokumentation | Kompilierte Library und Application passen zusammen; HMI nutzt neue Registry und bestehende Requests korrekt |

Während der Migration entweder die bisherige manuelle Registry oder den neuen RegistryClient verwenden. Beide dürfen dieselbe Instanz nicht parallel registrieren. Die Kataloge `DeviceCatalog.js`, `ExecutionCatalog.js` und `SkillParameterSchemas.js` bleiben bestehen: Neue Instanz eines bekannten Typs erfordert keinen neuen Katalogeintrag; ein neuer HMI-Typ oder ein neues Parameterschema weiterhin schon.

ADS-Mapping bleibt ein eigenes Arbeitspaket. In den eingecheckten ADS-Konfigurationen sind die `SYMBOLS`-Objekte leer; aus einem Descriptor allein entsteht kein getestetes Server-Mapping. Die neue Registry und die erforderlichen Status-/Control-Symbole müssen im Engineering erreichbar und mit den korrekten generierten PLC-Typen aufgelöst sein. Mapping-Vorlagen können aus derselben Quelle erzeugt werden. Vorhandene Zugriffsrechte und tatsächliche PLC-Steuerfreigaben bleiben maßgeblich.

## 11. Anwendung auf den aktuellen Bestand

Die erste Migration muss mehr als die heutigen zwei HMI-Geräteeinträge umfassen:

| Hauptgerät | Component-ID | Beispiele zugeordneter Tools / Objekte |
|---|---:|---|
| `MAIN.UR_ALPHA` | 100 | `GRIPPER` 110, `TOOL_TeachTool` 111, `TOOL_CAMERA` 112, `PICK` 124 und weitere Alpha-Skills |
| `MAIN.MECA_CHARLIE` | 200 | `TOOL_EMAG` 210, `TOOL_SENS` 211, Charlie-Skills; Kommunikation liegt separat in `MAIN.COMM_MECA_CHARLIE` |
| `MAIN.AXIS_DELTA` | 300 | Achsfeatures und `S_D_MT`; externe `COMM_AXIS_DELTA` |
| `MAIN.AXIS_FOXTROTT` | 400 | Achsfeatures und `S_F_MT`; externe `COMM_AXIS_FOXTROTT` |
| `MAIN.CAMERA_VERISENS` | 500 | `COMM_CAMERA_VERISENS` und `S_V_DetectDiscType` |
| `MAIN.UR_SIM` | 600 | `TOOL_SIM_GIMATIC`, `TOOL_SIM_TeachTool`, `TOOL_SIM_CAMERA`, Simulations-Skills |
| `MAIN.MECA_SIM` | 700 | `TOOL_MS_EMAG`, `TOOL_MS_SENS`, weitere Simulations-Skills und externe Kommunikation |

Diese Tabelle beschreibt den aktuellen Quellstand und ist keine zweite Konfigurationsquelle. Die endgültige vollständige Liste wird aus der integrierten Registrierung gewonnen. Die aktuell falschen JS-Werte 200 für GRIPPER und 300 für PICK dürfen beim Import nicht übernommen werden.

## 12. Gezielte Abnahmetests

1. Neue zweite Unit eines bekannten Typs nur in der Application hinzufügen: erscheint ohne neue JS-Registrierung, Menüeinträge oder Seiten.
2. Neues Tool am Roboter registrieren: ToolList und zugehörige Tool-Skills aktualisieren sich; montiertes Tool wird dadurch nicht verändert.
3. Sparse IDs und sortierte Labels verwenden: Auswahl trifft stets die Component-ID und niemals den Tabellenindex.
4. Zwei gleichartige Features beziehungsweise gleiche Anzeigenamen: Auswahl bleibt über IDs eindeutig.
5. Leere Registry, Setup-Fehler, deaktivierte Hardware und nicht erreichbare Symbole: nachvollziehbarer Leer-/Fehlerzustand, kein ungültiger Zugriff.
6. Doppelte ID/Pfade und Registry-Überlauf: konkrete Diagnose, kein stilles Überschreiben, keine teilweise veröffentlichte Topologie.
7. Unit wechseln, während Symbolreads oder Requests laufen: alte Antworten werden verworfen; kein Command wird auf das neue Ziel umgelenkt.
8. Zwei HMI-Clients wählen gleichzeitig verschiedene Units: Ansichten und lokale Drafts bleiben unabhängig.
9. PLC-Neustart und Online-Change mit Registry-Änderung: Sitzung/Revision werden erkannt, Controls und Referenzen neu validiert; keine alte Bedienfreigabe wiederverwenden.
10. Jog-Halten und Parameter-Drafts beim Wechsel: bestehende Abbruch-/Gültigkeitsregeln bleiben erhalten.
11. Skill über Unit- und Tool-Zuordnung auffinden: gleiche Instanz bleibt identisch, Ressourcen-Ownership wird nicht durch Ansichtsauswahl geändert.
12. Unbekannter Typ und nicht unterstütztes Parameterschema: gemeinsame Statusansicht oder klare Meldung; keine falsch typisierten Schreibzugriffe.
13. Kleine und große Bildschirmbreite: dieselben Einträge über Tabs beziehungsweise Dropdown erreichbar; keine instanzspezifischen Menükopien nötig.
14. Library, Application und HMI gemeinsam bauen und gegen die Simulation prüfen. Browser-Unit-Tests allein bestätigen weder ADS-Mapping noch PLC-Lifecycle.

## 13. Quellen im Workspace

- Masterproject `ROBITF/RUNTIME/GVLs/SETUP.TcGVL`: Registry-Arrays, Grenzen und globale Auswahlreferenzen.
- Masterproject `ROBITF/RUNTIME/POUs/HMI/FB_HMI_UnitRef.TcPOU`: BindManipulator, BindAxis und Empty-Referenzen.
- Masterproject `ROBITF/RUNTIME/POUs/PRG_BACKGROUND_ROBOTINTERFACE.TcPOU`: Listenbildung und Auswahlkorrektur.
- Masterproject `ROBITF/RUNTIME/POUs/Tools/FB_1_Tool.TcPOU`, Action SETUP_TOOL: freie Tool-Slots.
- Masterproject `ROBITF/RUNTIME/POUs/Skills/FB_1_Skill.TcPOU`, Action SETUP_SKILL: Owner-Zuordnung und Skill-Offsets.
- Masterproject `ROBHMI/UserControl/TopBar_RobotSelection.usercontrol`: Unit-Combobox.
- V2 `ROBITF_HMI/ROBHMI/Scripts/DeviceRegistry.js`, `DeviceManager.js`, `DeviceCatalog.js`.
- V2 `ROBITF_HMI/ROBHMI/Scripts/ExecutionRegistry.js`, `ExecutionManager.js`, `ExecutionCatalog.js`.
- V2 `ROBITF_HMI/ROBHMI/Desktop.view`, `Pages/Devices/*`, `UserControl/Context/UC_DeviceWorkspace.usercontrol`.
- V2 `ROBITF_Application/Application Project1/RUNTIME/POUs/MAIN.TcPOU`: InitializeApplication, TrackLifecycle und RegisterComponent.
- V2 Library `COMMON/DUTs/Component/ST_SetupContext.TcDUT`, `ST_ComponentIdentity.TcDUT`; CORE `FB_0_Component.Setup`.
- V2 Library `DEVICES/POUs/Motion/FB_D2_MotionDevice.SetupFeatures`, `FB_D4_Manipulator.RegisterTool`; CELL `FB_1_Cell` und `ST_HMI_CELL_S`.

Für diese Analyse wurden keine PLC-/HMI-Laufzeitänderungen vorgenommen und keine Online-Bedienaktionen ausgelöst. Die Umsetzbarkeit der neuen Provider-/Registry-Verträge und das konkrete ADS-Verhalten sind in den Arbeitspaketen mit Build und Integration zu bestätigen.
