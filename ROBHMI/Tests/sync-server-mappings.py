"""Synchronize saved ADS mappings with ROBITF_APP's compiled TMC (no PLC access).

Run without arguments to update, or with --check to detect stale configuration.
"""
import argparse
import copy
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
from urllib.parse import quote, unquote

WORKSPACE = Path(__file__).resolve().parents[3]
APP = WORKSPACE / 'ROBITF_Application/ROBITF_APP/ROBITF_APP/RUNTIME'
CONFIG = Path(__file__).resolve().parents[1] / 'Server/TcHmiSrv/TcHmiSrv.Config.default.json'
PREFIX = 'ADS.PLC1.'
DEFINITION_PREFIX = 'ADS-PLC1.'
PRIMITIVES = set('BOOL BIT BYTE WORD DWORD LWORD SINT USINT INT UINT DINT UDINT LINT ULINT REAL LREAL TIME LTIME DATE TOD DT DATE_AND_TIME TIME_OF_DAY'.split())


def type_key(node):
    return '.'.join(filter(None, (node.get('Namespace'), node.text)))


class ApplicationSymbols:
    def __init__(self):
        self.tmc = ET.parse(APP / 'RUNTIME.tmc')
        self.types = {type_key(n.find('Name')): n for n in self.tmc.findall('.//DataType')}
        self.symbols = {n.findtext('Name'): n for n in self.tmc.findall('.//Symbol')}
        self.targets = {}
        self.definitions = {}

    def members(self, key):
        node = self.types[key]
        parent = node.find('ExtendsType')
        return (self.members(type_key(parent)) if parent is not None else []) + node.findall('SubItem')

    def collect(self, path, key, ancestors=()):
        if key in ancestors:
            raise ValueError(f'Recursive inline component at {path}')
        for member in self.members(key):
            typ = member.find('Type')
            if typ is None or typ.get('PointerTo') or typ.get('ReferenceTo'):
                continue
            name = member.findtext('Name')
            child = path + '.' + name
            if re.fullmatch(r'HMI_.*_[SC]', name):
                self.targets[child] = (member, 3 if name.endswith('_C') else 1)
            elif (typ.text or '').startswith('FB_'):
                self.collect(child, type_key(typ), ancestors + (key,))

    def discover(self):
        for path, symbol in self.symbols.items():
            typ = symbol.find('BaseType')
            if typ is not None and (typ.text or '').startswith('FB_'):
                self.collect(path, type_key(typ))
            elif re.search(r'(?:^|\.)HMI_.*_[SC]$', path):
                self.targets[path] = (symbol, 3 if path.endswith('_C') else 1)
        if 'GVL_HMI.RobotWorkspace' not in self.symbols:
            self.discover_robot_workspace_source()
        # Parameter blocks live outside the FB; descriptors publish these paths.
        for source in APP.rglob('*.TcPOU'):
            code = re.sub(r'\(\*.*?\*\)|//[^\n]*', '', source.read_text(encoding='utf-8-sig'), flags=re.S)
            for path in re.findall(r"\.sHmiParameterPath\s*:=\s*'([^']+)'", code):
                if path not in self.symbols:
                    raise ValueError(f'Parameter symbol missing from TMC: {path}')
                self.targets[path] = (self.symbols[path], 3)
        if 'GVL_HMI.Registry.HMI_REGISTRY_S' not in self.targets:
            raise ValueError('Compiled TMC does not expose the HMI registry')
        return self.targets

    def discover_robot_workspace_source(self):
        """Use the pilot's declared interface until XAE exports the new FB in the TMC."""
        choice = ET.parse(APP / 'DUTs/ST_App_HmiChoice.TcDUT').findtext('.//Declaration')
        workspace = ET.parse(APP / 'POUs/FB_App_HmiRobotWorkspace.TcPOU').findtext('.//Declaration')

        def member(name, declaration):
            node = ET.Element('SubItem')
            ET.SubElement(node, 'Name').text = name
            array = re.fullmatch(r'ARRAY\[1\.\.(\d+)\] OF (\w+)', declaration)
            plc_type = array[2] if array else declaration
            type_node = ET.SubElement(node, 'Type')
            type_node.text = plc_type
            if '.' not in plc_type and plc_type not in self.types:
                qualified = 'COMMON.' + plc_type
                if qualified in self.types:
                    type_node.set('Namespace', 'COMMON')
            if array:
                ET.SubElement(ET.SubElement(node, 'ArrayInfo'), 'Elements').text = array[1]
            return node

        choice_node = ET.Element('DataType')
        ET.SubElement(choice_node, 'Name').text = 'ST_App_HmiChoice'
        for name, declaration in re.findall(r'^\s+(\w+)\s*:\s*([^;]+);', choice, re.M):
            choice_node.append(member(name, declaration.strip()))
        self.types.setdefault('ST_App_HmiChoice', choice_node)
        for name, declaration in re.findall(r'^\s+(HMI_\w+_[SC])\s*:\s*([^;]+);', workspace, re.M):
            self.targets['GVL_HMI.RobotWorkspace.' + name] = (member(name, declaration.strip()), 3 if name.endswith('_C') else 1)

    def value_schema(self, node):
        typ = node.find('Type')
        if typ is None:
            typ = node.find('BaseType')
        if typ is None or typ.get('PointerTo') or typ.get('ReferenceTo'):
            raise ValueError('Unsupported public HMI type: ' + ET.tostring(node, encoding='unicode'))
        schema = self.reference(type_key(typ))
        # ArrayInfo belongs to the member/symbol, not necessarily a named type.
        for dimension in reversed(node.findall('ArrayInfo')):
            count = int(dimension.findtext('Elements'))
            schema = {'type': 'array', 'items': schema, 'minItems': count, 'maxItems': count}
        return schema

    def reference(self, key):
        if key in PRIMITIVES:
            return {'$ref': 'tchmi:general#/definitions/' + key}
        name = DEFINITION_PREFIX + key
        ref = {'$ref': 'tchmi:server#/definitions/' + quote(name, safe='.-_')}
        if name in self.definitions:
            return ref
        string = re.fullmatch(r'(W?STRING)(?:\((\d+)\))?', key)
        if string:
            self.definitions[name] = {'type': 'string', 'maxLength': int(string[2] or 80)}
            return ref
        node = self.types.get(key)
        if node is None:
            raise ValueError(f'Unknown public HMI type: {key}')
        self.definitions[name] = {}  # Guard named recursive references.
        enums = node.findall('EnumInfo')
        if enums:
            options = [{'label': n.findtext('Text'), 'value': int(n.findtext('Enum'))} for n in enums]
            schema = {'type': 'integer', 'enum': [n['value'] for n in options], 'options': options}
        elif node.findall('SubItem') or node.find('ExtendsType') is not None:
            properties = {}
            for index, member in enumerate(self.members(key), 1):
                properties[member.findtext('Name')] = {'allOf': [self.value_schema(member), {'propertyOrder': index}]}
            schema = {'type': 'object', 'additionalProperties': False, 'properties': properties, 'required': list(properties)}
        else:
            schema = self.value_schema(node)
        attributes = {n.findtext('Name'): n.findtext('Value', '') for n in node.findall('Properties/Property')}
        if attributes:
            schema['attributes'] = attributes
        self.definitions[name] = schema
        return ref


