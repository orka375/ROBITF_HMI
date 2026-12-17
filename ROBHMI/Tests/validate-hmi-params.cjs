'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const ucRoot = path.join(root, 'UserControl');
const errors = [];
const walk = dir => fs.readdirSync(dir, {withFileTypes:true}).flatMap(
  entry => entry.isDirectory() ? walk(path.join(dir,entry.name)) : [path.join(dir,entry.name)]
);
const files = walk(ucRoot);
const configs = new Map();

for (const file of files.filter(p=>p.endsWith('.usercontrol.json'))) {
  const rel = path.relative(ucRoot,file).replace(/\\/g,'/');
  const params = JSON.parse(fs.readFileSync(file,'utf8')).parameters || [];
  const seen = new Set();
  for (const param of params) {
    const name = param.propertyName;
    if (seen.has(name)) errors.push(rel+': duplicate parameter '+name);
    seen.add(name);
    if (param.name !== 'data-tchmi-'+name.toLowerCase()) errors.push(rel+': invalid attribute name for '+name);
    if (param.propertySetterName !== 'set'+name || param.propertyGetterName !== 'get'+name)
      errors.push(rel+': invalid getter/setter for '+name);
    if (/ADS-PLC1\.stHMI_/.test(param.type || '')) errors.push(rel+': legacy ADS type '+param.type);
    if (name.endsWith('_S') && /ST_HMI_/.test(param.type || '') && !param.type.endsWith('_S'))
      errors.push(rel+': wrong status type for '+name);
    if (name.endsWith('_C') && /ST_HMI_/.test(param.type || '') && !param.type.endsWith('_C'))
      errors.push(rel+': wrong command type for '+name);
  }
  configs.set(rel.slice(0,-'.json'.length),seen);
}

const sources = [
  ...files.filter(p=>p.endsWith('.usercontrol')),
  ...fs.readdirSync(path.join(root,'Pages')).filter(n=>n.endsWith('.content')).map(n=>path.join(root,'Pages',n)),
  path.join(root,'Desktop.view')
];
for (const file of sources) {
  const rel = path.relative(root,file).replace(/\\/g,'/');
  const source = fs.readFileSync(file,'utf8');
  if (file.endsWith('.usercontrol')) {
    const key = path.relative(ucRoot,file).replace(/\\/g,'/');
    const params = configs.get(key) || new Set();
    for (const match of source.matchAll(/%pp%([A-Za-z_][A-Za-z_0-9]*)(?=::|\||%\/pp%)/g))
      if (!params.has(match[1])) errors.push(rel+': unknown parameter '+match[1]);
  }
  for (const tag of source.match(/<div\b[^>]*>/g) || []) {
    const child = tag.match(/data-tchmi-target-user-control="UserControl\/([^"]+\.usercontrol)"/)?.[1];
    if (child && !configs.has(child)) errors.push(rel+': missing user-control config '+child);
  }
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else console.log('OK: '+configs.size+' user-control parameter configs checked');
