"""Regression checks for saved ROBITF_APP component mappings; no running PLC."""
import importlib.util
import json
from pathlib import Path
import re
import unittest
from urllib.parse import unquote

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('sync_mappings', HERE / 'sync-server-mappings.py')
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)


class ServerMappingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.config = json.loads(sync.CONFIG.read_text(encoding='utf-8-sig'))
        cls.symbols = cls.config['SYMBOLS']
        cls.definitions = cls.config['DEFINITIONS']['ADS']

    def definition(self, reference):
        return self.definitions[unquote(reference.split('#/definitions/', 1)[1])]

    def test_registry_snapshot_has_real_capacity_and_string_session(self):
        symbol = self.symbols['ADS.PLC1.GVL_HMI.Registry.HMI_REGISTRY_S']
        snapshot = sync.normalized_schema(symbol['SCHEMA'], self.definitions)['properties']
        self.assertEqual(symbol['ACCESS'], 1)
        self.assertEqual(snapshot['aComponents']['maxItems'], 256)
        self.assertEqual(snapshot['aRelations']['maxItems'], 512)
        header = snapshot['stHeader']
        session = header['properties']['sSession']
        self.assertEqual(session, {'type': 'string', 'maxLength': 32})

    def test_units_tools_features_nested_procedures_and_parameters_are_mapped(self):
        examples = {
            'GVL_Alpha.UR_ALPHA.HMI_COMPONENT_S': 1,
            'GVL_Delta.AXIS_DELTA.HMI_COMPONENT_C': 3,
            'GVL_Charlie.MECA_CHARLIE.HMI_COMPONENT_S': 1,
            'GVL_Foxtrott.AXIS_FOXTROTT.HMI_COMPONENT_S': 1,
            'GVL_Cameras.CAMERA_VERISENS.HMI_CAMERA_S': 1,
            'GVL_Cameras.COMM_VERISENS.HMI_COMPONENT_S': 1,
            'GVL_Tools.TOOL_GIMATIC.HMI_GRIPPER_C': 3,
            'GVL_Tools.TOOL_SENS.HMI_COMPONENT_S': 1,
            'GVL_Alpha.UR_ALPHA.JOG.HMI_JOG_C': 3,
            'GVL_Cell.CELL.HMI_CELL_C': 3,
            'GVL_Processes.P_DEMO.FetchDisc.HMI_SEQUENCE_S': 1,
            'GVL_Skills.S_A_Pick.HMI_EXECUTABLE_V2_C': 3,
            'GVL_Skills.S_A_Pick_pp': 3,
            'GVL_Processes.P_DEMO_pp': 3,
        }
        for path, access in examples.items():
            with self.subTest(path=path):
                symbol = self.symbols[sync.PREFIX + path]
                self.assertEqual(symbol['MAPPING'], 'PLC1::' + path.replace('.', '::'))
                self.assertEqual(symbol['ACCESS'], access)
                self.assertTrue(symbol['USEMAPPING'])

    def test_current_configuration_matches_plc_despite_online_schema_metadata(self):
        count, _ = sync.validate(self.config)
        self.assertGreater(count, 400)
        self.assertFalse(any(name.startswith(('ADS.PLC1.MAIN.', 'ADS.PLC1.GVL_RUNTIME.', 'ADS.PLC1.GVL_SETTINGS.')) for name in self.symbols))

    def test_robot_workspace_pilot_has_one_host_and_only_two_writable_selectors(self):
        prefix = sync.PREFIX + 'GVL_HMI.RobotWorkspace.'
        workspace_symbols = {name: mapping for name, mapping in self.symbols.items() if name.startswith(prefix)}
        writable = {name.removeprefix(prefix) for name, mapping in workspace_symbols.items() if mapping['ACCESS'] == 3}
        self.assertEqual(writable, {'HMI_ROBOT_ID_C', 'HMI_FEATURE_ID_C'})
        for name, size in [('HMI_ROBOTS_S', 2), ('HMI_FEATURES_S', 8)]:
            schema = sync.normalized_schema(workspace_symbols[prefix + name]['SCHEMA'], self.definitions)
            self.assertEqual(schema['maxItems'], size)
            self.assertEqual(set(schema['items']['properties']), {'id', 'text'})

        workspace = (HERE.parent / 'UserControl/Context/UC_DeviceWorkspace.usercontrol').read_text(encoding='utf-8-sig')
        self.assertEqual(workspace.count('UserControl/Devices/Motion/UC_Robot.usercontrol'), 1)
        self.assertNotRegex(workspace, r'ADS\.PLC1\.GVL_(Alpha|Charlie)\.')
        self.assertNotIn('"objectType":"JavaScript"', workspace)
        for name in writable:
            self.assertIn(prefix + name + '|BindingMode=TwoWay%/s%', workspace)
        for binding in re.findall(re.escape(prefix) + r'(HMI_\w+_[SC])', workspace):
            self.assertIn(prefix + binding, workspace_symbols)

    def test_both_robot_channels_share_the_read_only_workspace_schemas(self):
        app = sync.ApplicationSymbols()
        targets = app.discover()
        shared = {
            'HMI_COMPONENT_S': 'HMI_FEATURE_COMPONENT_S',
            'HMI_FEATURE_S': 'HMI_FEATURE_S',
            'HMI_COMMUNICATION_S': 'HMI_COMMUNICATION_S',
            'HMI_UNITCOMMUNICATION_S': 'HMI_UNITCOMMUNICATION_S',
        }
        for channel in ('GVL_Alpha.UR_ALPHA.UR_COMM', 'GVL_Charlie.MECA_CHARLIE.Channel'):
            for source, alias in shared.items():
                with self.subTest(channel=channel, symbol=source):
                    member, access = targets[f'{channel}.{source}']
                    mapped = self.symbols[f'{sync.PREFIX}GVL_HMI.RobotWorkspace.{alias}']
                    self.assertEqual((access, mapped['ACCESS']), (1, 1))
                    self.assertEqual(
                        sync.normalized_schema(app.value_schema(member), app.definitions),
                        sync.normalized_schema(mapped['SCHEMA'], self.definitions),
                    )

    def test_every_component_schema_reference_resolves(self):
        visited = set()

        def check(value):
            if isinstance(value, dict):
                reference = value.get('$ref', '')
                if reference.startswith('tchmi:server#/definitions/') and reference not in visited:
                    visited.add(reference)
                    check(self.definition(reference))
                for child in value.values():
                    check(child)
            elif isinstance(value, list):
                for child in value:
                    check(child)

        for name, symbol in self.symbols.items():
            if name.startswith(sync.PREFIX):
                check(symbol['SCHEMA'])
        self.assertGreater(len(visited), 100)

    def test_authenticated_users_can_read_status_but_cannot_write_it(self):
        users = self.config['USERGROUPS']['__SystemUsers']['SYMBOLS']
        guests = self.config['USERGROUPS']['__SystemGuests']['SYMBOLS']
        for name, symbol in self.symbols.items():
            if not name.startswith(sync.PREFIX):
                continue
            self.assertEqual(users[name], symbol['ACCESS'], name)
            if name.endswith('_S'):
                self.assertEqual(symbol['ACCESS'], 1, name)
            self.assertNotIn(name, guests)
        self.assertTrue(self.config['USEINT64STRING'])


if __name__ == '__main__':
    unittest.main()
