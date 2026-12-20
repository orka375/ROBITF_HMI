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
