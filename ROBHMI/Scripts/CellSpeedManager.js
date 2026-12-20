(function (global) {
    'use strict';
    const bindings = new WeakMap();
    const flags = ['bStart', 'bStop', 'bReset', 'bPause', 'bContinue', 'bApplyMode', 'bApplySpeed', 'bSelectProcess'];
    const uint = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
    const speed = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100;
    let lastIssued = 0;

    function io(path, value, writing = false) {
        return new Promise((resolve, reject) => {
            let done = false, stop;
            const finish = (error, result) => {
                if (done) return;
                done = true; clearTimeout(timer);
                if (typeof stop === 'function') stop();
                error ? reject(error) : resolve(result);
            };
            const timer = setTimeout(() => finish(Error(writing
                ? 'Speed request outcome unknown. Check actual speed before retrying.'
                : 'Cell connection timed out.')), 3000);
            const callback = data => {
                if (!data || data.error !== TcHmi.Errors.NONE || (!writing && data.value == null)) {
                    finish(Error(writing ? 'Speed request failed or outcome unknown. Check actual speed before retrying.' : 'Cell connection unavailable.'));
                } else finish(null, data.value);
            };
            try {
                const expression = '%s%' + path + '%/s%';
                stop = writing ? TcHmi.Symbol.writeEx(expression, value, callback) : TcHmi.Symbol.readEx2(expression, callback);
                if (done && typeof stop === 'function') stop();
            } catch (error) { finish(error); }
        });
    }

    function current(b, target) { return bindings.get(b.owner) === b && b.target === target && target !== null; }
    function feedback(b, text) {
        const field = TcHmi.Controls.get('GlobalSpeedFeedback');
        if (field) field.setText(text);
    }
    function render(b) {
        b.owner.setIsEnabled(!!b.target && b.valid && !b.busy && b.component.bControlEnabled === true);
        if (!b.editing && !b.busy && b.cell && speed(b.cell.lrSpeedOverride)) b.owner.setValue(b.cell.lrSpeedOverride);
    }
    async function status(b, target) {
        const [component, cell] = await Promise.all([
            io(target.path + '.HMI_COMPONENT_S'), io(target.path + '.HMI_CELL_S')
        ]);
        if (!current(b, target)) throw Error('Cell context changed.');
        if (component.stStatus?.stIdentity?.nComponentId !== target.expectedId ||
            component.stStatus?.bSetupValid !== true || typeof component.bControlEnabled !== 'boolean' ||
            !speed(cell.lrSpeedOverride) || !uint(cell.nLastHmiRequestId) || !uint(cell.nLastHmiAttemptId) ||
            typeof cell.bLastHmiAccepted !== 'boolean') throw Error('Cell identity or protocol unavailable.');
        b.component = component; b.cell = cell; b.valid = true;
        return cell;
    }
    async function poll(b) {
        if (!b.target || b.polling || b.busy) return;
        const target = b.target;
        b.polling = true;
        const wasValid = b.valid;
        try {
            await status(b, target);
            if (!wasValid) feedback(b, 'Actual speed: ' + b.cell.lrSpeedOverride + '%.');
        }
        catch (error) {
            if (current(b, target)) { b.valid = false; feedback(b, error.message); }
        } finally {
            b.polling = false;
            if (current(b, target)) render(b);
        }
    }
    function attach(owner) {
        if (bindings.has(owner)) return;
        const b = {owner, target: null, valid: false, busy: false, editing: false, polling: false, cell: null};
        bindings.set(owner, b); render(b);
        const element = owner.getElement()[0];
        const begin = () => { b.editing = true; };
        const end = () => { b.editing = false; };
        element.addEventListener('pointerdown', begin, true);
        element.addEventListener('keydown', begin, true);
        global.addEventListener('pointerup', end);
        global.addEventListener('keyup', end);
        global.addEventListener('pointercancel', end);
        global.addEventListener('blur', end);
        b.unsubscribe = global.RobitfRegistryClient.subscribe(snapshot => {
            const cells = snapshot.ready ? snapshot.components.filter(c => c.sCategory === 'CELL' && c.sType === 'CELL') : [];
            const descriptor = cells.length === 1 ? cells[0] : null;
            const target = descriptor && global.RobitfRegistryClient.diagnosticTargets().find(t => t.expectedId === descriptor.nComponentId);
            const key = target ? JSON.stringify([snapshot.header.sSession, snapshot.header.nRevision, target.path, target.expectedId]) : '';
            if (key === b.key) return;
            b.key = key; b.target = target ? {...target} : null;
            b.valid = false; b.busy = false; b.editing = false; b.cell = null;
            feedback(b, target ? 'Connecting to Cell...' : 'Cell unavailable.');
            render(b); void poll(b);
        });
        const tick = async () => {
            await poll(b);
            if (bindings.get(owner) === b) b.timer = setTimeout(tick, 500);
        };
        b.timer = setTimeout(tick, 500);
        b.dispose = () => {
            b.unsubscribe(); clearTimeout(b.timer);
            element.removeEventListener('pointerdown', begin, true);
            element.removeEventListener('keydown', begin, true);
            global.removeEventListener('pointerup', end);
            global.removeEventListener('keyup', end);
            global.removeEventListener('pointercancel', end);
            global.removeEventListener('blur', end);
        };
    }
    function detach(owner) {
        const b = bindings.get(owner);
        if (!b) return;
        bindings.delete(owner); b.target = null; b.dispose(); owner.setIsEnabled(false);
    }
    async function submit(owner) {
        const b = bindings.get(owner);
        if (!b || b.busy || !b.target || !b.valid) return;
        const target = b.target, value = owner.getValue();
        b.editing = false; b.busy = true; render(b);
        let submitted = false;
        try {
            if (!speed(value)) throw Error('Speed must be between 0 and 100 percent.');
            if (global.RobitfCellControlManager) {
                await global.RobitfCellControlManager.command('bApplySpeed', {lrSpeedOverride:value});
                if(current(b,target)){await status(b,target);feedback(b,'Speed applied: '+b.cell.lrSpeedOverride+'%.');}
                return;
            }
            const cell = await status(b, target);
            if (!b.component.bControlEnabled) throw Error('Cell HMI control is disabled.');
            const mailbox = await io(target.path + '.HMI_CELL_C');
            if (!current(b, target)) throw Error('Cell context changed.');
            if (!uint(mailbox.nRequestId) || !flags.every(f => typeof mailbox[f] === 'boolean')) throw Error('Cell control protocol unavailable.');
            if (flags.some(f => mailbox[f])) throw Error('Cell command mailbox is busy. Try again after it is consumed.');
            if (value === cell.lrSpeedOverride) return;
            const id = Math.max(Math.floor(Date.now() / 1000), lastIssued + 1,
                mailbox.nRequestId + 1, cell.nLastHmiRequestId + 1, cell.nLastHmiAttemptId + 1);
            if (!uint(id) || id === 0) throw Error('Cell request ID range exhausted.');
            lastIssued = id;
            const command = {...mailbox, nRequestId: id, lrSpeedOverride: value};
            for (const flag of flags) command[flag] = flag === 'bApplySpeed';
            feedback(b, 'Applying speed...');
            submitted = true;
            await io(target.path + '.HMI_CELL_C', command, true);
            const deadline = Date.now() + 3000;
            while (Date.now() < deadline) {
                const result = await status(b, target);
                if (result.nLastHmiAttemptId === id) {
                    if (!result.bLastHmiAccepted) throw Error(result.stLastHmiError?.sMessage || 'Cell rejected speed request.');
                    if (result.nLastHmiRequestId !== id) throw Error('Cell speed acknowledgement is inconsistent.');
                    feedback(b, 'Speed applied: ' + result.lrSpeedOverride + '%.');
                    return;
                }
                if (result.nLastHmiAttemptId > id) throw Error('Another Cell request replaced the acknowledgement. Check actual speed.');
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            throw Error('Speed acknowledgement timed out. Check actual speed before retrying.');
        } catch (error) {
            if (current(b, target)) {
                // Never replay a timed-out or rejected command. Refresh actual
                // PLC state and leave any further submission to the operator.
                try { await status(b, target); } catch (_) { b.valid = false; }
                if (current(b, target)) feedback(b, (submitted ? 'Speed request: ' : '') + error.message);
            }
        } finally {
            if (current(b, target)) { b.busy = false; render(b); }
        }
    }
    global.RobitfCellSpeedManager = Object.freeze({attach, detach, submit});
})(window);
