const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../ROBHMI');
const source = fs.readFileSync(path.join(root, 'Scripts/RegistryClient.js'), 'utf8');

function harness(readyState) {
    let loaded, reads = 0, sequence = 0;
    const timers = new Map();
    const window = {};
    const document = {readyState, addEventListener(event, callback) {
        assert.equal(event, 'DOMContentLoaded'); loaded = callback;
    }};
    vm.runInNewContext(source, {window, document, console,
        setTimeout(fn, ms) { timers.set(++sequence, {fn, ms}); return sequence; },
        clearTimeout(id) { timers.delete(id); },
        TcHmi: {Errors: {NONE: 0}, Symbol: {readEx2(expression, callback) {
            reads++;
            // An unavailable PLC must become a visible diagnostic, rather than
            // leaving the screen forever in its initial loading state.
            callback({error: 1});
        }}}
    });
    return {window, timers, get reads() {return reads;}, loaded: () => loaded()};
}

test('cached engineering views start discovery after dependency loading without Desktop triggers', async () => {
    const h = harness('loading');
    assert.equal(h.reads, 0);
    h.loaded();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.reads, 1);
    let snapshot;
    const dispose = h.window.RobitfRegistryClient.subscribe(value => {snapshot = value;});
    assert.match(snapshot.message, /Registry-Symbol nicht verfügbar/);
    assert.equal([...h.timers.values()].filter(x => x.ms === 2000).length, 1);
    h.window.RobitfRegistryClient.start();
    assert.equal(h.reads, 1, 'Desktop attach must not create another polling loop');
    dispose(); h.window.RobitfRegistryClient.stop();
    assert.equal(h.timers.size, 0);
});

test('a script loaded after DOMContentLoaded also starts discovery', async () => {
    const h = harness('complete');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.reads, 1);
    h.window.RobitfRegistryClient.stop();
});

test('the Alpha pallet editor loads the draft published in the PLC registry', async () => {
    const palletPath = 'ADS.PLC1.GVL_Skills.S_A_P';
    const draftSymbol = '%s%ADS.PLC1.GVL_Skills.S_A_P_pp%/s%';
    const draft = {nSizeX: 2, nSizeY: 2, nSizeZ: 1, fOffsetX: 47, fOffsetY: 47, fOffsetZ: 0, eFillOrder: 0};
    const reads = [];
    class Symbol {
        watch() { return () => {}; }
        isDestroyed() { return false; }
        destroy() {}
        static readEx2(symbol, callback) {
            reads.push(symbol);
            const id = symbol.startsWith('%s%' + palletPath + '.') ? 1002 : 100;
            callback({error: 0, value: symbol === draftSymbol ? draft : {stStatus: {stIdentity: {nComponentId: id}}}});
        }
    }
    const window = {};
    const context = {window, TcHmi: {Errors: {NONE: 0}, Symbol}, setTimeout, clearTimeout};
    for (const name of ['DeviceCatalog', 'DeviceManager', 'DraftManager', 'RegistryClient']) {
        vm.runInNewContext(fs.readFileSync(path.join(root, 'Scripts', name + '.js'), 'utf8'), context);
    }
    const {devices} = window.RobitfRegistryClient.configurations({
        components: [
            {nComponentId: 100, sName: 'UR_ALPHA', sCategory: 'UNIT', sType: 'ROBOT', sPlcPath: 'GVL_Alpha.UR_ALPHA'},
            {nComponentId: 1002, sName: 'S_A_P', sCategory: 'FEATURE', sType: 'PALLETMANAGER',
                sPlcPath: 'GVL_Skills.S_A_P', sParameterPath: 'GVL_Skills.S_A_P_pp'}
        ],
        relations: [{nSourceId: 100, nTargetId: 1002, sKind: 'HAS_FEATURE'}]
    });
    const manager = window.RobitfDeviceManager;
    manager.register(devices[0]);
    let state;
    const dispose = manager.subscribe(value => { state = value; });
    assert.equal(await manager.select(devices[0].key), true);
    assert.ok(reads.includes(draftSymbol));
    const disposeDraft = window.RobitfDraftManager.subscribe({...state.active.features[0], kind: 'PALLETMANAGER'}, value => {
        assert.equal(value.working.nSizeX, 2);
        assert.equal(value.working.fOffsetX, 47);
        assert.equal(value.published, null);
    });
    disposeDraft();
    dispose();
    manager.clear();
});

test('pallet control schemas resolve to the exported COMMON types', () => {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'Server/TcHmiSrv/TcHmiSrv.Config.default.json'), 'utf8').replace(/^\uFEFF/, ''));
    const control = JSON.parse(fs.readFileSync(path.join(root, 'UserControl/Features/Points/UC_PalletManager.usercontrol.json'), 'utf8'));
    for (const name of ['PALLETMANAGER_S', 'PALLETMANAGER_C', 'PALLETMANAGER_DRAFT']) {
        const schema = control.parameters.find(parameter => parameter.propertyName === name).type.split('/').at(-1);
        assert.ok(config.DEFINITIONS.ADS[schema], schema);
    }
});

test('Desktop initialization and responsive layout share a single trigger definition', () => {
    for (const name of ['Desktop.view', 'engineering.html']) {
        const html = fs.readFileSync(path.join(root, name), 'utf8');
        const scripts = [...html.matchAll(/<script[^>]*data-tchmi-target-attribute="data-tchmi-trigger"[^>]*>([\s\S]*?)<\/script>/g)]
            .map(match => JSON.parse(match[1]));
        const startup = scripts.filter(events => JSON.stringify(events).includes('RobitfRegistryClient.start();'));
        assert.equal(startup.length, 1, name);
        assert.ok(startup[0].some(event => event.event === '%ctx%owner::RenderedWidth%/ctx%'), name);
        assert.ok(startup[0].some(event => event.event.endsWith('.onAttached')), name);
    }
});