def synchronized(original):
    app = ApplicationSymbols()
    targets = app.discover()
    result = copy.deepcopy(original)
    symbols = result['SYMBOLS']
    # Remove the obsolete demo component and parameter mappings, preserving
    # unrelated server symbols. Global speed now uses the Cell mailbox directly.
    obsolete = [name for name in symbols if name.startswith(PREFIX) and name[len(PREFIX):] not in targets]
    if 'GlobalSpeedOverride' in symbols:
        obsolete.append('GlobalSpeedOverride')
    for name in obsolete:
        del symbols[name]
    for path, (node, access) in sorted(targets.items()):
        symbols[PREFIX + path] = {
            'ACCESS': access, 'DOMAIN': 'ADS', 'DYNAMIC': True,
            'MAPPING': 'PLC1::' + path.replace('.', '::'),
            'SCHEMA': app.value_schema(node), 'USEMAPPING': True,
        }
    result['DEFINITIONS'].setdefault('ADS', {}).update(app.definitions)
    # Ordinary authenticated users have an explicit symbol allowlist. Give them
    # exactly the mapped access; guest and maintenance permissions stay intact.
    users = result['USERGROUPS']['__SystemUsers']['SYMBOLS']
    for name in obsolete:
        for group in result['USERGROUPS'].values():
            group.get('SYMBOLS', {}).pop(name, None)
    for path, (_, access) in targets.items():
        users[PREFIX + path] = access
    return result, len(targets), len(app.definitions)


