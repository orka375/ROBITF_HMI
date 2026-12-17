(function (global) {
    'use strict';
    const root = 'ADS.PLC1.PRG_Demo.HMI';
    const operations = ['ALPHA pick', 'ALPHA drop', 'CHARLIE pick', 'CHARLIE drop', 'Find object Z', 'Change tool', 'Unstack one disc', 'ALPHA demo button', 'CHARLIE demo button', 'Pick in CRF', 'Palletize series', 'DELTA station', 'FOXTROTT station', 'Read disc QR', 'Find static CRF'];
    const states = ['Idle', 'Initializing', 'Ready', 'Running', 'Waiting', 'Stopping', 'Completed', 'Error'];
    function read(name) {
        return new Promise((resolve, reject) => TcHmi.Symbol.readEx(name, data => {
            if (!data || data.error !== TcHmi.Errors.NONE) reject(new Error('PLC read failed: ' + name));
            else resolve(data.value);
        }));
    }
    function write(name, value) {
        return new Promise((resolve, reject) => TcHmi.Symbol.writeEx(name, value, data => {
            if (!data || data.error !== TcHmi.Errors.NONE) reject(new Error('PLC write failed: ' + name));
            else resolve();
        }));
    }
    let sending = false;
    async function command(code, operation, series, confirmed, station = 0, velocity = 0, acceleration = 0) {
        if (sending) throw new Error('A command is already being submitted');
        sending = true;
        try {
            const value = await read(root);
            if (value.RequestId !== value.AcknowledgedId) throw new Error('Waiting for PLC acknowledgement');
            // Write payload first and publish the transaction number last. Never write PLC status.
            await write(root + '::Operation', operation);
            await write(root + '::SeriesSelection', series);
            await write(root + '::StationSelection', station);
            await write(root + '::MoveVelocityMmS', velocity);
            await write(root + '::MoveAccelerationMmS2', acceleration);
            await write(root + '::ConfirmMotion', !!confirmed);
            await write(root + '::Command', code);
            await write(root + '::RequestId', (Number(value.RequestId) + 1) >>> 0);
        } finally { sending = false; }
    }
    function mount(owner) {
        if (!owner) return;
        const container = owner.getElement()[0];
        if (container.querySelector('.robot-demo')) return;
        const pane = document.createElement('section');
        pane.className = 'robot-demo';
        pane.innerHTML = '<header><span>ROBOT CELL / DEMO</span><h1>Independent cell control</h1><p>Choose a commissioned operation, review the cell status, then confirm its start.</p></header>' +
            '<div class="demo-cards">' + ['ALPHA', 'CHARLIE', 'DELTA', 'FOXTROTT', 'MANTA'].map((n, i) => '<article><strong>' + n + '</strong><div data-device="' + i + '">Unavailable</div><small data-lock="' + i + '"></small></article>').join('') + '</div>' +
            '<div class="demo-columns"><article><h2>Individual operation</h2><label>Operation<select data-operation>' + operations.map((n, i) => '<option value="' + (i + 1) + '">' + n + '</option>').join('') + '</select></label>' +
            '<label>Series<select data-series><option value="1">Series 1</option><option value="2">Series 2</option><option value="3">Series 3</option><option value="4">Series 4</option></select></label>' +
            '<label>Axis station<select data-station><option value="0">Select commissioned station</option><option value="1">DELTA · Load</option><option value="2">DELTA · Unload</option><option value="3">FOXTROTT · Depot</option><option value="4">FOXTROTT · Tool changer</option><option value="5">FOXTROTT · DELTA loading</option><option value="6">FOXTROTT · Safe position</option></select></label><label>Axis velocity (mm/s)<input data-velocity type="number" min="0" step="any"></label><label>Axis acceleration (mm/s²)<input data-acceleration type="number" min="0" step="any"></label><label><input type="checkbox" data-confirm> I confirm the selected operation and the cleared workspace.</label>' +
            '<div class="demo-actions"><button data-command="1">Initialize</button><button data-command="2">Start operation</button><button data-command="5">Stop</button><button class="abort" data-command="3">Abort</button><button data-command="4">Reset demo</button></div>' +
            '<p class="demo-note">Safety-device actuation is inhibited. Geometry, tool feedback and physical interlocks require commissioning.</p></article>' +
            '<article><h2>Live status</h2><dl data-status></dl><pre data-diagnostic aria-live="polite">Connecting to PLC…</pre></article></div>' +
            '<article><h2>Series recipe</h2><p>Disc identities and placement poses use the selected custom reference frame. Positions are in mm; orientations are in radians.</p><div class="demo-actions"><button data-load>Load selected series</button><button data-save>Save selected series</button></div><label>Recipe parameters<textarea data-recipe rows="12" spellcheck="false" aria-label="Selected series recipe parameters"></textarea></label><p data-message aria-live="polite"></p></article>';
        container.appendChild(pane);
        const find = selector => pane.querySelector(selector);
        let currentState = 0;
        function message(text) { find('[data-message]').textContent = text; }
        pane.querySelectorAll('[data-command]').forEach(button => button.addEventListener('click', async () => {
            const code = Number(button.dataset.command);
            const confirmation = find('[data-confirm]');
            if ((code === 1 || code === 2) && !confirmation.checked) { message('Confirm the selected operation before starting.'); return; }
            // Abort remains available even if an earlier transaction needs acknowledgement.
            if (code === 3 && sending) { message('Command submission is pending; use the physical stop if needed.'); return; }
            try {
                await command(code, Number(find('[data-operation]').value), Number(find('[data-series]').value), confirmation.checked, Number(find('[data-station]').value), Number(find('[data-velocity]').value), Number(find('[data-acceleration]').value));
                confirmation.checked = false;
                message('Command submitted; waiting for PLC status.');
            } catch (error) { message(error.message); }
        }));
        find('[data-load]').addEventListener('click', async () => {
            try {
                const recipes = await read('ADS.PLC1.PRG_Demo.Recipes');
                find('[data-recipe]').value = JSON.stringify(recipes[Number(find('[data-series]').value) - 1], null, 2);
                message('Recipe loaded.');
            } catch (error) { message(error.message); }
        });
        find('[data-save]').addEventListener('click', async () => {
            if (![0, 2, 6].includes(currentState)) { message('Stop the operation before editing a recipe.'); return; }
            try {
                const recipe = JSON.parse(find('[data-recipe]').value);
                if (!Number.isInteger(recipe.Count) || recipe.Count < 1 || recipe.Count > 16 || !Array.isArray(recipe.DiscIds) || recipe.DiscIds.length !== 16 || !Array.isArray(recipe.PlacementCRF) || recipe.PlacementCRF.length !== 16) throw new Error('Use 1–16 discs and exactly 16 entries in each bounded array.');
                const recipes = await read('ADS.PLC1.PRG_Demo.Recipes');
                recipes[Number(find('[data-series]').value) - 1] = recipe;
                await write('ADS.PLC1.PRG_Demo.Recipes', recipes);
                message('Recipe saved. Hardware commissioning remains a separate engineering action.');
            } catch (error) { message(error.message); }
        });
        const dispose = new TcHmi.Symbol('%s%' + root + '::Status%/s%').watch(data => {
            if (!data || data.error !== TcHmi.Errors.NONE || !data.value) { find('[data-diagnostic]').textContent = 'PLC unavailable'; return; }
            const s = data.value;
            currentState = Number(s.State);
            pane.querySelectorAll('[data-device]').forEach(e => { e.textContent = s.Ready && s.Ready[Number(e.dataset.device)] ? 'Ready' : 'Unavailable / not commissioned'; });
            pane.querySelectorAll('[data-lock]').forEach(e => { const locked = s.MotionLocked && s.MotionLocked[Number(e.dataset.lock)]; e.textContent = Number(e.dataset.lock) < 4 ? (locked ? 'Motion owned · manual jog blocked' : 'No motion owner') : ''; });
            find('[data-status]').replaceChildren();
            Object.entries({State: states[currentState] || currentState, Operation: s.Operation, Phase: s.Phase, Result: s.Result, 'Placed cycles': s.CycleCounter, 'Cycle result': s.CycleResult, CRF: s.CRFValid ? 'Valid' : 'Invalid', QR: s.QRText || 'No result', 'Active tool': s.ToolId, 'DELTA station': s.DeltaStation, 'FOXTROTT station': s.FoxtrottStation}).forEach(([label, value]) => {
                const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; dd.textContent = String(value); find('[data-status]').append(dt, dd);
            });
            find('[data-diagnostic]').textContent = (s.ErrorId ? '#' + s.ErrorId + ' ' : '') + (s.Diagnostic || 'No active diagnostic');
        });
        const unregister = TcHmi.EventProvider.register(owner.getId() + '.onDetached', () => { dispose(); pane.remove(); unregister(); });
    }
    global.RobotDemo = { mount, command };
}(typeof window === 'undefined' ? globalThis : window));
