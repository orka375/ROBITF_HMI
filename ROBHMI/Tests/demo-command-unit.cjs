'use strict';
const assert = require('node:assert/strict');
let value = { RequestId: 7, AcknowledgedId: 7 }, writes = [], failOn = '';
global.TcHmi = {
    Errors: { NONE: 0 },
    Symbol: {
        readEx: (name, cb) => queueMicrotask(() => cb({ error: 0, value })),
        writeEx: (name, field, cb) => {
            writes.push([name, field]);
            queueMicrotask(() => cb({ error: failOn && name.endsWith(failOn) ? 1 : 0 }));
        }
    }
};
require('../Scripts/Demo.js');
(async () => {
    await RobotDemo.command(2, 12, 3, true, 1, 2, 3);
    assert.equal(writes.at(-1)[0], 'ADS.PLC1.PRG_Demo.HMI::RequestId');
    assert.equal(writes.at(-1)[1], 8);
    assert.deepEqual(writes.map(x => x[0].split('::')[1]), ['Operation', 'SeriesSelection', 'StationSelection', 'MoveVelocityMmS', 'MoveAccelerationMmS2', 'ConfirmMotion', 'Command', 'RequestId']);
    assert.ok(writes.every(([name]) => !name.includes('Status')));
    writes = []; value.AcknowledgedId = 6;
    await assert.rejects(RobotDemo.command(2, 1, 1, true), /acknowledgement/);
    assert.equal(writes.length, 0);
    value.AcknowledgedId = 7; failOn = '::ConfirmMotion';
    await assert.rejects(RobotDemo.command(2, 1, 1, true), /write failed/);
    assert.ok(!writes.some(([name]) => name.endsWith('::RequestId')));
    writes = []; failOn = ''; value = { RequestId: 4294967295, AcknowledgedId: 4294967295 };
    const first = RobotDemo.command(3, 1, 1, false);
    await assert.rejects(RobotDemo.command(2, 1, 1, true), /already being submitted/);
    await first;
    assert.equal(writes.at(-1)[1], 0);
    console.log('PASS: demo ADS transaction order, acknowledgement, failed-write containment, concurrent submission and ID rollover');
})().catch(e => { console.error(e); process.exitCode = 1; });