def normalized_schema(schema, definitions):
    """Compare TMC shapes with schemas enriched by the online HMI server."""
    result = {}
    reference = schema.get('$ref')
    if reference:
        if reference.startswith('tchmi:server#/definitions/'):
            result.update(normalized_schema(definitions[unquote(reference.split('#/definitions/')[1])], definitions))
        else:
            primitive = unquote(reference.split('#/definitions/')[-1])
            string = re.fullmatch(r'W?STRING\((\d+)\)', primitive)
            if string:
                result.update(type='string', maxLength=int(string[1]))
            elif primitive == 'String':
                result['type'] = 'string'
            else:
                result['$ref'] = reference
    for item in schema.get('allOf', []):
        result.update(normalized_schema(item, definitions))
    for key in ('type', 'additionalProperties', 'minItems', 'maxItems', 'maxLength', 'enum'):
        if key in schema:
            result[key] = schema[key]
    if 'required' in schema:
        result['required'] = sorted(schema['required'])
    if 'properties' in schema:
        result['properties'] = {key: normalized_schema(value, definitions) for key, value in schema['properties'].items()}
    if 'items' in schema:
        result['items'] = normalized_schema(schema['items'], definitions)
    return result


def validate(config):
    expected, count, definitions = synchronized(config)
    for name, symbol in expected['SYMBOLS'].items():
        if not name.startswith(PREFIX):
            continue
        actual = config['SYMBOLS'].get(name, {})
        for field in ('ACCESS', 'DOMAIN', 'MAPPING', 'USEMAPPING'):
            if actual.get(field) != symbol[field]:
                raise ValueError(f'{name}: incorrect {field}')
        if normalized_schema(actual.get('SCHEMA', {}), config['DEFINITIONS']['ADS']) != normalized_schema(symbol['SCHEMA'], expected['DEFINITIONS']['ADS']):
            raise ValueError(f'{name}: schema does not match compiled PLC type')
        if config['USERGROUPS']['__SystemUsers']['SYMBOLS'].get(name) != symbol['ACCESS']:
            raise ValueError(f'{name}: incorrect authenticated-user access')
    if set(config['SYMBOLS']) != set(expected['SYMBOLS']):
        raise ValueError('Obsolete application mappings remain')
    return count, definitions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    original = json.loads(CONFIG.read_text(encoding='utf-8-sig'))
    result, count, definitions = synchronized(original)
    if args.check:
        validate(original)
        print(f'Validated {count} mappings and {definitions} reachable ADS type definitions.')
    else:
        CONFIG.write_text(json.dumps(result, indent=4, ensure_ascii=False) + '\n', encoding='utf-8')
        print(f'Synchronized {count} mappings and {definitions} reachable ADS type definitions. No online changes.')


if __name__ == '__main__':
    main()
